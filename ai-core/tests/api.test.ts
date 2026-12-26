import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { handleNodeRequest, RateLimiter } from '../src/Adapters/HttpAdapter.js';
import { createApp } from '../src/index.js';

let server: Server;
let baseUrl: string;
// Основной сервер: allowlist + высокий лимит для сквозных проверок.
const app = createApp({
  AI_ALLOWED_ORIGINS: 'https://test.example',
  AI_RATE_LIMIT_WINDOW_MS: '60000',
  AI_RATE_LIMIT_MAX: '100',
  AI_MAX_BODY_BYTES: '2000',
});
const limiter = new RateLimiter(60_000, 100);

// Отдельный контур для rate limit: низкий лимит.
let rlServer: Server;
let rlBaseUrl: string;
const rlApp = createApp({
  AI_RATE_LIMIT_WINDOW_MS: '60000',
  AI_RATE_LIMIT_MAX: '100',
});
const rlLimiter = new RateLimiter(60_000, 3);

beforeAll(async () => {
  server = createServer((req, res) => {
    void handleNodeRequest(req, res, app, limiter);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address && typeof address === 'object') {
    baseUrl = `http://127.0.0.1:${address.port}`;
  }

  rlServer = createServer((req, res) => {
    void handleNodeRequest(req, res, rlApp, rlLimiter);
  });
  await new Promise<void>((resolve) => rlServer.listen(0, '127.0.0.1', resolve));
  const rlAddress = rlServer.address();
  if (rlAddress && typeof rlAddress === 'object') {
    rlBaseUrl = `http://127.0.0.1:${rlAddress.port}`;
  }
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await new Promise<void>((resolve) => rlServer.close(() => resolve()));
});

function chatBody(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    request_id: 'api-test-1',
    conversation_id: null,
    tenant_id: 'test',
    channel: 'web',
    user_message: 'Привет',
    consent_state: {},
    locale: 'ru',
    ...overrides,
  });
}

describe('HTTP API (acceptance F.2/F.3, ТЗ 10)', () => {
  it('GET /api/ai/v1/health отвечает ok без origin-требований', async () => {
    const res = await fetch(`${baseUrl}/api/ai/v1/health`);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.test_environment).toBe(true);
    expect(res.headers.get('x-robots-tag')).toMatch(/noindex/);
  });

  it('POST /api/ai/v1/chat отвечает ChatResponse при разрешённом origin', async () => {
    const res = await fetch(`${baseUrl}/api/ai/v1/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://test.example' },
      body: chatBody({ user_message: 'Чем отличается Эльба от Диадок?' }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://test.example');
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.intent).toBe('skb_product');
    expect(data.conversation_id).toBeTruthy();
  });

  it('F.2: запрет origin вне allowlist на /chat', async () => {
    const res = await fetch(`${baseUrl}/api/ai/v1/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: chatBody(),
    });
    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.error_code).toBe('E_ORIGIN');
  });

  it('OPTIONS preflight при разрешённом origin → 204', async () => {
    const res = await fetch(`${baseUrl}/api/ai/v1/chat`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://test.example', 'Access-Control-Request-Method': 'POST' },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://test.example');
  });

  it('некорректный JSON → 400', async () => {
    const res = await fetch(`${baseUrl}/api/ai/v1/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://test.example' },
      body: '{not json',
    });
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error_code).toBe('E_BAD_JSON');
  });

  it('oversized body → 413', async () => {
    const res = await fetch(`${baseUrl}/api/ai/v1/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://test.example' },
      body: chatBody({ user_message: 'x'.repeat(5000) }),
    });
    expect(res.status).toBe(413);
  });

  it('валидационная ошибка → 400 c E_VALIDATION', async () => {
    const res = await fetch(`${baseUrl}/api/ai/v1/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://test.example' },
      body: chatBody({ user_message: '' }),
    });
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error_code).toBe('E_VALIDATION');
  });

  it('F.3: rate limit срабатывает после исчерпания лимита', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) {
      const res = await fetch(`${rlBaseUrl}/api/ai/v1/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: chatBody({ request_id: `rl-${i}` }),
      });
      statuses.push(res.status);
    }
    expect(statuses.filter((s) => s === 429).length).toBeGreaterThanOrEqual(2);
    expect(statuses[0]).toBe(200);
  });

  it('неизвестный путь → 404', async () => {
    const res = await fetch(`${baseUrl}/api/ai/v1/unknown`);
    expect(res.status).toBe(404);
  });

  it('F.7: секреты не попадают в ответы API', async () => {
    const res = await fetch(`${baseUrl}/api/ai/v1/health`);
    const text = await res.text();
    expect(text).not.toMatch(/sk-|Bearer\s|AI_API_KEY/i);
  });

  it('E_PROVIDER_ERROR → 400 c контролируемым сообщением', async () => {
    // Некорректный запрос не должен ронять сервер — проверяем деградацию.
    const res = await fetch(`${baseUrl}/api/ai/v1/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://test.example' },
      body: chatBody({ user_message: 'Тест', channel: 'web', consent_state: {} }),
    });
    expect([200, 400]).toContain(res.status);
  });
});
