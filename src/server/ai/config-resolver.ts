import { prisma } from '@/lib/prisma';
import { decrypt, hashSettings } from '@/lib/crypto';
import { createChildLogger } from '@/lib/logger';
import { AIProviderInterface } from '@/types/ai';
import { OpenAIProvider } from './openai.provider';
import { DeepSeekProvider } from './deepseek.provider';
import { GeminiProvider } from './gemini.provider';
import { MimoProvider } from './mimo.provider';
import { DEFAULT_MIMO_MODEL, DEFAULT_MIMO_BASE_URL } from './mimo-config';
import {
  DEFAULT_DEEPSEEK_BASE_URL,
  DEFAULT_DEEPSEEK_MODEL,
  DEEPSEEK_V4_LONG_TIMEOUT_MS,
  DEEPSEEK_V4_MAX_OUTPUT_TOKENS,
  resolveDeepSeekModel,
} from './deepseek-config';
import {
  PRIMARY_ADMIN_EMAIL,
  appConfigService,
} from '@/server/app-config/app-config.service';

const log = createChildLogger('ai-config-resolver');

const GLOBAL_DEEPSEEK_DEFAULTS = {
  providerKey: 'deepseek',
  baseUrl: DEFAULT_DEEPSEEK_BASE_URL,
  model: DEFAULT_DEEPSEEK_MODEL,
  temperature: 0.3,
  maxTokens: DEEPSEEK_V4_MAX_OUTPUT_TOKENS,
  topP: 1,
  timeoutMs: DEEPSEEK_V4_LONG_TIMEOUT_MS,
  retryCount: 3,
  saveRawPrompt: false,
  saveRawResponse: false,
  saveRequestInput: false,
  cacheEnabled: true,
} as const;

const GLOBAL_OPENAI_DEFAULTS = {...GLOBAL_DEEPSEEK_DEFAULTS,maxTokens:8192,timeoutMs:120000,retryCount:1};
const GLOBAL_GEMINI_DEFAULTS = {
  providerKey: 'gemini',
  baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
  model: 'gemini-3-flash-preview',
  temperature: 0.2,
  maxTokens: 3072,
  topP: 0.95,
  timeoutMs: 120000,
  retryCount: 2,
  saveRawPrompt: false,
  saveRawResponse: false,
  saveRequestInput: false,
  cacheEnabled: true,
} as const;

const GLOBAL_MIMO_DEFAULTS = {
  ...GLOBAL_DEEPSEEK_DEFAULTS,
  providerKey: 'mimo', baseUrl: DEFAULT_MIMO_BASE_URL, model: DEFAULT_MIMO_MODEL,
  maxTokens: 8192, timeoutMs: 180000, retryCount: 2,
} as const;

export interface ResolvedAIConfig {
  provider: AIProviderInterface;
  providerKey: string;
  model: string;
  maxTokens: number;
  promptVersion: string;
  settingsHash: string;
  saveRawPrompt: boolean;
  saveRawResponse: boolean;
  saveRequestInput: boolean;
  cacheEnabled: boolean;
}

/**
 * Resolves AI provider configuration from database settings.
 * Authorized readers' enabled personal settings take precedence over sharing.
 * For the primary admin and readers without personal settings, a selected
 * shared MiMo must never silently fall back when its credentials are missing.
 */
