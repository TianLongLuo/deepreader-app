import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { epubFixture } from './fixtures/epub';

const mocks = vi.hoisted(() => ({ auth: vi.fn(), create: vi.fn(), findFirst: vi.fn() }));
vi.mock('@/lib/auth', () => ({ requireAuth: mocks.auth }));
vi.mock('@/lib/prisma', () => ({ prisma: { document: { create: mocks.create, findFirst: mocks.findFirst } } }));

import { POST } from '@/app/api/documents/upload/route';
import { GET as getRaw } from '@/app/api/documents/[id]/raw/route';
import { GET as search } from '@/app/api/documents/[id]/search/route';

// Keep validation, document service, disk storage, route responses, and search real.
// Only the identity and database boundary are fixtures.
let storageRoot: string;
type StoredBook = { id: string; workspaceId: string; updatedAt: Date };
const books = new Map<string, StoredBook>();

beforeAll(async () => {
  storageRoot = await mkdtemp(join(tmpdir(), 'deepreader-upload-read-'));
  vi.stubEnv('STORAGE_PROVIDER', 'local');
  vi.stubEnv('STORAGE_LOCAL_ROOT', storageRoot);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  if (storageRoot) await rm(storageRoot, { recursive: true, force: true });
});
beforeEach(() => {
  books.clear();
  mocks.auth.mockResolvedValue({ id: 'fixture-reader', workspaceId: 'fixture-workspace' });
  mocks.create.mockImplementation(async ({ data }: { data: Omit<StoredBook, 'updatedAt'> }) => {
    const row = { ...data, updatedAt: new Date() };
    books.set(row.id, row);
    return row;
  });
  mocks.findFirst.mockImplementation(async ({ where }: { where: { id: string; workspaceId: string } }) => {
    const row = books.get(where.id);
    return row?.workspaceId === where.workspaceId ? row : null;
  });
});

async function upload(bytes: Buffer) {
  const form = new FormData();
  form.set('file', new File([new Uint8Array(bytes)], 'Fixture.epub', { type: 'application/epub+zip' }));
  const response = await POST(new Request('http://localhost/api/documents/upload', { method: 'POST', body: form }));
  const body = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  expect(body.success).toBe(true);
  return body.document.id as string;
}

async function withChapterPath(manifestHref: string, archivePath: string) {
  const zip = await JSZip.loadAsync(await epubFixture());
  const opf = await zip.file('OEBPS/content.opf')!.async('string');
  const chapter = await zip.file('OEBPS/chapter.xhtml')!.async('string');
  zip.file('OEBPS/content.opf', opf.replace('href="chapter.xhtml"', `href="${manifestHref}"`));
  zip.remove('OEBPS/chapter.xhtml');
  zip.file(archivePath, chapter);
  return zip.generateAsync({ type: 'nodebuffer' });
}

it('imports and serves the original bytes when a chapter filename starts with the OPF directory name', async () => {
  const bytes = await withChapterPath('OEBPS-Part%201.xhtml', 'OEBPS/OEBPS-Part 1.xhtml');
  const id = await upload(bytes);
  const response = await getRaw(new Request(`http://localhost/api/documents/${id}/raw`), { params: Promise.resolve({ id }) });
  expect(response.status).toBe(200);
  expect(response.headers.get('Content-Type')).toBe('application/epub+zip');
  expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes);
});

it('finds text in the reader after a single-manifest-item EPUB is uploaded', async () => {
  const id = await upload(await epubFixture(true));
  const response = await search(new Request(`http://localhost/api/documents/${id}/search?q=synthetic`), { params: Promise.resolve({ id }) });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ results: [{ text: 'A synthetic book.', location: 'OEBPS/chapter.xhtml' }], truncated: false });
});

it('continues to import older EPUBs with already-prefixed archive paths', async () => {
  await upload(await withChapterPath('OEBPS/chapter.xhtml', 'OEBPS/chapter.xhtml'));
});
