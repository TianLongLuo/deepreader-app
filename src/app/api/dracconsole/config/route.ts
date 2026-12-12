import {OpenAIInputError} from '@/server/ai/openai.provider';
import { assertSameOrigin } from '@/lib/auth-guard';
import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import {
  GlobalAIProviderKey,
  appConfigService,
} from '@/server/app-config/app-config.service';

function parseGlobalAIProvider(value: unknown): GlobalAIProviderKey | undefined {
  return value === 'openai' || value === 'deepseek' || value === 'gemini' || value === 'mimo' ? value : undefined;
}

export async function GET() {
  try {
    await requireAdmin();
    const config = await appConfigService.getAdminConfig();
    return NextResponse.json(config);
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 403 });
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    await requireAdmin();
    const body = (await req.json()) as {
      allowRegistrations?: unknown;
      globalOpenaiApiKey?:unknown;
      clearGlobalOpenaiApiKey?:unknown;
      globalOpenaiModel?:unknown;
      globalDeepseekModel?:unknown;
      globalAiProvider?: unknown;
      shareGlobalDeepSeekWithUsers?: unknown;
      allowUserAiSettings?: unknown;
      globalDeepseekApiKey?: unknown;
      clearGlobalDeepseekApiKey?: unknown;
      globalGeminiApiKey?: unknown;
      clearGlobalGeminiApiKey?: unknown;
      globalGeminiModel?: unknown;
      globalMimoApiKey?: unknown;
      clearGlobalMimoApiKey?: unknown;
      globalMimoModel?: unknown;
      globalMimoBaseUrl?: unknown;
    };
    const nextConfig = await appConfigService.updateConfig({
      allowRegistrations:
        typeof body.allowRegistrations === 'boolean'
          ? body.allowRegistrations
          : undefined,
      globalOpenaiApiKey:typeof body.globalOpenaiApiKey==='string'?body.globalOpenaiApiKey:undefined,
      clearGlobalOpenaiApiKey:body.clearGlobalOpenaiApiKey===true,
      globalOpenaiModel:typeof body.globalOpenaiModel==='string'?body.globalOpenaiModel:undefined,
      globalDeepseekModel:typeof body.globalDeepseekModel==='string'?body.globalDeepseekModel:undefined,
      globalAiProvider: parseGlobalAIProvider(body.globalAiProvider),
      globalMimoApiKey: typeof body.globalMimoApiKey === 'string' ? body.globalMimoApiKey : undefined,
      clearGlobalMimoApiKey: typeof body.clearGlobalMimoApiKey === 'boolean' ? body.clearGlobalMimoApiKey : undefined,
      globalMimoModel: typeof body.globalMimoModel === 'string' ? body.globalMimoModel : undefined,
      globalMimoBaseUrl: typeof body.globalMimoBaseUrl === 'string' ? body.globalMimoBaseUrl : undefined,
      shareGlobalDeepSeekWithUsers:
        typeof body.shareGlobalDeepSeekWithUsers === 'boolean'
          ? body.shareGlobalDeepSeekWithUsers
          : undefined,
      allowUserAiSettings:
        typeof body.allowUserAiSettings === 'boolean'
          ? body.allowUserAiSettings
          : undefined,
      globalDeepseekApiKey:
        typeof body.globalDeepseekApiKey === 'string'
          ? body.globalDeepseekApiKey
          : undefined,
      clearGlobalDeepseekApiKey:
        typeof body.clearGlobalDeepseekApiKey === 'boolean'
          ? body.clearGlobalDeepseekApiKey
          : undefined,
      globalGeminiApiKey:
        typeof body.globalGeminiApiKey === 'string'
          ? body.globalGeminiApiKey
          : undefined,
      clearGlobalGeminiApiKey:
        typeof body.clearGlobalGeminiApiKey === 'boolean'
          ? body.clearGlobalGeminiApiKey
          : undefined,
      globalGeminiModel:
        typeof body.globalGeminiModel === 'string'
          ? body.globalGeminiModel
          : undefined,
    });
    return NextResponse.json(nextConfig);
  } catch (error) {
    if(error instanceof OpenAIInputError)return NextResponse.json({error:error.message},{status:400});
    return NextResponse.json({ error: (error as Error).message }, { status: 403 });
  }
}
