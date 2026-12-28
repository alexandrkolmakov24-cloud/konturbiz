/**
 * SmartMatchService — оркестрация пайплайна анализа компании (ТЗ v1.2, §7.1).
 *
 * Пайплайн: валидация ИНН → определение типа субъекта → запрос данных из
 * разрешённых источников → нормализация → профиль → аналитические признаки →
 * подбор решений → объяснение оснований.
 *
 * Изоляция тестового контура (§8, §10): работают только тестовые фикстуры;
 * production-карточки, живые API и внешние сайты не подключаются.
 */
import { InnValidator } from './InnValidator.js';
import { SourceRegistry } from './SourceRegistry.js';
import { RecommendationEngine } from './RecommendationEngine.js';
import { FIXTURES, findFixtureByInn } from './Fixtures.js';
import { factsFromProfile } from './CompanyProfile.js';
import type {
  CompanyFixture,
  CompanyProfile,
  DigitalSignals,
  ProfileObservation,
} from './CompanyProfile.js';
import type { Product } from '../Knowledge/Catalog.js';
import type { ConsentState } from '../Contracts/index.js';

export interface SmartMatchRequest {
  request_id: string;
  inn: string;
  tenant_id?: string;
  channel?: string;
  /** Согласия C1 (Smart Match), C6 (обогащение) — см. §8. */
  consent_state?: ConsentState | null;
  locale?: string;
}

export interface SmartMatchResponse {
  ok: boolean;
  request_id: string;
  inn: string;
  /** Валидационная ошибка ИНН (E_INN_*) или код внутренней ошибки. */
  error_code: string | null;
  message: string;
  profile: CompanyProfile | null;
  facts: Array<{ field: string; label: string; value: string; source_id: string; fetched_at: string; quality: string }>;
  observations: ProfileObservation[];
  hypotheses: Array<{ code: string; text: string; basis: string[]; confidence: string }>;
  recommendations: Array<{
    product_id: string;
    name: string;
    brand_owner: 'KONTURBIZ' | 'SKB_KONTUR';
    rationale: string;
    matched_rules: string[];
    commercial_available: boolean;
    knowledge_refs: Array<Record<string, unknown>>;
  }>;
  sources_used: Array<{ source_id: string; name: string; legal_basis: string; checked_at: string }>;
  clarifying_questions: string[];
  /** Общий уровень достоверности результата (§7.5.9). */
  confidence_level: 'high' | 'medium' | 'low' | null;
  fetched_at: string | null;
}

const INN_INVALID_MSG = 'Не удалось проверить ИНН';
const NOT_FOUND_MSG = 'Компания с таким ИНН не найдена в тестовых данных';
const SOURCE_FAILURE_MSG = 'Источник данных временно недоступен';

function buildProfile(
  fixture: CompanyFixture,
  fetchedAt: string,
): CompanyProfile {
  const reg = 'test-fixture.egruogrn';
  const site = 'test-fixture.company-site';
  const contactList = fixture.public_contacts ?? [];
  return {
    inn: { value: fixture.inn, source_id: reg, fetched_at: fetchedAt, quality: 'confirmed' },
    name: { value: fixture.name, source_id: reg, fetched_at: fetchedAt, quality: 'confirmed' },
    ogrn: { value: fixture.ogrn, source_id: reg, fetched_at: fetchedAt, quality: 'confirmed' },
    entity_form: { value: fixture.entity_form, source_id: reg, fetched_at: fetchedAt, quality: 'confirmed' },
    status: { value: fixture.status, source_id: reg, fetched_at: fetchedAt, quality: 'confirmed' },
    region: { value: fixture.region, source_id: reg, fetched_at: fetchedAt, quality: 'confirmed' },
    registration_date: { value: fixture.registration_date, source_id: reg, fetched_at: fetchedAt, quality: 'confirmed' },
    okved_primary: { value: fixture.okved_primary, source_id: reg, fetched_at: fetchedAt, quality: 'confirmed' },
    okved_extra: { value: fixture.okved_extra, source_id: reg, fetched_at: fetchedAt, quality: 'confirmed' },
    website: {
      value: fixture.website,
      source_id: fixture.website ? site : null,
      fetched_at: fixture.website ? fetchedAt : null,
      quality: fixture.website ? 'inferred' : 'unverified',
    },
    public_contacts: {
      value: contactList.length ? contactList : null,
      source_id: contactList.length ? site : null,
      fetched_at: contactList.length ? fetchedAt : null,
      quality: contactList.length ? 'inferred' : 'unverified',
    },
    sources_used: [reg, site],
    fetched_at: fetchedAt,
    data_quality: 'good',
  };
}

function buildSignals(fixture: CompanyFixture): DigitalSignals {
  const ds = fixture.digital_signals;
  const hasContacts = ds.has_email || ds.has_phone;
  return {
    observations: [],
    website_presence: ds.has_website,
    public_contacts_presence: hasContacts ? true : contactListEmpty(fixture) ? false : null,
    has_edo: ds.has_edo,
    has_instagram: ds.has_instagram,
  };
}

function contactListEmpty(fixture: CompanyFixture): boolean {
  return (fixture.public_contacts ?? []).length === 0;
}

