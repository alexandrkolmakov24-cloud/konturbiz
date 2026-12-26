# Этап 0 — Отчёт предварительного аудита

**Дата:** 2026-12-26
**Исполнитель:** AI-разработчик (автономная сессия)
**Исходная ветка:** `alexandrkolmakov24-cloud/konturbiz` → `ai-work`
**Исходный commit:** `0bd8205d51959097df01fba1e76450f479ac201b` (подтверждён: «Seed KONTURBIZ own services knowledge catalogue», 2026-12-20)
**Новая рабочая ветка:** `ai-test` (создана от `0bd8205`)

Соответствие пункту 3 ТЗ v1.2 («Предварительный аудит», подпункты 1–10) — см. разделы ниже.

---

## 1. Структура ветки `ai-work` (аудит §3.1)

Ветки репозитория `konturbiz` на момент аудита:

| Ветка | Commit | Примечание |
|---|---|---|
| `main` | `66ce660` | production-сайт; не изменялась |
| `claude-rebuild-review` | `36f1394` | не используется в этой задаче; не изменялась |
| `ai-work` | `0bd8205` | рабочая база (подтверждено совпадение с ТЗ) |
| `vercel/install-vercel-web-analytics-hionkz` | `024ad60` | признак использования Vercel для сайта |

Корень репозитория — статический сайт (index.html ~109 КБ, pages/, m/, konturscan/, cases/, images/...) плюс `ai-index.json` (95 страниц, генерация 2026-09-30), `llms.txt`, `llms-full.txt`, `sitemap.xml`, `robots.txt`.

## 2. `ai-core/README.md` (аудит §3.2)

Статус в README — **«Foundation / проектная спецификация»**, что подтверждено проверкой: в `ai-core/` **отсутствуют** `src/`, `tests/`, `package.json`, конфигурация окружения. Реализации нет — только README, docs/ и knowledge/. Принципы README (переносимость, единый контракт, заменяемый провайдер, знания отдельно от промпта, разделение фактов и гипотез, безопасная конверсия) приняты как основа реализации.

## 3. Документы `ai-core/docs/` (аудит §3.3)

- `architecture.md` — контракт ChatRequest/ChatResponse, модули (Orchestrator, Knowledge, Conversation, Provider, Routing, Guardrails, Proposal), endpoints, конфигурация env, рекомендация Node.js + TypeScript (раздел 8), условия автономности (раздел 9).
- `conversation-policy.md` — роль, диалоговый цикл, правила (один вопрос, без повторов), разделение confirmed_fact / observed_signal / hypothesis / client_confirmed_need, границы SKB Kontur, лид только по явному согласию, защита от injection.
- `migration-from-rcb.md` — аудит RCB-снимка: паттерны для переноса и 7 рисков, которые нельзя копировать (system prompt с тарифами, substring-перехват quick answers, состояние без структуры, секреты в config.php и др.).
- `acceptance-tests.md` — матрица A–G и требования к отчёту разработчика.

Расхождений с ТЗ v1.2 в документах не выявлено; контракт в architecture.md расширен в реализации полем `providerName` и списком `knowledge_refs` (в духе ТЗ).

## 4. `ai-core/knowledge/` (аудит §3.4)

- `brand/konturbiz.md` — карточка бренда (draft): позиционирование, направления, партнёрская роль, брендовые границы (RC CITY/RC PAY — отдельный контур).
- `products/` — `product.schema.json`, `catalog.seed.json` (5 продуктов СКБ Контур), `services.seed.json` (7 собственных услуг + домен-исключение RC).
- `sources/source-inventory.md` — первичная инвентаризация: 10 партнёрских страниц СКБ Контур, 12 направлений собственных услуг/диагностики, pages/knowledge, cases; порядок обработки.

## 5. Каталоги seeds (аудит §3.5)

- Все seed-записи: `knowledge_status: draft`, `commercial.commercial_status: needs_review`, цены/тарифы пустые — **правильно**: не подтверждённые данные не активируются (ТЗ §6.1).
- Покрытие vs source-inventory: партнёрские страницы 5/10, собственные направления 7/12. В `ai-test` каталог расширен до **10 + 10** записей: недостающие записи добавлены как черновые заглушки с честными описаниями и пометкой «содержимое страницы не извлечено; требует сверки» (это не подтверждение ассортимента, а регистрация страниц).

