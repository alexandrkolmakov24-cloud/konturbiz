/**
 * CLI-адаптер: вызов Core без сайта и браузера (приёмочный тест A.1).
 * Примеры:
 *   node dist/cli.js "Чем отличается Эльба от Диадок?"
 *   node dist/cli.js "Сколько стоит сайт?" --pretty
 */
import { createApp } from './index.js';
import type { ChatRequest } from './Contracts/index.js';

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const pretty = args.includes('--pretty');
  const message = args.filter((a) => !a.startsWith('--')).join(' ').trim();

  if (!message) {
    console.error('Использование: node dist/cli.js "<сообщение>" [--pretty]');
    process.exit(2);
  }

  const app = createApp();
  const request: ChatRequest = {
    request_id: `cli-${Date.now()}`,
    conversation_id: null,
    tenant_id: 'konturbiz',
    channel: 'internal',
    user_message: message,
    conversation_state: null,
    page_context: null,
    company_context: null,
    consent_state: {},
    locale: 'ru',
  };

  const response = await app.orchestrator.handle(request);

  if (pretty) {
    console.log(`intent      : ${response.intent}`);
    console.log(`stage       : ${response.stage}`);
    console.log(`actions     : ${response.actions.map((a) => a.type).join(', ') || '-'}`);
    console.log(`lead_form   : ${response.lead_form ? 'показана (' + response.lead_form.reason + ')' : 'нет'}`);
    console.log(`recs        : ${response.recommendations.map((r) => r.product_id).join(', ') || '-'}`);
    console.log(`knowledge   : ${[...new Set(response.knowledge_refs.map((r) => r.record_id))].join(', ') || '-'}`);
    console.log('---');
    console.log(response.message);
  } else {
    console.log(JSON.stringify(response, null, 2));
  }

  process.exit(response.ok ? 0 : 1);
}

void main();
