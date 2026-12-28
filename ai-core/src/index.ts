/**
 * Точка сборки приложения: конфигурация → провайдер → хранилище → каталог → Core.
 * Единая фабрика для server.ts, Vercel-функций и CLI.
 */
import { loadConfig, type CoreConfig } from './Core/Config.js';
import { Orchestrator } from './Core/Orchestrator.js';
import { Catalog, type SeedFile } from './Knowledge/Catalog.js';
import { Retriever } from './Knowledge/Retriever.js';
import { IntentRouter } from './Routing/IntentRouter.js';
import { CommercialGuard } from './Guardrails/CommercialGuard.js';
import { BrandBoundaryGuard } from './Guardrails/BrandBoundaryGuard.js';
import { LeadConsentGuard } from './Guardrails/LeadConsentGuard.js';
import { PromptInjectionGuard } from './Guardrails/InjectionGuard.js';
import { MemoryConversationStore, FileConversationStore, type ConversationStore } from './Conversation/Store.js';
import { MockProvider } from './Providers/MockProvider.js';
import { OpenAICompatProvider } from './Providers/OpenAICompatProvider.js';
import type { LLMProvider } from './Providers/types.js';
import type { AppContext } from './Adapters/HttpAdapter.js';
import { SmartMatchService } from './SmartMatch/SmartMatchService.js';

// Seed-каталоги в комплекте с модулем (knowledge/ переносится вместе с ai-core).
import servicesSeed from '../knowledge/products/services.seed.json' with { type: 'json' };
import catalogSeed from '../knowledge/products/catalog.seed.json' with { type: 'json' };
import suppliersSeed from '../knowledge/suppliers/suppliers.seed.json' with { type: 'json' };

export function buildCatalog(config: CoreConfig): Catalog {
  const seeds: SeedFile[] = [
    servicesSeed as unknown as SeedFile,
    catalogSeed as unknown as SeedFile,
  ];
  void suppliersSeed; // реестр поставщиков — данные Этапа 3; retrieval идёт по каталогу продуктов
  return Catalog.fromSeeds(seeds);
}

export function buildProvider(config: CoreConfig): LLMProvider {
  if (config.provider === 'openai-compat') {
    return new OpenAICompatProvider({
      baseUrl: config.baseUrl,
      apiKey: config.apiKey,
      model: config.model,
      timeoutMs: config.timeoutMs,
      maxOutputTokens: config.maxOutputTokens,
      temperature: config.temperature,
    });
  }
  return new MockProvider();
}

export function buildStore(config: CoreConfig): ConversationStore {
  if (config.storagePath) {
    return new FileConversationStore(config.storagePath, 86_400_000);
  }
  return new MemoryConversationStore(config.conversationTtlMs);
}

export interface BuiltApp extends AppContext {
  provider: LLMProvider;
}

export function createApp(env: Record<string, string | undefined> = process.env): BuiltApp {
  const config = loadConfig(env);
  const catalog = buildCatalog(config);
  const provider = buildProvider(config);
  const store = buildStore(config);
  const orchestrator = new Orchestrator({
    catalog,
    store,
    provider,
    router: new IntentRouter(),
    retriever: new Retriever(catalog.all()),
    commercialGuard: new CommercialGuard(),
    brandGuard: new BrandBoundaryGuard(),
    leadGuard: new LeadConsentGuard(),
    injectionGuard: new PromptInjectionGuard(),
  });
  const smartMatch = new SmartMatchService(catalog.all());
  return { orchestrator, config, provider, providerName: provider.name, smartMatch };
}
