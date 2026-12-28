/**
 * MockProvider — детерминированный «консультант» без внешних вызовов.
 * Назначение: тесты, CI и демо-режим превью без ключей LLM.
 * Строит ответ по структурированному контексту (intent + retrieval + state),
 * соблюдая ключевые правила политики: один вопрос, без цен, границы брендов.
 */
import type { LLMProvider, LLMRequest, LLMResult } from './types.js';
import type { Product } from '../Knowledge/Catalog.js';
import type { ConversationState } from '../Contracts/index.js';

function pickQuestion(product: Product | undefined, state: ConversationState): string {
  const questions = product?.sales_questions ?? [];
  const unused = questions.find((q) => !state.asked_questions.includes(q));
  if (unused) return unused;
  return 'Расскажите подробнее о задаче: какой результат нужен?';
}

function firstSentence(text: string): string {
  const match = text.match(/^[^.!?]*[.!?]/);
  return (match ? match[0] : text).trim();
}

export class MockProvider implements LLMProvider {
  readonly name = 'mock';

  async complete(request: LLMRequest): Promise<LLMResult> {
    const meta = request.meta;
    const text = meta ? this.compose(meta.intent, meta.products, meta.state, meta.user_message)
      : 'Я AI-консультант KONTURBIZ. Чем могу помочь?';
    return { text, usage: { input: 0, output: 0 } };
  }

  private compose(
    intent: string,
    products: Product[],
    state: ConversationState,
    userMessage: string,
  ): string {
    const top = products[0];
    const second = products[1];

    switch (intent) {
      case 'greeting':
        return 'Здравствуйте! Я AI-консультант KONTURBIZ — помогаю подобрать цифровые решения для бизнеса: собственные услуги KONTURBIZ (сайты, брендинг, CRM, автоматизация, диагностика) и партнёрские продукты СКБ Контур (Эльба, Диадок, Фокус и другие). Какая задача у вас стоит сейчас?';

      case 'own_service': {
        if (!top) {
          return 'Я консультирую по собственным услугам KONTURBIZ: сайты, брендинг и айдентика, CRM, интеграции и автоматизация, цифровая диагностика, бизнес-планирование, графический дизайн. Чтобы подсказать предметно, уточню: какую задачу нужно решить?';
        }
        const limitation = top.limitations?.[0];
        const parts = [
          `${top.name} (услуга KONTURBIZ) — ${firstSentence(top.description)}`,
          limitation ? `Важный нюанс: ${limitation}.` : '',
        ].filter(Boolean);
        return `${parts.join(' ')} ${pickQuestion(top, state)}`;
      }

      case 'skb_product': {
        if (!top) {
          return 'По продуктам СКБ Контур (Эльба — онлайн-бухгалтерия, Диадок — ЭДО, Фокус — проверка контрагентов, Банк — расчётный счёт, Поиск клиентов — B2B-базы) помогаю подобрать вариант и направить заявку по партнёрским условиям. Какая у вас задача?';
        }
        const parts = [
          `${top.name} — продукт СКБ Контур. ${firstSentence(top.description)}`,
          'KONTURBIZ поможет подобрать вариант и направит заявку по партнёрским условиям; внедрение и поддержку обеспечивает поставщик.',
          second ? `Если сравнивать с ${second.name}: у них разное назначение — ${firstSentence(second.description)}` : '',
        ].filter(Boolean);
        return `${parts.join(' ')} ${pickQuestion(top, state)}`;
      }

      case 'pricing': {
        const productName = top ? `«${top.name}»` : 'по этой позиции';
        return `Точную стоимость ${productName} сейчас не называю: коммерческие условия требуют актуальной сверки, и я не хочу называть цифры «с потолка». Могу помочь иначе — сформулировать задачу и масштаб, чтобы специалист подготовил точный расчёт. Опишите, для чего нужно решение и в каком масштабе?`;
      }

      case 'objection':
        return 'Понимаю ваши сомнения — не буду навязывать решение. Чтобы предложить вариант с разумным соотношением цены и задачи, уточню: что именно вызывает сомнение — разовый бюджет, регулярные платежи или неясная польза?';

      case 'lead_request':
        return 'Хорошо, передам ваш запрос специалисту KONTURBIZ. Ниже — короткая форма: имя, удобный контакт и суть обращения. Свяжемся, обсудим задачу и подберём решение; передадим только эти данные и только для обратной связи по вашему запросу.';

      case 'company_analysis':
        return 'Анализ компании по ИНН выполняет инструмент Smart Match — откройте вкладку «Smart Match» в верхней части страницы и введите ИНН (10 цифр для юрлица, 12 для ИП). Он проверит номер, построит профиль компании по тестовым данным и подберёт решения с объяснениями. Здесь, в чате, могу обсудить вашу задачу: что хотите улучшить — привлечение клиентов, учёт и документы, внутренние процессы?';

      case 'general_business_question':
      default: {
        if (top && /сайт|лендинг|crm|црм|бренд|интеграц|автоматизац|эльб|диадок|фокус|контур|эдо|контрагент/i.test(userMessage)) {
          const own = top.brand_owner === 'KONTURBIZ';
          const intro = own
            ? `${top.name} (услуга KONTURBIZ) — ${firstSentence(top.description)}`
            : `${top.name} — продукт СКБ Контур. ${firstSentence(top.description)}`;
          return `${intro} ${pickQuestion(top, state)}`;
        }
        return 'Я консультирую по цифровым решениям для бизнеса: собственные услуги KONTURBIZ (сайты, брендинг, CRM, интеграции, автоматизация, диагностика, бизнес-планы) и партнёрские продукты СКБ Контур (Эльба, Диадок, Фокус, Банк, Поиск клиентов). Уточню, чтобы помочь предметно: с чем именно нужна помощь?';
      }
    }
  }
}
