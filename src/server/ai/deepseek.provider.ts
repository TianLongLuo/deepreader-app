import {
  AIProviderInterface,
  AICompletionRequest,
  AICompletionResponse,
  AICompletionStreamChunk,
} from '@/types/ai';
import { AIStreamError } from '@/lib/ai-stream';
import { createChildLogger } from '@/lib/logger';
import { abortableDelay } from '@/server/reading-assistant/cancellation';
import {
  resolveDeepSeekModel,
  resolveDeepSeekReasoningEffort,
  resolveDeepSeekThinking,
} from './deepseek-config';

const log = createChildLogger('deepseek-provider');

class DeepSeekHttpError extends Error {
  readonly code: 'UNAVAILABLE' | 'RATE_LIMITED' | 'FAILED';

  constructor(readonly status: number) {
    super(`DeepSeek API request failed (${status})`);
    this.code = status === 429 ? 'RATE_LIMITED'
      : [401, 402, 403, 404].includes(status) ? 'UNAVAILABLE' : 'FAILED';
  }
}

/** The upstream is untrusted even when its Content-Length is missing or incorrect. */
async function boundedPrivateResponse(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Empty response');
  const decoder = new TextDecoder();
  let text = '', size = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) return text + decoder.decode();
      if ((size += value.byteLength) > 16_384) {
        void reader.cancel().catch(() => {});
        throw new Error('Oversized response');
      }
      text += decoder.decode(value, {stream: true});
    }
  } finally { reader.releaseLock(); }
}

interface DeepSeekConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  maxTokens: number;
  topP: number;
  timeoutMs: number;
  retryCount: number;
}

/**
 * DeepSeek AI Provider implementation.
 * Uses the OpenAI-compatible API format.
 */
export class DeepSeekProvider implements AIProviderInterface {
  readonly providerKey = 'deepseek';
  private config: DeepSeekConfig;

  constructor(config: DeepSeekConfig) {
    this.config = config;
  }

  private get maxAttempts() {
    const retries = this.config.retryCount;
    return Number.isInteger(retries) ? Math.max(0, Math.min(retries, 3)) + 1 : 1;
  }

