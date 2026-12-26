/**
 * LLM-провайдеры. Интерфейс позволяет заменять провайдера без изменения
 * Knowledge/Conversation/Router. Ключи — только из env.
 */
import type { Product } from '../Knowledge/Catalog.js';
import type { ConversationState, Intent } from '../Contracts/index.js';

export interface LLMMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LLMRequest {
  messages: LLMMessage[];
  maxTokens?: number;
  temperature?: number;
  /** Структурный контекст для детерминированных провайдеров (mock); внешние провайдеры игнорируют. */
  meta?: {
    intent: Intent;
    products: Product[];
    state: ConversationState;
    user_message: string;
  };
}

export interface LLMResult {
  text: string;
  usage?: { input: number; output: number };
}

export interface LLMProvider {
  readonly name: string;
  complete(request: LLMRequest): Promise<LLMResult>;
}

export class ProviderTimeoutError extends Error {
  constructor() {
    super('LLM provider timeout');
    this.name = 'ProviderTimeoutError';
  }
}

export class ProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProviderError';
  }
}
