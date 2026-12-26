/**
 * Конфигурация AI Core. Все значения — из переменных окружения;
 * секреты в репозитории не хранятся.
 */

export interface CoreConfig {
  provider: 'mock' | 'openai-compat';
  model: string;
  apiKey: string;
  baseUrl: string;
  timeoutMs: number;
  maxOutputTokens: number;
  temperature: number;
  knowledgePathOverride: string | null;
  storagePath: string | null;
  conversationTtlMs: number;
  allowedOrigins: string[];
  endpointKey: string | null;
  rateLimitWindowMs: number;
  rateLimitMax: number;
  maxBodyBytes: number;
  port: number;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
}

type Env = Record<string, string | undefined>;

function int(env: Env, key: string, fallback: number): number {
  const raw = env[key];
  if (!raw) return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function float(env: Env, key: string, fallback: number): number {
  const raw = env[key];
  if (!raw) return fallback;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? n : fallback;
}

export function loadConfig(env: Env = process.env): CoreConfig {
  const providerRaw = (env.AI_PROVIDER ?? 'mock').trim().toLowerCase();
  const provider: CoreConfig['provider'] =
    providerRaw === 'openai-compat' || providerRaw === 'openai' ? 'openai-compat' : 'mock';

  const apiKey = (env.AI_API_KEY ?? '').trim();
  // Без ключа реальный провайдер невозможен — принудительный mock-режим (демо).
  const effectiveProvider: CoreConfig['provider'] =
    provider === 'openai-compat' && apiKey.length === 0 ? 'mock' : provider;

  const allowedOrigins = (env.AI_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const logLevelRaw = (env.AI_LOG_LEVEL ?? 'info').trim().toLowerCase();
  const logLevel: CoreConfig['logLevel'] =
    logLevelRaw === 'debug' || logLevelRaw === 'warn' || logLevelRaw === 'error'
      ? (logLevelRaw as CoreConfig['logLevel'])
      : 'info';

  return {
    provider: effectiveProvider,
    model: (env.AI_MODEL ?? 'gpt-4o-mini').trim(),
    apiKey,
    baseUrl: (env.AI_BASE_URL ?? 'https://api.openai.com/v1').trim().replace(/\/+$/, ''),
    timeoutMs: int(env, 'AI_TIMEOUT_MS', 30000),
    maxOutputTokens: int(env, 'AI_MAX_OUTPUT_TOKENS', 600),
    temperature: float(env, 'AI_TEMPERATURE', 0.3),
    knowledgePathOverride: (env.AI_KNOWLEDGE_PATH ?? '').trim() || null,
    storagePath: (env.AI_STORAGE_PATH ?? '').trim() || null,
    conversationTtlMs: int(env, 'AI_CONVERSATION_TTL_MS', 3_600_000),
    allowedOrigins,
    endpointKey: (env.AI_ENDPOINT_KEY ?? '').trim() || null,
    rateLimitWindowMs: int(env, 'AI_RATE_LIMIT_WINDOW_MS', 60_000),
    rateLimitMax: int(env, 'AI_RATE_LIMIT_MAX', 30),
    maxBodyBytes: int(env, 'AI_MAX_BODY_BYTES', 65_536),
    port: int(env, 'AI_PORT', 8787),
    logLevel,
  };
}