## 6. `product.schema.json` (аудит §3.6) — выявленное расхождение и решение

**Расхождение:** ТЗ v1.2 §6.1 требует статусы `ACTIVE, DRAFT, NEEDS_CONFIRMATION, SUSPENDED, DEPRECATED, ARCHIVED`, а схема v1.0 использует `knowledge_status: draft|verified|stale|conflict|deprecated` + `commercial_status: verified|needs_review|not_public|not_applicable|stale`.

**Решение (совместимо с существующими seeds):** схема расширена до v1.1 — добавлены необязательные поля:
- `catalog_status` (жизненный цикл каталога, enum из ТЗ; отсутствие = DRAFT);
- `visibility` {public, internal, smart_match, proposal};
- `changelog[]`.

Политика раскрытия коммерции в Core: `commercial_status = verified` **И** `knowledge_status = verified` **И** `catalog_status = ACTIVE` **И** свежая `terms_verified_at` (≤180 дней). Все текущие seeds не проходят проверку → точные условия не выдаются, что соответствует ТЗ §5.3 и MVP-ограничению.

Также добавлен отсутствующий **реестр поставщиков** (ТЗ §6.2): `knowledge/suppliers/suppliers.seed.json` + `suppliers.schema.json` (KONTURBIZ — internal; СКБ Контур — partner_vendor; оба draft; автоматическая передача заявок партнёру отключена).

## 7. API и сборка сайта (аудит §3.7)

- Сборки как таковой нет: сайт — статические HTML-файлы; в корне отсутствуют `package.json`, `vercel.json`, сборочные конфиги.
- `api/copy-alert.php` и `api/_log/` — PHP-скрипт логирования копирования; на Vercel PHP не исполняется (ок), файл оставлен без изменений.
- `.htaccess.txt` — только `AddCharset UTF-8 .txt`.
- Ветка `vercel/install-vercel-web-analytics-*` указывает, что сайт уже подключён к проекту Vercel → Preview Deployment для тестового контура технически возможен через отдельный проект/branch с Root Directory = `ai-core`.

## 8. Репозиторий `russian-digital-ai-chat` (аудит §3.8, без изменений)

Снимок через GitHub API (SSH/live-аудит не выполнялся, изменений не вносилось):

- Последний коммит ветки: `e820711` «Initial full site backup», 2026-11-24 — совпадает с оценкой заказчика.
- Структура подтверждает `migration-from-rcb.md`: `chat.php`, `rcb-ai/` (ai-engine, config, conversation, knowledge, leads), `js/`, `assets/docs/` (PDF RC CITY/RC HOME/Partner Profi), `api/`, `keysy/`, `loyalty-calculator/`, `tarify-rc-city/` и т.д.
- **`rcb-ai/config.php` намеренно не открывался** (содержит секреты; ТЗ §2.2 запрещает перенос секретов). В KONTURBIZ AI Core секреты — только env-переменные.
- Live-аудит RCB (SSH) остаётся за рамками задачи; для Этапа 5 (Smart Match / Data Engine) потребуется отдельное согласование.

## 9. Документированная архитектура RCB vs фактическая реализация (аудит §3.9)

| Документировано в migration-from-rcb.md | Подтверждено снимком | Действие для KONTURBIZ |
|---|---|---|
| Единый endpoint + виджет; история JSON; лиды в JSON/Sheets | Да (chat.php, js/, rcb-ai/leads.php) | Паттерн перенесён: тонкий HTTP-адаптер + Core |
| System prompt содержит тарифы/факты (риск №1) | Структура knowledge.php соответствует | НЕ переносить: знания в seeds, промпт без фактов |
| findQuickAnswer перехватывает по подстроке (риск №2) | Да | НЕ переносить: router только направляет, финальное решение за провайдером+retrieval; есть fallback-тест |
| Секреты в config.php (риск №5) | Да (файл не читался) | env/secret manager; в репозитории только `.env.example` |
| История без структуры состояния (риск №3) | Да | ConversationState: stage, known_facts, hypotheses, asked_questions… |

