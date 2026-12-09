import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Logger } from 'drizzle-orm/logger';
import { AppError } from '../shared/errors';
import { drizzleNodeSqlite, type NodeSqliteDatabase } from './drizzle-node-sqlite';
import * as schema from './schema';
import {
  type MigrationManifestEntry,
  type MigrationStatus,
  getMigrationStatus,
  runMigrations,
} from './migrator';

export type AppSchema = typeof schema;
export type Orm = NodeSqliteDatabase<AppSchema>;
export type Tx = Parameters<Parameters<Orm['transaction']>[0]>[0];
export type DbOrTx = Orm | Tx;

export interface GymDatabaseOptions {
  dbPath: string;
  migrationsDir?: string;
  appVersion?: string;
  logger?: Logger;
  busyTimeoutMs?: number;
  autoMigrate?: boolean;
  synchronous?: 'NORMAL' | 'FULL';
  beforeMigrate?: (pending: readonly MigrationManifestEntry[]) => void;
}

export interface IntegrityReport {
  integrityOk: boolean;
  integrityMessages: string[];
  foreignKeysOk: boolean;
  foreignKeyIssues: Array<Record<string, unknown>>;
  quickCheckMs: number;
  fullCheckMs?: number;
}

export interface DatabaseStats {
  dbPath: string;
  dbSizeBytes: number;
  walSizeBytes: number;
  pageCount: number;
  pageSizeBytes: number;
  freelistPages: number;
  journalMode: string;
  foreignKeysEnabled: boolean;
  sqliteVersion: string;
  tableCount: number;
  indexCount: number;
  triggerCount: number;
  schemaVersion: number;
}

export function defaultMigrationsDir(): string {
  const envDir = process.env['GYM_MIGRATIONS_DIR'];
  if (envDir) return path.resolve(envDir);
  // Works from repo root (dev/tsx), compiled dist/main/src/db, and packaged resources.
  const candidates = [
    path.resolve(process.cwd(), 'migrations'),
    path.resolve(__dirname, '../../../../migrations'),
    path.resolve(__dirname, '../../../../../migrations'),
    (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
      ? path.join((process as NodeJS.Process & { resourcesPath?: string }).resourcesPath!, 'migrations')
      : '',
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, 'manifest.json'))) return c;
  }
  return path.resolve(process.cwd(), 'migrations');
}

function applyPragmas(client: DatabaseSync, dbPath: string, busyTimeoutMs: number, synchronous: 'NORMAL' | 'FULL'): void {
  const timeout = Math.max(250, Math.min(30_000, Math.trunc(busyTimeoutMs)));
  client.exec(`PRAGMA busy_timeout = ${timeout}`);
  client.exec('PRAGMA foreign_keys = ON');
  client.exec('PRAGMA recursive_triggers = OFF');
  client.exec('PRAGMA trusted_schema = OFF');
  client.exec('PRAGMA temp_store = MEMORY');
  client.exec('PRAGMA cache_size = -16000');
  client.exec('PRAGMA mmap_size = 268435456');
  if (dbPath !== ':memory:') {
    client.exec('PRAGMA journal_mode = WAL');
    client.exec(`PRAGMA synchronous = ${synchronous}`);
    client.exec('PRAGMA wal_autocheckpoint = 1000');
  } else {
    client.exec('PRAGMA synchronous = FULL');
  }
}

export class GymDatabase {
  private client!: DatabaseSync;
  private ormInstance!: Orm;
  private openState = false;
  private revision = 0;
  readonly dbPath: string;
  readonly migrationsDir: string;
  readonly appVersion: string;
  private readonly logger?: Logger;
  private readonly busyTimeoutMs: number;
  private readonly synchronous: 'NORMAL' | 'FULL';
  private reopenListeners = new Set<(orm: Orm) => void>();

  constructor(private readonly options: GymDatabaseOptions) {
    this.dbPath = options.dbPath;
    this.migrationsDir = options.migrationsDir ?? defaultMigrationsDir();
    this.appVersion = options.appVersion ?? '1.0.0';
    this.logger = options.logger;
    this.busyTimeoutMs = options.busyTimeoutMs ?? 5000;
    // ADR-001: FULL synchronous under WAL for zero committed-transaction loss on power failure.
    this.synchronous = options.synchronous ?? 'FULL';
    if (options.autoMigrate !== false) {
      this.open();
      this.migrate(options.beforeMigrate);
    }
  }

  open(): Orm {
    if (this.openState) return this.ormInstance;
    if (this.dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    }
    const client = new DatabaseSync(this.dbPath, { timeout: this.busyTimeoutMs });
    try {
      applyPragmas(client, this.dbPath, this.busyTimeoutMs, this.synchronous);
    } catch (error) {
      try {
        client.close();
      } catch {
        // Ignore secondary close error.
      }
      throw new AppError('INTEGRITY_ERROR', 'Unable to initialize the local SQLite database.', { cause: error });
    }
    this.client = client;
    this.ormInstance = drizzleNodeSqlite(client, this.logger ? { schema, logger: this.logger } : { schema });
    this.openState = true;
    this.revision += 1;
    return this.ormInstance;
  }

  get orm(): Orm {
    if (!this.openState) return this.open();
    return this.ormInstance;
  }

