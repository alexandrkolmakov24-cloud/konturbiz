/**
 * CommercialGuard — точные коммерческие условия выдаются только из
 * подтверждённых записей каталога (ТЗ v1.2, разделы 5.3 и 6.1).
 * Пост-проверка: если модель выдала денежную фигуру без подтверждённого
 * источника — фигура маскируется, к ответу добавляется дисклеймер.
 */
import type { Product } from '../Knowledge/Catalog.js';
import { canDiscloseCommercial } from '../Knowledge/Freshness.js';
import { COMMERCIAL_DISCLAIMER } from '../Knowledge/BrandPolicy.js';

// «12 000 руб», «3000₽», «от 15 тыс. руб», «N руб/мес», «15000 рублей»
const PRICE_PATTERNS: RegExp[] = [
  /\d[\d\s\u00A0.,]*\s*(?:руб(?:лей|ля|лей)?\.?|₽|тыс\.?\s*руб)/gi,
  /от\s+\d[\d\s.,]*\s*(?:руб|₽|тыс)/gi,
  /\d[\d\s.,]*\s*(?:руб|₽)\s*\/?\s*(?:мес|год|месяц)/gi,
];

export interface CommercialGuardResult {
  message: string;
  masked_fragments: number;
  disclosure_allowed: boolean;
}

export class CommercialGuard {
  /**
   * @param message  текст ответа модели
   * @param products записи каталога, переданные модели в контексте
   */
  apply(message: string, products: Product[]): CommercialGuardResult {
    const disclosureAllowed = products.some((p) => canDiscloseCommercial(p));
    if (disclosureAllowed) {
      return { message, masked_fragments: 0, disclosure_allowed: true };
    }

    let masked = 0;
    let result = message;
    for (const pattern of PRICE_PATTERNS) {
      result = result.replace(pattern, () => {
        masked += 1;
        return 'условия уточняются';
      });
    }
    if (masked > 0) {
      result = `${result}\n\n${COMMERCIAL_DISCLAIMER}`;
    }
    return { message: result, masked_fragments: masked, disclosure_allowed: false };
  }
}
