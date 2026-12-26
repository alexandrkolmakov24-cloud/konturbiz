/**
 * OpenAICompatProvider — любой OpenAI-совместимый Chat Completions API
 * (OpenAI, OpenRouter, Gemini OpenAI-compat, GLM и т.д.).
 * URL/ключ/модель — из конфигурации (env). Таймаут и обработка ошибок обязательны.
 */
import type { LLMProvider, LLMRequest, LLMResult } from './types.js';
import { ProviderError, ProviderTimeoutError } from './types.js';

export interface OpenAICompatOptions {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
  maxOutputTokens: number;
  temperature: number;
}

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: string } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  error?: { message?: string };
}

export class OpenAICompatProvider implements LLMProvider {
  readonly name = 'openai-compat';
  private readonly options: OpenAICompatOptions;

  constructor(options: OpenAICompatOptions) {
    this.options = options;
  }

  async complete(request: LLMRequest): Promise<LLMResult> {
    const url = `${this.options.baseUrl}/chat/completions`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.options.timeoutMs);

    try {
      const response = await fetch(url, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.options.apiKey}`,
        },
        body: JSON.stringify({
          model: this.options.model,
          messages: request.messages,
          max_tokens: request.maxTokens ?? this.options.maxOutputTokens,
          temperature: request.temperature ?? this.options.temperature,
        }),
      });

      if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new ProviderError(`provider HTTP ${response.status}: ${body.slice(0, 300)}`);
      }

      const data = (await response.json()) as ChatCompletionResponse;
      if (data.error?.message) {
        throw new ProviderError(`provider error: ${data.error.message.slice(0, 300)}`);
      }
      const text = data.choices?.[0]?.message?.content?.trim();
      if (!text) {
        throw new ProviderError('provider returned empty completion');
      }
      return {
        text,
        usage: {
          input: data.usage?.prompt_tokens ?? 0,
          output: data.usage?.completion_tokens ?? 0,
        },
      };
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      if (err instanceof Error && err.name === 'AbortError') throw new ProviderTimeoutError();
      throw new ProviderError(err instanceof Error ? err.message : 'unknown provider error');
    } finally {
      clearTimeout(timer);
    }
  }
}
