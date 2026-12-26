import { describe, expect, it } from 'vitest';
import {
  validateChatRequest,
  errorResponse,
  emptyConversationState,
  MAX_USER_MESSAGE_LENGTH,
} from '../src/Contracts/index.js';

function validRequest(overrides: Record<string, unknown> = {}) {
  return {
    request_id: 'req-1',
    conversation_id: null,
    tenant_id: 'konturbiz-test',
    channel: 'web',
    user_message: 'Здравствуйте!',
    consent_state: {},
    locale: 'ru',
    ...overrides,
  };
}

describe('ChatRequest validation (ТЗ 4.2)', () => {
  it('принимает корректный запрос', () => {
    expect(validateChatRequest(validRequest()).ok).toBe(true);
  });

  it('отклоняет запрос без request_id', () => {
    const r = validateChatRequest(validRequest({ request_id: undefined }));
    expect(r.ok).toBe(false);
    expect(r.error_code).toBe('E_VALIDATION');
  });

  it('отклоняет пустое user_message', () => {
    const r = validateChatRequest(validRequest({ user_message: '   ' }));
    expect(r.ok).toBe(false);
    expect(r.error_code).toBe('E_VALIDATION');
  });

  it('отклоняет слишком длинное сообщение', () => {
    const r = validateChatRequest(
      validRequest({ user_message: 'a'.repeat(MAX_USER_MESSAGE_LENGTH + 1) }),
    );
    expect(r.ok).toBe(false);
    expect(r.error_code).toBe('E_VALIDATION');
  });

  it('отклоняет неизвестный канал', () => {
    const r = validateChatRequest(validRequest({ channel: 'fax' }));
    expect(r.ok).toBe(false);
    expect(r.error_code).toBe('E_VALIDATION');
  });

  it('отклоняет отсутствующий consent_state', () => {
    const r = validateChatRequest(validRequest({ consent_state: undefined }));
    expect(r.ok).toBe(false);
    expect(r.error_code).toBe('E_VALIDATION');
  });

  it('разрешает conversation_id = null и строку', () => {
    expect(validateChatRequest(validRequest({ conversation_id: null })).ok).toBe(true);
    expect(validateChatRequest(validRequest({ conversation_id: 'conv-123' })).ok).toBe(true);
  });

  it('errorResponse не раскрывает внутренности', () => {
    const resp = errorResponse('E_VALIDATION', 'Запрос не прошёл проверку.', {});
    expect(resp.ok).toBe(false);
    expect(resp.error_code).toBe('E_VALIDATION');
    expect(resp.lead_form).toBeNull();
    expect(resp.recommendations).toEqual([]);
    expect(resp.message).not.toMatch(/prompt|секрет|token/i);
  });

  it('emptyConversationState создаёт чистое состояние', () => {
    const s = emptyConversationState('2026-12-26T00:00:00Z');
    expect(s.stage).toBe('new');
    expect(s.lead_consent).toBe(false);
    expect(s.asked_questions).toEqual([]);
  });
});
