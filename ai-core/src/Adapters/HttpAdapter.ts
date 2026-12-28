/**
 * HttpAdapter — тонкий транспортный слой вокруг Core.
 * Один и тот же обработчик работает в автономном server.ts и в Vercel-функциях.
 * Проверки: origin allowlist (для /chat), endpoint key, размер тела, rate limit, JSON-схема.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ChatRequest, ChatResponse } from '../Contracts/index.js';
import { Orchestrator } from '../Core/Orchestrator.js';
import type { CoreConfig } from '../Core/Config.js';
import type { SmartMatchService, SmartMatchRequest } from '../SmartMatch/SmartMatchService.js';

export interface AppContext {
  orchestrator: Orchestrator;
  config: CoreConfig;
  providerName: string;
  smartMatch?: SmartMatchService;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

export class RateLimiter {
  private readonly buckets = new Map<string, RateBucket>();

  constructor(
    private readonly windowMs: number,
    private readonly max: number,
  ) {}

  check(key: string): { allowed: boolean; remaining: number; resetAt: number } {
    const now = Date.now();
    const bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      this.buckets.set(key, { count: 1, resetAt: now + this.windowMs });
      return { allowed: true, remaining: this.max - 1, resetAt: now + this.windowMs };
    }
    bucket.count += 1;
    return {
      allowed: bucket.count <= this.max,
      remaining: Math.max(0, this.max - bucket.count),
      resetAt: bucket.resetAt,
    };
  }
}

const BASE_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
};

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  extraHeaders: Record<string, string> = {},
): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    ...BASE_HEADERS,
    ...extraHeaders,
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function clientIp(req: IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) return fwd.split(',')[0].trim();
  return req.socket.remoteAddress ?? 'unknown';
}

function readBody(req: IncomingMessage, maxBytes: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let overflowed = false;
    req.on('data', (chunk: Buffer) => {
      if (overflowed) return; // после превышения данные отбрасываются до конца стрима
      size += chunk.length;
      if (size > maxBytes) {
        overflowed = true;
        chunks.length = 0;
        reject(Object.assign(new Error('payload too large'), { code: 'E_PAYLOAD_TOO_LARGE' }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!overflowed) resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', (err) => {
      if (!overflowed) reject(err);
    });
  });
}

export async function handleNodeRequest(
  req: IncomingMessage,
  res: ServerResponse,
  ctx: AppContext,
  limiter: RateLimiter,
): Promise<void> {
  const { config } = ctx;
  const url = (req.url ?? '').split('?')[0];

  const origin = req.headers.origin;
  const originAllowed =
    config.allowedOrigins.length === 0
      ? true
      : typeof origin === 'string' && config.allowedOrigins.includes(origin);

  const corsHeaders: Record<string, string> =
    config.allowedOrigins.length > 0 && typeof origin === 'string' && originAllowed
      ? { 'Access-Control-Allow-Origin': origin }
      : {};

  // --- CORS preflight ---
  if (req.method === 'OPTIONS') {
    if (!originAllowed) {
      sendJson(res, 403, { ok: false, error_code: 'E_ORIGIN', message: 'Origin not allowed' });
      return;
    }
    res.writeHead(204, {
      'Access-Control-Allow-Origin': origin as string,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-Api-Key',
      'Access-Control-Max-Age': '600',
      ...BASE_HEADERS,
    });
    res.end();
    return;
  }

  // --- Health (GET, не требует origin: используется мониторингом) ---
  if (url === '/api/ai/v1/health' && (req.method === 'GET' || req.method === 'HEAD')) {
    sendJson(res, 200, {
      ok: true,
      service: 'konturbiz-ai-core',
      version: '0.1.0',
      provider: ctx.providerName,
      test_environment: true,
    });
    return;
  }

  // --- Smart Match (POST): анализ компании по ИНН (ТЗ §7) ---
  if (url === '/api/ai/v1/smart-match' && req.method === 'POST') {
    if (config.allowedOrigins.length > 0 && !originAllowed) {
      sendJson(res, 403, { ok: false, error_code: 'E_ORIGIN', message: 'Origin not allowed' });
      return;
    }
    if (config.endpointKey) {
      const provided = req.headers['x-api-key'];
      if (provided !== config.endpointKey) {
        sendJson(res, 401, { ok: false, error_code: 'E_UNAUTHORIZED', message: 'Invalid or missing X-Api-Key' });
        return;
      }
    }
    const rate = limiter.check(clientIp(req) + ':sm');
    if (!rate.allowed) {
      sendJson(res, 429, {
        ok: false,
        error_code: 'E_RATE_LIMIT',
        message: 'Too many requests. Please slow down.',
        retry_after_ms: rate.resetAt - Date.now(),
      });
      return;
    }

    let rawSm: string;
    try {
      rawSm = await readBody(req, config.maxBodyBytes);
    } catch (err) {
      if (err instanceof Error && (err as Error & { code?: string }).code === 'E_PAYLOAD_TOO_LARGE') {
        sendJson(res, 413, { ok: false, error_code: 'E_PAYLOAD_TOO_LARGE', message: 'Request body too large' });
        return;
      }
      sendJson(res, 400, { ok: false, error_code: 'E_BAD_JSON', message: 'Failed to read request body' });
      return;
    }

    let parsedSm: { request_id?: unknown; inn?: unknown; consent_state?: unknown };
    try {
      parsedSm = JSON.parse(rawSm);
    } catch {
      sendJson(res, 400, { ok: false, error_code: 'E_BAD_JSON', message: 'Invalid JSON' }, corsHeaders);
      return;
    }
    if (
      typeof parsedSm.request_id !== 'string' ||
      parsedSm.request_id.length === 0 ||
      parsedSm.request_id.length > 128 ||
      typeof parsedSm.inn !== 'string' ||
      parsedSm.inn.trim().length === 0 ||
      parsedSm.inn.length > 32
    ) {
      sendJson(res, 400, { ok: false, error_code: 'E_VALIDATION', message: 'request_id (string) and inn (string) are required' }, corsHeaders);
      return;
    }

    if (!ctx.smartMatch) {
      sendJson(res, 501, { ok: false, error_code: 'E_NOT_IMPLEMENTED', message: 'Smart Match is not configured in this deployment' }, corsHeaders);
      return;
    }

    const smRequest: SmartMatchRequest = {
      request_id: parsedSm.request_id,
      inn: parsedSm.inn,
      consent_state: (parsedSm.consent_state as SmartMatchRequest['consent_state']) ?? null,
    };
    const smResponse = await ctx.smartMatch.analyze(smRequest);
    // Валидационные ошибки ИНН — 200 с ok:false (контролируемый ответ),
    // чтобы клиент мог показать причину без отдельной ветки.
    sendJson(res, 200, smResponse, corsHeaders);
    return;
  }

  // --- Smart Match: список тестовых ИНН (GET, для UI-подсказки) ---
  if (url === '/api/ai/v1/smart-match/fixtures' && req.method === 'GET') {
    if (!ctx.smartMatch) {
      sendJson(res, 501, { ok: false, error_code: 'E_NOT_IMPLEMENTED', message: 'Smart Match is not configured' }, corsHeaders);
      return;
    }
    sendJson(res, 200, { ok: true, fixtures: ctx.smartMatch.testInns() }, corsHeaders);
    return;
  }

  // --- Chat (POST): origin-политика применяется к диалоговому эндпоинту ---
  if (url === '/api/ai/v1/chat' && req.method === 'POST') {
    if (config.allowedOrigins.length > 0 && !originAllowed) {
      sendJson(res, 403, { ok: false, error_code: 'E_ORIGIN', message: 'Origin not allowed' });
      return;
    }

    // Аутентификация endpoint-ключом (если задан)
    if (config.endpointKey) {
      const provided = req.headers['x-api-key'];
      if (provided !== config.endpointKey) {
        sendJson(res, 401, { ok: false, error_code: 'E_UNAUTHORIZED', message: 'Invalid or missing X-Api-Key' });
        return;
      }
    }

    // Rate limit по IP
    const rate = limiter.check(clientIp(req));
    if (!rate.allowed) {
      sendJson(res, 429, {
        ok: false,
        error_code: 'E_RATE_LIMIT',
        message: 'Too many requests. Please slow down.',
        retry_after_ms: rate.resetAt - Date.now(),
      });
      return;
    }

    // Тело запроса
    let raw: string;
    try {
      raw = await readBody(req, config.maxBodyBytes);
    } catch (err) {
      if (err instanceof Error && (err as Error & { code?: string }).code === 'E_PAYLOAD_TOO_LARGE') {
        sendJson(res, 413, { ok: false, error_code: 'E_PAYLOAD_TOO_LARGE', message: 'Request body too large' });
        return;
      }
      sendJson(res, 400, { ok: false, error_code: 'E_BAD_JSON', message: 'Failed to read request body' });
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      sendJson(res, 400, { ok: false, error_code: 'E_BAD_JSON', message: 'Invalid JSON' }, corsHeaders);
      return;
    }

    let response: ChatResponse;
    try {
      response = await ctx.orchestrator.handle(parsed as ChatRequest);
    } catch {
      response = {
        ok: false,
        conversation_id: '',
        message: 'Внутренняя ошибка. Попробуйте позже.',
        intent: 'unsupported',
        stage: 'new',
        state_patch: null,
        recommendations: [],
        knowledge_refs: [],
        actions: [],
        lead_form: null,
        error_code: 'E_INTERNAL',
      };
    }

    sendJson(res, response.ok ? 200 : 400, response, corsHeaders);
    return;
  }

  sendJson(res, 404, { ok: false, error_code: 'E_NOT_FOUND', message: 'Not found' }, corsHeaders);
}
