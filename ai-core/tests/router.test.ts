import { describe, expect, it } from 'vitest';
import { IntentRouter } from '../src/Routing/IntentRouter.js';

const router = new IntentRouter();

describe('IntentRouter (ТЗ 5.2)', () => {
  it('вопрос о собственной услуге', () => {
    const r = router.route('Нужен сайт для доставки еды');
    expect(r.intent).toBe('own_service');
    expect(r.topics).toContain('own_service');
  });

  it('вопрос о CRM', () => {
    expect(router.route('Подскажите CRM для салона красоты').intent).toBe('own_service');
  });

  it('вопрос о продукте СКБ Контур', () => {
    const r = router.route('Чем отличается Эльба от Диадок?');
    expect(r.intent).toBe('skb_product');
    expect(r.topics).toContain('skb_product');
  });

  it('проверка контрагентов — партнёрский продукт', () => {
    expect(router.route('Как проверять контрагентов перед сделкой?').intent).toBe('skb_product');
  });

  it('вопрос о цене — pricing с темой услуги', () => {
    const r = router.route('Сколько стоит разработка сайта?');
    expect(r.intent).toBe('pricing');
    expect(r.topics).toContain('own_service');
  });

  it('возражение «дорого»', () => {
    expect(router.route('Это дорого для нас').intent).toBe('objection');
  });

  it('временное «потом» не превращает запрос в возражение', () => {
    expect(router.route('Нужен сайт для доставки, потом обсудим стоимость').intent).toBe('own_service');
  });

  it('прямой запрос на связь — lead_request', () => {
    expect(router.route('Оставьте заявку, свяжитесь со мной').intent).toBe('lead_request');
    expect(router.route('Хочу заказать консультацию, перезвоните').intent).toBe('lead_request');
  });

  it('анализ по ИНН — company_analysis', () => {
    expect(router.route('Проанализируйте компанию по ИНН 7707083893').intent).toBe('company_analysis');
    expect(router.route('Проверьте ИНН 5001007327').intent).toBe('company_analysis');
  });

  it('слово «инновации» не принимается за ИНН', () => {
    expect(router.route('Расскажите про инновации в малом бизнесе').intent).not.toBe('company_analysis');
  });

  it('короткое приветствие', () => {
    expect(router.route('Привет').intent).toBe('greeting');
    expect(router.route('Здравствуйте!').intent).toBe('greeting');
  });

  it('неопределённый запрос — general_business_question', () => {
    const r = router.route('Посоветуйте что-нибудь для роста');
    expect(r.intent).toBe('general_business_question');
    expect(r.confidence).toBeLessThan(0.7);
  });

  it('смешанный запрос уходит в общий маршрут, а не canned-ответ', () => {
    // Сложный запрос должен решаться retrieval + LLM (migration-from-rcb.md).
    const r = router.route('Не понимаю, что лучше: сайт или Эльба, бюджет ограничен');
    expect(['general_business_question', 'own_service', 'skb_product']).toContain(r.intent);
  });
});
