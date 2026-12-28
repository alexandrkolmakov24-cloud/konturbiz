/**
 * RecommendationEngine — объяснимый подбор решений по профилю компании
 * (ТЗ v1.2, §7.5). Правила формулируются как явные условия на факты профиля
 * и цифровые признаки; каждая рекомендация обязана иметь rationale.
 *
 * Принципы §7.4: ОКВЭД — не доказательство потребности; гипотезы не
 * превращаются в факты; отсутствие CRM/сайта не утверждается без подтверждения.
 */
import type {
  CompanyProfile,
  DigitalSignals,
  ProfileHypothesis,
  ProfileObservation,
} from './CompanyProfile.js';
import type { Product } from '../Knowledge/Catalog.js';
import { canDiscloseCommercial } from '../Knowledge/Freshness.js';

export interface SmartMatchRecommendation {
  product_id: string;
  name: string;
  brand_owner: 'KONTURBIZ' | 'SKB_KONTUR';
  /** Основание рекомендации: какие признаки профиля её поддерживают. */
  rationale: string;
  /** matched_rules — машиночитаемые правила, сработавшие при подборе. */
  matched_rules: string[];
  commercial_available: boolean;
  knowledge_refs: Array<{
    record_id: string;
    source_id: string;
    url_or_path: string;
    checked_at: string;
    knowledge_status: string;
    commercial_status?: string;
  }>;
}

export interface RecommendationInput {
  profile: CompanyProfile;
  signals: DigitalSignals;
}

/** Правило подбора: условие → продукты с основанием. */
interface MatchRule {
  rule_id: string;
  /** Человекочитаемое основание для rationale. */
  description: (input: RecommendationInput) => string | null;
  product_ids: string[];
}

/**
 * Правила соответствия признаков → продуктов каталога.
 * Основания формулируются только через наблюдаемые признаки (has_website и т.д.),
 * а не через ОКВЭД напрямую (§7.4: ОКВЭД — не доказательство).
 */
