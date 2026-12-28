/**
 * SourceRegistry — реестр источников данных о компаниях (ТЗ v1.2, §7.2).
 * Для каждого источника: правовое основание, способ получения, ограничения,
 * дата проверки условий и статус доступности.
 *
 * В тестовом контуре источники работают на тестовых фикстурах (ТЗ §8):
 * живые внешние API не вызываются, mass-scraping отсутствует по построению.
 */

export type SourceAvailability = 'available' | 'unavailable' | 'not_configured' | 'forbidden';

export interface CompanyDataSource {
  source_id: string;
  /** Короткое имя для интерфейса. */
  name: string;
  url: string;
  /** Какие данные поставляет источник. */
  data_types: string[];
  /** Правовое/договорное основание использования (проектное описание). */
  legal_basis: string;
  /** Способ получения данных. */
  access_method: 'test_fixture' | 'paid_api' | 'official_registry' | 'company_website';
  /** Ограничения использования. */
  restrictions: string[];
  /** Дата проверки условий использования. */
  checked_at: string;
  /** Статус доступности в тестовом контуре. */
  availability: SourceAvailability;
}

export interface SourcedValue<T> {
  value: T | null;
  source_id: string | null;
  fetched_at: string | null;
  /** Качество данных источника. */
  quality: 'confirmed' | 'inferred' | 'unverified';
}

const CHECKED_AT = '2026-12-26';

export const SOURCES: CompanyDataSource[] = [
  {
    source_id: 'test-fixture.egruogrn',
    name: 'ЕГРЮЛ/ЕГРИП (тестовые данные)',
    url: 'https://egrul.nalog.ru/',
    data_types: ['inn', 'ogrn', 'name', 'address', 'okved', 'registration_date', 'status'],
    legal_basis:
      'Тестовый контур: официальные данные не запрашиваются. Реализация использует заранее подготовленные вымышленные фикстуры; правовое основание подключения живого API будет определено до production.',
    access_method: 'test_fixture',
    restrictions: [
      'Живой запрос к API реестра в тестовой версии отключён',
      'Правовые основания использования живых данных не подтверждены',
    ],
    checked_at: CHECKED_AT,
    availability: 'available',
  },
  {
    source_id: 'test-fixture.company-site',
    name: 'Публичный сайт компании (тестовые данные)',
    url: 'about:blank',
    data_types: ['website', 'contacts', 'digital_signals'],
    legal_basis:
      'Тестовый контур: обход чужих сайтов не выполняется. Признаки цифрового присутствия задаются фикстурой; условия использования живых источников будут проверены отдельно.',
    access_method: 'test_fixture',
    restrictions: [
      'Скрапинг чужих сайтов запрещён (ТЗ §7.2)',
      'Наличие публичной страницы не является разрешением на извлечение данных',
    ],
    checked_at: CHECKED_AT,
    availability: 'available',
  },
  {
    source_id: 'external.dadata',
    name: 'DaData',
    url: 'https://dadata.ru/',
    data_types: ['company_profile', 'address_standardization'],
    legal_basis:
      'Не подключено: требуется действующий договор и разрешённый сценарий использования. В тестовом контуре — not_configured.',
    access_method: 'paid_api',
    restrictions: [
      'Требуется API-ключ и проверка условий тарифа',
      'Массовое обогащение без согласования не выполняется',
    ],
    checked_at: CHECKED_AT,
    availability: 'not_configured',
  },
  {
    source_id: 'external.company-site',
    name: 'Публичный сайт компании',
    url: 'about:blank',
    data_types: ['website', 'contacts', 'digital_signals'],
    legal_basis:
      'Не подключено: обход CAPTCHA, авторизации и технических блокировок запрещён (ТЗ §7.2). Условия использования подлежат проверке.',
    access_method: 'company_website',
    restrictions: [
      'Скрапинг чужих сайтов запрещён',
      'Наличие публичной страницы не является разрешением на извлечение данных',
    ],
    checked_at: CHECKED_AT,
    availability: 'forbidden',
  },
];

export class SourceRegistry {
  all(): CompanyDataSource[] {
    return SOURCES;
  }

  get(sourceId: string): CompanyDataSource | undefined {
    return SOURCES.find((s) => s.source_id === sourceId);
  }

  /** Источники, разрешённые к использованию в тестовом контуре. */
  enabled(): CompanyDataSource[] {
    return SOURCES.filter((s) => s.availability === 'available');
  }
}