  get raw(): DatabaseSync {
    if (!this.openState) this.open();
    return this.client;
  }

  get isOpen(): boolean {
    return this.openState;
  }

  get connectionRevision(): number {
    return this.revision;
  }

  migrate(beforeMigrate?: (pending: readonly MigrationManifestEntry[]) => void): MigrationStatus {
    const hook = beforeMigrate ?? this.options.beforeMigrate;
    return runMigrations(this.raw, this.migrationsDir, {
      appVersion: this.appVersion,
      ...(hook ? { beforeMigrate: hook } : {}),
    });
  }

  migrationStatus(): MigrationStatus {
    return getMigrationStatus(this.raw, this.migrationsDir);
  }

  tx<T>(fn: (tx: Tx) => T, behavior: 'deferred' | 'immediate' | 'exclusive' = 'immediate'): T {
    return this.orm.transaction(fn, { behavior });
  }

  checkIntegrity(full = false): IntegrityReport {
    const t0 = performance.now();
    const quickRows = this.raw.prepare('PRAGMA quick_check').all() as Array<Record<string, unknown>>;
    const quickCheckMs = Math.round((performance.now() - t0) * 100) / 100;
    const quickMessages = quickRows.map((r) => String(Object.values(r)[0]));
    let messages = quickMessages;
    let fullCheckMs: number | undefined;
    if (full) {
      const t1 = performance.now();
      const fullRows = this.raw.prepare('PRAGMA integrity_check').all() as Array<Record<string, unknown>>;
      fullCheckMs = Math.round((performance.now() - t1) * 100) / 100;
      messages = fullRows.map((r) => String(Object.values(r)[0]));
    }
    const fkRows = this.raw.prepare('PRAGMA foreign_key_check').all() as Array<Record<string, unknown>>;
    return {
      integrityOk: messages.length === 1 && messages[0] === 'ok',
      integrityMessages: messages,
      foreignKeysOk: fkRows.length === 0,
      foreignKeyIssues: fkRows.map((r) => ({ ...r })),
      quickCheckMs,
      ...(fullCheckMs !== undefined ? { fullCheckMs } : {}),
    };
  }

  checkpoint(mode: 'PASSIVE' | 'FULL' | 'TRUNCATE' | 'RESTART' = 'PASSIVE'): void {
    if (!this.openState || this.dbPath === ':memory:') return;
    this.raw.exec(`PRAGMA wal_checkpoint(${mode})`);
  }

  stats(): DatabaseStats {
    const scalar = (pragma: string): number | string => {
      const row = this.raw.prepare(`PRAGMA ${pragma}`).get() as Record<string, unknown> | undefined;
      const v = row ? Object.values(row)[0] : 0;
      return typeof v === 'string' ? v : Number(v ?? 0);
    };
    const counts = this.raw
      .prepare(
        `SELECT
          sum(case when type = 'table' and name not like 'sqlite_%' and sql not like 'CREATE VIRTUAL%' then 1 else 0 end) tables,
          sum(case when type = 'index' then 1 else 0 end) indexes,
          sum(case when type = 'trigger' then 1 else 0 end) triggers
         FROM sqlite_schema`,
      )
      .get() as { tables: number; indexes: number; triggers: number };
    const sizeOf = (p: string) => {
      try {
        return fs.statSync(p).size;
      } catch {
        return 0;
      }
    };
    const pageCount = Number(scalar('page_count'));
    const pageSize = Number(scalar('page_size'));
    let schemaVersion = 0;
    try {
      schemaVersion = this.migrationStatus().currentVersion;
    } catch {
      schemaVersion = 0;
    }
    return {
      dbPath: this.dbPath,
      dbSizeBytes: this.dbPath === ':memory:' ? pageCount * pageSize : sizeOf(this.dbPath),
      walSizeBytes: this.dbPath === ':memory:' ? 0 : sizeOf(`${this.dbPath}-wal`),
      pageCount,
      pageSizeBytes: pageSize,
      freelistPages: Number(scalar('freelist_count')),
      journalMode: String(scalar('journal_mode')),
      foreignKeysEnabled: Number(scalar('foreign_keys')) === 1,
      sqliteVersion: String((this.raw.prepare('SELECT sqlite_version() AS v').get() as { v: string }).v),
      tableCount: Number(counts.tables ?? 0),
      indexCount: Number(counts.indexes ?? 0),
      triggerCount: Number(counts.triggers ?? 0),
      schemaVersion,
    };
  }

  onReopen(listener: (orm: Orm) => void): () => void {
    this.reopenListeners.add(listener);
    return () => this.reopenListeners.delete(listener);
  }

  close(): void {
    if (!this.openState) return;
    this.checkpoint('PASSIVE');
    this.client.close();
    this.openState = false;
  }

  reopen(): Orm {
    if (this.openState) this.close();
    const orm = this.open();
    this.migrate();
    const health = this.checkIntegrity(true);
    if (!health.integrityOk || !health.foreignKeysOk) {
      throw new AppError('INTEGRITY_ERROR', 'Database failed integrity verification after reopening.');
    }
    for (const listener of this.reopenListeners) listener(orm);
    return orm;
  }
}