const RULES: MatchRule[] = [
  {
    rule_id: 'no_website',
    product_ids: ['konturbiz.website-development'],
    description: ({ signals }) =>
      signals.website_presence === false
        ? 'по данным тестового источника у компании не обнаружен сайт — первичная цифровая точка входа отсутствует'
        : null,
  },
  {
    rule_id: 'no_public_contacts',
    product_ids: ['konturbiz.branding', 'konturbiz.website-development'],
    description: ({ signals }) =>
      signals.public_contacts_presence === false
        ? 'публичные контакты не обнаружены — клиентам сложно связаться с компанией'
        : null,
  },
  {
    rule_id: 'retail_repeat_customers',
    product_ids: ['konturbiz.crm'],
    description: ({ profile, signals }) => {
      const okved = profile.okved_primary.value ?? '';
      const retail = okved.startsWith('47.');
      const onlinePresence = signals.website_presence === true || signals.has_instagram;
      if (retail && onlinePresence) {
        return 'розничная торговля с онлайн-присутствием — повторные покупки и база клиентов обычно являются узким местом';
      }
      return null;
    },
  },
  {
    rule_id: 'services_appointments',
    product_ids: ['konturbiz.crm'],
    description: ({ profile }) => {
      const okved = profile.okved_primary.value ?? '';
      if (okved.startsWith('96.') || okved.startsWith('52.2') || okved.startsWith('43.')) {
        return 'сервисная модель с записью клиентов и повторными визитами — управлять ими удобнее в единой базе';
      }
      return null;
    },
  },
  {
    rule_id: 'services_horeca',
    product_ids: ['konturbiz.loyalty-placeholder'],
    description: ({ profile }) => {
      const okved = profile.okved_primary.value ?? '';
      if (okved.startsWith('55.') || okved.startsWith('56.')) {
        return 'гостинично-ресторанный бизнес: важны повторные гости и их предпочтения';
      }
      return null;
    },
  },
  {
    rule_id: 'b2b_documents',
    product_ids: ['skb-kontur.diadoc', 'skb-kontur.edo-selfemployed'],
    description: ({ profile, signals }) => {
      const okvedExtra = profile.okved_extra.value ?? [];
      const b2bOkved =
        okvedExtra.some((o) => o.startsWith('46.')) || // оптовая торговля
        (profile.okved_primary.value ?? '').startsWith('41.') ||
        (profile.okved_primary.value ?? '').startsWith('49.');
      if (b2bOkved && signals.has_edo === false) {
        return 'B2B-модель с документооборотом, признак ЭДО не обнаружен — обмен документами с контрагентами можно оцифровать';
      }
      return null;
    },
  },
  {
    rule_id: 'construction_b2b',
    product_ids: ['skb-kontur.diadoc'],
    description: ({ profile, signals }) => {
      const okved = profile.okved_primary.value ?? '';
      if ((okved.startsWith('41.') || okved.startsWith('43.')) && signals.has_edo === false) {
        return 'строительная отрасль: обмен актами и УПД с заказчиками и субподрядчиками — типовая задача';
      }
      return null;
    },
  },
  {
    rule_id: 'transport_edo',
    product_ids: ['skb-kontur.logistics', 'skb-kontur.diadoc'],
    description: ({ profile, signals }) => {
      const okved = profile.okved_primary.value ?? '';
      if (okved.startsWith('49.4') && signals.has_edo === false) {
        return 'грузовые перевозки: электронные транспортные накладные и документы с заказчиками ускоряют расчёты';
      }
      return null;
    },
  },
  {
    rule_id: 'ip_first_steps',
    product_ids: ['skb-kontur.elba'],
    description: ({ profile }) => {
      const isIp = profile.entity_form.value?.toLowerCase().includes('индивидуальный предприниматель') ?? false;
      const young = yearsSince(profile.registration_date.value) <= 3;
      if (isIp && young) {
        return 'молодой ИП: налоги и отчётность обычно ведутся самостоятельно, без бухгалтера';
      }
      return null;
    },
  },
  {
    rule_id: 'ip_retail',
    product_ids: ['skb-kontur.elba', 'konturbiz.crm'],
    description: ({ profile }) => {
      const isIp = profile.entity_form.value?.toLowerCase().includes('индивидуальный предприниматель') ?? false;
      const retail = (profile.okved_primary.value ?? '').startsWith('47.');
      if (isIp && retail) {
        return 'ИП с розничной торговлей: учёт, налоги и работа с покупателями идут параллельно';
      }
      return null;
    },
  },
  {
    rule_id: 'old_company_no_digital',
    product_ids: ['konturbiz.digital-audit'],
    description: ({ profile, signals }) => {
      const years = yearsSince(profile.registration_date.value);
      if (years >= 8 && signals.website_presence !== true) {
        return 'компания работает давно, но онлайн-точки входа не обнаружено — стоит начать с диагностики текущего состояния';
      }
      return null;
    },
  },
  {
    rule_id: 'young_company_digital_start',
    product_ids: ['konturbiz.digital-audit', 'konturbiz.website-development'],
    description: ({ profile }) => {
      if (yearsSince(profile.registration_date.value) <= 2) {
        return 'компания недавно на рынке — цифровая база обычно формируется с нуля';
      }
      return null;
    },
  },
  {
    rule_id: 'b2b_counterparty_risk',
    product_ids: ['skb-kontur.focus'],
    description: ({ profile }) => {
      const okvedExtra = profile.okved_extra.value ?? [];
      const b2b = okvedExtra.some((o) => o.startsWith('46.')) || (profile.okved_primary.value ?? '').startsWith('41.') || (profile.okved_primary.value ?? '').startsWith('49.');
      if (b2b) {
        return 'B2B-сделки: перед отгрузкой и авансированием важно проверять контрагентов и снижать риски';
      }
      return null;
    },
  },
];

function yearsSince(date: string | null | undefined): number {
  if (!date) return 999;
  const parsed = Date.parse(date);
  if (Number.isNaN(parsed)) return 999;
  return (Date.now() - parsed) / (365.25 * 24 * 3600 * 1000);
}

export class RecommendationEngine {
  private readonly productsById: Map<string, Product>;

  constructor(catalog: Product[]) {
    this.productsById = new Map(catalog.map((p) => [p.product_id, p]));
  }

