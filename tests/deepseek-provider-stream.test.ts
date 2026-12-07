import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DeepSeekProvider } from '@/server/ai/deepseek.provider';

const config = {
  baseUrl: 'https://api.deepseek.com', apiKey: 'sk-fixture-transport',
  model: 'deepseek-v4-flash', temperature: 0.3, maxTokens: 1000,
  topP: 1, timeoutMs: 3000, retryCount: 1,
};
const request = { systemPrompt: 'Explain this word', userPrompt: 'steady' };
const upstream = vi.fn<typeof fetch>();
const delta = (content: string) => 'data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\r\n\r\n';
const sse = (body: string) => new Response(body, { headers: { 'content-type': 'text/event-stream' } });

async function readAnswer() {
  let answer = '';
  for await (const chunk of new DeepSeekProvider(config).stream(request)) answer += chunk.content;
  return answer;
}

beforeEach(() => { upstream.mockReset(); vi.stubGlobal('fetch', upstream); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it('finishes at the SSE terminal event and cancels an upstream connection that is still open', async () => {
  const cancel = vi.fn();
  let source: ReadableStreamDefaultController<Uint8Array>;
  upstream.mockResolvedValue(new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      source = controller;
      controller.enqueue(new TextEncoder().encode(delta('正常解释') + 'data: [DONE]\r\n\r\n'));
    },
    cancel,
  }), { headers: { 'content-type': 'text/event-stream' } }));
  const iterator = new DeepSeekProvider(config).stream(request)[Symbol.asyncIterator]();
  expect((await iterator.next()).value).toEqual({ content: '正常解释' });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const terminal = await Promise.race([
      iterator.next(),
      new Promise(resolve => { timer = setTimeout(() => resolve('still waiting for EOF'), 100); }),
    ]);
    expect(terminal).toMatchObject({ done: true });
    expect(cancel).toHaveBeenCalledOnce();
  } finally {
    clearTimeout(timer);
    // Close the mock if a regression left its reader waiting.
    if (!cancel.mock.calls.length) source!.close();
  }
});

it('retries a transient HTTP error before any content is delivered', async () => {
  vi.useFakeTimers();
  upstream.mockResolvedValueOnce(new Response('unavailable', { status: 503 }))
    .mockResolvedValueOnce(sse(delta('已恢复') + 'data: [DONE]\n\n'));
  await Promise.all([
    expect(readAnswer()).resolves.toBe('已恢复'),
    vi.runAllTimersAsync(),
  ]);
  expect(upstream).toHaveBeenCalledTimes(2);
});

it('does not retransmit an authentication failure containing a misleading status in its body', async () => {
  upstream.mockResolvedValue(new Response('synthetic secret response 503', { status: 401 }));
  await expect(readAnswer()).rejects.toThrow(/401/);
  expect(upstream).toHaveBeenCalledTimes(1);
});

it('surfaces an SSE error without continuing an already emitted partial answer', async () => {
  upstream.mockResolvedValue(sse(delta('部分') + 'data: {"error":{"message":"synthetic upstream error"}}\n\n' + delta('不应出现')));
  const iterator = new DeepSeekProvider(config).stream(request)[Symbol.asyncIterator]();
  expect((await iterator.next()).value).toEqual({ content: '部分' });
  await expect(iterator.next()).rejects.toThrow();
  expect(upstream).toHaveBeenCalledTimes(1);
});

it('does not replay after a retryable transport interruption has already delivered content', async () => {
  let source: ReadableStreamDefaultController<Uint8Array>;
  upstream.mockResolvedValueOnce(new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      source = controller;
      controller.enqueue(new TextEncoder().encode(delta('先收到一段')));
    },
  }), { headers: { 'content-type': 'text/event-stream' } }))
    .mockResolvedValueOnce(sse(delta('不应重新发送') + 'data: [DONE]\n\n'));
  const iterator = new DeepSeekProvider(config).stream(request)[Symbol.asyncIterator]();
  expect((await iterator.next()).value).toEqual({ content: '先收到一段' });
  source!.error(new TypeError('fetch failed'));
  await expect(iterator.next()).rejects.toThrow('fetch failed');
  expect(upstream).toHaveBeenCalledTimes(1);
});

it('reports an upstream rate limit without automatically resending the request', async () => {
  upstream.mockResolvedValueOnce(new Response(null, { status: 429 }))
    .mockResolvedValueOnce(sse(delta('不应立即重试') + 'data: [DONE]\n\n'));
  await expect(readAnswer()).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  expect(upstream).toHaveBeenCalledTimes(1);
});

it.each([-1, Number.NaN])('still makes a request with an invalid historical retryCount of %s', async (retryCount) => {
  upstream.mockResolvedValueOnce(sse(delta('正常') + 'data: [DONE]\n\n'));
  const iterator = new DeepSeekProvider({ ...config, retryCount }).stream(request)[Symbol.asyncIterator]();
  expect(await iterator.next()).toEqual({ value: { content: '正常' }, done: false });
  expect((await iterator.next()).done).toBe(true);
  expect(upstream).toHaveBeenCalledOnce();
});

it('requests streamed plain text even when the clicked sentence itself says JSON', async () => {
  upstream.mockResolvedValueOnce(sse(delta('词义：数据格式') + 'data: [DONE]\n\n'));
  const provider=new DeepSeekProvider(config);
  for await (const _ of provider.stream({...request,userPrompt:'Sentence: Parse <<JSON>>.',responseFormat:'text',maxTokens:400,temperature:0.3})) void _;
  const payload=JSON.parse(String(upstream.mock.calls[0][1]?.body));
  expect(payload).toMatchObject({stream:true,max_tokens:400,temperature:0.3,thinking:{type:'disabled'}});
  expect(payload).not.toHaveProperty('response_format');
});

it('reports a token-truncated plain-text stream instead of signaling a clean end', async () => {
  const finish='data: '+JSON.stringify({choices:[{delta:{},finish_reason:'length'}]})+'\n\n';
  upstream.mockResolvedValueOnce(sse(delta('词义：河岸')+finish+'data: [DONE]\n\n'));
  const iterator=new DeepSeekProvider(config).stream({...request,responseFormat:'text'})[Symbol.asyncIterator]();
  expect(await iterator.next()).toMatchObject({value:{content:'词义：河岸'}});
  await expect(iterator.next()).rejects.toMatchObject({code:'INVALID_OUTPUT'});
});
