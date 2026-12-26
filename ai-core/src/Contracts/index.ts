/**
 * KONTURBIZ AI Core — единые контракты (ТЗ v1.2, раздел 4.2).
 * Модуль не зависит от канала, транспорта и провайдера LLM.
 */

export type Channel = 'web' | 'parser' | 'telegram' | 'max' | 'crm' | 'internal';

export type Intent =
  | 'greeting'
  | 'own_service'
  | 'skb_product'
  | 'company_analysis'
  | 'pricing'
  | 'objection'
  | 'lead_request'
  | 'general_business_question'
  | 'unsupported';

export type ConversationStage =
  | 'new'
  | 'need_discovery'
  | 'solution_hypothesis'
  | 'recommendation'
  | 'lead_qualification'
  | 'closed';

export type Topic = 'own_service' | 'skb_product' | 'company_analysis' | 'general';

export type KnowledgeRecordStatus =
  | 'draft'
  | 'verified'
  | 'stale'
  | 'conflict'
  | 'deprecated';

/** Каталожный статус жизненного цикла записи (ТЗ v1.2, раздел 6.1). */
export type CatalogLifecycleStatus =
  | 'ACTIVE'
  | 'DRAFT'
  | 'NEEDS_CONFIRMATION'
  | 'SUSPENDED'
  | 'DEPRECATED'
  | 'ARCHIVED';

/**
 * Цели обработки и согласия (ТЗ v1.2, раздел 8).
 * Проектное разделение целей; ввод ИНН сам по себе не является согласием
 * на рекламу или передачу данных партнёрам.
 */
export interface ConsentState {
  /** C1 — обработка данных для Smart Match */
  c1_smart_match?: boolean;
  /** C2 — сохранение результата в карточке клиента */
  c2_save_card?: boolean;
  /** C3 — передача данных конкретному партнёру */
  c3_partner_transfer?: boolean;
  /** C4 — обратная связь */
  c4_callback?: boolean;
  /** C5 — рекламные и информационные сообщения */
  c5_marketing?: boolean;
  /** C6 — дополнительное обогащение и повторные проверки */
  c6_enrichment?: boolean;
}

export interface PageContext {
  url?: string;
  title?: string;
  topic?: string;
  [key: string]: unknown;
}

/** Контекст компании; используется Smart Match на Этапе 5. */
export interface CompanyContext {
  inn?: string;
  name?: string;
  source?: string;
  fetched_at?: string;
  [key: string]: unknown;
}

/** Структурированное состояние диалога — не только сырые реплики. */
export interface ConversationState {
  stage: ConversationStage;
  topic: Topic | null;
  /** Факты, сообщённые пользователем или подтверждённые источниками. */
  known_facts: Record<string, string>;
  /** Гипотезы о потребности; требуют уточнения у клиента. */
  hypotheses: string[];
  /** Вопросы, уже заданные консультантом (для запрета повторов). */
  asked_questions: string[];
  recommended_product_ids: string[];
  /** Явное согласие на связь/заявку в рамках диалога. */
  lead_consent: boolean;
  updated_at: string;
}

export interface KnowledgeRef {
  record_id: string;
  source_id: string;
  url_or_path: string;
  checked_at: string;
  knowledge_status: KnowledgeRecordStatus;
  commercial_status?: string;
}

export interface Recommendation {
  product_id: string;
  name: string;
  brand_owner: 'KONTURBIZ' | 'SKB_KONTUR';
  /** Объяснение основания рекомендации. */
  rationale: string;
  /** false — точные коммерческие условия не раскрываются. */
  commercial_available: boolean;
  knowledge_refs: KnowledgeRef[];
}

export type ActionType =
  | 'ask_one_question'
  | 'show_recommendations'
  | 'offer_contact'
  | 'confirm_consent'
  | 'switch_topic';

export interface Action {
  type: ActionType;
  payload?: Record<string, unknown>;
}

export interface LeadForm {
  reason: 'explicit_request' | 'explicit_consent';
  fields: string[];
  privacy_note: string;
}

