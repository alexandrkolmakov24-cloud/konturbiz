/**
 * InnValidator — проверка формата и контрольных цифр ИНН (ТЗ v1.2, §7.1).
 * 10 цифр — юридическое лицо; 12 цифр — ИП/физлицо.
 * Алгоритм контрольных цифр: приказ ФНС России № ММВ-7-6/435@ (схема ИНН).
 */

export type InnEntityType = 'legal_entity' | 'individual_entrepreneur';

export interface InnValidation {
  valid: boolean;
  normalized: string | null;
  entity_type: InnEntityType | null;
  reason: string | null;
}

const WEIGHTS_10 = [2, 4, 10, 3, 5, 9, 4, 6, 8];
const WEIGHTS_12_A = [7, 2, 4, 10, 3, 5, 9, 4, 6, 8];
const WEIGHTS_12_B = [3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8];

function checksum(digits: string, weights: number[]): number {
  let sum = 0;
  for (let i = 0; i < weights.length; i += 1) {
    sum += Number.parseInt(digits[i]!, 10) * weights[i]!;
  }
  return (sum % 11) % 10;
}

export class InnValidator {
  /** Очищает строку от разделителей (пробелы, дефисы) перед проверкой. */
  static normalize(raw: string): string {
    return raw.replace(/[\s\-_.()]/g, '');
  }

  validate(raw: string): InnValidation {
    const inn = InnValidator.normalize(String(raw ?? ''));

    if (!/^\d+$/.test(inn)) {
      return { valid: false, normalized: null, entity_type: null, reason: 'ИНН должен состоять только из цифр' };
    }
    if (inn.length !== 10 && inn.length !== 12) {
      return {
        valid: false,
        normalized: null,
        entity_type: null,
        reason: `ИНН должен содержать 10 цифр (юрлицо) или 12 цифр (ИП) — получено ${inn.length}`,
      };
    }

    if (inn.length === 10) {
      const expected = checksum(inn, WEIGHTS_10);
      if (Number.parseInt(inn[9]!, 10) !== expected) {
        return {
          valid: false,
          normalized: null,
          entity_type: null,
          reason: 'Контрольная цифра ИНН не сходится: проверьте номер',
        };
      }
      return { valid: true, normalized: inn, entity_type: 'legal_entity', reason: null };
    }

    const expected11 = checksum(inn, WEIGHTS_12_A);
    if (Number.parseInt(inn[10]!, 10) !== expected11) {
      return { valid: false, normalized: null, entity_type: null, reason: 'Контрольная цифра ИНН не сходится: проверьте номер' };
    }
    const expected12 = checksum(inn, WEIGHTS_12_B);
    if (Number.parseInt(inn[11]!, 10) !== expected12) {
      return { valid: false, normalized: null, entity_type: null, reason: 'Контрольная цифра ИНН не сходится: проверьте номер' };
    }
    return { valid: true, normalized: inn, entity_type: 'individual_entrepreneur', reason: null };
  }
}

/** Извлекает первый похожий на ИНН номер из произвольного текста (для подсказки в чате). */
export function extractInnFromText(text: string): string | null {
  const match = text.match(/(?!\d)(\d{10}|\d{12})(?!\d)/);
  return match ? match[1] : null;
}
