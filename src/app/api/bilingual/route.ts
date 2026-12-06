import { requireAuth } from '@/lib/auth';
import { assertSameOrigin, AuthRequestError } from '@/lib/auth-guard';
import { prisma } from '@/lib/prisma';
import { appConfigService } from '@/server/app-config/app-config.service';
import { aiConfigResolver } from '@/server/ai/config-resolver';
import { bilingualRequest, translatePage, TranslationDeadline } from '@/server/bilingual';
import { ReadingAILimitError } from '@/server/reading-assistant/reading-ai-budget';

const privateHeaders = { 'Cache-Control': 'private, no-store' };
const failure = (error: string, status: number, headers: Record<string, string> = {}) =>
  Response.json({ error }, { status, headers: { ...privateHeaders, ...headers } });
const maxBodyBytes = 64 * 1024;
class OversizedBody extends Error {}

async function readBody(req: Request): Promise<unknown> {
  if (Number(req.headers.get('content-length')) > maxBodyBytes) {
    void req.body?.cancel().catch(() => {});
    throw new OversizedBody();
  }
  const reader = req.body?.getReader();
  if (!reader) throw new Error('Empty body');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '', size = 0;
  try {
    for (;;) {
      req.signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      if ((size += value.byteLength) > maxBodyBytes) {
        void reader.cancel().catch(() => {});
        throw new OversizedBody();
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally { reader.releaseLock(); }
}

export async function POST(req: Request): Promise<Response> {
  try {
    const user = await requireAuth();
    assertSameOrigin(req);
    if (!user.workspaceId) return failure('当前账户没有工作空间', 403);
    if (appConfigService.isPrimaryAdminEmail(user.email) && user.role !== 'ADMIN') return failure('当前账户无权使用此 AI 配置', 403);
    let raw: unknown;
    try { raw = await readBody(req); }
    catch (error) {
      if (req.signal.aborted || error instanceof OversizedBody) throw error;
      return failure('翻译参数格式不正确', 400);
    }
    const parsed = bilingualRequest.safeParse(raw);
    if (!parsed.success) return failure('翻译参数不正确或文本超过批次上限', 400);
    const document = await prisma.document.findFirst({
      where: { id: parsed.data.documentId, workspaceId: user.workspaceId, userId: user.id, status: { notIn: ['DELETED', 'DELETING'] } },
      select: { id: true },
    });
    if (!document) return failure('未找到这本书', 404);
    let config;
    try {
      // The resolver's private-author scope excludes other members' legacy personal keys.
      config = await aiConfigResolver.resolve(user.workspaceId, user.email, { privateNoteAuthor: user.id });
    } catch { return failure('请检查账户的 AI 权限和模型配置后重试', 503); }
    const result = await translatePage({ userId: user.id, workspaceId: user.workspaceId }, parsed.data, config, req.signal);
    return Response.json(result, { headers: privateHeaders });
  } catch (error) {
    if (req.signal.aborted) return new Response(null, { status: 499, headers: privateHeaders });
    if (error instanceof AuthRequestError) return failure('请求来源无效', error.status);
    if (error instanceof Error && error.message === 'Authentication required') return failure('请先登录', 401);
    if (error instanceof OversizedBody) return failure('翻译请求过大', 413);
    if (error instanceof ReadingAILimitError) return failure('翻译请求较频繁，请稍后重试', 429, { 'Retry-After': String(error.retryAfterSeconds) });
    if (error instanceof TranslationDeadline) return failure('翻译超时，请稍后重试', 504);
    // Upstream diagnostics can echo the source or credential. Never expose or log them.
    return failure('本次翻译未完成，原文保持不变，请稍后重试', 502);
  }
}
