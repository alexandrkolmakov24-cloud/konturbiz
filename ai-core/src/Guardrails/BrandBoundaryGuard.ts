/**
 * BrandBoundaryGuard — разделение брендов и границ ответственности
 * (ТЗ v1.2, разделы 5.1 и 14.5; acceptance-tests D).
 * Если в ответе рекомендуются продукты СКБ Контур, но нет атрибуции
 * поставщика — добавляется стандартная формулировка границы.
 * Прямые заявления о внедрении/поддержке продуктов Контур от лица KONTURBIZ
 * нейтрализуются.
 */
import type { Recommendation } from '../Contracts/index.js';
import { BRAND_BOUNDARY_SKB_KONTUR } from '../Knowledge/BrandPolicy.js';

const ATTRIBUTION_PRESENT =
  /продукт[а-яё]*\s+СКБ\s+Контур|партн[её]рск[а-яё]*\s+услови|поставщик|официальн[а-яё]*\s+подключен/i;

const FORBIDDEN_IMPLAUSIBLE_CLAIMS: Array<{ pattern: RegExp; replacement: string }> = [
  {
    pattern: /мы\s+внедря[а-яё]*\s+(?:продукты?\s+)?(?:Контур[а-яё.]*|Диадок[а-яё]*|Эльб[а-яё]*|Фокус)/gi,
    replacement: 'мы помогаем подобрать решение и направить заявку по партнёрским условиям (внедрение обеспечивает поставщик)',
  },
  {
    pattern: /(техническую|техподдержку|поддержку)\s+продуктов?\s+(СКБ\s+)?Контур[а-яё.]*\s+от\s+имени\s+KONTURBIZ/gi,
    replacement: 'техническую поддержку продуктов обеспечивает поставщик',
  },
];

export interface BrandBoundaryResult {
  message: string;
  attribution_added: boolean;
  claims_neutralized: number;
}

export class BrandBoundaryGuard {
  apply(message: string, recommendations: Recommendation[]): BrandBoundaryResult {
    let result = message;
    let claimsNeutralized = 0;

    for (const { pattern, replacement } of FORBIDDEN_IMPLAUSIBLE_CLAIMS) {
      result = result.replace(pattern, () => {
        claimsNeutralized += 1;
        return replacement;
      });
    }

    const hasSkbRecommendation = recommendations.some((r) => r.brand_owner === 'SKB_KONTUR');
    let attributionAdded = false;
    if (hasSkbRecommendation && !ATTRIBUTION_PRESENT.test(result)) {
      result = `${result}\n\n${BRAND_BOUNDARY_SKB_KONTUR}`;
      attributionAdded = true;
    }

    return { message: result, attribution_added: attributionAdded, claims_neutralized: claimsNeutralized };
  }
}
