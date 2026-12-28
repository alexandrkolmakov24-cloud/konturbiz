/**
 * CompanyProfile — модель профиля компании для Smart Match (ТЗ v1.2, §7.3, §7.4).
 * Каждое значимое поле несёт источник и время получения; сведения разделяются
 * на подтверждённые факты, наблюдения и гипотезы (§7.4).
 */

/** Подтверждённый факт с провенансом. */
export interface ProfileFact {
  field: string;
  label: string;
  value: string;
  source_id: string;
  fetched_at: string;
  quality: 'confirmed' | 'inferred' | 'unverified';
}

/** Наблюдение — признак, полученный анализом, а не прямой факт. */
export interface ProfileObservation {
  code: string;
  text: string;
  source_id: string;
  /** Наблюдение может быть косвенным — качество ниже, чем у факта. */
  quality: 'inferred' | 'unverified';
}

/** Гипотеза о потребности; требует уточнения у клиента (§7.4). */
export interface ProfileHypothesis {
  code: string;
  text: string;
  /** Основание гипотезы — какие факты/наблюдения её поддерживают. */
  basis: string[];
  confidence: 'low' | 'medium';
}

export interface CompanyProfile {
  inn: SourcedValue<string>;
  name: SourcedValue<string>;
  ogrn: SourcedValue<string>;
  entity_form: SourcedValue<string>;
  status: SourcedValue<string>;
  region: SourcedValue<string>;
  registration_date: SourcedValue<string>;
  okved_primary: SourcedValue<string>;
  okved_extra: SourcedValue<string[]>;
  website: SourcedValue<string>;
  public_contacts: SourcedValue<string[]>;
  sources_used: string[];
  fetched_at: string;
  /** Целостная оценка качества данных профиля. */
  data_quality: 'good' | 'partial' | 'poor';
}

export interface SourcedValue<T> {
  value: T | null;
  source_id: string | null;
  fetched_at: string | null;
  quality: 'confirmed' | 'inferred' | 'unverified';
}

/** Компактное перечисление фактов для UI/отчёта. */
export function factsFromProfile(profile: CompanyProfile): ProfileFact[] {
  const entries: Array<[keyof CompanyProfile, string]> = [
    ['inn', 'ИНН'],
    ['name', 'Название'],
    ['ogrn', 'ОГРН'],
    ['entity_form', 'Организационная форма'],
    ['status', 'Статус'],
    ['region', 'Регион'],
    ['registration_date', 'Дата регистрации'],
    ['okved_primary', 'Основной ОКВЭД'],
  ];
  const facts: ProfileFact[] = [];
  for (const [key, label] of entries) {
    const sv = profile[key] as SourcedValue<unknown>;
    if (sv?.value != null && sv.value !== '') {
      facts.push({
        field: key,
        label,
        value: String(sv.value),
        source_id: sv.source_id ?? 'unknown',
        fetched_at: sv.fetched_at ?? profile.fetched_at,
        quality: sv.quality,
      });
    }
  }
  if (profile.okved_extra?.value?.length) {
    facts.push({
      field: 'okved_extra',
      label: 'Дополнительные ОКВЭД',
      value: profile.okved_extra.value.join('; '),
      source_id: profile.okved_extra.source_id ?? 'unknown',
      fetched_at: profile.okved_extra.fetched_at ?? profile.fetched_at,
      quality: profile.okved_extra.quality,
    });
  }
  return facts;
}

/** Наблюдения о цифровых признаках компании. */
export interface DigitalSignals {
  /** Признаки, выведенные из данных профиля и фикстуры. */
  observations: ProfileObservation[];
  /** Сайт существует? null — неизвестно. */
  website_presence: boolean | null;
  /** Электронная почта/телефон публично доступны? null — неизвестно. */
  public_contacts_presence: boolean | null;
  /** Признак ЭДО (из тестовой фикстуры). null — неизвестно. */
  has_edo: boolean | null;
  /** Признак соцсетей (из тестовой фикстуры). */
  has_instagram: boolean;
}

/** Фикстура тестовой компании (ТЗ §8 — тестовые данные). */
export interface CompanyFixture {
  inn: string;
  inn_entity_type: 'legal_entity' | 'individual_entrepreneur';
  ogrn: string;
  name: string;
  entity_form: string;
  status: string;
  region: string;
  registration_date: string;
  okved_primary: string;
  okved_primary_name: string;
  okved_extra: string[];
  website: string | null;
  public_contacts: string[];
  /** Тестовый признак «недоступность источника» (§11.2). */
  simulate_source_failure?: boolean;
  /** Цифровые признаки из тестовой фикстуры сайта. */
  digital_signals: {
    has_website: boolean;
    has_email: boolean;
    has_phone: boolean;
    has_crm_integration: boolean | null;
    has_loyalty_program: boolean | null;
    has_edo: boolean | null;
    has_instagram: boolean;
  };
}
