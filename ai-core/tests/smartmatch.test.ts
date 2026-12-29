import { describe, expect, it } from 'vitest';
import { InnValidator, extractInnFromText } from '../src/SmartMatch/InnValidator.js';
import { SmartMatchService } from '../src/SmartMatch/SmartMatchService.js';
import { FIXTURES, findFixtureByInn } from '../src/SmartMatch/Fixtures.js';
import { Catalog, type SeedFile } from '../src/Knowledge/Catalog.js';
import { factsFromProfile } from '../src/SmartMatch/CompanyProfile.js';
import servicesSeed from '../knowledge/products/services.seed.json' with { type: 'json' };
import catalogSeed from '../knowledge/products/catalog.seed.json' with { type: 'json' };

const catalog = Catalog.fromSeeds([
  servicesSeed as unknown as SeedFile,
  catalogSeed as unknown as SeedFile,
]);
const service = new SmartMatchService(catalog.all());

describe('InnValidator (ТЗ §7.1.1–2: формат и контрольные цифры)', () => {
  const v = new InnValidator();

  it('принимает корректный ИНН юрлица (10 цифр)', () => {
    const r = v.validate('7701234560');
    expect(r.valid).toBe(true);
    expect(r.entity_type).toBe('legal_entity');
    expect(r.normalized).toBe('7701234560');
  });

  it('принимает корректный ИНН ИП (12 цифр)', () => {
    const r = v.validate('665812340406');
    expect(r.valid).toBe(true);
    expect(r.entity_type).toBe('individual_entrepreneur');
  });

  it('нормализует разделители (пробелы, дефисы)', () => {
    const r = v.validate(' 7701-2345 60 ');
    expect(r.valid).toBe(true);
    expect(r.normalized).toBe('7701234560');
  });

  it('отклоняет неверную контрольную цифру', () => {
    const r = v.validate('7701234561');
    expect(r.valid).toBe(false);
    expect(r.reason).toMatch(/Контрольная цифра/);
  });

  it('отклоняет буквы', () => {
    const r = v.validate('7701AB4560');
    expect(r.valid).toBe(false);
    expect(r.reason).toMatch(/только из цифр/);
  });

  it('отклоняет неверную длину', () => {
    expect(v.validate('123456789').valid).toBe(false);
    expect(v.validate('123456789012345').valid).toBe(false);
    expect(v.validate('').valid).toBe(false);
  });

  it('extractInnFromText находит ИНН в сообщении чата', () => {
    expect(extractInnFromText('Проанализируйте компанию ИНН 7802345612, пожалуйста')).toBe('7802345612');
    expect(extractInnFromText('у нас счёт 40702810123456789012 — длинные числа не трогаем')).toBe(null);
  });
});