  async complete(request: AICompletionRequest): Promise<AICompletionResponse> {
    const startTime = Date.now();
    let lastError: Error | null = null;

    const maxAttempts = this.maxAttempts;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        request.signal?.throwIfAborted();
        const response = await this.callApi(request);
        const latencyMs = Date.now() - startTime;

        log.info(
          {
            model: this.config.model,
            attempt,
            latencyMs,
            tokens: response.usage,
          },
          'DeepSeek completion succeeded'
        );

        return {
          ...response,
          latencyMs,
          provider: this.providerKey,
        };
      } catch (error) {
        request.signal?.throwIfAborted();
        lastError = error as Error;
        log.warn(
          { attempt, maxAttempts, error: (error as Error).message },
          'DeepSeek completion attempt failed'
        );

        if (attempt < maxAttempts && this.shouldRetry(error as Error)) {
          const backoffMs = Math.min(750 * Math.pow(2, attempt - 1), 2500);
          await abortableDelay(backoffMs, request.signal);
          continue;
        }

        break;
      }
    }

    throw new Error(
      `DeepSeek completion failed after ${maxAttempts} attempts: ${lastError?.message}`
    );
  }

  async testConnection(): Promise<{
    success: boolean;
    message: string;
    latencyMs: number;
  }> {
    const startTime = Date.now();

    try {
      const response = await this.callApi({
        systemPrompt: 'You are a test assistant.',
        userPrompt: 'Reply with exactly: "Connection successful"',
        maxTokens: 20,
        temperature: 0,
      });

      const latencyMs = Date.now() - startTime;

      return {
        success: true,
        message: `Connected to model ${response.model}. Response: "${response.content.substring(0, 50)}"`,
        latencyMs,
      };
    } catch (error) {
      const latencyMs = Date.now() - startTime;
      const message = this.mapError(error as Error);

      return {
        success: false,
        message,
        latencyMs,
      };
    }
  }

  async *stream(
    request: AICompletionRequest
  ): AsyncIterable<AICompletionStreamChunk> {
    const startTime = Date.now();
    let emittedCharacters = 0;

    const maxAttempts = this.maxAttempts;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      request.signal?.throwIfAborted();

      try {
        for await (const chunk of this.callStreamApi(request)) {
          emittedCharacters += chunk.content.length;
          yield chunk;
        }

        log.info(
          {
            model: resolveDeepSeekModel(this.config.model),
            latencyMs: Date.now() - startTime,
            emittedCharacters,
          },
          'DeepSeek stream completed'
        );
        return;
      } catch (error) {
        request.signal?.throwIfAborted();
        // A reader may already have rendered a prefix; never mix two replies.
        if (emittedCharacters || attempt === maxAttempts || (error instanceof DeepSeekHttpError && error.status === 429)
          || !this.shouldRetry(error as Error)) throw error;
        await abortableDelay(Math.min(750 * 2 ** (attempt - 1), 2500), request.signal);
      }
    }
  }

  /** One bounded, non-redirecting request without the diagnostic/retry path in complete(). */
  async completePrivateJson(request: AICompletionRequest): Promise<string> {
    return (await this.callApi(request, true)).content;
  }

  private async callApi(
    request: AICompletionRequest, privateJson = false,
  ): Promise<Omit<AICompletionResponse, 'latencyMs' | 'provider'>> {
    const url = `${this.config.baseUrl.replace(/\/$/, '')}/chat/completions`;
    const model = resolveDeepSeekModel(this.config.model);

    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      this.config.timeoutMs
    );

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.config.apiKey}`,
        },
        ...(privateJson ? {redirect: 'error' as const, cache: 'no-store' as const} : {}),
        body: JSON.stringify(this.buildPayload(request, false)),
        signal: request.signal ? AbortSignal.any([controller.signal, request.signal]) : controller.signal,
      });

      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        throw new DeepSeekHttpError(response.status);
      }

      const responseText = privateJson ? await boundedPrivateResponse(response) : await response.text();
      const contentType = response.headers.get('content-type') || '';

      if (!contentType.toLowerCase().includes('application/json')) {
        throw new Error('DeepSeek returned a non-JSON response');
      }

      let data: {
        choices?: { message?: { content?: unknown }; finish_reason?: string }[];
        model?: string;
        usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
      } | null;
      try {
        data = JSON.parse(responseText);
      } catch {
        throw new Error('DeepSeek returned invalid JSON');
      }

      if (!data?.choices?.length) {
        throw new Error('DeepSeek API returned no choices');
      }

      if(request.responseFormat==='text'&&data.choices[0]?.finish_reason==='length')throw new AIStreamError('INVALID_OUTPUT','释义未生成完整，请重试');
      const content = data.choices[0]?.message?.content;
      if (typeof content !== 'string' || !content.trim()) {
        throw new Error('DeepSeek API returned empty content');
      }

      return {
        content,
        model: data.model || model,
        usage: data.usage
          ? {
              promptTokens: data.usage.prompt_tokens,
              completionTokens: data.usage.completion_tokens,
              totalTokens: data.usage.total_tokens,
            }
          : undefined,
        raw: JSON.stringify(data),
      };
    } finally {
      controller.abort();
      clearTimeout(timeout);
    }
  }

  private async *callStreamApi(
    request: AICompletionRequest
  ): AsyncIterable<AICompletionStreamChunk> {
    const url = `${this.config.baseUrl.replace(/\/$/, '')}/chat/completions`;
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      this.config.timeoutMs
    );

    const signal = request.signal ? AbortSignal.any([controller.signal, request.signal]) : controller.signal;
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      signal.throwIfAborted();
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          Authorization: `Bearer ${this.config.apiKey}`,
        },
        body: JSON.stringify(this.buildPayload(request, true)),
        signal,
      });

      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        throw new DeepSeekHttpError(response.status);
      }

      if (!response.body) {
        throw new Error('DeepSeek stream returned no response body');
      }

      reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        signal.throwIfAborted();
        const { done, value } = await reader.read();
        buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = done ? '' : lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const raw = trimmed.slice(5).trim();
          if (!raw) continue;
          // Some gateways keep the connection alive after the completion ends.
          if (raw === '[DONE]') return;

          let data;
          try {
            data = JSON.parse(raw);
          } catch {
            continue;
          }

          if (data?.error) throw new Error('DeepSeek reported an upstream stream error');
          if(request.responseFormat==='text'&&data?.choices?.[0]?.finish_reason==='length')throw new AIStreamError('INVALID_OUTPUT','释义未生成完整，请重试');
          const content = data?.choices?.[0]?.delta?.content;
          if (typeof content === 'string' && content) yield { content };
        }

        if (done) return;
      }
    } finally {
      controller.abort();
      clearTimeout(timeout);
      await reader?.cancel().catch(() => {});
      reader?.releaseLock();
    }
  }

  private buildPayload(request: AICompletionRequest, stream: boolean) {
    const wantsJson =
      request.responseFormat!=='text'&&(request.systemPrompt.toLowerCase().includes('json') ||
      request.userPrompt.toLowerCase().includes('json'));

    const reasoningEffort = resolveDeepSeekReasoningEffort(this.config.model);

    return {
      model: resolveDeepSeekModel(this.config.model),
      messages: [
        { role: 'system', content: request.systemPrompt },
        { role: 'user', content: request.userPrompt },
      ],
      temperature: request.temperature ?? this.config.temperature,
      max_tokens: request.maxTokens ?? this.config.maxTokens,
      top_p: request.topP ?? this.config.topP,
      stream,
      thinking: resolveDeepSeekThinking(this.config.model),
      ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
      ...(wantsJson ? { response_format: { type: 'json_object' } } : {}),
    };
  }

  private mapError(error: Error): string {
    if (error.name === 'AbortError') {
      return `Connection timed out after ${this.config.timeoutMs}ms`;
    }
    const status = error instanceof DeepSeekHttpError ? error.status : undefined;
    if (status === 401) {
      return 'Authentication failed: Invalid API key';
    }
    if (status === 403) {
      return 'Access denied: Check API key permissions';
    }
    if (status === 404) {
      return 'Model not found: Check model name and base URL';
    }
    if (status === 429) {
      return 'Rate limited: Too many requests';
    }
    if (status === 402) {
      return 'Insufficient balance: Check DeepSeek billing';
    }
    if (status !== undefined && status >= 500) {
      return 'Server error: DeepSeek API is temporarily unavailable';
    }
    if (
      error.message.includes('non-JSON response') ||
      error.message.includes('invalid JSON') ||
      error.message.includes('empty content')
    ) {
      return 'DeepSeek returned an invalid upstream response. Please retry in a moment.';
    }
    if (error.message.includes('fetch') || error.message.includes('ECONNREFUSED')) {
      return 'Connection failed: Check base URL and network connectivity';
    }
    return `Connection error: ${error.message}`;
  }

  private shouldRetry(error: Error): boolean {
    if (error instanceof DeepSeekHttpError) {
      return error.status === 429 || error.status >= 500;
    }
    if (error.name === 'AbortError') {
      return true;
    }

    return (
      error.message.includes('empty content') ||
      error.message.includes('fetch') ||
      error.message.includes('ECONNREFUSED')
    );
  }
}
