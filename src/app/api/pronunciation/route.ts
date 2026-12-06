import { z } from 'zod';
import { requireAuth } from '@/lib/auth';
import { assertSameOrigin, AuthRequestError } from '@/lib/auth-guard';
import { pronounceWord, PronunciationError } from '@/server/audio/word-pronunciation';

export const runtime = 'nodejs';
const privateHeaders = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const requestSchema = z.strictObject({
  word: z.string().normalize().min(1).max(80).regex(/^\p{Script=Latin}+(?:['’‐‑-]\p{Script=Latin}+)*$/u),
  sourceLanguage: z.enum(['en', 'es']),
});
const invalid = () => new PronunciationError(400, '请输入一个英文或西班牙语单词');
const oversized = () => new PronunciationError(413, '发音请求过大');
const maxRequestBytes = 1024;

async function readInput(req: Request) {
  if (Number(req.headers.get('content-length')) > maxRequestBytes) {
    void req.body?.cancel().catch(() => {});
    throw oversized();
  }
  const reader = req.body?.getReader();
  if (!reader) throw invalid();
  const stop = AbortSignal.any([req.signal, AbortSignal.timeout(3000)]);
  const cancel = () => { void reader.cancel().catch(() => {}); };
  stop.addEventListener('abort', cancel, { once: true });
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0, text = '';
  try {
    for (;;) {
      stop.throwIfAborted();
      const { value, done } = await reader.read();
      stop.throwIfAborted();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxRequestBytes) { cancel(); throw oversized(); }
      text += decoder.decode(value, { stream: true });
    }
    return requestSchema.parse(JSON.parse(text + decoder.decode()));
  } catch (error) {
    if (stop.aborted) throw new PronunciationError(req.signal.aborted ? 499 : 408, '发音请求已中止');
    if (error instanceof PronunciationError) throw error;
    throw invalid();
  } finally {
    stop.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}

export async function POST(req: Request): Promise<Response> {
  const failure = (status: number, error: string) => Response.json({ error }, {
    status, headers: status === 429 ? { ...privateHeaders, 'Retry-After': '1' } : privateHeaders,
  });
  try {
    if (!req.headers.get('origin')) return failure(403, '请求来源无效');
    assertSameOrigin(req);
    await requireAuth();
    if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
      return failure(415, '请使用 JSON 发送单词');
    const audio = await pronounceWord(await readInput(req), req.signal);
    return new Response(new Uint8Array(audio), { headers: {
      ...privateHeaders, 'Content-Type': 'audio/wav', 'Content-Length': String(audio.length),
    } });
  } catch (error) {
    if (error instanceof AuthRequestError) return failure(403, '请求来源无效');
    if (error instanceof Error && error.message === 'Authentication required') return failure(401, '请先登录');
    if (error instanceof PronunciationError) return failure(error.status, error.message);
    return failure(503, '单词发音暂时不可用，请稍后重试');
  }
}