describe('SmartMatchService (ТЗ §7.1 пайплайн, §7.5 результат)', () => {
  it('все фикстуры имеют валидные контрольные цифры', () => {
    const v = new InnValidator();
    for (const f of FIXTURES) {
      const r = v.validate(f.inn);
      expect(r.valid, f.inn).toBe(true);
      expect(r.entity_type).toBe(f.inn_entity_type);
    }
  });

  it('строит профиль: факты с источником, датой и качеством (§7.3)', async () => {
    const resp = await service.analyze({ request_id: 't-profile', inn: '7701234560' });
    expect(resp.ok).toBe(true);
    expect(resp.profile).not.toBeNull();
    const inn = resp.profile!.inn;
    expect(inn.value).toBe('7701234560');
    expect(inn.source_id).toBe('test-fixture.egruogrn');
    expect(inn.fetched_at).toBeTruthy();
    expect(inn.quality).toBe('confirmed');
    // Каждый значимый факт несёт источник
    for (const f of resp.facts) {
      expect(f.source_id).toBeTruthy();
      expect(f.fetched_at).toBeTruthy();
    }
  });

  it('отделяет факты от наблюдений и гипотез (§7.4)', async () => {
    const resp = await service.analyze({ request_id: 't-sep', inn: '7802345612' });
    expect(resp.ok).toBe(true);
    // Факты — подтверждённые данные реестра
    const factFields = resp.facts.map((f) => f.field);
    expect(factFields).toContain('inn');
    expect(factFields).toContain('name');
    // Наблюдения — про признаки, с оговоркой о недоказанности
    const obsTexts = resp.observations.map((o) => o.text);
    expect(obsTexts.some((t) => /не обнаружен|не доказательство/i.test(t))).toBe(true);
    // Гипотезы имеют основание и уверенность
    for (const h of resp.hypotheses) {
      expect(h.basis.length).toBeGreaterThan(0);
      expect(['low', 'medium']).toContain(h.confidence);
    }
  });

  it('рекомендации имеют rationale и знания каталога (§7.5.7)', async () => {
    const resp = await service.analyze({ request_id: 't-recs', inn: '7802345612' });
    expect(resp.ok).toBe(true);
    expect(resp.recommendations.length).toBeGreaterThan(0);
    for (const r of resp.recommendations) {
      expect(r.rationale.length).toBeGreaterThan(20);
      expect(r.matched_rules.length).toBeGreaterThan(0);
      expect(r.knowledge_refs.length).toBeGreaterThan(0);
      expect(r.knowledge_refs[0]!.knowledge_status).toBe('draft');
      // Коммерция draft/needs_review не раскрывается (§5.3)
      expect(r.commercial_available).toBe(false);
    }
    // Для стройки без сайта: сначала собственные услуги, затем Контур
    const owners = resp.recommendations.map((r) => r.brand_owner);
    expect(owners[0]).toBe('KONTURBIZ');
    expect(owners).toContain('SKB_KONTUR');
  });

  it('не утверждает отсутствие CRM/сайта как факт (§7.4)', async () => {
    const resp = await service.analyze({ request_id: 't-noassert', inn: '7701234560' });
    expect(resp.ok).toBe(true);
    const allText = [
      ...resp.observations.map((o) => o.text),
      ...resp.hypotheses.map((h) => h.text),
      ...resp.recommendations.map((r) => r.rationale),
    ].join(' ');
    expect(/нет CRM|отсутствует CRM|нету CRM/i.test(allText)).toBe(false);
    expect(/не обнаружен|может быть нужен|возможно/i.test(allText)).toBe(true);
  });

  it('сценарий §11.2 «корректный ИНН»: полный результат', async () => {
    const resp = await service.analyze({ request_id: 't-ok', inn: '1654012341' });
    expect(resp.ok).toBe(true);
    expect(resp.message).toContain('ЛогистикПро');
    expect(resp.clarifying_questions.length).toBeGreaterThan(0);
    expect(resp.confidence_level).toBeTruthy();
    expect(resp.sources_used.length).toBeGreaterThan(0);
    // транспортная компания без ЭДО → Диадок/Логистика в рекомендациях
    const ids = resp.recommendations.map((r) => r.product_id);
    expect(ids).toContain('skb-kontur.diadoc');
  });

  it('сценарий §11.2 «некорректный ИНН»: E_INN_INVALID', async () => {
    const resp = await service.analyze({ request_id: 't-bad', inn: '7701234561' });
    expect(resp.ok).toBe(false);
    expect(resp.error_code).toBe('E_INN_INVALID');
    expect(resp.recommendations).toHaveLength(0);
  });

  it('сценарий §11.2 «несуществующий ИНН»: E_COMPANY_NOT_FOUND без выдумок', async () => {
    const resp = await service.analyze({ request_id: 't-nf', inn: '9988776654' });
    expect(resp.ok).toBe(false);
    expect(resp.error_code).toBe('E_COMPANY_NOT_FOUND');
    expect(resp.profile).toBeNull();
    expect(resp.recommendations).toHaveLength(0);
    expect(resp.message).not.toMatch(/Ромашка|Гранд|Логистик|Строй/);
  });

  it('молодой ИП без сайта: Эльба + сайт + аудит (правила ip_first_steps)', async () => {
    const resp = await service.analyze({ request_id: 't-ip', inn: '500112345247' });
    expect(resp.ok).toBe(true);
    const ids = resp.recommendations.map((r) => r.product_id);
    expect(ids).toContain('skb-kontur.elba');
    expect(ids).toContain('konturbiz.website-development');
    expect(ids).toContain('konturbiz.digital-audit');
  });

  it('конфликтующие сведения: сайт заявлен, признак сайта отсутствует (§11.2)', async () => {
    const resp = await service.analyze({ request_id: 't-conflict', inn: '540512340136' });
    expect(resp.ok).toBe(true);
    const fix = findFixtureByInn('540512340136')!;
    expect(fix.website).toBeTruthy();
    expect(fix.digital_signals.has_website).toBe(false);
    // Профиль отражает заявленный сайт (unverified/inferred), наблюдение фиксирует противоречие
    expect(resp.profile!.website.value).toBeTruthy();
    expect(resp.observations.some((o) => /не обнаружен/i.test(o.text))).toBe(true);
  });

  it('розничная торговля с онлайн-присутствием: CRM в рекомендациях', async () => {
    const resp = await service.analyze({ request_id: 't-retail', inn: '7701234560' });
    expect(resp.ok).toBe(true);
    expect(resp.recommendations.map((r) => r.product_id)).toContain('konturbiz.crm');
  });

  it('сервисная модель (салон красоты): CRM через правило services_appointments', async () => {
    const resp = await service.analyze({ request_id: 't-svc', inn: '665812340406' });
    expect(resp.ok).toBe(true);
    expect(resp.recommendations.map((r) => r.product_id)).toContain('konturbiz.crm');
  });

  it('факты из профиля: полный набор полей §7.3', () => {
    const fix = FIXTURES[0]!;
    const fetchedAt = '2026-12-26T00:00:00.000Z';
    const profile = {
      inn: { value: fix.inn, source_id: 's', fetched_at: fetchedAt, quality: 'confirmed' },
      name: { value: fix.name, source_id: 's', fetched_at: fetchedAt, quality: 'confirmed' },
      ogrn: { value: fix.ogrn, source_id: 's', fetched_at: fetchedAt, quality: 'confirmed' },
      entity_form: { value: fix.entity_form, source_id: 's', fetched_at: fetchedAt, quality: 'confirmed' },
      status: { value: fix.status, source_id: 's', fetched_at: fetchedAt, quality: 'confirmed' },
      region: { value: fix.region, source_id: 's', fetched_at: fetchedAt, quality: 'confirmed' },
      registration_date: { value: fix.registration_date, source_id: 's', fetched_at: fetchedAt, quality: 'confirmed' },
      okved_primary: { value: fix.okved_primary, source_id: 's', fetched_at: fetchedAt, quality: 'confirmed' },
      okved_extra: { value: fix.okved_extra, source_id: 's', fetched_at: fetchedAt, quality: 'confirmed' },
      website: { value: null, source_id: null, fetched_at: null, quality: 'unverified' },
      public_contacts: { value: null, source_id: null, fetched_at: null, quality: 'unverified' },
      sources_used: ['s'],
      fetched_at: fetchedAt,
      data_quality: 'good' as const,
    };
    const facts = factsFromProfile(profile);
    const fields = facts.map((f) => f.field);
    for (const required of ['inn', 'name', 'ogrn', 'entity_form', 'status', 'region', 'registration_date', 'okved_primary', 'okved_extra']) {
      expect(fields).toContain(required);
    }
  });
});

