import type { DatabaseSync } from 'node:sqlite';
import { buildMemberSearchNorm, toFtsTrigramQuery } from '../domain/text/normalize';

export type SearchEntityType = 'member' | 'membership' | 'invoice' | 'payment' | 'trainer' | 'product' | 'employee' | 'supplier';

export interface SearchDocument {
  entityType: SearchEntityType;
  entityId: string;
  requiredPermission: string;
  title: string;
  searchableParts: Array<string | null | undefined>;
}

/**
 * Maintains app-owned FTS5 trigram index (migration 0002). Takes a live connection getter so
 * Backup/Restore atomic swap + GymDatabase.reopen() never leaves a stale DatabaseSync handle.
 * Call upsert/remove inside the same GymDatabase.tx(...) as the underlying entity mutation.
 */
export class SearchIndexer {
  constructor(private readonly getRaw: () => DatabaseSync) {}

  private get raw(): DatabaseSync {
    return this.getRaw();
  }

  upsert(doc: SearchDocument): void {
    const raw = this.raw;
    raw
      .prepare('DELETE FROM global_search_fts WHERE entity_type = ? AND entity_id = ?')
      .run(doc.entityType, doc.entityId);
    const searchable = buildMemberSearchNorm(doc.searchableParts);
    raw
      .prepare('INSERT INTO global_search_fts (entity_type, entity_id, required_permission, title, searchable) VALUES (?, ?, ?, ?, ?)')
      .run(doc.entityType, doc.entityId, doc.requiredPermission, doc.title, `${doc.title} ${searchable}`);
  }

  remove(entityType: SearchEntityType, entityId: string): void {
    this.raw.prepare('DELETE FROM global_search_fts WHERE entity_type = ? AND entity_id = ?').run(entityType, entityId);
  }

  search(query: string, limit = 30): Array<{ entityType: SearchEntityType; entityId: string; requiredPermission: string; title: string }> {
    const fts = toFtsTrigramQuery(query);
    if (!fts) return [];
    const safeLimit = Math.max(1, Math.min(100, Math.trunc(limit)));
    return this.raw
      .prepare('SELECT entity_type AS entityType, entity_id AS entityId, required_permission AS requiredPermission, title FROM global_search_fts WHERE global_search_fts MATCH ? LIMIT ?')
      .all(fts, safeLimit) as unknown as Array<{
      entityType: SearchEntityType;
      entityId: string;
      requiredPermission: string;
      title: string;
    }>;
  }

  count(): number {
    const row = this.raw.prepare('SELECT count(*) n FROM global_search_fts').get() as { n: number };
    return Number(row.n);
  }

  clear(): void {
    this.raw.exec("DELETE FROM global_search_fts; INSERT INTO global_search_fts(global_search_fts) VALUES('optimize');");
  }

  optimize(): void {
    this.raw.exec("INSERT INTO global_search_fts(global_search_fts) VALUES('optimize');");
  }
}
