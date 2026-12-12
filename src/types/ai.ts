export type AIProviderConfig = {
  provider: "deepseek" | string;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  maxTokens: number;
  topP?: number;
  responseFormat?: 'text';
  timeoutMs: number;
  retryCount: number;
  saveRawPrompt?: boolean;
  saveRawResponse?: boolean;
};

export interface AIProviderResponse {
  rawText: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
  model?: string;
  provider: string;
}

export interface AIProvider {
  generateStructuredExplanation(args: {
    config: AIProviderConfig;
    systemPrompt: string;
    userPrompt: string;
  }): Promise<AIProviderResponse>;
}

// Custom Error classes
export class AIProviderError extends Error {
  public code: string;
  public details?: unknown;
  constructor(message: string, code: string, details?: unknown) {
    super(message);
    this.name = 'AIProviderError';
    this.code = code;
    this.details = details;
  }
}

export class AIResponseParseError extends Error {
  public details?: unknown;
  constructor(message: string, details?: unknown) {
    super(message);
    this.name = 'AIResponseParseError';
    this.details = details;
  }
}

export class AIResponseValidationError extends Error {
  public details?: unknown;
  constructor(message: string, details?: unknown) {
    super(message);
    this.name = 'AIResponseValidationError';
    this.details = details;
  }
}

export class AIRepairFailedError extends Error {
  public details?: unknown;
  constructor(message: string, details?: unknown) {
    super(message);
    this.name = 'AIRepairFailedError';
    this.details = details;
  }
}

export type AIProviderSettings = {
  providerKey: string;
  isEnabled: boolean;
  baseUrl: string;
  apiKey?: string;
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
  isDefault?: boolean;
  priority?: number;
};

import { z } from 'zod';
export const aiProviderSettingsSchema = z.object({
  providerKey:z.enum(['deepseek','openai']),
  apiKey:z.string().max(1024).optional(),
  baseUrl:z.string().max(2048).optional(),
  model:z.string().trim().max(200).optional(),
  timeoutMs:z.number().int().positive().max(2147483647).optional(),
  maxTokens:z.number().int().positive().max(1000000).optional(),
  temperature:z.number().min(0).max(2).optional(),
  topP:z.number().min(0).max(1).optional(),
  retryCount:z.number().int().min(0).max(10).optional(),
  isEnabled:z.boolean().optional(),
  streamingEnabled:z.boolean().optional(),
  saveRawPrompt:z.boolean().optional(),
  saveRawResponse:z.boolean().optional(),
  saveRequestInput:z.boolean().optional(),
  cacheEnabled:z.boolean().optional(),
  isDefault:z.boolean().optional(),
  priority:z.number().int().optional(),
});

export type AICompletionRequest = {
  signal?: AbortSignal;
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
  temperature?: number;
  topP?: number;
  responseFormat?: 'text';
};
export type AICompletionResponse = {
  content: string;
  metadata?: any;
  usage?: any;
  latencyMs?: number;
  model?: string;
  provider?: string;
  raw?: any;
};
export type AICompletionStreamChunk = {
  content: string;
};
export interface AIProviderInterface {
  complete(request: AICompletionRequest): Promise<AICompletionResponse>;
  stream?(request: AICompletionRequest): AsyncIterable<AICompletionStreamChunk>;
}

export type {AIStreamEvent} from '@/lib/ai-stream';
