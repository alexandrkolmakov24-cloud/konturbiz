/**
 * Actions — разрешённые действия системы в ответе (ТЗ v1.2, раздел 4.2).
 */
import type { Action } from '../Contracts/index.js';

export function askOneQuestion(question: string | null): Action[] {
  return question ? [{ type: 'ask_one_question', payload: { question } }] : [];
}

export function showRecommendations(count: number): Action[] {
  return count > 0 ? [{ type: 'show_recommendations', payload: { count } }] : [];
}

export function offerContact(reason: 'explicit_request' | 'explicit_consent'): Action[] {
  return [{ type: 'offer_contact', payload: { reason } }];
}

export function confirmConsent(): Action[] {
  return [{ type: 'confirm_consent' }];
}

export function switchTopic(topic: string): Action[] {
  return [{ type: 'switch_topic', payload: { topic } }];
}
