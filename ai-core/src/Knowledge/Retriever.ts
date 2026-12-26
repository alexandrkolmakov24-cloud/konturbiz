/**
 * Retriever — лексический поиск по каталогу (MVP).
 * Интерфейс позволяет позже заменить/дополнить scoring embeddings без изменения Core.
 * Поддерживает дешёвую префиксную нормализацию русской морфологии (сайты→сайт).
 */
import type { Product } from './Catalog.js';
import { isRetrievable } from './Freshness.js';
import type { Topic } from '../Contracts/index.js';

const STOPWORDS = new Set([
  'и', 'в', 'во', 'не', 'на', 'я', 'с', 'со', 'как', 'а', 'то', 'все', 'она', 'так',
  'его', 'но', 'да', 'ты', 'к', 'у', 'же', 'вы', 'за', 'бы', 'по', 'только', 'ее',
  'мне', 'было', 'вот', 'от', 'меня', 'еще', 'нет', 'о', 'из', 'ему', 'теперь',
  'когда', 'даже', 'ну', 'вдруг', 'ли', 'если', 'уже', 'или', 'ни', 'быть', 'был',
  'до', 'вас', 'нибудь', 'опять', 'уж', 'вам', 'ведь', 'там', 'потом', 'себя',
  'ничего', 'ей', 'может', 'они', 'тут', 'где', 'есть', 'надо', 'ней', 'для',
  'мы', 'тебя', 'их', 'чем', 'была', 'сам', 'чтоб', 'без', 'будто', 'чего', 'раз',
  'тоже', 'себе', 'под', 'будет', 'ж', 'кто', 'этот', 'того', 'потому', 'этого',
  'какой', 'совсем', 'ним', 'здесь', 'этом', 'один', 'почти', 'мой', 'тем',
  'чтобы', 'нее', 'были', 'куда', 'зачем', 'всех', 'никогда', 'можно', 'при',
  'об', 'хотя', 'всего', 'собой', 'та', 'твой', 'эти', 'about', 'the',
  // Вопросительные и GENERIC-слова: не несут продуктовой семантики и создают шум.
  'что', 'какая', 'какие', 'какой', 'какое', 'какую', 'каком', 'какими', 'сколько',
  'почему', 'зачем', 'когда', 'где', 'кто', 'нужно', 'нужен', 'нужна', 'нужны',
  'хочу', 'хотел', 'подскажите', 'скажите', 'расскажите', 'посоветуйте',
  'интересует', 'интересен', 'лучше', 'подходит', 'подойдет', 'подойдёт',
  'отличается', 'разница', 'различие', 'пожалуйста', 'спасибо', 'мне', 'вам',
]);

/**
 * Брендовые токены поставщика: идентифицируют вендора, но не конкретный
 * продукт. Исключаются из скоринга релевантности (роутинг темы учитывает
 * их отдельно), иначе запрос «Контур.Фокус» подтягивает все продукты вендора.
 */
const VENDOR_TOKENS = new Set(['контур']);

export function tokenize(text: string): string[] {
  const normalized = text.toLowerCase().replace(/ё/g, 'е');
  const raw = normalized.split(/[^a-zа-я0-9]+/).filter((t) => t.length > 0);
  return raw.filter((t) => !STOPWORDS.has(t) || t.length > 6).filter((t) => !VENDOR_TOKENS.has(t));
}

/** Дешёвое сопоставление с учётом морфологии: совпадение или общее начало (>=4 символов). */
function tokenMatches(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a))) return true;
  return false;
}

function tokensOf(...texts: Array<string | undefined | null>): string[] {
  const out: string[] = [];
  for (const t of texts) {
    if (t) out.push(...tokenize(t));
  }
  return out;
}

export interface ScoredProduct {
  product: Product;
  score: number;
  matched_terms: string[];
}

export interface SearchOptions {
  topics?: Topic[];
  limit?: number;
}

const FIELD_WEIGHTS: Array<{ field: (p: Product) => string[]; weight: number }> = [
  { field: (p) => tokensOf(p.name), weight: 6 },
  { field: (p) => tokensOf(p.category), weight: 4 },
  { field: (p) => (p.business_tasks ?? []).flatMap((t) => tokensOf(t)), weight: 3 },
  { field: (p) => (p.capabilities ?? []).flatMap((t) => tokensOf(t)), weight: 3 },
  { field: (p) => (p.sales_questions ?? []).flatMap((t) => tokensOf(t)), weight: 2 },
  { field: (p) => (p.target_audience ?? []).flatMap((t) => tokensOf(t)), weight: 2 },
  { field: (p) => tokensOf(p.description), weight: 1 },
];

export class Retriever {
  constructor(private readonly products: Product[]) {}

  search(query: string, options: SearchOptions = {}): ScoredProduct[] {
    const limit = options.limit ?? 3;
    const queryTokens = tokenize(query);
    if (queryTokens.length === 0) return [];

    const topicBoost: Partial<Record<Topic, number>> = {};
    if (options.topics?.includes('own_service')) topicBoost.own_service = 1.5;
    if (options.topics?.includes('skb_product')) topicBoost.skb_product = 1.5;

    const results: ScoredProduct[] = [];
    for (const product of this.products) {
      if (!isRetrievable(product)) continue;
      let score = 0;
      const matched = new Set<string>();
      for (const { field, weight } of FIELD_WEIGHTS) {
        const recordTokens = field(product);
        for (const qt of queryTokens) {
          if (recordTokens.some((rt) => tokenMatches(qt, rt))) {
            score += weight;
            matched.add(qt);
          }
        }
      }
      if (score <= 0) continue;
      if (product.brand_owner === 'KONTURBIZ' && topicBoost.own_service) {
        score *= topicBoost.own_service;
      }
      if (product.brand_owner === 'SKB_KONTUR' && topicBoost.skb_product) {
        score *= topicBoost.skb_product;
      }
      // Приоритет записям с большей уверенностью при прочих равных.
      score *= 0.9 + (product.confidence ?? 0.5) * 0.2;
      results.push({ product, score, matched_terms: [...matched] });
    }

    results.sort((a, b) => b.score - a.score || a.product.product_id.localeCompare(b.product.product_id));
    return results.slice(0, limit);
  }
}
