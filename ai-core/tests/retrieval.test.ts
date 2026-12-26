import { beforeAll, describe, expect, it } from 'vitest';
import { Catalog } from '../src/Knowledge/Catalog.js';
import { Retriever } from '../src/Knowledge/Retriever.js';
import { canDiscloseCommercial, isRetrievable } from '../src/Knowledge/Freshness.js';

let catalog: Catalog;
let retriever: Retriever;

beforeAll(async () => {
  const services = await import('../knowledge/products/services.seed.json', { with: { type: 'json' } });
  const products = await import('../knowledge/products/catalog.seed.json', { with: { type: 'json' } });
  catalog = Catalog.fromSeeds([services.default, products.default] as never);
  retriever = new Retriever(catalog.all());
});

describe('Каталог (ТЗ 6.1)', () => {
  it('загружает 10 собственных услуг KONTURBIZ', () => {
    expect(catalog.byBrand('KONTURBIZ').length).toBe(10);
  });

  it('загружает 10 партнёрских продуктов СКБ Контур', () => {
    expect(catalog.byBrand('SKB_KONTUR').length).toBe(10);
  });

  it('все seed-записи имеют источники', () => {
    for (const p of catalog.all()) {
      expect(p.sources.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('ни одна seed-запись не допускает раскрытия коммерции (MVP-ограничение)', () => {
    // ТЗ 6.1: draft/needs_review нельзя превращать в активные коммерческие предложения.
    for (const p of catalog.all()) {
      expect(canDiscloseCommercial(p)).toBe(false);
    }
  });
});

describe('Retriever (acceptance B)', () => {
  it('B.1: «чем отличается Эльба от Диадок?» извлекает оба продукта с источниками', () => {
    const results = retriever.search('Чем отличается Эльба от Диадок?', { topics: ['skb_product'], limit: 3 });
    const ids = results.map((r) => r.product.product_id);
    expect(ids).toContain('skb-kontur.elba');
    expect(ids).toContain('skb-kontur.diadoc');
    for (const r of results) {
      expect(r.product.sources[0].checked_at).toBeTruthy();
    }
  });

  it('«нужен сайт» находит разработку сайтов', () => {
    const results = retriever.search('Нужен сайт для компании', { limit: 3 });
    expect(results[0].product.product_id).toBe('konturbiz.website-development');
    expect(results[0].product.brand_owner).toBe('KONTURBIZ');
  });

  it('«проверять контрагентов» находит Контур.Фокус', () => {
    const results = retriever.search('Как проверять контрагентов перед сделкой?', { topics: ['skb_product'], limit: 3 });
    expect(results[0].product.product_id).toBe('skb-kontur.focus');
  });

  it('«расчётный счёт» находит Контур.Банк', () => {
    const results = retriever.search('Нужен расчётный счёт для ИП', { topics: ['skb_product'], limit: 3 });
    expect(results[0].product.product_id).toBe('skb-kontur.bank');
  });

  it('брендовый токен «контур» не дискриминирует продукты', () => {
    const results = retriever.search('Расскажите про Контур.Фокус', { topics: ['skb_product'], limit: 3 });
    expect(results.map((r) => r.product.product_id)).toEqual(['skb-kontur.focus']);
  });

  it('нерелевантный запрос возвращает пустой результат', () => {
    expect(retriever.search('Какая погода в Москве?', { limit: 3 })).toEqual([]);
  });

  it('B.3: deprecated/conflict записи исключаются из retrieval', () => {
    const deprecated = {
      ...catalog.get('skb-kontur.elba')!,
      product_id: 'test.deprecated',
      knowledge_status: 'deprecated' as const,
    };
    const conflict = {
      ...catalog.get('skb-kontur.elba')!,
      product_id: 'test.conflict',
      knowledge_status: 'conflict' as const,
    };
    const r = new Retriever([deprecated, conflict]);
    expect(r.search('Эльба бухгалтерия', { limit: 5 })).toEqual([]);
    expect(isRetrievable(deprecated)).toBe(false);
  });

  it('B.2: для needs_review записи canDiscloseCommercial = false', () => {
    const elba = catalog.get('skb-kontur.elba')!;
    expect(elba.commercial.commercial_status).toBe('needs_review');
    expect(canDiscloseCommercial(elba)).toBe(false);
  });

  it('verified+ACTIVE+свежая дата открывает коммерцию (политика freshness)', () => {
    const verified = {
      ...catalog.get('skb-kontur.elba')!,
      knowledge_status: 'verified' as const,
      catalog_status: 'ACTIVE' as const,
      commercial: {
        ...catalog.get('skb-kontur.elba')!.commercial,
        commercial_status: 'verified' as const,
        terms_verified_at: new Date().toISOString().slice(0, 10),
      },
    };
    expect(canDiscloseCommercial(verified)).toBe(true);
  });

  it('устаревшая дата сверки закрывает коммерцию', () => {
    const stale = {
      ...catalog.get('skb-kontur.elba')!,
      knowledge_status: 'verified' as const,
      catalog_status: 'ACTIVE' as const,
      commercial: {
        ...catalog.get('skb-kontur.elba')!.commercial,
        commercial_status: 'verified' as const,
        terms_verified_at: '2024-01-01',
      },
    };
    expect(canDiscloseCommercial(stale)).toBe(false);
  });
});
