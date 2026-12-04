import { prisma } from '@/lib/prisma';
import { encrypt, decrypt, maskApiKey } from '@/lib/crypto';
import { createChildLogger } from '@/lib/logger';
import { DeepSeekProvider } from '../ai/deepseek.provider';
import {
  DEFAULT_DEEPSEEK_BASE_URL,
  DEFAULT_DEEPSEEK_MODEL,
  DEEPSEEK_V4_LONG_TIMEOUT_MS,
  resolveDeepSeekModel,
} from '../ai/deepseek-config';
import { AISettingsDTO } from '@/types/settings';
import { AIProviderSettings } from '@/types/ai';

const log = createChildLogger('ai-settings-service');

export class AISettingsInputError extends Error {}
export const MAX_AI_TIMEOUT_MS = 2147483647; // Maximum supported by Node timers.

function normalizeDeepSeekBaseUrl(value?: string) {
  let url: URL;
  try { url = new URL(value?.trim() || DEFAULT_DEEPSEEK_BASE_URL); }
  catch { throw new AISettingsInputError('请输入有效的 HTTP 或 HTTPS 接口地址'); }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password || url.search || url.hash) {
    throw new AISettingsInputError('接口地址须为 HTTP 或 HTTPS，且不含凭据、查询参数或片段');
  }
  return url.href.replace(/\/+$/, '');
}

function checkRetainedKeyOrigin(previousUrl: string, nextUrl: string) {
  if (new URL(normalizeDeepSeekBaseUrl(previousUrl)).origin !== new URL(nextUrl).origin) {
    throw new AISettingsInputError('更改接口域名或端口后，请重新填写 API Key');
  }
}

/**
 * Service for managing AI provider settings with secure storage.
 */
export class AISettingsService {
  /**
   * Get AI settings for a workspace (masked API key).
   */
  async getSettings(workspaceId: string): Promise<AISettingsDTO | null> {
    const config = await prisma.aIProviderConfig.findFirst({
      where: { workspaceId },
      orderBy: [{ isDefault: 'desc' }, { priority: 'asc' }],
    });

    if (!config) return null;

    return this.toDTO(config);
  }

  /**
   * Save or update AI provider settings.
   */
  async saveSettings(
    workspaceId: string,
    settings: AIProviderSettings
  ): Promise<AISettingsDTO> {
    const existing = await prisma.aIProviderConfig.findUnique({
      where: {
        workspaceId_providerKey: {
          workspaceId,
          providerKey: settings.providerKey,
        },
      },
    });

    const isDeepSeek = settings.providerKey === 'deepseek';
    if (isDeepSeek && settings.timeoutMs !== undefined
      && (!Number.isInteger(settings.timeoutMs) || settings.timeoutMs < 1 || settings.timeoutMs > MAX_AI_TIMEOUT_MS)) {
      throw new AISettingsInputError('超时时间须为正整数毫秒数');
    }
    const baseUrl = isDeepSeek ? normalizeDeepSeekBaseUrl(settings.baseUrl ?? existing?.baseUrl) : settings.baseUrl || DEFAULT_DEEPSEEK_BASE_URL;
    const newKey = settings.apiKey?.trim();
    let encryptedApiKey: string;
    let maskedPreview: string;

    if (newKey) {
      encryptedApiKey = encrypt(newKey);
      maskedPreview = maskApiKey(newKey);
    } else if (existing) {
      // A saved credential should not be sent to a newly entered host.
      if (isDeepSeek) checkRetainedKeyOrigin(existing.baseUrl, baseUrl);
      encryptedApiKey = existing.encryptedApiKey;
      maskedPreview = existing.maskedApiKeyPreview;
    } else {
      throw new AISettingsInputError('请填写 API Key');
    }

    const data = {
      isEnabled: settings.isEnabled,
      baseUrl,
      encryptedApiKey,
      maskedApiKeyPreview: maskedPreview,
      model:
        settings.providerKey === 'deepseek'
          ? resolveDeepSeekModel(settings.model ?? existing?.model)
          : settings.model,
      temperature: settings.temperature,
      maxTokens: settings.maxTokens,
      topP: settings.topP,
      timeoutMs: settings.timeoutMs,
      retryCount: settings.retryCount,
      streamingEnabled: settings.streamingEnabled,
      saveRawPrompt: settings.saveRawPrompt,
      saveRawResponse: settings.saveRawResponse,
      saveRequestInput: settings.saveRequestInput,
      cacheEnabled: settings.cacheEnabled,
      isDefault: settings.isDefault ?? true,
      priority: settings.priority ?? 0,
    };

    const result = existing
      ? await prisma.aIProviderConfig.update({
          where: { id: existing.id },
          data,
        })
      : await prisma.aIProviderConfig.create({
          data: {
            ...data,
            workspaceId,
            providerKey: settings.providerKey,
          },
        });

    log.info(
      { workspaceId, providerKey: settings.providerKey },
      'AI settings saved'
    );

    return this.toDTO(result);
  }

