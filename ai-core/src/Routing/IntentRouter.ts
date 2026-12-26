/**
 * IntentRouter — rule-assisted классификация темы (ТЗ v1.2, раздел 5.2; architecture.md 3.5).
 * Ключевые слова только НАПРАВЛЯЮТ retrieval и провайдера; неоднозначные запросы
 * уходят в general_business_question и решаются через retrieval + LLM, а не canned-ответом.
 *
 * ВАЖНО: \w в JS не включает кириллицу — везде используются классы [а-яё]
 * и юникодные границы (?<![а-яёa-z]) вместо \b.
 */
import type { Intent, Topic } from '../Contracts/index.js';

export interface RoutingResult {
  intent: Intent;
  topics: Topic[];
  confidence: number;
}

interface Rule {
  intent: Intent;
  topic: Topic | null;
  pattern: RegExp;
  priority: number;
}

const RULES: Rule[] = [
  // Прямой запрос на связь/заявку — высший приоритет (явное согласие по смыслу запроса).
  { intent: 'lead_request', topic: null, priority: 100, pattern: /остав(ить|ьте|лю)\s+заявку|свяжитесь\s+со\s+мной|хочу\s+связаться|перезвоните|позвоните\s+мне|нужен\s+специалист|хочу\s+заказать|записаться\s+на\s+консультац|оставить\s+контакт|передайте\s+мои\s+контакт|хочу\s+обсудить\s+с\s+менеджер|менеджер\s+свяжется/i },
  // Возражение («потом» намеренно исключено: временное слово, не сигнал отказа)
  { intent: 'objection', topic: null, priority: 80, pattern: /дорог(о|ая|ие)|слишком\s+дорого|дешевле|не\s+хочу\s+платить|подумаю|не\s+уверен|не\s+интересует|нет\s+бюджета|не\s+актуально|дорогое/i },
  // Цена/тариф
  { intent: 'pricing', topic: null, priority: 70, pattern: /цен[аыуе]|стоимост|сколько\s+стоит|тариф|прайс|за\s+сколько|почем/i },
  // Анализ компании по ИНН (Smart Match — Этап 5)
  { intent: 'company_analysis', topic: 'company_analysis', priority: 60, pattern: /(?<![а-яёa-z])инн(?![а-яёa-z])|(?<![а-яёa-z])огрн(?![а-яёa-z])|smart\s*match|смарт\s*матч|анализ[а-яё]*\s+компани|провер[а-яё]+\s+компанию|профил[а-яё]*\s+компани/i },
  // Продукты СКБ Контур
  { intent: 'skb_product', topic: 'skb_product', priority: 50, pattern: /эльб|диадок|контур[.\s-]*(банк|поиск|отель|логистик|доверен|закупк)|(?<![а-яёa-z])контур(?![а-яёa-z])|эдо|электронн[а-яё]*\s+документооборот|(?<![а-яёa-z])упд(?![а-яёa-z])|счет[а-яё]*\s+фактур|расч[её]тн[а-яё]*\s+сч[её]т|проверк[а-яё]*\s+контрагент|контрагент[а-яё]*|поиск\s+клиентов|самозанятыми|бухгалтерск[а-яё]*\s+(сервис|программ)|онлайн[-\s]бухгалтер|отел[а-яё]*\s+бизнес|гостиничн|машиночитаем[а-яё]*\s+доверен|тендерн[а-яё]*\s+сценари|закупк/i },
  // Собственные услуги KONTURBIZ
  { intent: 'own_service', topic: 'own_service', priority: 50, pattern: /сайт|лендинг|веб[-\s]?сайт|брендинг|логотип|айдентик|фирменн[а-яё]*\s+стил|брендбук|\bcrm\b|црм|клиентск[а-яё]*\s+баз|интеграц|автоматизац|аудит|диагностик|бизнес[-\s]?план|дизайн|телеграм[а-яё]*\s+бот|(?<![а-яёa-z])бот(?![а-яёa-z])|лояльност|ai[-\s]?агент|цифров[а-яё]*\s+портрет|контурскан|веб[-\s]?разработк/i },
  // Приветствие — только короткое сообщение без других тем
  { intent: 'greeting', topic: null, priority: 10, pattern: /^(привет|здравствуйте|добрый\s+(день|вечер)|доброе\s+утро|добро\s+пожаловать|hi|hello|ку)(?![а-яёa-z])/i },
];

export class IntentRouter {
  route(userMessage: string): RoutingResult {
    const message = userMessage.trim();
    const matched: Array<{ result: RoutingResult; tier: number; matchIndex: number }> = [];

    for (const rule of RULES) {
      const m = rule.pattern.exec(message);
      if (m) {
        // Абсолютный приоритет только у lead_request и objection;
        // остальные интенты (включая pricing) конкурируют по позиции в тексте.
        const tier = rule.priority >= 80 ? rule.priority : 50;
        matched.push({
          result: {
            intent: rule.intent,
            topics: rule.topic ? [rule.topic] : [],
            confidence: rule.priority >= 50 ? 0.85 : 0.6,
          },
          tier,
          matchIndex: m.index,
        });
      }
    }

    if (matched.length === 0) {
      return { intent: 'general_business_question', topics: [], confidence: 0.3 };
    }

    // Спец-интенты (lead/objection/company_analysis) выше тем по абсолютному приоритету;
    // среди тем (pricing/skb/own) побеждает та, что встретилась в сообщении раньше.
    matched.sort((a, b) => b.tier - a.tier || a.matchIndex - b.matchIndex);

    // Темы собираем со всех совпадений (цена сайта → pricing + own_service).
    const topics = new Set<Topic>();
    for (const m of matched) for (const t of m.result.topics) topics.add(t);

    const top = matched[0].result;
    const greetingOnly =
      matched.length === 1 && top.intent === 'greeting' && message.length <= 60;
    if (top.intent === 'greeting' && !greetingOnly) {
      // Приветствие + содержательный текст → считаем общим вопросом.
      return { intent: 'general_business_question', topics: [...topics], confidence: 0.5 };
    }

    return { intent: top.intent, topics: [...topics], confidence: top.confidence };
  }
}
