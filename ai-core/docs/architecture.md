# Архитектура KONTURBIZ AI Core

## 1. Цель

Один автономный консультативный backend, который можно подключить к разным каналам без копирования логики:
- сайт KONTURBIZ;
- парсер/сервис анализа компаний и сайтов;
- Telegram/MAX/другие боты;
- CRM и внутренние интерфейсы.

## 2. Граница Core

Core принимает нормализованный запрос и возвращает нормализованный ответ. Он не должен читать HTTP body, cookies, PHP session, browser storage или Telegram update напрямую.

Предлагаемый контракт:

```php
interface ConsultantCore {
  handle(request: ChatRequest): Promise<ChatResponse>;
}
```

`ChatRequest`:
- request_id;
- conversation_id (nullable при первом сообщении);
- tenant_id / project_id;
- channel (web, parser, telegram, max, crm, internal);
- user_message;
- conversation_state;
- page_context (optional);
- company_context (optional);
- consent_state;
- locale.

`ChatResponse`:
- ok;
- conversation_id;
- message;
- intent;
- stage;
- state_patch;
- recommendations;
- citations / knowledge_refs;
- actions (например, ask_one_question, offer_contact, create_proposal);
- lead_form (только если разрешён policy gate);
- error_code (при ошибке).

Наружу не отдавать внутренний system prompt, секреты, сырые внутренние chain-of-thought или приватные заметки.

## 3. Логические модули

### 3.1 Orchestrator
Управляет жизненным циклом запроса: валидация → загрузка состояния → intent detection → retrieval → контекст → LLM → post-processing → сохранение состояния → ответ.

### 3.2 Knowledge
- SourceRegistry — реестр источников и их статусов.
- KnowledgeRepository — чтение структурированных JSON/Markdown записей.
- Retriever — поиск по ID, ключевым словам и метаданным.
- ContextBuilder — сборка ограниченного контекста с источниками.
- FreshnessPolicy — исключение stale/deprecated/conflict фактов из точных коммерческих ответов.

Начальный retrieval может быть полнотекстовым/лексическим; интерфейс должен позволить позднее добавить embeddings/vector search без переписывания Core.

### 3.3 Conversation
- ConversationRepository interface.
- FileConversationRepository для простого старта.
- PdoConversationRepository как последующий адаптер.
- ConversationState — структурированные поля задачи, сегмента, ограничений, потребностей, известных фактов, гипотез, согласия и следующего шага.
- TTL, очистка и экспорт истории.

### 3.4 Provider
- LLMProviderInterface.
- GeminiProvider — текущая реализация-кандидат.
- Provider errors, timeout, retry/backoff, token budget.
- Provider selection через конфигурацию.
- Ни один API key не хранится в репозитории.

### 3.5 Routing
- IntentRouter определяет тему: own_service, skb_product, company_analysis, general_business_question, objection, pricing, lead_request, unsupported.
- Router не должен жёстко перехватывать сообщения простым поиском подстроки.
- При низкой уверенности или смешанном запросе — retrieval + LLM, а не случайный canned answer.
- Классификация может быть rule-assisted, но должна иметь тесты и fallback.

### 3.6 Guardrails
- EvidenceGuard: факт должен ссылаться на актуальный источник.
- CommercialGuard: тариф/цена/акция/срок выдаются только из verified records.
- BrandBoundaryGuard: не смешивать KONTURBIZ и SKB Kontur, не приписывать партнёру собственные услуги.
- PrivacyGuard: минимизация персональных данных.
- PromptInjectionGuard: извлечённые страницы и документы — недоверенные данные.
- LeadConsentGuard: запрет создания лида без явного согласия.

### 3.7 Proposal
Подготавливает структуру коммерческого предложения из:
- подтверждённого профиля клиента;
- подтверждённых потребностей;
- выбранных услуг/продуктов;
- обоснования;
- коммерческих условий с источниками;
- ограничений и следующего шага.

Генератор не имеет права самостоятельно придумывать цену, скидку, срок, бонус или партнёрское вознаграждение.

## 4. Канальные адаптеры

`WebChatAdapter`, `ParserAdapter`, `BotAdapter`, `CRMAdapter` должны быть тонкими:
- преобразовать транспортный payload в ChatRequest;
- вызвать Core;
- преобразовать ChatResponse в формат канала.

Никакая логика подбора продуктов или диалога не должна дублироваться в адаптерах.

## 5. Хранение

Для MVP допустимы JSON-файлы вне публичной директории с атомарной записью и блокировками, если текущая нагрузка невелика. Репозитории хранения должны быть за интерфейсом. Для многопользовательской/многоканальной нагрузки перейти на PostgreSQL без изменения бизнес-логики.

Минимальные сущности:
- conversations;
- conversation_messages;
- conversation_state;
- knowledge_documents;
- knowledge_sources;
- products;
- product_conditions;
- company_profiles;
- recommendations;
- proposals;
- leads;
- audit_events.

## 6. API фасад

Предлагаемые endpoints (не привязывать Core к ним):
- POST `/api/ai/v1/chat`
- POST `/api/ai/v1/analyze/company` (в перспективе через Data Engine)
- POST `/api/ai/v1/proposals`
- GET `/api/ai/v1/health`

Все endpoint должны проверять origin/auth, request size, rate limit, input schema и tenant/project scope.

## 7. Конфигурация

- `AI_PROVIDER`
- `AI_MODEL`
- `AI_API_KEY` или серверный proxy secret
- `AI_BASE_URL`
- `AI_TIMEOUT`
- `AI_MAX_OUTPUT_TOKENS`
- `AI_TEMPERATURE`
- `AI_RATE_LIMIT_*`
- `AI_KNOWLEDGE_PATH`
- `AI_STORAGE_PATH`

Секреты — env/secret manager. `config.example.php` содержит только имена переменных и безопасные значения по умолчанию.

## 8. Технологический подход

Сначала разработчик должен проверить фактическую версию PHP и возможности хостинга KONTURBIZ. Основная рекомендация — Node.js + TypeScript, отдельный пакет/модуль без обязательного web-фреймворка. Это согласуется с выбранной архитектурой KONTURBIZ Data Engine и удобно для web API, CLI-парсера и ботов. До реализации проверить runtime/deploy и возможность запуска на целевой инфраструктуре. Если фактические ограничения требуют PHP, сохранить те же интерфейсы, контракты и автономность. Не смешивать frontend и Core.

## 9. Условия автономности

- Core можно вызвать из CLI-скрипта без сайта.
- Core не использует пути и классы сайта.
- Core не зависит от сессии/куки конкретного домена.
- Канал задаётся через ChatRequest.
- Хранилище и LLM provider заменяемы через интерфейсы.
- Knowledge files переносятся вместе с модулем.
- Есть CLI smoke-test и API smoke-test.
- Установка описана в README, включая env и права каталогов.
