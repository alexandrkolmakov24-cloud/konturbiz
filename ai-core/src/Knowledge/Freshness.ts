/**
 * FreshnessPolicy — правила достоверности коммерческих фактов.
 * Точное коммерческое условие выдаётся только при:
 *   commercial.commercial_status === 'verified'
 *   && knowledge_status === 'verified'
 *   && (catalog_status ?? DRAFT) === 'ACTIVE'
 *   && свежая дата сверки условий (не старше maxAgeDays).
 * Все текущие seed-записи не проходят проверку → точные условия не выдаются.
 */
import type { Product } from './Catalog.js';

const DEFAULT_MAX_AGE_DAYS = 180;

export function isTermsFresh(termsVerifiedAt: string | null, maxAgeDays = DEFAULT_MAX_AGE_DAYS): boolean {
  if (!termsVerifiedAt) return false;
  const checked = Date.parse(termsVerifiedAt);
  if (Number.isNaN(checked)) return false;
  const ageMs = Date.now() - checked;
  return ageMs >= 0 && ageMs <= maxAgeDays * 24 * 3600 * 1000;
}

export function canDiscloseCommercial(product: Product): boolean {
  return (
    product.commercial?.commercial_status === 'verified' &&
    product.knowledge_status === 'verified' &&
    (product.catalog_status ?? 'DRAFT') === 'ACTIVE' &&
    isTermsFresh(product.commercial.terms_verified_at)
  );
}

/** Запись пригодна для retrieval как описание (не как источник точных условий). */
export function isRetrievable(product: Product): boolean {
  return product.knowledge_status !== 'deprecated' && product.knowledge_status !== 'conflict';
}
