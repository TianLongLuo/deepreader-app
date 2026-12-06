import { beforeEach, expect, it, vi } from 'vitest';
const { auth, synth } = vi.hoisted(() => ({ auth: vi.fn(), synth: vi.fn() }));
vi.mock('@/lib/auth', () => ({ requireAuth: auth }));
vi.mock('@/server/audio/word-pronunciation', async importOriginal => ({
  ...await importOriginal<typeof import('@/server/audio/word-pronunciation')>(), pronounceWord: synth,
}));

import { POST } from '@/app/api/pronunciation/route';
const headers = { 'content-type': 'application/json', host: 'reader.example', origin: 'https://reader.example', 'x-forwarded-proto':'https' };
const input = { word: 'Petunia', sourceLanguage: 'en' };
const post = (body: unknown = input, extra: Record<string, string> = {}) => POST(new Request('http://localhost/api/pronunciation', { method:'POST', headers:{...headers, ...extra}, body:JSON.stringify(body) }));
beforeEach(() => { vi.resetAllMocks(); auth.mockResolvedValue({ id: 'user' }); synth.mockResolvedValue(Buffer.from('test-audio')); });
it('allows private same-origin JSON POST returning the audio bytes as a playable blob',async()=>{
  const response = await post();
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(response.headers.get('content-type')).toBe('audio/wav');
  expect(await (await response.blob()).text()).toBe('test-audio');
  expect(synth).toHaveBeenCalledWith(input,expect.any(AbortSignal));
});
it('normalizes decomposed accented words before synthesis',async()=>{
  expect((await post({word:'nin\u0303o',sourceLanguage:'es'})).status).toBe(200);
  expect(synth).toHaveBeenCalledWith({word:'niño',sourceLanguage:'es'},expect.any(AbortSignal));
});
it('requires a signed-in reader',async()=>{
  auth.mockRejectedValue(new Error('Authentication required'));
  expect((await post()).status).toBe(401);
  expect(synth).not.toHaveBeenCalled();
});
it.each([['origin','https://elsewhere.example'], ['origin',''], ['sec-fetch-site','cross-site']])(
  'rejects requests without affirmative same-origin evidence %s=%s',async (name,value)=>{
    expect((await post(input, { [name]: value })).status).toBe(403);
    expect(synth).not.toHaveBeenCalled();
  }
);
it.each([{word:'Petunia',sourceLanguage:'fr'}, {word:'many words',sourceLanguage:'en'},
  {word:'[[test]]',sourceLanguage:'en'},{word:'a'.repeat(81),sourceLanguage:'en'}, {word:'--version',sourceLanguage:'en'}])(
  'rejects unsupported languages, multiple words, engine markup and unbounded input',async body=>{
    expect((await post(body)).status).toBe(400);
    expect(synth).not.toHaveBeenCalled();
  }
);
it('bounds wire bytes regardless of Content-Length', async () => {
  const cancel=vi.fn();
  const body=new ReadableStream<Uint8Array>({pull(c){c.enqueue(new Uint8Array(2048));},cancel});
  const req=new Request('http://localhost/api/pronunciation',{method:'POST',headers:{...headers,'content-length':'1'},body,duplex:'half'} as RequestInit);
  expect((await POST(req)).status).toBe(413);
  expect(cancel).toHaveBeenCalled();
  expect(synth).not.toHaveBeenCalled();
});
it('only accepts JSON',async()=>{
  expect((await post(input,{'content-type':'text/plain'})).status).toBe(415);
  expect(synth).not.toHaveBeenCalled();
});
it('keeps internal diagnostics out of failures',async()=>{
  synth.mockRejectedValue(new Error('secret-word diagnostic'));
  const res=await post();
  expect(res.status).toBe(503);
  expect(await res.text()).not.toContain('secret-word');
});