describe('Smart Match HTTP endpoint (§10, §11.3)', () => {
  it('доступен POST /api/ai/v1/smart-match и GET /fixtures', async () => {
    const { createServer } = await import('node:http');
    const { handleNodeRequest, RateLimiter } = await import('../src/Adapters/HttpAdapter.js');
    const { createApp } = await import('../src/index.js');
    const app = createApp({ AI_RATE_LIMIT_MAX: '100' });
    const limiter = new RateLimiter(60_000, 100);
    const server = createServer((req, res) => {
      void handleNodeRequest(req, res, app, limiter);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    const base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;

    try {
      const sm = await fetch(`${base}/api/ai/v1/smart-match`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ request_id: 'http-1', inn: '7802345612' }),
      });
      expect(sm.status).toBe(200);
      const smData = await sm.json();
      expect(smData.ok).toBe(true);
      expect(smData.profile.name.value).toContain('Профи Строй');
      expect(sm.headers.get('x-robots-tag')).toMatch(/noindex/);

      const invalid = await fetch(`${base}/api/ai/v1/smart-match`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ request_id: 'http-2', inn: '123' }),
      });
      const invalidData = await invalid.json();
      expect(invalidData.ok).toBe(false);
      expect(invalidData.error_code).toBe('E_INN_INVALID');

      const missing = await fetch(`${base}/api/ai/v1/smart-match`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ request_id: '' }),
      });
      expect(missing.status).toBe(400);

      const fixtures = await fetch(`${base}/api/ai/v1/smart-match/fixtures`);
      const fixturesData = await fixtures.json();
      expect(fixturesData.ok).toBe(true);
      expect(fixturesData.fixtures.length).toBe(FIXTURES.length);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
