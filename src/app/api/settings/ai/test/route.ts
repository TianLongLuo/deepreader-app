import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { AISettingsInputError, MAX_AI_TIMEOUT_MS, aiSettingsService } from '@/server/config/ai-settings.service';
import { appConfigService } from '@/server/app-config/app-config.service';
import { z } from 'zod';

const testRequestSchema = z.object({
  providerKey:z.enum(['deepseek','openai']).optional(),
  apiKey: z.string().optional(),
  baseUrl: z.string().optional(),
  model: z.string().optional(),
  timeoutMs: z.number().int().positive().max(MAX_AI_TIMEOUT_MS).optional(),
});

export async function POST(req: Request) {
  try {
    const user = await requireAuth();
    const access = await appConfigService.getUserAIAccess(user.email);

    if (!access.canManageOwnAiSettings) {
      return NextResponse.json(
        {
          success: false,
          message: 'AI settings are currently available only to 管理员.',
        },
        { status: 403 }
      );
    }

    if (!user.workspaceId) {
      return NextResponse.json({ error: 'No workspace attached' }, { status: 400 });
    }

    let payload: unknown;
    try {
      const body = await req.text();
      payload = body.trim() ? JSON.parse(body) : {};
    } catch {
      return NextResponse.json({ success: false, message: '测试参数不是有效的 JSON' }, { status: 400 });
    }
    const parsed = testRequestSchema.safeParse(payload);
    if (!parsed.success) {
      return NextResponse.json({ success: false, message: '测试参数不正确，请检查接口、模型和超时设置' }, { status: 400 });
    }
    const result = await aiSettingsService.testConnection(user.workspaceId, parsed.data);
    if (!result.success) {
      return NextResponse.json(result, { status: 400 });
    }

    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({
      success: false,
      message: (error as Error).message
    }, { status: error instanceof AISettingsInputError ? 400 : 500 });
  }
}
