import {afterAll, beforeAll, expect, it, vi} from 'vitest';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {execFileSync} from 'node:child_process';

const {session} = vi.hoisted(() => ({session: {id: 'alice', workspaceId: 'shared'}}));
vi.mock('@/lib/auth', () => ({requireAuth: async () => {
  if (!session.id) throw new Error('Authentication required');
  return session;
}}));
vi.mock('@/lib/prisma', async () => {
  const {PrismaClient} = await import('@prisma/client');
  const dir = mkdtempSync(join(tmpdir(), 'deepreader-bookmark-delete-'));
  return {dir, prisma: new PrismaClient({datasourceUrl: 'file:' + join(dir, 'test.db')})};
});

import {prisma} from '@/lib/prisma';
import {GET, POST, PATCH, DELETE} from '@/app/api/documents/[id]/reading/route';
const ctx = (id: string) => ({params: Promise.resolve({id})});
const url = (id: string) => 'http://fixture/api/documents/' + id + '/reading';
const read = async (id: string) => (await GET(new Request(url(id)), ctx(id))).json();
const remove = (doc: string, id: string) => DELETE(new Request(url(doc) + '?entryId=' + encodeURIComponent(id), {method: 'DELETE'}), ctx(doc));
async function save(doc: string, kind: 'bookmark' | 'note', location: string) {
  const req = new Request(url(doc), {method: 'POST', body: JSON.stringify({kind, text: 'Same label', location})});
  const res = await POST(req, ctx(doc));
  expect(res.status).toBe(201);
  return (await res.json()).item.id as string;
}
let dir: string;
beforeAll(async () => {
  ({dir} = await import('@/lib/prisma') as unknown as {dir: string});
  const db = join(dir, 'test.db'), schema = join(dir, 'schema.prisma');
  writeFileSync(db, '');
  writeFileSync(schema, readFileSync('prisma/schema.prisma', 'utf8').replace('env("DATABASE_URL")', JSON.stringify('file:' + db)));
  execFileSync(process.execPath, [resolve('node_modules/prisma/build/index.js'), 'db', 'push', '--schema', schema, '--skip-generate'], {stdio: 'pipe'});
  for (const id of ['alice','bob']) await prisma.user.create({data: {id, email: id+'@example.test', passwordHash: 'unused'}});
  for (const id of ['shared','elsewhere']) await prisma.workspace.create({data: {id, name: id}});
  for (const id of ['a','b']) await prisma.document.create({data: {id, title: id, userId: 'alice', workspaceId: 'shared', fileType: 'EPUB', storageKey: id, fileSize: 1}});
}, 30_000);
afterAll(async () => { await prisma.$disconnect(); if (dir) rmSync(dir, {recursive: true, force: true}); });

it('deletes exactly the selected personal bookmark on reload, without changing reading position or other records', async () => {
  const target = await save('a','bookmark','first');
  const keep = await save('a','bookmark','second');
  const note = await save('a','note','first');
  const otherDoc = await save('b','bookmark','first');
  const progress = {location:'current-page',percentage:27};
  expect((await PATCH(new Request(url('a'), {method:'PATCH',body:JSON.stringify(progress)}), ctx('a'))).status).toBe(200);

  session.id = 'bob';
  const bob = await save('a','bookmark','first');
  expect((await remove('a',target)).status).toBe(404);
  session.id = ''; expect((await remove('a',target)).status).toBe(401);
  session.id = 'alice'; session.workspaceId = 'elsewhere';
  expect((await remove('a',target)).status).toBe(404);
  session.workspaceId = 'shared';
  expect((await remove('b',target)).status).toBe(404);

  const removed = await remove('a',target);
  expect(removed.status).toBe(200);
  expect(await removed.json()).toEqual({success:true});
  const reloaded = await read('a');
  expect(reloaded.items.map((i:{id:string}) => i.id).sort()).toEqual([keep,note].sort());
  expect(reloaded.progress).toMatchObject(progress);
  expect((await read('b')).items.map((i:{id:string}) => i.id)).toEqual([otherDoc]);
  expect((await remove('a',target)).status).toBe(404);
  session.id = 'bob';
  expect((await read('a')).items.map((i:{id:string}) => i.id)).toEqual([bob]);
});
