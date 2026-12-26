/**
 * Vercel serverless function: POST /api/chat
 * Корень проекта Vercel = ai-core/. Один и тот же обработчик, что и в server.ts.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from '../src/index.js';
import { handleNodeRequest, RateLimiter } from '../src/Adapters/HttpAdapter.js';

// Тёплый инстанс между вызовами (память диалогов живёт в пределах инстанса;
// состояние также восстанавливается из conversation_state запроса).
let app: ReturnType<typeof createApp> | null = null;
let limiter: RateLimiter | null = null;

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  if (!app) {
    app = createApp();
    limiter = new RateLimiter(app.config.rateLimitWindowMs, app.config.rateLimitMax);
  }
  void handleNodeRequest(req, res, app, limiter as RateLimiter);
}
