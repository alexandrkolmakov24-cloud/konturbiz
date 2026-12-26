/**
 * Каталог знаний KONTURBIZ AI — типы, соответствующие product.schema.json (v1.1).
 * Коммерческие поля раскрываются только при подтверждённых статусах.
 */
import type { CatalogLifecycleStatus, KnowledgeRecordStatus } from '../Contracts/index.js';

export type BrandOwner = 'KONTURBIZ' | 'SKB_KONTUR';

export interface CommercialBlock {
  price_from: number | null;
  currency: string;
  billing_period: string | null;
  tariffs: Array<Record<string, unknown>>;
  promotion: string | null;
  referral_url: string | null;
  terms_verified_at: string | null;
  commercial_status: 'verified' | 'needs_review' | 'not_public' | 'not_applicable' | 'stale';
}

export interface ProductSource {
  source_id: string;
  source_type: 'official_vendor' | 'contract' | 'partner_page' | 'internal_document' | 'customer_confirmed';
  url_or_path: string;
  checked_at: string;
  note?: string;
}

export interface ProductVisibility {
  public: boolean;
  internal: boolean;
  smart_match: boolean;
  proposal: boolean;
}

export interface Product {
  product_id: string;
  name: string;
  brand_owner: BrandOwner;
  product_type: string;
  category?: string;
  description: string;
  target_audience: string[];
  business_tasks: string[];
  applicability: string[];
  exclusions?: string[];
  limitations?: string[];
  capabilities?: string[];
  commercial: CommercialBlock;
  sales_questions?: string[];
  objections?: Array<Record<string, unknown>>;
  related_products?: string[];
  official_url?: string | null;
  sources: ProductSource[];
  knowledge_status: KnowledgeRecordStatus;
  confidence?: number;
  last_reviewed_at?: string | null;
  /** Каталожный статус жизненного цикла; отсутствует в старых seeds → считается DRAFT. */
  catalog_status?: CatalogLifecycleStatus;
  visibility?: ProductVisibility;
  changelog?: Array<{ date: string; note: string }>;
}

export interface SeedFile {
  schema_version: string;
  catalog_status: string;
  products: Product[];
  [key: string]: unknown;
}

export class Catalog {
  private readonly byId = new Map<string, Product>();

  constructor(products: Product[]) {
    for (const p of products) this.byId.set(p.product_id, p);
  }

  static fromSeeds(seedFiles: SeedFile[]): Catalog {
    const products: Product[] = [];
    for (const seed of seedFiles) {
      for (const p of seed.products ?? []) products.push(p);
    }
    return new Catalog(products);
  }

  all(): Product[] {
    return [...this.byId.values()];
  }

  get(id: string): Product | undefined {
    return this.byId.get(id);
  }

  byBrand(owner: BrandOwner): Product[] {
    return this.all().filter((p) => p.brand_owner === owner);
  }

  get size(): number {
    return this.byId.size;
  }
}
