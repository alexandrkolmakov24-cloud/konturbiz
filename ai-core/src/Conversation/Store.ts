/**
 * ConversationStore — хранение состояния и истории диалога за интерфейсом.
 * MemoryConversationStore — serverless-превью (TTL, очистка).
 * FileConversationStore — автономный сервер (атомарная запись JSON).
 */
import { mkdir, readFile, rename, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import type { ConversationState } from '../Contracts/index.js';

export interface StoredMessage {
  role: 'user' | 'assistant';
  text: string;
  at: string;
}

export interface ConversationRecord {
  conversation_id: string;
  tenant_id: string;
  state: ConversationState;
  history: StoredMessage[];
  created_at: string;
  updated_at: string;
}

export interface ConversationStore {
  load(conversationId: string): Promise<ConversationRecord | null>;
  save(record: ConversationRecord): Promise<void>;
  delete(conversationId: string): Promise<void>;
}

export class MemoryConversationStore implements ConversationStore {
  private readonly records = new Map<string, ConversationRecord>();
  private readonly expires = new Map<string, number>();

  constructor(private readonly ttlMs: number = 3_600_000) {}

  async load(conversationId: string): Promise<ConversationRecord | null> {
    this.cleanup();
    return this.records.get(conversationId) ?? null;
  }

  async save(record: ConversationRecord): Promise<void> {
    this.cleanup();
    this.records.set(record.conversation_id, record);
    this.expires.set(record.conversation_id, Date.now() + this.ttlMs);
  }

  async delete(conversationId: string): Promise<void> {
    this.records.delete(conversationId);
    this.expires.delete(conversationId);
  }

  private cleanup(): void {
    const now = Date.now();
    for (const [id, exp] of this.expires) {
      if (exp < now) {
        this.records.delete(id);
        this.expires.delete(id);
      }
    }
  }
}

function safeId(id: string): string {
  // Защита от path traversal.
  return id.replace(/[^a-zA-Z0-9_-]/g, '_');
}

export class FileConversationStore implements ConversationStore {
  constructor(
    private readonly dir: string,
    private readonly ttlMs: number = 86_400_000,
  ) {}

  private path(id: string): string {
    return join(this.dir, `${safeId(id)}.json`);
  }

  async load(conversationId: string): Promise<ConversationRecord | null> {
    try {
      const raw = await readFile(this.path(conversationId), 'utf8');
      const rec = JSON.parse(raw) as ConversationRecord;
      if (Date.now() - Date.parse(rec.updated_at) > this.ttlMs) {
        await this.delete(conversationId);
        return null;
      }
      return rec;
    } catch {
      return null;
    }
  }

  async save(record: ConversationRecord): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const target = this.path(record.conversation_id);
    const tmp = `${target}.${Date.now()}.tmp`;
    await writeFile(tmp, JSON.stringify(record, null, 2), 'utf8');
    await rename(tmp, target); // атомарная замена
  }

  async delete(conversationId: string): Promise<void> {
    try {
      await unlink(this.path(conversationId));
    } catch {
      // отсутствие файла — не ошибка
    }
  }
}