export class AIConfigResolver {
  /**
   * Resolve the active AI provider and configuration for a workspace.
   */
  async resolve(
    workspaceId: string,
    actorEmail?: string | null,
    scope?: { privateNoteAuthor: string },
  ): Promise<ResolvedAIConfig> {
    const privateNote = !!scope;
    const adminEmail = privateNote
      ? process.env.ADMIN_EMAIL?.trim().toLowerCase() || PRIMARY_ADMIN_EMAIL
      : PRIMARY_ADMIN_EMAIL;
    const [workspaceConfig, activeTemplate, appConfig] =
      await Promise.all([
        prisma.aIProviderConfig.findFirst({
          where: {
            workspaceId,
            isEnabled: true,
            // The legacy "personal" key is workspace-scoped. Never send private
            // notes using another member's settings from a shared workspace.
            ...(scope ? { workspace: { members: {
              some: { userId: scope.privateNoteAuthor }, every: { userId: scope.privateNoteAuthor },
            } } } : {}),
          },
          orderBy: [{ isDefault: 'desc' }, { priority: 'asc' }],
        }),
        prisma.promptTemplate.findFirst({
          where: {
            workspaceId,
            templateType: 'PARAGRAPH_EXPLANATION',
            isActive: true,
          },
        }),
        appConfigService.getConfig(),
      ]);

    let providerKey: string;
    let model: string;
    let resolvedMaxTokens: number;
    let baseUrl: string;
    let temperature: number;
    let maxTokens: number;
    let topP: number;
    let timeoutMs: number;
    let retryCount: number;
    let saveRawPrompt: boolean;
    let saveRawResponse: boolean;
    let saveRequestInput: boolean;
    let cacheEnabled: boolean;
    let apiKey: string;

    // Resolve sharing, access and credentials against one snapshot per request.
    // Never reuse this snapshot across readers or later settings changes.
    const aiAccess = await appConfigService.getUserAIAccess(actorEmail, appConfig);
    const workspaceConfigAllowed = aiAccess.canManageOwnAiSettings
      ? workspaceConfig
      : null;
    // A connection test uses the reader's own settings; real calls must select
    // those same settings, not an unrelated shared key or admin fallback.
    const prefersPersonalConfig = Boolean(workspaceConfigAllowed && (!aiAccess.isPrimaryAdmin || workspaceConfigAllowed.priority===-1));
    const selectedProviderHasGlobalKey =
      appConfig.globalAiProvider === 'openai' ? Boolean(appConfig.globalOpenaiApiKeyEncrypted) :
      appConfig.globalAiProvider === 'mimo'
        ? Boolean(appConfig.globalMimoApiKeyEncrypted)
        : appConfig.globalAiProvider === 'gemini'
          ? Boolean(appConfig.globalGeminiApiKeyEncrypted)
          : Boolean(appConfig.globalDeepseekApiKeyEncrypted);
    const canUseGlobalConfig =
      selectedProviderHasGlobalKey &&
      (aiAccess.isPrimaryAdmin || appConfig.shareGlobalDeepSeekWithUsers);
    const shouldForceGlobalConfig = !prefersPersonalConfig && Boolean(
      (appConfig.shareGlobalDeepSeekWithUsers && selectedProviderHasGlobalKey) ||
      ((appConfig.globalAiProvider === 'mimo' || appConfig.globalAiProvider==='openai') &&
        (appConfig.shareGlobalDeepSeekWithUsers || aiAccess.isPrimaryAdmin))
    );
    // The fallback account is irrelevant when a personal/global provider was
    // selected. Only load it if the existing sharing policy allows this path.
    const mayUseAdminFallback = !prefersPersonalConfig && !shouldForceGlobalConfig &&
      (!privateNote || appConfig.globalAiProvider === 'deepseek') && appConfig.shareGlobalDeepSeekWithUsers;
    const adminWorkspaceConfig = mayUseAdminFallback ? await prisma.user
          .findUnique({
            where: { email: adminEmail, ...(privateNote ? { role: 'ADMIN' } : {}) },
            select: {
              workspaceMembers: {
                // A privately shared fallback must belong to the designated administrator.
                ...(privateNote ? { where: { role: 'OWNER', workspace: {
                  members: { every: { user: { email: adminEmail } } },
                } } } : {}),
                orderBy: [{ createdAt: 'asc' }],
                take: 1,
                select: {
                  workspaceId: true,
                },
              },
            },
          })
          .then(async (adminUser) => {
            const adminWorkspaceId = adminUser?.workspaceMembers[0]?.workspaceId;
            if (!adminWorkspaceId) {
              return null;
            }

            return prisma.aIProviderConfig.findFirst({
              where: {
                workspaceId: adminWorkspaceId,
                // A personal OpenAI key is never an implicit site-wide credential.
                providerKey: {not:'openai'}, priority: {gte:0},
                isEnabled: true,
              },
              orderBy: [{ isDefault: 'desc' }, { priority: 'asc' }],
            });
          }) : null;

    if (shouldForceGlobalConfig) {
      const globalConfig = await appConfigService.getGlobalAIConfig(appConfig);

      if (!globalConfig) {
        throw new Error('Global AI API key is not configured in dracconsole.');
      }

      const defaults =
        globalConfig.providerKey === 'openai' ? GLOBAL_OPENAI_DEFAULTS :
        globalConfig.providerKey === 'mimo'
          ? GLOBAL_MIMO_DEFAULTS
          : globalConfig.providerKey === 'gemini'
            ? GLOBAL_GEMINI_DEFAULTS
            : GLOBAL_DEEPSEEK_DEFAULTS;

      providerKey = globalConfig.providerKey;
      model =
        globalConfig.providerKey === 'deepseek'
          ? resolveDeepSeekModel(globalConfig.model)
          : globalConfig.model;
      resolvedMaxTokens = defaults.maxTokens;
      baseUrl = globalConfig.baseUrl;
      temperature = defaults.temperature;
      maxTokens = defaults.maxTokens;
      topP = defaults.topP;
      timeoutMs = defaults.timeoutMs;
      retryCount = defaults.retryCount;
      saveRawPrompt = defaults.saveRawPrompt;
      saveRawResponse = defaults.saveRawResponse;
      saveRequestInput = defaults.saveRequestInput;
      cacheEnabled = defaults.cacheEnabled;
      apiKey = globalConfig.apiKey;
    } else if (adminWorkspaceConfig) {
      const adminConfig = adminWorkspaceConfig;
      providerKey = adminConfig.providerKey;
      model =
        adminConfig.providerKey === 'deepseek'
          ? resolveDeepSeekModel(adminConfig.model)
          : adminConfig.model;
      resolvedMaxTokens = adminConfig.maxTokens;
      baseUrl = adminConfig.baseUrl;
      temperature = adminConfig.temperature;
      maxTokens = adminConfig.maxTokens;
      topP = adminConfig.topP;
      timeoutMs = adminConfig.timeoutMs;
      retryCount = adminConfig.retryCount;
      saveRawPrompt = adminConfig.saveRawPrompt;
      saveRawResponse = adminConfig.saveRawResponse;
      saveRequestInput = adminConfig.saveRequestInput;
      cacheEnabled = adminConfig.cacheEnabled;

      try {
        apiKey = decrypt(adminConfig.encryptedApiKey);
      } catch (error) {
        log.error(
          { providerKey: adminConfig.providerKey },
          'Failed to decrypt admin fallback API key'
        );
        throw new Error(
          'Failed to decrypt the admin AI configuration. Please re-enter the admin API key in Settings.'
        );
      }
    } else if (workspaceConfigAllowed) {
      providerKey = workspaceConfigAllowed.providerKey;
      model =
        workspaceConfigAllowed.providerKey === 'deepseek'
          ? resolveDeepSeekModel(workspaceConfigAllowed.model)
          : workspaceConfigAllowed.model;
      resolvedMaxTokens = workspaceConfigAllowed.maxTokens;
      baseUrl = workspaceConfigAllowed.baseUrl;
      temperature = workspaceConfigAllowed.temperature;
      maxTokens = workspaceConfigAllowed.maxTokens;
      topP = workspaceConfigAllowed.topP;
      timeoutMs = workspaceConfigAllowed.timeoutMs;
      retryCount = workspaceConfigAllowed.retryCount;
      saveRawPrompt = workspaceConfigAllowed.saveRawPrompt;
      saveRawResponse = workspaceConfigAllowed.saveRawResponse;
      saveRequestInput = workspaceConfigAllowed.saveRequestInput;
      cacheEnabled = workspaceConfigAllowed.cacheEnabled;

      try {
        apiKey = decrypt(workspaceConfigAllowed.encryptedApiKey);
      } catch (error) {
        log.error(
          { providerKey: workspaceConfigAllowed.providerKey },
          'Failed to decrypt API key'
        );
        throw new Error(
          'Failed to decrypt API key. Please re-enter your API key in settings.'
        );
      }
    } else if (canUseGlobalConfig) {
      const globalConfig = await appConfigService.getGlobalAIConfig(appConfig);

      if (!globalConfig) {
        throw new Error('Global AI API key is not configured in dracconsole.');
      }

      const defaults =
        globalConfig.providerKey === 'openai' ? GLOBAL_OPENAI_DEFAULTS :
        globalConfig.providerKey === 'mimo'
          ? GLOBAL_MIMO_DEFAULTS
          : globalConfig.providerKey === 'gemini'
            ? GLOBAL_GEMINI_DEFAULTS
            : GLOBAL_DEEPSEEK_DEFAULTS;

      providerKey = globalConfig.providerKey;
      model =
        globalConfig.providerKey === 'deepseek'
          ? resolveDeepSeekModel(globalConfig.model)
          : globalConfig.model;
      resolvedMaxTokens = defaults.maxTokens;
      baseUrl = globalConfig.baseUrl;
      temperature = defaults.temperature;
      maxTokens = defaults.maxTokens;
      topP = defaults.topP;
      timeoutMs = defaults.timeoutMs;
      retryCount = defaults.retryCount;
      saveRawPrompt = defaults.saveRawPrompt;
      saveRawResponse = defaults.saveRawResponse;
      saveRequestInput = defaults.saveRequestInput;
      cacheEnabled = defaults.cacheEnabled;
      apiKey = globalConfig.apiKey;
    } else if (!aiAccess.isPrimaryAdmin) {
      if (appConfig.shareGlobalDeepSeekWithUsers) {
        throw new Error(
          'Global AI sharing is enabled, but neither a dracconsole global key nor an admin@qq.com AI setting is configured.'
        );
      }

      if (appConfig.allowUserAiSettings) {
        throw new Error(
          'No AI provider configured. Please configure an AI provider in Settings → AI.'
        );
      }

      throw new Error(`AI is currently available only to ${PRIMARY_ADMIN_EMAIL}.`);
    } else {
      throw new Error(
        'No AI provider configured. Please configure an AI provider in Settings → AI or save a global DeepSeek API key in dracconsole.'
      );
    }

    // Get active prompt template version
    const promptVersion = activeTemplate?.version || '1.0.0';

    // Create provider instance
    const provider = this.createProvider(providerKey, {
      baseUrl,
      apiKey,
      model,
      temperature,
      maxTokens,
      topP,
      timeoutMs,
      retryCount,
    });

    // Generate settings hash for cache invalidation
    const settingsHashValue = hashSettings({
      providerKey,
      model,
      baseUrl,
      credentialFingerprint: hashSettings({apiKey}),
      temperature,
      maxTokens,
      topP,
    });

    return {
      provider,
      providerKey,
      model,
      maxTokens: resolvedMaxTokens,
      promptVersion,
      settingsHash: settingsHashValue,
      saveRawPrompt,
      saveRawResponse,
      saveRequestInput,
      cacheEnabled,
    };
  }

  private createProvider(
    providerKey: string,
    config: {
      baseUrl: string;
      apiKey: string;
      model: string;
      temperature: number;
      maxTokens: number;
      topP: number;
      timeoutMs: number;
      retryCount: number;
    }
  ): AIProviderInterface {
    switch (providerKey) {
      case 'openai':
        return new OpenAIProvider(config);
      case 'deepseek':
        return new DeepSeekProvider(config);
      case 'gemini':
        return new GeminiProvider(config);
      case 'mimo':
        return new MimoProvider(config);
      default:
        throw new Error(`Unsupported AI provider: ${providerKey}`);
    }
  }
}

export const aiConfigResolver = new AIConfigResolver();
