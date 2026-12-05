#!/usr/bin/env bash
# For an existing installation only. Reuse the app's guarded web rollout, then hand off
# the durable classifier queue to the already-installed DeepReader worker. No unit edits.
set -Eeuo pipefail
[[ $EUID = 0 && $# = 2 && $1 =~ ^[0-9a-f]{40}$ && $2 =~ ^[0-9a-f]{40}$ && $1 != "$2" ]]
new=$1; old=$2; app=/opt/deepreader-app; backups=/opt/deepreader-app-backups
web=deepreader.service; worker=deepreader-worker.service
export PATH=/root/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
cd "$app"
[[ $(pwd -P) == "$app" && $(git rev-parse HEAD) == "$old" && -z $(git status --porcelain) ]]
[[ $(systemctl show "$worker" -p WorkingDirectory --value) == "$app" && $(systemctl show "$worker" -p FragmentPath --value) == /etc/systemd/system/deepreader-worker.service ]]
[[ $(systemctl show "$worker" -p ExecStart --value) == *"$app/scripts/learning-worker.ts"* ]]
systemctl is-active --quiet "$worker"; systemctl is-active --quiet "$web"
notes=$(node --env-file=.env.production -p 'require("node:path").resolve(process.env.PERSONAL_NOTES_DB_PATH || "storage/personal-notes.sqlite")')
[[ "$notes" == "$app/storage/personal-notes.sqlite" && ! -L "$notes" ]]
audit=$(mktemp -d "$backups/notes-stage-XXXXXXXX"); chmod 700 "$audit"
exec > >(tee -a "$audit/notes-release.log") 2>&1
if [[ -e "$notes" ]]; then
 python3 - "$notes" "$audit/notes-before.sqlite" <<'PY'
import sys,sqlite3
with sqlite3.connect('file:'+sys.argv[1]+'?mode=ro',uri=True) as src,sqlite3.connect(sys.argv[2]) as dst:
 src.backup(dst);assert dst.execute('pragma quick_check').fetchone()[0]=='ok'
PY
fi
# If this stage fails, its own rollback owns the service and preserves all databases.
bash scripts/deploy/deepreader-reader-release.sh "$new" "$old" | tee "$audit/web.log"
backup=$(sed -n 's/^BACKUP=//p' "$audit/web.log" | tail -1)
[[ "$backup" == "$backups/"* && -s "$backup/next/BUILD_ID" && $(cat "$backup/old-commit") == "$old" ]]
rollback(){
 trap - ERR; set +e; echo NOTES_VERIFICATION_FAILED
 systemctl stop "$worker" && systemctl stop "$web" &&
 [[ $(git rev-parse HEAD) == "$new" && -z $(git status --porcelain) ]] &&
 git reset --keep "$old" && mv .next "$audit/failed-next" && cp -a "$backup/next" .next &&
 [[ $(git rev-parse HEAD) == "$old" ]] && cmp .next/BUILD_ID "$backup/next/BUILD_ID" &&
 systemctl start "$web" "$worker" && echo NOTES_CODE_ROLLBACK_OK
 # Never restore a SQLite snapshot over newly written data.
 exit 1
}
trap rollback ERR
systemctl restart "$worker"
for n in $(seq 1 30); do [[ -s "$notes" ]] && break; sleep 1; done
test -s "$notes"
python3 - "$notes" <<'PY'
import sqlite3,sys
with sqlite3.connect('file:'+sys.argv[1]+'?mode=ro',uri=True) as db:
 assert db.execute('pragma quick_check').fetchone()[0]=='ok'
 cols={r[1] for r in db.execute('pragma table_info(personal_notes)')}
 assert {'id','userId','workspaceId','status','revision','context'} <= cols and not ({'documentId','bookId','title'} & cols)
print('PERSONAL_NOTES_DB=ok')
PY
pid=$(systemctl show "$worker" -p MainPID --value); sleep 5
systemctl is-active --quiet "$worker"; systemctl is-active --quiet "$web"
[[ "$pid" != 0 && "$pid" == "$(systemctl show "$worker" -p MainPID --value)" ]]
for path in /api/notes /api/notes/export-markdown /api/notes/export; do
 code=$(curl --max-time 12 -sS -o /dev/null -w '%{http_code}' "https://app.coacheverything.tech$path")
 [[ "$code" == 401 ]]; printf '%s %s\n' "$path" "$code"
done
status=$(curl -sSL --max-time 15 -o /dev/null -w '%{http_code} %{url_effective}' https://app.coacheverything.tech/notes)
[[ "$status" == '200 https://app.coacheverything.tech/login'* ]]
echo "NOTES_PAGE=$status"
[[ $(git rev-parse HEAD) == "$new" && -z $(git status --porcelain) ]]
sha256sum -c "$backup/config.sha256"
trap - ERR
printf '__PERSONAL_NOTES_RELEASE_OK__\nSHA=%s\nBACKUP=%s\n' "$new" "$backup"
