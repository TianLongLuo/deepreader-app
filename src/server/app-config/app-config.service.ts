import { OPENAI_URL, verifyOpenAIModel, OpenAIInputError } from '@/server/ai/openai.provider';
import { resolveDeepSeekModel } from '@/server/ai/deepseek-config';
import fs from 'fs/promises';
import path from 'path';
import { decrypt, encrypt, maskApiKey } from '@/lib/crypto';
import {
  DEFAULT_DEEPSEEK_BASE_URL,
  DEFAULT_DEEPSEEK_MODEL,
} from '@/server/ai/deepseek-config';

import { DEFAULT_MIMO_BASE_URL, DEFAULT_MIMO_MODEL, validateMimoBaseUrl } from '@/server/ai/mimo-config';

export const PRIMARY_ADMIN_EMAIL = 'admin@qq.com';
const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
const DEFAULT_GEMINI_MODEL = 'gemini-3-flash-preview';
const BUILT_IN_DEEPSEEK_API_KEY_ENCRYPTED = null;
const BUILT_IN_DEEPSEEK_API_KEY_PREVIEW = null;

export type GlobalAIProviderKey = 'deepseek' | 'gemini' | 'mimo' | 'openai';

type StoredAppConfig = {
  globalOpenaiApiKeyEncrypted: string | null;
  globalOpenaiApiKeyPreview: string | null;
  globalOpenaiModel: string;
  globalDeepseekModel: string;
  globalMimoApiKeyEncrypted: string | null;
  globalMimoApiKeyPreview: string | null;
  globalMimoModel: string;
  globalMimoBaseUrl: string;
  allowRegistrations: boolean;
  globalAiProvider: GlobalAIProviderKey;
  shareGlobalDeepSeekWithUsers: boolean;
  allowUserAiSettings: boolean;
  globalDeepseekApiKeyEncrypted: string | null;
  globalDeepseekApiKeyPreview: string | null;
  globalGeminiApiKeyEncrypted: string | null;
  globalGeminiApiKeyPreview: string | null;
  globalGeminiModel: string;
};

export type PublicAppConfig = Pick<StoredAppConfig, 'allowRegistrations'>;

export type AdminAppConfig = {
  hasGlobalOpenaiApiKey: boolean;
  globalOpenaiApiKeyPreview: string | null;
  globalOpenaiModel: string;
  globalDeepseekModel: string;
  hasGlobalMimoApiKey: boolean;
  globalMimoApiKeyPreview: string | null;
  globalMimoModel: string;
  globalMimoBaseUrl: string;
  allowRegistrations: boolean;
  globalAiProvider: GlobalAIProviderKey;
  shareGlobalDeepSeekWithUsers: boolean;
  allowUserAiSettings: boolean;
  hasGlobalDeepseekApiKey: boolean;
  globalDeepseekApiKeyPreview: string | null;
  hasGlobalGeminiApiKey: boolean;
  globalGeminiApiKeyPreview: string | null;
  globalGeminiModel: string;
};

export type UserAIAccess = {
  isPrimaryAdmin: boolean;
  canManageOwnAiSettings: boolean;
  canUseSharedGlobalAi: boolean;
  hasGlobalDeepseekApiKey: boolean;
};

const DEFAULT_CONFIG: StoredAppConfig = {
  globalOpenaiApiKeyEncrypted: null,
  globalOpenaiApiKeyPreview: null,
  globalOpenaiModel: '',
  globalDeepseekModel: DEFAULT_DEEPSEEK_MODEL,
  globalMimoApiKeyEncrypted: null,
  globalMimoApiKeyPreview: null,
  globalMimoModel: DEFAULT_MIMO_MODEL,
  globalMimoBaseUrl: DEFAULT_MIMO_BASE_URL,
  allowRegistrations: true,
  globalAiProvider: 'deepseek',
  shareGlobalDeepSeekWithUsers: true,
  allowUserAiSettings: false,
  globalDeepseekApiKeyEncrypted: BUILT_IN_DEEPSEEK_API_KEY_ENCRYPTED,
  globalDeepseekApiKeyPreview: BUILT_IN_DEEPSEEK_API_KEY_PREVIEW,
  globalGeminiApiKeyEncrypted: null,
  globalGeminiApiKeyPreview: null,
  globalGeminiModel: DEFAULT_GEMINI_MODEL,
};

