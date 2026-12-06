import { beforeEach, expect, it, vi } from 'vitest';
import type { AICompletionRequest } from '@/types/ai';
import { acquireReadingAIQuota } from '@/server/reading-assistant/reading-ai-budget';

const { auth, find, resolve, stream } = vi.hoisted(() => ({
  auth: vi.fn(), find: vi.fn(), resolve: vi.fn(), stream: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ requireAuth: auth }));
vi.mock('@/lib/prisma', () => ({ prisma: { document: { findFirst: find } } }));
vi.mock('@/server/ai/config-resolver', () => ({ aiConfigResolver: { resolve } }));

const payload = { documentId: 'my-book', sourceLanguage: 'es', items: [
  { id: 'epub-chapter:1', text: 'Llegó la noche.' }, { id: 'epub-chapter:2', text: 'Silencio.' },
] };
const post = async (body: unknown = payload, init: RequestInit = {}) => {
  const { POST } = await import('@/app/api/bilingual/route');
  return POST(new Request('http://reader.test/api/bilingual', { method: 'POST',
    body: typeof body === 'string' ? body : JSON.stringify(body), ...init }));
};
let account = 0;
const user = () => ({ id: 'user-' + account, email: 'reader@example.test', workspaceId: 'w' });
function answer(raw: string) {
  stream.mockImplementation(async function* () { yield { content: raw.slice(0, 16) }; yield { content: raw.slice(16) }; });
}
beforeEach(() => {
  ++account;
  vi.resetAllMocks();
  auth.mockResolvedValue(user());
  find.mockImplementation(async ({ where }) => where.id === 'my-book' && where.workspaceId === 'w' &&
    where.userId === user().id && ['DELETED', 'DELETING'].every(s => where.status.notIn.includes(s)) ? { id: 'my-book' } : null);
  resolve.mockImplementation(async (ws, email, scope) => {
    if (ws !== 'w' || email !== user().email || scope?.privateNoteAuthor !== user().id) throw Error('wrong account');
    return { provider: { stream }, maxTokens: 8192 };
  });
  answer('{"items":[{"id":"1","translation":"寂静。"},{"id":"0","translation":"夜幕降临。"}]}');
});

it.each(['es', 'en'])('returns paired translations in source order for %s, without sending routing or account metadata', async language => {
  const response = await post({ ...payload, sourceLanguage: language });
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(await response.json()).toEqual({ items: [
    { id: 'epub-chapter:1', translation: '夜幕降临。' }, { id: 'epub-chapter:2', translation: '寂静。' },
  ] });
  const { userPrompt, signal } = stream.mock.calls[0][0] as AICompletionRequest;
  expect(JSON.parse(userPrompt)).toEqual({ sourceLanguage: language, items: [
    { id: '0', text: 'Llegó la noche.' }, { id: '1', text: 'Silencio.' },
  ] });
  expect(signal).toBeDefined();
});