export class SmartMatchService {
  private readonly validator = new InnValidator();
  private readonly sources = new SourceRegistry();
  private readonly engine: RecommendationEngine;

  constructor(catalog: Product[]) {
    this.engine = new RecommendationEngine(catalog);
  }

  async analyze(request: SmartMatchRequest): Promise<SmartMatchResponse> {
    const fetchedAt = new Date().toISOString();
    const base = {
      request_id: request.request_id,
      inn: request.inn,
    };

    // 1–2. Валидация формата и контрольных цифр ИНН, тип субъекта (§7.1.1–3).
    const validation = this.validator.validate(request.inn);
    if (!validation.valid) {
      return {
        ok: false,
        ...base,
        error_code: 'E_INN_INVALID',
        message: `${INN_INVALID_MSG}: ${validation.reason}`,
        profile: null,
        facts: [],
        observations: [],
        hypotheses: [],
        recommendations: [],
        sources_used: [],
        clarifying_questions: [],
        confidence_level: null,
        fetched_at: null,
      };
    }

    const inn = validation.normalized!;
    const fixture = findFixtureByInn(inn);

    // 3. Запрос сведений через разрешённые источники: только тестовые фикстуры.
    const enabled = this.sources.enabled();
    if (!fixture) {
      return this.notFound(base, fetchedAt, enabled, inn, validation.entity_type);
    }

    // Сценарий недоступности источника (§11.2): данных нет, подмены не будет.
    if (fixture.simulate_source_failure) {
      return {
        ok: false,
        ...base,
        error_code: 'E_SOURCE_UNAVAILABLE',
        message: SOURCE_FAILURE_MSG,
        profile: null,
        facts: [],
        hypotheses: [],
        observations: [],
        recommendations: [],
        sources_used: this.sources.enabled().map((s) => ({ source_id: s.source_id, name: s.name, legal_basis: s.legal_basis, checked_at: s.checked_at })),
        clarifying_questions: [],
        confidence_level: null,
        fetched_at: null,
      };
    }

    // 4–6. Нормализация и профиль.
    const profile = buildProfile(fixture, fetchedAt);
    const signals = buildSignals(fixture);

    // 7. Аналитические признаки.
    const observations = this.engine.observations({ profile, signals });

    // 8–9. Подбор решений и объяснения.
    const recommendations = this.engine.recommend({ profile, signals });
    const hypotheses = this.engine.hypotheses({ profile, signals });

    const okvedPrimary = fixture.okved_primary;
    const clarifyingQuestions = [
      signals.website_presence === false
        ? 'Есть ли у компании сайт или страница в соцсетях, которые вы считаете основной точкой входа?'
        : 'Какой канал приносит больше всего клиентов сейчас?',
      okvedPrimary.startsWith('47.') || okvedPrimary.startsWith('55.') || okvedPrimary.startsWith('56.') || okvedPrimary.startsWith('96.')
        ? 'Как сейчас ведёте базу клиентов и запись?'
        : 'Какая задача сейчас стоит острее всего: привлечение, документы или внутренние процессы?',
    ];

    return {
      ok: true,
      ...base,
      inn,
      error_code: null,
      message: `Профиль компании «${fixture.name}» сформирован по тестовым данным`,
      profile,
      facts: factsFromProfileSafe(profile),
      observations,
      hypotheses,
      recommendations,
      sources_used: enabled.map((s) => ({ source_id: s.source_id, name: s.name, legal_basis: s.legal_basis, checked_at: s.checked_at })),
      clarifying_questions: clarifyingQuestions,
      confidence_level: recommendations.length > 0 && profile.data_quality === 'good' ? 'medium' : 'low',
      fetched_at: fetchedAt,
    };
  }

  private notFound(
    base: { request_id: string; inn: string },
    fetchedAt: string,
    enabled: ReturnType<SourceRegistry['enabled']>,
    inn: string,
    entityType: string | null,
  ): SmartMatchResponse {
    return {
      ok: false,
      ...base,
      inn,
      error_code: 'E_COMPANY_NOT_FOUND',
      message: `${NOT_FOUND_MSG}. Валидный ИНН (${entityType === 'individual_entrepreneur' ? 'ИП' : 'юрлицо'}), но сведений о компании нет в разрешённых источниках.`,
      profile: null,
      facts: [],
      observations: [],
      hypotheses: [],
      recommendations: [],
      sources_used: enabled.map((s) => ({ source_id: s.source_id, name: s.name, legal_basis: s.legal_basis, checked_at: s.checked_at })),
      clarifying_questions: [],
      confidence_level: null,
      fetched_at: fetchedAt,
    };
  }

  /** Список тестовых ИНН — для подсказки в интерфейсе (не секрет). */
  testInns(): Array<{ inn: string; label: string }> {
    return FIXTURES.map((f) => ({ inn: f.inn, label: `${f.name} — ${f.region}` }));
  }
}

function factsFromProfileSafe(profile: CompanyProfile): SmartMatchResponse['facts'] {
  return factsFromProfile(profile).map((f) => ({
    field: f.field,
    label: f.label,
    value: f.value,
    source_id: f.source_id,
    fetched_at: f.fetched_at,
    quality: f.quality,
  }));
}
