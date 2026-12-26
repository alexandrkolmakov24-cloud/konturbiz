/**
 * Автономный HTTP-сервер тестового контура.
 * Запуск: AI_PROVIDER=mock npm start  (демо без ключей)
 *         AI_PROVIDER=openai-compat AI_API_KEY=... npm start
 */
import { createServer } from 'node:http';
import { createApp } from './index.js';
import { handleNodeRequest, RateLimiter } from './Adapters/HttpAdapter.js';

const app = createApp();
const limiter = new RateLimiter(app.config.rateLimitWindowMs, app.config.rateLimitMax);

const server = createServer((req, res) => {
  void handleNodeRequest(req, res, app, limiter);
});

server.listen(app.config.port, () => {
  console.log(`[konturbiz-ai-core] TEST CONTOUR`);
  console.log(`  provider : ${app.provider.name}${app.provider.name === 'mock' ? ' (демо-режим без LLM)' : ''}`);
  console.log(`  endpoint : http://127.0.0.1:${app.config.port}/api/ai/v1/chat`);
  console.log(`  health   : http://127.0.0.1:${app.config.port}/api/ai/v1/health`);
  console.log(`  storage  : ${app.config.storagePath ? `file:${app.config.storagePath}` : 'memory (TTL ' + Math.round(app.config.conversationTtlMs / 60000) + ' min)'}`);
  console.log(`  catalog  : готов`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