  /**
   * Формирует рекомендации по правилам. Правила ссылаются на реальные
   * записи каталога; отсутствующие product_id пропускаются молча
   * (например, konturbiz.loyalty-placeholder — домен-исключение).
   */
  recommend(input: RecommendationInput): SmartMatchRecommendation[] {
    const byProduct = new Map<string, { reasons: string[]; rules: string[] }>();

    for (const rule of RULES) {
      const reason = rule.description(input);
      if (!reason) continue;
      for (const pid of rule.product_ids) {
        if (!this.productsById.has(pid)) continue;
        const entry = byProduct.get(pid) ?? { reasons: [], rules: [] };
        entry.reasons.push(reason);
        entry.rules.push(rule.rule_id);
        byProduct.set(pid, entry);
      }
    }

    const recs: SmartMatchRecommendation[] = [];
    for (const [pid, entry] of byProduct) {
      const product = this.productsById.get(pid)!;
      recs.push({
        product_id: pid,
        name: product.name,
        brand_owner: product.brand_owner,
        rationale: entry.reasons.join('; '),
        matched_rules: entry.rules,
        commercial_available: canDiscloseCommercial(product),
        knowledge_refs: (product.sources ?? []).map((s) => ({
          record_id: product.product_id,
          source_id: s.source_id,
          url_or_path: s.url_or_path,
          checked_at: s.checked_at,
          knowledge_status: product.knowledge_status,
          commercial_status: product.commercial?.commercial_status,
        })),
      });
    }

    // Сортировка: сначала услуги KONTURBIZ (задача → собственное решение),
    // затем партнёрские продукты; внутри группы — по числу сработавших правил.
    recs.sort((a, b) => {
      const brand = (r: SmartMatchRecommendation) => (r.brand_owner === 'KONTURBIZ' ? 0 : 1);
      return brand(a) - brand(b) || b.matched_rules.length - a.matched_rules.length;
    });

    return recs;
  }

  /** Гипотезы о потребности — для блока «вопросы для уточнения» (§7.5.10). */
  hypotheses(input: RecommendationInput): ProfileHypothesis[] {
    const hyps: ProfileHypothesis[] = [];
    const { profile, signals } = input;

    if (signals.website_presence === false) {
      hyps.push({
        code: 'need_website',
        text: 'Компании может быть нужен сайт или лендинг как точка входа',
        basis: ['сайт не обнаружен тестовым источником'],
        confidence: 'medium',
      });
    }
    if (signals.public_contacts_presence === false) {
      hyps.push({
        code: 'need_contacts_visibility',
        text: 'Стоит сделать контакты заметными для клиентов',
        basis: ['публичные контакты не обнаружены'],
        confidence: 'low',
      });
    }
    const okved = profile.okved_primary.value ?? '';
    if (okved.startsWith('47.') || okved.startsWith('55.') || okved.startsWith('56.') || okved.startsWith('96.')) {
      hyps.push({
        code: 'need_repeat_customers',
        text: 'Возможно, есть потенциал в работе с повторными клиентами и их базой',
        basis: [`основной ОКВЭД ${okved} предполагает поток розничных/сервисных клиентов`],
        confidence: 'low',
      });
    }
    if (signals.has_edo === false) {
      hyps.push({
        code: 'need_edo',
        text: 'Обмен документами с контрагентами может занимать время — ЭДО ускоряет расчёты',
        basis: ['признак ЭДО не обнаружен'],
        confidence: 'low',
      });
    }
    return hyps;
  }

  /** Наблюдения о цифровых признаках (§7.4) — из данных фикстуры. */
  observations(input: RecommendationInput): ProfileObservation[] {
    const obs: ProfileObservation[] = [];
    const { profile, signals } = input;
    const SOURCE = 'test-fixture.company-site';

    if (signals.website_presence === true) {
      obs.push({
        code: 'website_present',
        text: 'Сайт компании существует (тестовые данные)',
        source_id: SOURCE,
        quality: 'inferred',
      });
    } else if (signals.website_presence === false) {
      obs.push({
        code: 'website_absent',
        text: 'Сайт не обнаружен тестовым источником; это не доказательство отсутствия сайта',
        source_id: SOURCE,
        quality: 'inferred',
      });
    }
    if (signals.public_contacts_presence === false) {
      obs.push({
        code: 'contacts_absent',
        text: 'Публичные контакты не обнаружены в тестовых данных',
        source_id: SOURCE,
        quality: 'inferred',
      });
    }
    if (signals.has_edo === false) {
      obs.push({
        code: 'edo_absent',
        text: 'Признак использования ЭДО не обнаружен; это не доказательство отсутствия ЭДО',
        source_id: SOURCE,
        quality: 'inferred',
      });
    }
    const okved = profile.okved_primary.value ?? '';
    if (okved) {
      obs.push({
        code: 'okved_context',
        text: `Основной ОКВЭД ${okved} указывает на сферу деятельности, но не доказывает конкретную потребность`,
        source_id: profile.okved_primary.source_id ?? 'test-fixture.egruogrn',
        quality: 'inferred',
      });
    }
    return obs;
  }
}