/** Входящий запрос (ТЗ v1.2, раздел 4.2). */
export interface ChatRequest {
  request_id: string;
  conversation_id: string | null;
  tenant_id: string;
  channel: Channel;
  user_message: string;
  conversation_state?: ConversationState | null;
  page_context?: PageContext | null;
  company_context?: CompanyContext | null;
  consent_state: ConsentState;
  locale: string;
}

/** Исходящий ответ (ТЗ v1.2, раздел 4.2). */
export interface ChatResponse {
  ok: boolean;
  conversation_id: string;
  message: string;
  intent: Intent;
  stage: ConversationStage;
  state_patch: Partial<ConversationState> | null;
  recommendations: Recommendation[];
  knowledge_refs: KnowledgeRef[];
  actions: Action[];
  lead_form: LeadForm | null;
  error_code: ErrorCode | null;
}

export type ErrorCode =
  | 'E_VALIDATION'
  | 'E_RATE_LIMIT'
  | 'E_ORIGIN'
  | 'E_UNAUTHORIZED'
  | 'E_BAD_JSON'
  | 'E_PAYLOAD_TOO_LARGE'
  | 'E_PROVIDER_TIMEOUT'
  | 'E_PROVIDER_ERROR'
  | 'E_INTERNAL';

export const CHANNELS: readonly Channel[] = [
  'web',
  'parser',
  'telegram',
  'max',
  'crm',
  'internal',
];

export const MAX_USER_MESSAGE_LENGTH = 4000;

export function emptyConversationState(now: string): ConversationState {
  return {
    stage: 'new',
    topic: null,
    known_facts: {},
    hypotheses: [],
    asked_questions: [],
    recommended_product_ids: [],
    lead_consent: false,
    updated_at: now,
  };
}

export interface ValidationResult {
  ok: boolean;
  error_code?: ErrorCode;
  error_message?: string;
}

export function validateChatRequest(req: unknown): ValidationResult {
  if (typeof req !== 'object' || req === null) {
    return { ok: false, error_code: 'E_VALIDATION', error_message: 'request must be an object' };
  }
  const r = req as Record<string, unknown>;
  if (typeof r.request_id !== 'string' || r.request_id.length === 0 || r.request_id.length > 128) {
    return { ok: false, error_code: 'E_VALIDATION', error_message: 'request_id is required (1..128 chars)' };
  }
  if (typeof r.user_message !== 'string' || r.user_message.trim().length === 0) {
    return { ok: false, error_code: 'E_VALIDATION', error_message: 'user_message is required and must not be empty' };
  }
  if (r.user_message.length > MAX_USER_MESSAGE_LENGTH) {
    return { ok: false, error_code: 'E_VALIDATION', error_message: `user_message exceeds ${MAX_USER_MESSAGE_LENGTH} chars` };
  }
  if (r.conversation_id !== null && r.conversation_id !== undefined) {
    if (typeof r.conversation_id !== 'string' || r.conversation_id.length === 0 || r.conversation_id.length > 128) {
      return { ok: false, error_code: 'E_VALIDATION', error_message: 'conversation_id must be a non-empty string or null' };
    }
  }
  if (typeof r.channel !== 'string' || !CHANNELS.includes(r.channel as Channel)) {
    return { ok: false, error_code: 'E_VALIDATION', error_message: `channel must be one of: ${CHANNELS.join(', ')}` };
  }
  if (r.consent_state === undefined || r.consent_state === null || typeof r.consent_state !== 'object') {
    return { ok: false, error_code: 'E_VALIDATION', error_message: 'consent_state is required (object)' };
  }
  if (r.locale !== undefined && typeof r.locale !== 'string') {
    return { ok: false, error_code: 'E_VALIDATION', error_message: 'locale must be a string' };
  }
  return { ok: true };
}

export function errorResponse(
  code: ErrorCode,
  message: string,
  request: Partial<ChatRequest>,
): ChatResponse {
  return {
    ok: false,
    conversation_id: request.conversation_id ?? '',
    message,
    intent: 'unsupported',
    stage: 'new',
    state_patch: null,
    recommendations: [],
    knowledge_refs: [],
    actions: [],
    lead_form: null,
    error_code: code,
  };
}
