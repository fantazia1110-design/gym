import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { type DatabaseSync } from 'node:sqlite';
import { AppError } from '../shared/errors';

export interface MigrationManifestEntry {
  version: number;
  name: string;
  file: string;
  bytes: number;
  sha256: string;
}

export interface MigrationManifest {
  format: 'gym-sqlite-migrations';
  manifestVersion: number;
  latestVersion: number;
  entries: MigrationManifestEntry[];
}

export interface AppliedMigration {
  version: number;
  name: string;
  fileName: string;
  sha256: string;
  appliedAt: string;
  executionMs: number;
  appVersion: string;
}

export interface MigrationStatus {
  currentVersion: number;
  latestVersion: number;
  applied: AppliedMigration[];
  pending: MigrationManifestEntry[];
  upToDate: boolean;
}

export interface RunMigrationsOptions {
  appVersion?: string;
  beforeMigrate?: (pending: readonly MigrationManifestEntry[]) => Promise<void> | void;
  now?: () => string;
}

const CREATE_MIGRATIONS_TABLE = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY CHECK (version > 0),
  name TEXT NOT NULL,
  file_name TEXT NOT NULL UNIQUE,
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
  applied_at TEXT NOT NULL,
  execution_ms INTEGER NOT NULL CHECK (execution_ms >= 0),
  app_version TEXT NOT NULL
) STRICT`;

export function sha256Buffer(buf: Buffer | string): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function loadAndVerifyManifest(migrationsDir: string): { manifest: MigrationManifest; sqlByFile: Map<string, string> } {
  const manifestPath = path.join(migrationsDir, 'manifest.json');
  let manifest: MigrationManifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as MigrationManifest;
  } catch (error) {
    throw new AppError('MIGRATION_FAILED', 'Migration manifest is missing or unreadable.', { cause: error });
  }
  if (manifest.format !== 'gym-sqlite-migrations' || !Array.isArray(manifest.entries) || manifest.entries.length === 0) {
    throw new AppError('MIGRATION_FAILED', 'Migration manifest has an invalid format.');
  }
  const sqlByFile = new Map<string, string>();
  manifest.entries.forEach((entry, i) => {
    if (entry.version !== i + 1 || entry.file !== `${entry.name}.sql` || !/^\d{4}_[a-z0-9_]+$/.test(entry.name)) {
      throw new AppError('MIGRATION_FAILED', `Invalid or non-contiguous migration entry at index ${i}.`);
    }
    const filePath = path.join(migrationsDir, entry.file);
    if (path.dirname(filePath) !== path.resolve(migrationsDir) && path.dirname(path.resolve(filePath)) !== path.resolve(migrationsDir)) {
      throw new AppError('MIGRATION_FAILED', 'Migration file path escapes the migrations directory.');
    }
    let buf: Buffer;
    try {
      buf = fs.readFileSync(filePath);
    } catch (error) {
      throw new AppError('MIGRATION_FAILED', `Migration file ${entry.file} is missing from the application package.`, { cause: error });
    }
    const digest = sha256Buffer(buf);
    if (digest !== entry.sha256) {
      throw new AppError('MIGRATION_FAILED', `Checksum verification failed for packaged migration ${entry.file}.`);
    }
    sqlByFile.set(entry.file, buf.toString('utf8'));
  });
  return { manifest, sqlByFile };
}

function readApplied(client: DatabaseSync): AppliedMigration[] {
  const rows = client
    .prepare('SELECT version, name, file_name, sha256, applied_at, execution_ms, app_version FROM schema_migrations ORDER BY version')
    .all() as unknown as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    version: Number(r['version']),
    name: String(r['name']),
    fileName: String(r['file_name']),
    sha256: String(r['sha256']),
    appliedAt: String(r['applied_at']),
    executionMs: Number(r['execution_ms']),
    appVersion: String(r['app_version']),
  }));
}

function assertNoDrift(applied: readonly AppliedMigration[], manifest: MigrationManifest): void {
  const byVersion = new Map(manifest.entries.map((e) => [e.version, e]));
  for (const row of applied) {
    const expected = byVersion.get(row.version);
    if (!expected) {
      throw new AppError(
        'MIGRATION_FAILED',
        `Database schema version ${row.version} is newer than or unknown to this application build.`,
      );
    }
    if (expected.sha256 !== row.sha256 || expected.file !== row.fileName) {
      throw new AppError(
        'MIGRATION_FAILED',
        `Applied migration ${row.fileName} differs from its recorded SHA-256 checksum. Restore a verified backup or investigate before continuing.`,
      );
    }
  }
}

export function getMigrationStatus(client: DatabaseSync, migrationsDir: string): MigrationStatus {
  const { manifest } = loadAndVerifyManifest(migrationsDir);
  client.exec(CREATE_MIGRATIONS_TABLE);
  const applied = readApplied(client);
  assertNoDrift(applied, manifest);
  const appliedVersions = new Set(applied.map((a) => a.version));
  const pending = manifest.entries.filter((e) => !appliedVersions.has(e.version));
  const currentVersion = applied.at(-1)?.version ?? 0;
  return {
    currentVersion,
    latestVersion: manifest.latestVersion,
    applied,
    pending,
    upToDate: pending.length === 0,
  };
}

export function runMigrations(
  client: DatabaseSync,
  migrationsDir: string,
  options: RunMigrationsOptions = {},
): MigrationStatus {
  const { manifest, sqlByFile } = loadAndVerifyManifest(migrationsDir);
  client.exec(CREATE_MIGRATIONS_TABLE);
  const before = readApplied(client);
  assertNoDrift(before, manifest);
  const done = new Set(before.map((a) => a.version));
  const pending = manifest.entries.filter((e) => !done.has(e.version));
  const appVersion = options.appVersion ?? '1.0.0';
  const now = options.now ?? (() => new Date().toISOString());

  if (pending.length > 0) {
    try {
      const maybePromise = options.beforeMigrate?.(pending);
      if (maybePromise && typeof (maybePromise as Promise<void>).then === 'function') {
        throw new AppError('MIGRATION_FAILED', 'Async beforeMigrate hooks must run before runMigrationsSync.');
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError('MIGRATION_FAILED', 'Pre-migration protection step failed; migrations were not started.', { cause: error });
    }
  }

  const insert = client.prepare(
    'INSERT INTO schema_migrations (version, name, file_name, sha256, applied_at, execution_ms, app_version) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );

  for (const entry of pending) {
    const sqlText = sqlByFile.get(entry.file)!;
    const start = performance.now();
    client.exec('BEGIN IMMEDIATE');
    try {
      client.exec(sqlText);
      const ms = Math.max(0, Math.round(performance.now() - start));
      insert.run(entry.version, entry.name, entry.file, entry.sha256, now(), ms, appVersion);
      client.exec('COMMIT');
    } catch (error) {
      try {
        client.exec('ROLLBACK');
      } catch {
        // Preserve the migration failure itself.
      }
      throw new AppError('MIGRATION_FAILED', `Migration ${entry.name} failed and was rolled back.`, { cause: error });
    }
  }

  const fkIssues = client.prepare('PRAGMA foreign_key_check').all();
  if (fkIssues.length > 0) {
    throw new AppError('INTEGRITY_ERROR', `Foreign key check reported ${fkIssues.length} issue(s) after migration.`);
  }
  return getMigrationStatus(client, migrationsDir);
}
