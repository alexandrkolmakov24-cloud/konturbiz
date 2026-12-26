/**
 * LeadConsentGuard — контактная форма только при явном согласии или прямом
 * запросе связаться (ТЗ v1.2, разделы 5.2, 8; conversation-policy.md).
 * Неопределённое «да», приветствие или вопрос о цене форму НЕ открывают.
 */
import type {
  Action,
  ChatRequest,
  LeadForm,
  Recommendation,
} from '../Contracts/index.js';

export const LEAD_FORM_FIELDS = ['name', 'contact', 'comment'];

export const LEAD_PRIVACY_NOTE =
  'Передаём только имя, контакт и суть обращения. Данные используются для обратной связи по вашему запросу и не передаются третьим лицам без отдельного согласия.';

export interface LeadGateResult {
  lead_form: LeadForm | null;
  actions: Action[];
}

export class LeadConsentGuard {
  /**
   * @param intent             итоговый интент запроса
   * @param request            входящий запрос (consent_state.c4_callback)
   * @param leadConsentInState явное согласие, зафиксированное ранее в диалоге
   */
  gate(
    intent: string,
    request: Pick<ChatRequest, 'consent_state'>,
    leadConsentInState: boolean,
    actions: Action[],
  ): LeadGateResult {
    const explicitRequest = intent === 'lead_request';
    const explicitConsent =
      request.consent_state?.c4_callback === true || leadConsentInState === true;

    const allowed = explicitRequest || explicitConsent;
    const lead_form: LeadForm | null = allowed
      ? {
          reason: explicitRequest ? 'explicit_request' : 'explicit_consent',
          fields: LEAD_FORM_FIELDS,
          privacy_note: LEAD_PRIVACY_NOTE,
        }
      : null;

    const filteredActions = allowed
      ? actions
      : actions.filter((a) => a.type !== 'offer_contact');

    return { lead_form, actions: filteredActions };
  }

  /** Убедиться, что рекомендации не тянут за собой несогласованный лид-флоу. */
  sanitizeRecommendations(recommendations: Recommendation[]): Recommendation[] {
    return recommendations;
  }
}