function getConfigPath() {
  return path.join(process.cwd(), 'storage', 'system', 'app-config.json');
}

async function ensureConfigFile() {
  const configPath = getConfigPath();
  await fs.mkdir(path.dirname(configPath), { recursive: true });

  try {
    await fs.access(configPath);
  } catch {
    await fs.writeFile(
      configPath,
      JSON.stringify(DEFAULT_CONFIG, null, 2),
      'utf8'
    );
  }

  return configPath;
}

export class AppConfigService {
  private normalizeProvider(value: unknown): GlobalAIProviderKey {
    return value === 'openai' ? value : value === 'mimo' ? 'mimo' : value === 'gemini' ? 'gemini' : 'deepseek';
  }

  private normalizeConfig(parsed: Partial<StoredAppConfig>): StoredAppConfig {
    return {
      globalOpenaiApiKeyEncrypted: parsed.globalOpenaiApiKeyEncrypted || null,
      globalOpenaiApiKeyPreview: parsed.globalOpenaiApiKeyPreview || null,
      globalOpenaiModel: parsed.globalOpenaiModel?.trim() || '',
      globalDeepseekModel: resolveDeepSeekModel(parsed.globalDeepseekModel),
      globalMimoApiKeyEncrypted: parsed.globalMimoApiKeyEncrypted || null,
      globalMimoApiKeyPreview: parsed.globalMimoApiKeyPreview || null,
      globalMimoModel: parsed.globalMimoModel?.trim() || DEFAULT_MIMO_MODEL,
      globalMimoBaseUrl: parsed.globalMimoBaseUrl || DEFAULT_MIMO_BASE_URL,
      allowRegistrations:
        typeof parsed.allowRegistrations === 'boolean'
          ? parsed.allowRegistrations
          : DEFAULT_CONFIG.allowRegistrations,
      globalAiProvider: this.normalizeProvider(parsed.globalAiProvider),
      shareGlobalDeepSeekWithUsers:
        typeof parsed.shareGlobalDeepSeekWithUsers === 'boolean'
          ? parsed.shareGlobalDeepSeekWithUsers
          : DEFAULT_CONFIG.shareGlobalDeepSeekWithUsers,
      allowUserAiSettings:
        typeof parsed.allowUserAiSettings === 'boolean'
          ? parsed.allowUserAiSettings
          : DEFAULT_CONFIG.allowUserAiSettings,
      globalDeepseekApiKeyEncrypted:
        typeof parsed.globalDeepseekApiKeyEncrypted === 'string' &&
        parsed.globalDeepseekApiKeyEncrypted.length > 0
          ? parsed.globalDeepseekApiKeyEncrypted
          : BUILT_IN_DEEPSEEK_API_KEY_ENCRYPTED,
      globalDeepseekApiKeyPreview:
        typeof parsed.globalDeepseekApiKeyPreview === 'string' &&
        parsed.globalDeepseekApiKeyPreview.length > 0
          ? parsed.globalDeepseekApiKeyPreview
          : BUILT_IN_DEEPSEEK_API_KEY_PREVIEW,
      globalGeminiApiKeyEncrypted:
        typeof parsed.globalGeminiApiKeyEncrypted === 'string' &&
        parsed.globalGeminiApiKeyEncrypted.length > 0
          ? parsed.globalGeminiApiKeyEncrypted
          : null,
      globalGeminiApiKeyPreview:
        typeof parsed.globalGeminiApiKeyPreview === 'string' &&
        parsed.globalGeminiApiKeyPreview.length > 0
          ? parsed.globalGeminiApiKeyPreview
          : null,
      globalGeminiModel:
        typeof parsed.globalGeminiModel === 'string' &&
        parsed.globalGeminiModel.trim().length > 0
          ? parsed.globalGeminiModel.trim()
          : DEFAULT_CONFIG.globalGeminiModel,
    };
  }

