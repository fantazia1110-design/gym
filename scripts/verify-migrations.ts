import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GymDatabase } from '../src/db/client';
import { loadAndVerifyManifest } from '../src/db/migrator';
import { seedSystemData } from '../src/db/seed';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-verify-migrations-'));
const started = performance.now();
let db: GymDatabase | undefined;
try {
  const migrationsDir = path.resolve('migrations');
  const { manifest } = loadAndVerifyManifest(migrationsDir);
  db = new GymDatabase({
    dbPath: path.join(dir, 'verify.sqlite'),
    migrationsDir,
    appVersion: '1.0.0-verify',
  });
  db.tx((tx) => seedSystemData(tx));
  const before = db.migrationStatus();
  db.migrate();
  const after = db.migrationStatus();
  const health = db.checkIntegrity(true);
  const stats = db.stats();
  const strict = db.raw
    .prepare("SELECT count(*) n FROM pragma_table_list WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'global_search_fts%' AND strict = 1")
    .get() as { n: number };
  const elapsedMs = Math.round((performance.now() - started) * 100) / 100;
  const report = {
    ok: before.upToDate && after.upToDate && health.integrityOk && health.foreignKeysOk,
    sqliteVersion: stats.sqliteVersion,
    latestVersion: after.currentVersion,
    migrations: after.applied,
    packagedChecksumsVerified: manifest.entries.length,
    strictTables: strict.n,
    tables: stats.tableCount,
    indexes: stats.indexCount,
    triggers: stats.triggerCount,
    integrityOk: health.integrityOk,
    foreignKeysOk: health.foreignKeysOk,
    quickCheckMs: health.quickCheckMs,
    fullCheckMs: health.fullCheckMs,
    elapsedMs,
  };
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
} finally {
  db?.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