  /**
   * Test connection with current or provided settings.
   */
  async testConnection(
    workspaceId: string,
    settings?: Partial<AIProviderSettings>
  ): Promise<{
    success: boolean;
    message: string;
    latencyMs: number;
    testedAt: string;
  }> {
    const newKey = settings?.apiKey?.trim();
    const config = await prisma.aIProviderConfig.findFirst({
      where: { workspaceId, providerKey: 'deepseek' },
      orderBy: [{ isDefault: 'desc' }, { priority: 'asc' }],
    });

    if (!newKey && !config) {
      return {
        success: false,
        message: '请填写 API Key',
        latencyMs: 0,
        testedAt: new Date().toISOString(),
      };
    }

    // A blank key means retain the saved credential, not the entire old configuration.
    const baseUrl = normalizeDeepSeekBaseUrl(settings?.baseUrl ?? config?.baseUrl);
    const model = resolveDeepSeekModel(settings?.model ?? config?.model ?? DEFAULT_DEEPSEEK_MODEL);
    const timeoutMs = settings?.timeoutMs ?? config?.timeoutMs ?? DEEPSEEK_V4_LONG_TIMEOUT_MS;
    if (!newKey && config) checkRetainedKeyOrigin(config.baseUrl, baseUrl);
    const apiKey = newKey || decrypt(config!.encryptedApiKey);

    const provider = new DeepSeekProvider({
      baseUrl,
      apiKey,
      model,
      temperature: 0,
      maxTokens: 20,
      topP: 1,
      timeoutMs,
      retryCount: 0,
    });

    const result = await provider.testConnection();
    const testedAt = new Date().toISOString();

    // Draft results belong to the draft. Do not mark the saved record tested
    // unless its connection parameters and retained credential were tested.
    if (!newKey && config && baseUrl === normalizeDeepSeekBaseUrl(config.baseUrl)
      && model === resolveDeepSeekModel(config.model) && timeoutMs === config.timeoutMs) {
      await prisma.aIProviderConfig.update({
        where: { id: config.id },
        data: {
          lastTestedAt: new Date(),
          lastTestStatus: result.success ? 'SUCCESS' : 'FAILED',
          lastTestMessage: result.message,
        },
      });
    }

    return { ...result, testedAt };
  }

  private toDTO(config: {
    id: string;
    providerKey: string;
    isEnabled: boolean;
    baseUrl: string;
    maskedApiKeyPreview: string;
    model: string;
    temperature: number;
    maxTokens: number;
    topP: number;
    timeoutMs: number;
    retryCount: number;
    streamingEnabled: boolean;
    saveRawPrompt: boolean;
    saveRawResponse: boolean;
    saveRequestInput: boolean;
    cacheEnabled: boolean;
    isDefault: boolean;
    priority: number;
    lastTestedAt: Date | null;
    lastTestStatus: string | null;
    lastTestMessage: string | null;
    createdAt: Date;
    updatedAt: Date;
  }): AISettingsDTO {
    return {
      id: config.id,
      providerKey: config.providerKey,
      isEnabled: config.isEnabled,
      baseUrl: config.baseUrl,
      maskedApiKeyPreview: config.maskedApiKeyPreview,
      model: config.model,
      temperature: config.temperature,
      maxTokens: config.maxTokens,
      topP: config.topP,
      timeoutMs: config.timeoutMs,
      retryCount: config.retryCount,
      streamingEnabled: config.streamingEnabled,
      saveRawPrompt: config.saveRawPrompt,
      saveRawResponse: config.saveRawResponse,
      saveRequestInput: config.saveRequestInput,
      cacheEnabled: config.cacheEnabled,
      isDefault: config.isDefault,
      priority: config.priority,
      lastTestedAt: config.lastTestedAt?.toISOString() || null,
      lastTestStatus: config.lastTestStatus,
      lastTestMessage: config.lastTestMessage,
      createdAt: config.createdAt.toISOString(),
      updatedAt: config.updatedAt.toISOString(),
    };
  }
}

export const aiSettingsService = new AISettingsService();
