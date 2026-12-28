/**
 * Vercel serverless function: POST /api/smart-match (+ GET /api/smart-match → fixtures)
 * Корень проекта Vercel = ai-core/. Тот же обработчик, что и в server.ts.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from '../src/index.js';
import { handleNodeRequest, RateLimiter } from '../src/Adapters/HttpAdapter.js';

let app: ReturnType<typeof createApp> | null = null;
let limiter: RateLimiter | null = null;

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  if (!app) {
    app = createApp();
    limiter = new RateLimiter(app.config.rateLimitWindowMs, app.config.rateLimitMax);
  }
  void handleNodeRequest(req, res, app, limiter as RateLimiter);
}
