import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as store from '@/server/personal-notes/store';

const owner = { id: 'user-a', workspaceId: 'space-a' };
const otherUser = { id: 'user-b', workspaceId: 'space-a' };
const otherWorkspace = { id: 'user-a', workspaceId: 'space-b' };
let dir: string;
let path: string;
let mainPath: string;
const create = (body: string, context = '') => ({ id: randomUUID(), revision: 0, body, context });

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'notes-store-'));
  path = join(dir, 'separate storage', 'personal-notes.sqlite');
  mainPath = join(dir, 'main.sqlite');
  vi.stubEnv('DATABASE_URL', 'file:' + mainPath);
  vi.stubEnv('PERSONAL_NOTES_DB_PATH', path);
});
afterEach(async () => {
  vi.restoreAllMocks();
  if (store.closeNotesStore) await store.closeNotesStore();
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

it('stores the exact author text in a private separate file; public results contain no context or book link', async () => {
  const input = create('  A reflection\n\n读书。  ', 'secret excerpt');
  const note = await store.saveNote(owner, input);
  expect(note).toEqual({ id: input.id, body: input.body, category: '未分类', status: 'pending', revision: 1,
    createdAt: expect.any(String), updatedAt: expect.any(String) });
  expect(new Date(note.createdAt).toISOString()).toBe(note.createdAt);
  expect(await store.getNote(owner, input.id)).toEqual(note);
  expect((await store.listNotes(owner, {})).notes).toEqual([note]);
  expect(existsSync(mainPath)).toBe(false);
  expect((await stat(path)).mode & 0o077).toBe(0);
  await store.closeNotesStore();
  expect(await store.getNote(owner, input.id)).toEqual(note);
  expect(await store.claimJob()).toMatchObject({ id: input.id, userId: owner.id, workspaceId: owner.workspaceId, body: input.body, context: input.context, revision: 1 });
});

it('never initializes its schema in an existing application database even when misconfigured', async () => {
  const app = new PrismaClient({ datasourceUrl: 'file:' + mainPath });
  await app.$executeRaw`CREATE TABLE "User"(id TEXT PRIMARY KEY)`;
  await app.$disconnect();
  const before = await readFile(mainPath);
  vi.stubEnv('PERSONAL_NOTES_DB_PATH', mainPath);
  await expect(store.saveNote(owner, create('private'))).rejects.toThrow();
  expect(await readFile(mainPath)).toEqual(before);
});

it('partitions every read and write by both owner and workspace, including reused UUIDs', async () => {
  const a = create('own');
  await store.saveNote(owner, a);
  for (const scope of [otherUser, otherWorkspace]) {
    expect(await store.getNote(scope, a.id)).toBeNull();
    expect(await store.listNotes(scope, {})).toEqual({ notes: [], total: 0, categories: [] });
    await expect(store.saveNote(scope, { ...a, body: 'attack', revision: 1 })).rejects.toMatchObject({status:409});
    await store.saveNote(scope, { ...a, body: scope.id + scope.workspaceId });
    expect((await store.getNote(scope, a.id))?.body).toBe(scope.id + scope.workspaceId);
  }
  expect((await store.getNote(owner, a.id))?.body).toBe('own');
});

it('makes duplicate POSTs idempotent, rejects stale writes, and prevents concurrent lost updates', async () => {
  const a = create('first', 'original context');
  const [x, y] = await Promise.all([store.saveNote(owner, a), store.saveNote(owner, a)]);
  expect(x).toEqual(y);
  const edits = ['left', 'right'].map(body => ({...a, revision:1, body}));
  const outcomes = await Promise.allSettled(edits.map(input => store.saveNote(owner, input)));
  expect(outcomes.filter(x => x.status === 'fulfilled')).toHaveLength(1);
  expect(outcomes.find(x => x.status === 'rejected')).toMatchObject({ reason: { status:409 } });
  const current = await store.getNote(owner, a.id);
  expect(current?.revision).toBe(2);
  expect(await store.saveNote(owner, {...a, revision:1, body:current!.body})).toEqual(current);
  await expect(store.saveNote(owner, a)).rejects.toMatchObject({status:409});
  const job = await store.claimJob();
  expect(job?.revision).toBe(2);
  expect(await store.claimJob()).toBeNull();
});

it('does not restart a finished job on a network replay; terminal rows erase raw excerpts', async () => {
  const a = create('body', 'TRANSIENT-ONLY-secret-f3e2');
  await store.saveNote(owner, a);
  const job = (await store.claimJob())!;
  expect(await store.finishJob(job, '疑问')).toBe(true);
  expect(await store.saveNote(owner, a)).toMatchObject({status:'classified', category:'疑问', revision:1});
  expect(await store.claimJob()).toBeNull();
  await store.closeNotesStore();
  expect((await readFile(path)).includes(Buffer.from(a.context))).toBe(false);
});

it('keeps only the latest revision queued and rejects stale completion and failure', async () => {
  const a = create('old', 'old excerpt');
  await store.saveNote(owner, a);
  const old = (await store.claimJob())!;
  await store.saveNote(owner, {...a, body:'new', context:'new excerpt', revision:1});
  const fresh = (await store.claimJob())!;
  expect(fresh).toMatchObject({revision:2, body:'new', context:'new excerpt', attempts:1});
  expect(await store.finishJob(old, '旧分类')).toBe(false);
  expect(await store.failJob(old)).toBe(false);
  expect(await store.finishJob(fresh, '新分类')).toBe(true);
  expect(await store.getNote(owner, a.id)).toMatchObject({body:'new', category:'新分类'});
});

it('leases a job to at most one worker; a crashed worker loses ownership and cannot overwrite a later lease', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
  await store.saveNote(owner, create('body', 'excerpt'));
  const leases = (await Promise.all([store.claimJob(), store.claimJob(), store.claimJob()])).filter(x => x !== null);
  expect(leases).toHaveLength(1);
  clock.mockReturnValue(1_800_000_120_001);
  expect(await store.finishJob(leases[0]!, 'late')).toBe(false);
  const next = (await store.claimJob())!;
  expect(next.lease).not.toBe(leases[0]!.lease);
  expect(next.attempts).toBe(2);
  expect(await store.failJob(leases[0]!)).toBe(false);
  expect(await store.finishJob(next, '观点')).toBe(true);
});

it.each(['failure', 'crash'])('caps attempts and erases temporary context after terminal %s', async variant => {
  let now = Date.now();
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  const a = create('retained independent note', 'CLEAR-ON-TERMINAL-b437');
  await store.saveNote(owner, a);
  for (let n = 1; n <= 3; n++) {
    const job = (await store.claimJob())!;
    expect(job).toMatchObject({id:a.id, context:a.context, attempts:n});
    if (variant === 'failure') expect(await store.failJob(job)).toBe(true);
    expect(await store.claimJob()).toBeNull();
    now += 121_000;
  }
  expect(await store.claimJob()).toBeNull();
  expect(await store.getNote(owner, a.id)).toMatchObject({ status:'failed', category:'未分类', body:a.body });
  await store.closeNotesStore();
  expect((await readFile(path)).includes(Buffer.from(a.context))).toBe(false);
});

it('filters literal text, state and category with stable pagination, without leaking other facets', async () => {
  for (const [body, category] of [['100%_done','想法'],['Another','引文'],['Last','']] as const) {
    await store.saveNote(owner, create(body));
    if (category) await store.finishJob((await store.claimJob())!, category);
  }
  await store.saveNote(otherUser, create('foreign'));
  const filtered = await store.listNotes(owner, {q:'%_D', category:'想法', status:'classified'});
  expect(filtered.notes.map(n => n.body)).toEqual(['100%_done']);
  expect(filtered.total).toBe(1);
  expect(filtered.categories.sort()).toEqual(['引文','想法','未分类'].sort());
  const first = await store.listNotes(owner, {limit:1, offset:0});
  const rest = await store.listNotes(owner, {limit:2, offset:1});
  expect(new Set([...first.notes, ...rest.notes].map(n => n.id)).size).toBe(3);
  expect(rest.total).toBe(3);
  expect((await store.listNotes(owner, {q:"' OR 1=1 --"})).total).toBe(0);
});

it('validates author text and context limits before persisting; supports Unicode at the boundary', async () => {
  const max = create('📚'.repeat(20_000), '阅'.repeat(2_000));
  expect((await store.saveNote(owner, max)).body).toBe(max.body);
  for (const bad of [
    {...create('a'), body:'   '}, create('a'.repeat(20_001)), create('a','b'.repeat(2_001)),
    {...create('a'), revision:-1}, {...create('a'), id:'not-a-uuid'},
  ]) await expect(store.saveNote(owner, bad)).rejects.toMatchObject({status:400});
  expect((await store.listNotes(owner, {})).total).toBe(1);
});

it('exports exactly the filtered owner-visible rows without API pagination or temporary excerpts', async () => {
  await store.saveNote(owner, create('keep', 'must not export'));
  await store.finishJob((await store.claimJob())!, '观点');
  await store.saveNote(owner, create('ignore'));
  await store.saveNote(otherWorkspace, create('keep - foreign'));
  const all = await store.exportNotes(owner, {});
  expect(all).toHaveLength(2);
  const selected = await store.exportNotes(owner, { q:'keep', status:'classified', category:'观点' });
  expect(selected.map(n => n.body)).toEqual(['keep']);
  expect(JSON.stringify(selected)).not.toContain('must not export');
});

it('keeps authored text when a workspace queue is at capacity, without retaining another excerpt', async () => {
  for (let i=0; i<100; i++) await store.saveNote(owner, create('pending ' + i));
  const extra = create('still saved', 'queue-overflow-excerpt');
  const n = await store.saveNote(owner, extra);
  expect(n).toMatchObject({ body:extra.body, status:'failed' });
  expect((await store.listNotes(owner,{status:'pending'})).total).toBe(100);
  expect((await store.saveNote(otherWorkspace, create('other owner scope'))).status).toBe('pending');
  await store.closeNotesStore();
  expect((await readFile(path)).includes(Buffer.from(extra.context))).toBe(false);
});

it('measures export limits in UTF-8 bytes and asks to narrow the filter before loading a giant result', async () => {
  const body = '📚'.repeat(20_000);
  for (let i=0; i<420; i++) await store.saveNote(owner, create(body));
  await expect(store.exportNotes(owner, {})).rejects.toMatchObject({status:413});
  await store.saveNote(owner, create('small selection'));
  expect((await store.exportNotes(owner, {q:'small selection'})).length).toBe(1);
}, 30_000);

it('returns an interrupted claim without consuming an attempt, and a superseded worker cannot return it', async () => {
  const a = create('note', 'excerpt');
  await store.saveNote(owner, a);
  const first = (await store.claimJob())!;
  expect(await store.releaseJob(first)).toBe(true);
  const fresh = (await store.claimJob())!;
  expect(fresh).toMatchObject({attempts:1, context:'excerpt'});
  expect(fresh.lease).not.toBe(first.lease);
  expect(await store.releaseJob(first)).toBe(false);
  expect(await store.claimJob()).toBeNull();
  await store.saveNote(owner, {...a, body:'edit', revision:1});
  expect(await store.releaseJob(fresh)).toBe(false);
  expect((await store.claimJob())?.revision).toBe(2);
});

it('preserves CAS across independent Node processes using separate SQLite connections', async () => {
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const exec = promisify(execFile);
  const a = create('initial');
  await store.saveNote(owner, a);
  const editScript = `
    const store = require('./src/server/personal-notes/store.ts');
    (async () => {
      try {
        const row = await store.saveNote(JSON.parse(process.argv[1]), JSON.parse(process.argv[2]));
        process.stdout.write('saved:' + row.revision);
      } catch (err) { if (err.status !== 409) throw err; process.stdout.write('conflict'); }
      finally { await store.closeNotesStore(); }
    })().catch(err => { console.error(err); process.exitCode=1; });
  `;
  const responses = await Promise.all(['left','right'].map(body => exec(process.execPath,
    ['--require','tsx/cjs','-e',editScript,JSON.stringify(owner),JSON.stringify({...a, revision:1, body})])));
  expect(responses.map(result => result.stdout).sort()).toEqual(['conflict','saved:2']);
  expect((await store.getNote(owner,a.id))?.revision).toBe(2);
}, 15_000);
