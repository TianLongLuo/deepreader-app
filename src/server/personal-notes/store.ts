import { randomUUID } from 'node:crypto';
import { mkdir, open, stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { Prisma, PrismaClient } from '@prisma/client';

export type NotesScope = { id: string; workspaceId: string };
export type NoteStatus = 'pending' | 'classified' | 'failed';
export type Note = {
  id: string; body: string; category: string; status: NoteStatus;
  revision: number; createdAt: string; updatedAt: string;
};
export type NotesJob = {
  id: string; userId: string; workspaceId: string; body: string; context: string;
  revision: number; lease: string; attempts: number;
};
export type NotesFilters = { q?: string; category?: string; status?: string };
type NotePage = NotesFilters & { offset?: number; limit?: number };
type SaveInput = { id: string; body: string; context?: string; revision: number };

export class NotesError extends Error {
  constructor(message: string, public readonly status: number) { super(message); }
}

const UNCATEGORIZED = '未分类';
const MAX_ATTEMPTS = 3;
const LEASE_MS = 120_000;
const LOCAL_QUEUE_LIMIT = 100;
const GLOBAL_QUEUE_LIMIT = 2_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const publicColumns = Prisma.sql`id, body, category, status, revision, createdAt, updatedAt`;
type Row = Omit<Note, 'revision'> & { revision: bigint };
type JobRow = Omit<NotesJob, 'revision'|'attempts'> & { revision: bigint; attempts: bigint };
type Tx = Prisma.TransactionClient;
const toNote = (row: Row): Note => ({ ...row, revision: Number(row.revision) });

const noteGlobals = globalThis as typeof globalThis & { personalNotesClients?: Map<string, Promise<PrismaClient>> };
const clients = noteGlobals.personalNotesClients ??= new Map<string, Promise<PrismaClient>>();

function notesPath() {
  return resolve(/* turbopackIgnore: true */ process.cwd(), process.env.PERSONAL_NOTES_DB_PATH || 'storage/personal-notes.sqlite');
}

async function sameFile(a: string, b: string) {
  if (a === b) return true;
  const [left, right] = await Promise.all([a, b].map(path =>
    stat(path).catch((err: NodeJS.ErrnoException) => { if (err.code === 'ENOENT') return null; throw err; })));
  return left !== null && right !== null && left.dev === right.dev && left.ino === right.ino;
}

async function connect(path: string) {
  // Prisma treats '?' as the start of connector options, even in an unescaped filesystem path.
  if (path.includes('?')) throw new Error('Unsupported notes database path');
  const mainUrl = process.env.DATABASE_URL;
  if (mainUrl?.startsWith('file:')) {
    const mainPath = resolve(/* turbopackIgnore: true */ process.cwd(), 'prisma', mainUrl.slice(5).split('?')[0]);
    if (await sameFile(path, mainPath)) throw new Error('Personal notes require a separate database');
  }
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  // Restrict a newly created file without changing permissions on an existing file.
  try { await (await open(path, 'wx', 0o600)).close(); }
  catch (err) { if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err; }

  const db = new PrismaClient({ datasourceUrl: 'file:' + path + '?connection_limit=1' });
  try {
    // One connection per process: secure_delete also wipes retired excerpt bytes in SQLite cells.
    await db.$queryRaw`PRAGMA secure_delete = ON`;
    await db.$transaction(async tx => {
      const foreign = await tx.$queryRaw<{ name: string }[]>`
        SELECT name FROM sqlite_master WHERE type='table'
        AND name NOT GLOB 'sqlite_*' AND name != 'personal_notes' LIMIT 1`;
      if (foreign.length) throw new Error('Refusing to initialize personal notes in another database');
      // The job is the nullable, transient portion of the very same row. A crash cannot
      // commit an edited note with an old excerpt, nor commit a note without its queue state.
      await tx.$executeRaw`
        CREATE TABLE IF NOT EXISTS personal_notes (
          userId TEXT NOT NULL, workspaceId TEXT NOT NULL, id TEXT NOT NULL,
          body TEXT NOT NULL, category TEXT NOT NULL, status TEXT NOT NULL
            CHECK(status IN ('pending','classified','failed')),
          revision INTEGER NOT NULL, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL,
          context TEXT, attempts INTEGER NOT NULL DEFAULT 0, availableAt INTEGER, lease TEXT,
          PRIMARY KEY (userId, workspaceId, id)
        )`;
      await tx.$executeRaw`CREATE INDEX IF NOT EXISTS notes_ready ON personal_notes(status, availableAt)`;
      await tx.$executeRaw`CREATE INDEX IF NOT EXISTS notes_scoped_status ON personal_notes(userId, workspaceId, status)`;
      await tx.$executeRaw`CREATE INDEX IF NOT EXISTS notes_recent ON personal_notes(userId, workspaceId, updatedAt DESC, id)`;
    });
    return db;
  } catch (err) { await db.$disconnect(); throw err; }
}

function database(): Promise<PrismaClient> {
  const path = notesPath();
  const existing = clients.get(path);
  if (existing) return existing;
  const pending = connect(path).catch(err => { clients.delete(path); throw err; });
  clients.set(path, pending);
  return pending;
}

// Release the selected independent connection (e.g. before rotating a local fixture).
export async function closeNotesStore() {
  const path = notesPath();
  const pending = clients.get(path);
  if (pending) { clients.delete(path); await (await pending).$disconnect(); }
}

function owner(scope: NotesScope) {
  if (!scope || typeof scope.id !== 'string' || !scope.id.trim() ||
      typeof scope.workspaceId !== 'string' || !scope.workspaceId.trim())
    throw new NotesError('缺少笔记所有者。', 400);
  return Prisma.sql`userId=${scope.id} AND workspaceId=${scope.workspaceId}`;
}
function validId(id: string) {
  if (typeof id !== 'string' || !UUID.test(id)) throw new NotesError('笔记编号无效。',400);
  return id.toLowerCase();
}
function within(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length <= max * 2 && [...value].length <= max;
}
function byId(scope: NotesScope, id: string) {
  return Prisma.sql`${owner(scope)} AND id=${validId(id)}`;
}
async function read(tx: Tx, where: Prisma.Sql) {
  const [row] = await tx.$queryRaw<Row[]>`SELECT ${publicColumns} FROM personal_notes WHERE ${where} LIMIT 1`;
  return row ? toNote(row) : null;
}
export async function getNote(scope: NotesScope, id: string): Promise<Note | null> {
  const where = byId(scope, id);
  return read(await database(), where);
}

async function hasQueueCapacity(tx: Tx, scope: NotesScope) {
  const [counts] = await tx.$queryRaw<{ localCount: bigint; globalCount: bigint }[]>`
    SELECT (SELECT COUNT(*) FROM personal_notes WHERE status='pending' AND ${owner(scope)}) AS localCount,
           (SELECT COUNT(*) FROM personal_notes WHERE status='pending') AS globalCount`;
  return Number(counts.localCount) < LOCAL_QUEUE_LIMIT && Number(counts.globalCount) < GLOBAL_QUEUE_LIMIT;
}

export async function saveNote(scope: NotesScope, input: SaveInput): Promise<Note> {
  const id = validId(input?.id);
  const where = byId(scope, id);
  const { body, revision } = input;
  const context = input.context === undefined ? '' : input.context;
  if (!within(body, 20_000) || !body.trim() || !within(context, 2_000) ||
      !Number.isSafeInteger(revision) || revision < 0)
    throw new NotesError('笔记正文须为 1–20000 字，上下文最多 2000 字，版本须为非负整数。',400);

  const db = await database();
  return db.$transaction(async tx => {
    const previous = await read(tx, where);
    // Same written body, same revision (or acknowledgement of the previous POST) is
    // a replay, including after classification. Never enqueue its excerpt again.
    if (previous?.body === body && (previous.revision === revision || previous.revision === revision + 1))
      return previous;
    if ((previous?.revision ?? 0) !== revision)
      throw new NotesError('笔记版本不一致，请重新载入后再保存。',409);
    const queued = previous?.status === 'pending' || await hasQueueCapacity(tx, scope);
    const status = queued ? 'pending' : 'failed';
    const now = Date.now(), iso = new Date(now).toISOString();
    const row = {
      id, body, status, category: UNCATEGORIZED, revision: revision + 1,
      createdAt: previous?.createdAt ?? iso, updatedAt: iso,
    } satisfies Note;
    if (previous) {
      const n = await tx.$executeRaw`
        UPDATE personal_notes SET body=${body}, revision=${row.revision}, category=${UNCATEGORIZED},
          status=${status}, updatedAt=${iso}, context=${queued ? context : null}, attempts=0,
          availableAt=${queued ? now : null}, lease=NULL WHERE ${where} AND revision=${revision}`;
      if (n !== 1) throw new NotesError('笔记版本不一致，请重新载入后再保存。',409);
    } else {
      await tx.$executeRaw`
        INSERT INTO personal_notes(userId,workspaceId,id,body,category,status,revision,createdAt,updatedAt,context,availableAt)
        VALUES(${scope.id},${scope.workspaceId},${id},${body},${UNCATEGORIZED},${status},1,${iso},${iso},
               ${queued ? context : null},${queued ? now : null})`;
    }
    return row;
  });
}

function filters(scope: NotesScope, options: NotesFilters) {
  const parts = [owner(scope)];
  const q = options.q?.trim();
  if (q) parts.push(Prisma.sql`(instr(lower(body),lower(${q})) > 0 OR instr(lower(category),lower(${q})) > 0)`);
  if (options.category) parts.push(Prisma.sql`category=${options.category}`);
  if (options.status) {
    if (!['pending','failed','classified'].includes(options.status)) throw new NotesError('未知的分类状态。',400);
    parts.push(Prisma.sql`status=${options.status}`);
  }
  return Prisma.join(parts, ' AND ');
}
export async function listNotes(scope: NotesScope, options: NotePage = {}) {
  const where = filters(scope, options);
  const { offset = 0, limit = 50 } = options;
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit <= 0 || limit > 200)
    throw new NotesError('分页参数无效，每页最多 200 条。',400);
  const db = await database();
  const [rows, counts, categories] = await db.$transaction([
    db.$queryRaw<Row[]>`SELECT ${publicColumns} FROM personal_notes WHERE ${where} ORDER BY updatedAt DESC,id LIMIT ${limit} OFFSET ${offset}`,
    db.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM personal_notes WHERE ${where}`,
    db.$queryRaw<{ category: string }[]>`SELECT DISTINCT category FROM personal_notes WHERE ${owner(scope)} ORDER BY category`,
  ]);
  return { notes: rows.map(toNote), total: Number(counts[0].n), categories: categories.map(c => c.category) };
}

export async function exportNotes(scope: NotesScope, options: NotesFilters = {}): Promise<Note[]> {
  const where = filters(scope, options);
  const db = await database();
  return db.$transaction(async tx => {
    const [size] = await tx.$queryRaw<{ n: bigint; bytes: bigint }[]>`
      SELECT count(*) AS n, coalesce(sum(length(CAST(body AS BLOB)) + length(CAST(category AS BLOB)) + 160),0) AS bytes
      FROM personal_notes WHERE ${where}`;
    if (Number(size.n) > 10_000 || Number(size.bytes) > 32 * 1024 * 1024)
      throw new NotesError('导出的笔记过多，请缩小筛选范围后重试。',413);
    const rows = await tx.$queryRaw<Row[]>`SELECT ${publicColumns} FROM personal_notes WHERE ${where} ORDER BY updatedAt DESC,id`;
    return rows.map(toNote);
  }, { timeout:30_000 });
}

export async function claimJob(): Promise<NotesJob | null> {
  const db = await database();
  return db.$transaction(async tx => {
    const now = Date.now(), lease = randomUUID();
    // A worker lost on its final attempt will never call failJob. Reap such rows
    // rather than retaining an inaccessible job and excerpt forever.
    await tx.$executeRaw`UPDATE personal_notes SET status='failed', context=NULL, availableAt=NULL, lease=NULL
      WHERE status='pending' AND attempts >= ${MAX_ATTEMPTS} AND availableAt <= ${now}`;
    const [job] = await tx.$queryRaw<JobRow[]>`
      UPDATE personal_notes SET lease=${lease}, availableAt=${now + LEASE_MS}, attempts=attempts+1
      WHERE rowid=(SELECT rowid FROM personal_notes
        WHERE status='pending' AND attempts < ${MAX_ATTEMPTS} AND availableAt <= ${now}
        ORDER BY availableAt, rowid LIMIT 1)
      RETURNING id, userId, workspaceId, body, context, revision, lease, attempts`;
    return job ? { ...job, revision: Number(job.revision), attempts: Number(job.attempts) } : null;
  });
}
function leased(job: NotesJob, now: number) {
  return Prisma.sql`userId=${job.userId} AND workspaceId=${job.workspaceId} AND id=${job.id}
    AND revision=${job.revision} AND status='pending' AND lease=${job.lease} AND availableAt > ${now}`;
}
export async function finishJob(job: NotesJob, category: string): Promise<boolean> {
  if (!within(category,64) || !category.trim()) throw new NotesError('分类名称无效。',400);
  const db = await database();
  return (await db.$executeRaw`UPDATE personal_notes SET status='classified', category=${category.trim()},
    context=NULL, availableAt=NULL, lease=NULL WHERE ${leased(job, Date.now())}`) === 1;
}
export async function failJob(job: NotesJob): Promise<boolean> {
  const db = await database();
  const now = Date.now();
  return (await db.$executeRaw`UPDATE personal_notes SET
    status=CASE WHEN attempts >= ${MAX_ATTEMPTS} THEN 'failed' ELSE 'pending' END,
    context=CASE WHEN attempts >= ${MAX_ATTEMPTS} THEN NULL ELSE context END,
    availableAt=CASE WHEN attempts >= ${MAX_ATTEMPTS} THEN NULL ELSE ${now} + 30000 * attempts END,
    lease=NULL WHERE ${leased(job, now)}`) === 1;
}

// A graceful worker shutdown is not a provider failure. Only its current, unexpired
// token may put the job back; a replacement worker's claim remains intact.
export async function releaseJob(job: NotesJob): Promise<boolean> {
  const db = await database();
  const now = Date.now();
  return (await db.$executeRaw`UPDATE personal_notes SET availableAt=${now}, lease=NULL, attempts=attempts-1
    WHERE ${leased(job, now)}`) === 1;
}