Вывод: документация `ai-work` соответствует снимку RCB; известные дефекты RCB в новой реализации закрыты архитектурно и покрыты тестами.

## 10. Runtime и инфраструктура (ТЗ §3, финальный пункт; §4)

- Проверено в тестовом окружении: **Node.js v24 + TypeScript 5.7** — сборка, 85 автотестов (vitest), запуск сервера и CLI проходят.
- Vercel Node Functions (`@vercel/node@5`) — стандартный путь; в `ai-core/` подготовлены `vercel.json`, функции `api/chat.ts`, `api/health.ts` и статическая тестовая страница `public/test-chat.html`.
- **Решение:** единый стек Node.js + TypeScript (как зафиксировано в `ai-work` architecture.md §8 и подтверждено заказчиком). Параллельная реализация 22 PHP-компонентов RCB не ведётся — переносится только проверенная бизнес-логика диалога/лидов в виде паттернов.
- GitHub Pages для AI backend не используется (статический хостинг) — согласовано с ТЗ §10.

## 11. Итоговые перечни

### 11.1. Переиспользовано без изменений

- `ai-core/docs/*` — 4 документа (архитектура, политика диалога, миграция, приёмочные тесты).
- `knowledge/brand/konturbiz.md`, `sources/source-inventory.md`.
- Исходные 12 записей каталога (5 СКБ Контур + 7 услуг KONTURBIZ) — дополнены, не изменены по смыслу.
- Требования к контрактам и матрица приёмочных тестов.

### 11.2. Адаптировано

- `product.schema.json` → v1.1 (catalog_status, visibility, changelog).
- Каталог seeds → 20 записей (заглушки помечены как незавершённые).
- Паттерны RCB (endpoint, история, лид-гейт) → TypeScript-реализация с guardrails.

### 11.3. Разработано с нуля (в ветке `ai-test`)

- `src/Contracts` — единый контракт запроса/ответа + валидация.
- `src/Core` — Orchestrator (полный цикл обработки), Config.
- `src/Knowledge` — Catalog, лексический Retriever, FreshnessPolicy, BrandPolicy.
- `src/Routing` — IntentRouter (rule-assisted, позиционная эвристика, fallback).
- `src/Guardrails` — CommercialGuard, BrandBoundaryGuard, LeadConsentGuard, PromptInjectionGuard.
- `src/Conversation` — Memory/File хранилища c TTL и атомарной записью.
- `src/Providers` — MockProvider (демо/тесты) + OpenAICompatProvider (OpenAI/OpenRouter/Gemini-compat/GLM).
- `src/Adapters` — HTTP-адаптер (origin allowlist, endpoint key, rate limit, лимит тела) + CLI.
- `api/*` — Vercel-функции; `public/test-chat.html` — тестовая страница (2 вкладки, noindex).
- `tests/` — 85 автотестов (6 файлов), включая приёмочную матрицу B/C/D/F.

### 11.4. Не реализовано в этом запуске (по решению заказчика и ТЗ §13)

- Smart Match / анализ по ИНН (Этап 5) — вкладка помечена «в разработке».
- Подключение реального LLM в превью (нужен ключ в env на стороне развёртывания).
- Production CRM, КП-генератор, админ-панель, массовое обогащение — вне первого запуска.

## 12. Открытые вопросы для заказчика

1. Значения env для Preview Deployment (AI_PROVIDER/модель/ключ, AI_ALLOWED_ORIGINS, AI_ENDPOINT_KEY) — задаются в Vercel-проекте.
2. Подтверждение партнёрских условий СКБ Контур для перевода записей каталога из draft в verified/ACTIVE.
3. Согласование текстов согласий C1–C6 с юристом (проектное разделение целей уже заложено в контракт).

---

*Production (`main`), `claude-rebuild-review`, действующий RCB AI и его конфигурация в рамках Этапа 0–4 не изменялись.*