it.each([
  ['invalid JSON', 'n/a'], ['outside supported languages', { ...payload, sourceLanguage: 'fr' }],
  ['extra acting user', { ...payload, userId: 'other' }],
  ['no items', { ...payload, items: [] }],
  ['blank text', { ...payload, items: [{ id: 'x', text: '  ' }] }],
  ['duplicate IDs', { ...payload, items: [...payload.items, payload.items[0]] }],
  ['nine items', { ...payload, items: Array.from({ length: 9 }, (_, i) => ({ id: String(i), text: 'x' })) }],
  ['2201+ UTF-16 units', { ...payload, items: [{ id: 'x', text: '🌙'.repeat(1101) }] }],
  ['8001 total', { ...payload, items: [2200,2200,2200,1401].map((n,i) => ({ id: String(i), text:'x'.repeat(n) })) }],
])('rejects %s before calling AI', async (_, body) => {
  expect((await post(body)).status).toBe(400);
  expect(resolve).not.toHaveBeenCalled();
});
it('accepts all three inclusive logical limits together', async () => {
  const items = [2200, 2200, 2200, 1396, 1, 1, 1, 1].map((n,i) => ({ id: String(i), text: 'x'.repeat(n) }));
  answer(JSON.stringify({items:items.map(({id})=>({id,translation:'字'}))}));
  expect((await post({...payload,items})).status).toBe(200);
});
it('enforces a wire-byte limit even without a trustworthy Content-Length', async () => {
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({ pull(c) { c.enqueue(new Uint8Array(32768)); }, cancel });
  expect((await post('', { body, duplex: 'half', headers: { 'Content-Length': '1' } } as RequestInit)).status).toBe(413);
  expect(cancel).toHaveBeenCalled();
  expect(find).not.toHaveBeenCalled();
});
it.each([401, 403, 404, 503])('stops before any provider call on %i', async status => {
  if (status === 401) auth.mockRejectedValue(new Error('Authentication required'));
  if (status === 403) auth.mockResolvedValue({ ...user(), workspaceId: null });
  if (status === 404) find.mockResolvedValue(null);
  if (status === 503) resolve.mockRejectedValue(new Error('secret credential'));
  const response = await post();
  expect(response.status).toBe(status);
  expect(await response.text()).not.toContain('secret credential');
  expect(stream).not.toHaveBeenCalled();
});
it('rejects cross-origin writes without sending user text upstream', async () => {
  expect((await post(payload, {headers:{origin:'https://unrelated.example',host:'reader.test'}})).status).toBe(403);
  expect(stream).not.toHaveBeenCalled();
});
it.each([
  'not JSON', '{"items":[]}',
  '{"items":[{"id":"0","translation":"甲"},{"id":"0","translation":"乙"}]}',
  '{"items":[{"id":"0","translation":"甲"},{"id":"other","translation":"乙"}]}',
  '{"items":[{"id":"0","translation":"甲"},{"id":"1","translation":"  "}]}',
  'a'.repeat(40000),
])('does not publish partial, mismatched, blank or oversized provider output', async raw => {
  answer(raw);
  const res = await post();
  expect(res.status).toBe(502);
  expect(await res.json()).not.toHaveProperty('items');
});
it('hides upstream diagnostics containing the source or credentials', async () => {
  stream.mockImplementation(async function* () { throw new Error('SECRET/Llegó la noche.'); });
  const res = await post(); expect(res.status).toBe(502); expect(await res.text()).not.toMatch(/SECRET|Llegó/);
});
it('honors the same per-reader concurrency budget and supplies a retry delay', async () => {
  const scope = {workspaceId:'w', userId:user().id};
  const releases = [acquireReadingAIQuota(scope), acquireReadingAIQuota(scope)];
  try {
    const res = await post(); expect(res.status).toBe(429); expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(stream).not.toHaveBeenCalled();
  } finally { releases.forEach(release=>release()); }
});
it('cancels an in-flight generation when the reader navigates away', async () => {
  const entered = Promise.withResolvers<void>();
  stream.mockImplementation(async function* ({ signal }: AICompletionRequest) {
    entered.resolve();
    await new Promise((_ok, reject) => signal!.addEventListener('abort', () => reject(signal!.reason), {once:true}));
    yield {content:''};
  });
  const controller = new AbortController();
  const pending = post(payload, { signal:controller.signal });
  await entered.promise; controller.abort();
  expect((await pending).status).toBe(499);
});

it('accepts a single JSON code fence around the entire model answer', async () => {
  answer('  ```json\r\n{"items":[{"id":"0","translation":"夜幕降临。"},{"id":"1","translation":"寂静。"}]}\r\n```\n');
  const res = await post();
  expect(res.status).toBe(200);
  expect((await res.json()).items[1]).toEqual({id:'epub-chapter:2',translation:'寂静。'});
});
it.each(['prefix', 'suffix', 'second block'])('rejects a JSON fence with %s rather than extracting JSON from prose', async extra => {
  const block = '```json\n{"items":[{"id":"0","translation":"甲"},{"id":"1","translation":"乙"}]}\n```';
  answer(extra === 'prefix' ? 'here is your result\n' + block : extra === 'suffix' ? block + '\nend.' : block + '\n' + block);
  expect((await post()).status).toBe(502);
});
it('does not grant a legacy non-admin account operator credentials based on its email', async () => {
  auth.mockResolvedValue({...user(), email: process.env.ADMIN_EMAIL?.trim() || 'admin@qq.com', role:'USER'});
  expect((await post()).status).toBe(403);
  expect(resolve).not.toHaveBeenCalled();
});