  isPrimaryAdminEmail(email?: string | null): boolean {
    return (email || '').trim().toLowerCase() === (process.env.ADMIN_EMAIL?.trim().toLowerCase() || PRIMARY_ADMIN_EMAIL);
  }

  async getConfig(): Promise<StoredAppConfig> {
    const configPath = await ensureConfigFile();

    try {
      const raw = await fs.readFile(configPath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoredAppConfig>;
      return this.normalizeConfig(parsed);
    } catch {
      return DEFAULT_CONFIG;
    }
  }

  async getPublicConfig(): Promise<PublicAppConfig> {
    const config = await this.getConfig();
    return {
      allowRegistrations: config.allowRegistrations,
    };
  }

  async getAdminConfig(): Promise<AdminAppConfig> {
    const config = await this.getConfig();
    return {
      hasGlobalOpenaiApiKey: Boolean(config.globalOpenaiApiKeyEncrypted),
      globalOpenaiApiKeyPreview: config.globalOpenaiApiKeyPreview,
      globalOpenaiModel: config.globalOpenaiModel,
      globalDeepseekModel: config.globalDeepseekModel,
      hasGlobalMimoApiKey: Boolean(config.globalMimoApiKeyEncrypted),
      globalMimoApiKeyPreview: config.globalMimoApiKeyPreview,
      globalMimoModel: config.globalMimoModel,
      globalMimoBaseUrl: config.globalMimoBaseUrl,
      allowRegistrations: config.allowRegistrations,
      globalAiProvider: config.globalAiProvider,
      shareGlobalDeepSeekWithUsers: config.shareGlobalDeepSeekWithUsers,
      allowUserAiSettings: config.allowUserAiSettings,
      hasGlobalDeepseekApiKey: Boolean(config.globalDeepseekApiKeyEncrypted),
      globalDeepseekApiKeyPreview: config.globalDeepseekApiKeyPreview,
      hasGlobalGeminiApiKey: Boolean(config.globalGeminiApiKeyEncrypted),
      globalGeminiApiKeyPreview: config.globalGeminiApiKeyPreview,
      globalGeminiModel: config.globalGeminiModel,
    };
  }

  async getUserAIAccess(email?: string | null, snapshot?: StoredAppConfig): Promise<UserAIAccess> {
    const config = snapshot ?? await this.getConfig();
    const isPrimaryAdmin = this.isPrimaryAdminEmail(email);
    const selectedProviderHasKey =
      config.globalAiProvider === 'openai' ? Boolean(config.globalOpenaiApiKeyEncrypted) : config.globalAiProvider === 'mimo' ? Boolean(config.globalMimoApiKeyEncrypted) : config.globalAiProvider === 'gemini'
        ? Boolean(config.globalGeminiApiKeyEncrypted)
        : Boolean(config.globalDeepseekApiKeyEncrypted);

    return {
      isPrimaryAdmin,
      canManageOwnAiSettings: isPrimaryAdmin || config.allowUserAiSettings,
      canUseSharedGlobalAi:
        selectedProviderHasKey &&
        (isPrimaryAdmin || config.shareGlobalDeepSeekWithUsers),
      hasGlobalDeepseekApiKey: selectedProviderHasKey,
    };
  }

  async updateConfig(input: {
    allowRegistrations?: boolean;
    globalOpenaiApiKey?:string;
    clearGlobalOpenaiApiKey?:boolean;
    globalOpenaiModel?:string;
    globalDeepseekModel?:string;
    globalAiProvider?: GlobalAIProviderKey;
    shareGlobalDeepSeekWithUsers?: boolean;
    allowUserAiSettings?: boolean;
    globalDeepseekApiKey?: string;
    clearGlobalDeepseekApiKey?: boolean;
    globalGeminiApiKey?: string;
    clearGlobalGeminiApiKey?: boolean;
    globalGeminiModel?: string;
    globalMimoApiKey?: string;
    clearGlobalMimoApiKey?: boolean;
    globalMimoModel?: string;
    globalMimoBaseUrl?: string;
  }): Promise<AdminAppConfig> {
    const current = await this.getConfig();
    const nextConfig: StoredAppConfig = {
      ...current,
    };

    if (typeof input.allowRegistrations === 'boolean') {
      nextConfig.allowRegistrations = input.allowRegistrations;
    }

    if (input.globalAiProvider) {
      nextConfig.globalAiProvider = this.normalizeProvider(input.globalAiProvider);
    }

    if (typeof input.shareGlobalDeepSeekWithUsers === 'boolean') {
      nextConfig.shareGlobalDeepSeekWithUsers =
        input.shareGlobalDeepSeekWithUsers;
    }

    if (typeof input.allowUserAiSettings === 'boolean') {
      nextConfig.allowUserAiSettings = input.allowUserAiSettings;
    }

    if(input.globalDeepseekModel?.trim()) nextConfig.globalDeepseekModel=resolveDeepSeekModel(input.globalDeepseekModel);
    if(input.clearGlobalOpenaiApiKey){
      nextConfig.globalOpenaiApiKeyEncrypted=null;
      nextConfig.globalOpenaiApiKeyPreview=null;
      nextConfig.globalOpenaiModel='';
    } else if(input.globalOpenaiApiKey?.trim() || input.globalOpenaiModel!==undefined || input.globalAiProvider==='openai'){
      const key=input.globalOpenaiApiKey?.trim() || (current.globalOpenaiApiKeyEncrypted && decrypt(current.globalOpenaiApiKeyEncrypted));
      if(!key)throw new OpenAIInputError('请先填写 OpenAI API Key。');
      const model=(input.globalOpenaiModel??current.globalOpenaiModel).trim();
      await verifyOpenAIModel(key,model);
      // Another administrator may have updated sharing while the catalog was loading.
      if(JSON.stringify(current)!==JSON.stringify(await this.getConfig()))
        throw new OpenAIInputError('后台配置已更改，请刷新后再保存。');
      nextConfig.globalOpenaiModel=model;
      if(input.globalOpenaiApiKey?.trim()){
        nextConfig.globalOpenaiApiKeyEncrypted=encrypt(key);
        nextConfig.globalOpenaiApiKeyPreview=maskApiKey(key);
      }
    }
    if (input.clearGlobalDeepseekApiKey) {
      nextConfig.globalDeepseekApiKeyEncrypted = null;
      nextConfig.globalDeepseekApiKeyPreview = null;
    } else if (
      typeof input.globalDeepseekApiKey === 'string' &&
      input.globalDeepseekApiKey.trim().length > 0
    ) {
      const normalizedApiKey = input.globalDeepseekApiKey.trim();
      nextConfig.globalDeepseekApiKeyEncrypted = encrypt(normalizedApiKey);
      nextConfig.globalDeepseekApiKeyPreview = maskApiKey(normalizedApiKey);
    }

    if (input.clearGlobalGeminiApiKey) {
      nextConfig.globalGeminiApiKeyEncrypted = null;
      nextConfig.globalGeminiApiKeyPreview = null;
    } else if (
      typeof input.globalGeminiApiKey === 'string' &&
      input.globalGeminiApiKey.trim().length > 0
    ) {
      const normalizedApiKey = input.globalGeminiApiKey.trim();
      nextConfig.globalGeminiApiKeyEncrypted = encrypt(normalizedApiKey);
      nextConfig.globalGeminiApiKeyPreview = maskApiKey(normalizedApiKey);
    }

    if (
      typeof input.globalGeminiModel === 'string' &&
      input.globalGeminiModel.trim().length > 0
    ) {
      nextConfig.globalGeminiModel = input.globalGeminiModel.trim();
    }

    if (input.globalMimoBaseUrl !== undefined) nextConfig.globalMimoBaseUrl = validateMimoBaseUrl(input.globalMimoBaseUrl);
    if (input.globalMimoModel !== undefined) {
      const model = input.globalMimoModel.trim();
      if (!model || model.length > 120) throw new Error('MiMo model is required (maximum 120 characters)');
      nextConfig.globalMimoModel = model;
    }
    if (input.clearGlobalMimoApiKey) {
      nextConfig.globalMimoApiKeyEncrypted = null;
      nextConfig.globalMimoApiKeyPreview = null;
    } else if (input.globalMimoApiKey?.trim()) {
      nextConfig.globalMimoApiKeyEncrypted = encrypt(input.globalMimoApiKey.trim());
      nextConfig.globalMimoApiKeyPreview = maskApiKey(input.globalMimoApiKey.trim());
    }
    const configPath = await ensureConfigFile();
    await fs.writeFile(configPath, JSON.stringify(nextConfig, null, 2), 'utf8');
    return {
      hasGlobalOpenaiApiKey: Boolean(nextConfig.globalOpenaiApiKeyEncrypted),
      globalOpenaiApiKeyPreview: nextConfig.globalOpenaiApiKeyPreview,
      globalOpenaiModel: nextConfig.globalOpenaiModel,
      globalDeepseekModel: nextConfig.globalDeepseekModel,
      hasGlobalMimoApiKey: Boolean(nextConfig.globalMimoApiKeyEncrypted),
      globalMimoApiKeyPreview: nextConfig.globalMimoApiKeyPreview,
      globalMimoModel: nextConfig.globalMimoModel,
      globalMimoBaseUrl: nextConfig.globalMimoBaseUrl,
      allowRegistrations: nextConfig.allowRegistrations,
      globalAiProvider: nextConfig.globalAiProvider,
      shareGlobalDeepSeekWithUsers: nextConfig.shareGlobalDeepSeekWithUsers,
      allowUserAiSettings: nextConfig.allowUserAiSettings,
      hasGlobalDeepseekApiKey: Boolean(nextConfig.globalDeepseekApiKeyEncrypted),
      globalDeepseekApiKeyPreview: nextConfig.globalDeepseekApiKeyPreview,
      hasGlobalGeminiApiKey: Boolean(nextConfig.globalGeminiApiKeyEncrypted),
      globalGeminiApiKeyPreview: nextConfig.globalGeminiApiKeyPreview,
      globalGeminiModel: nextConfig.globalGeminiModel,
    };
  }

  async getGlobalAIConfig(snapshot?: StoredAppConfig): Promise<{
    providerKey: GlobalAIProviderKey;
    apiKey: string;
    baseUrl: string;
    model: string;
  } | null> {
    const config = snapshot ?? await this.getConfig();

    if (config.globalAiProvider === 'openai') {
      if (!config.globalOpenaiApiKeyEncrypted || !config.globalOpenaiModel) return null;
      return {providerKey:'openai',apiKey:decrypt(config.globalOpenaiApiKeyEncrypted),model:config.globalOpenaiModel,baseUrl:OPENAI_URL};
    }
    if (config.globalAiProvider === 'mimo') {
      if (!config.globalMimoApiKeyEncrypted) return null;
      return {providerKey:'mimo', apiKey:decrypt(config.globalMimoApiKeyEncrypted), baseUrl:validateMimoBaseUrl(config.globalMimoBaseUrl), model:config.globalMimoModel};
    }
    if (config.globalAiProvider === 'gemini') {
      if (!config.globalGeminiApiKeyEncrypted) {
        return null;
      }

      return {
        providerKey: 'gemini',
        apiKey: decrypt(config.globalGeminiApiKeyEncrypted),
        baseUrl: DEFAULT_GEMINI_BASE_URL,
        model: config.globalGeminiModel || DEFAULT_GEMINI_MODEL,
      };
    }

    if (!config.globalDeepseekApiKeyEncrypted) {
      return null;
    }

    return {
      providerKey: 'deepseek',
      apiKey: decrypt(config.globalDeepseekApiKeyEncrypted),
      baseUrl: DEFAULT_DEEPSEEK_BASE_URL,
      model: config.globalDeepseekModel,
    };
  }

  async getGlobalDeepSeekConfig(): Promise<{
    apiKey: string;
    baseUrl: string;
    model: string;
  } | null> {
    const config = await this.getConfig();

    if (!config.globalDeepseekApiKeyEncrypted) {
      return null;
    }

    return {
      apiKey: decrypt(config.globalDeepseekApiKeyEncrypted),
      baseUrl: DEFAULT_DEEPSEEK_BASE_URL,
      model: config.globalDeepseekModel,
    };
  }
}

export const appConfigService = new AppConfigService();
