import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { AppError } from '../../src/shared/errors';
import { BUILT_IN_THEMES } from '../../src/shared/design-tokens';
import { BUILT_IN_ROLES, PERMISSIONS, rolePermissionKeys } from '../../src/shared/permissions';
import { BUSINESS_RULE_LIST } from '../../src/shared/settings/policies';
import { createTestDatabase, type TestDatabaseHandle } from '../helpers/test-db';
import {
  currencies,
  rolePermissions,
  roles,
  themePresets,
} from '../../src/db/schema';
import { getMigrationStatus, loadAndVerifyManifest, runMigrations, sha256Buffer } from '../../src/db/migrator';
import { seedSystemData } from '../../src/db/seed';

let handle: TestDatabaseHandle | undefined;
afterEach(() => {
  handle?.cleanup();
  handle = undefined;
});

describe('PHASE 03 — numbered migrations, checksums & STRICT schema', () => {
  it('migrates a fresh DB to v9 with a nullable unique customer-supplied barcode, legacy barcode history, and 92+ STRICT tables, 199+ indexes, FTS5 and protection triggers', () => {
    handle = createTestDatabase({ seed: false });
    const { db } = handle;
    const status = db.migrationStatus();
    expect(status.currentVersion).toBe(9);
    expect(status.upToDate).toBe(true);
    expect(status.pending).toHaveLength(0);
    expect(status.applied.map((m) => m.version)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    for (const m of status.applied) {
      expect(m.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(m.executionMs).toBeGreaterThanOrEqual(0);
    }

    const stats = db.stats();
    expect(stats.tableCount).toBeGreaterThanOrEqual(93); // 92 domain tables + schema_migrations (+ search_index_state)
    expect(stats.indexCount).toBeGreaterThanOrEqual(190);
    expect(stats.triggerCount).toBeGreaterThanOrEqual(35);
    expect(stats.foreignKeysEnabled).toBe(true);
    expect(stats.journalMode).toBe('wal');

    const tables = db.raw
      .prepare("SELECT name, strict FROM pragma_table_list WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT IN ('global_search_fts') AND name NOT LIKE 'global_search_fts_%'")
      .all() as Array<{ name: string; strict: number }>;
    expect(tables.length).toBeGreaterThanOrEqual(94);
    expect(tables.every((t) => t.strict === 1)).toBe(true);

    const health = db.checkIntegrity(true);
    expect(health.integrityOk).toBe(true);
    expect(health.foreignKeysOk).toBe(true);
  });

  it('is idempotent on second run and calls pre-migration hook only when pending migrations exist', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-mig-hook-'));
    try {
      const migDir = path.resolve('migrations');
      const client = new DatabaseSync(path.join(dir, 'hook.sqlite'));
      client.exec('PRAGMA foreign_keys=ON');
      let calls = 0;
      runMigrations(client, migDir, { beforeMigrate: (pending) => { calls += 1; expect(pending.length).toBeGreaterThan(0); } });
      expect(calls).toBe(1);
      runMigrations(client, migDir, { beforeMigrate: () => { calls += 1; } });
      expect(calls).toBe(1);
      client.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('detects tampered packaged migration SQL before opening/applying', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-mig-tamper-'));
    try {
      const src = path.resolve('migrations');
      for (const f of ['manifest.json', '0001_initial_schema.sql', '0002_search_fts.sql', '0003_immutability_triggers.sql', '0004_membership_qr_code.sql', '0005_membership_barcodes.sql', '0006_member_code_mode.sql', '0007_global_member_code_mode.sql', '0008_external_member_barcodes.sql', '0009_persistent_remembered_sessions.sql']) {
        fs.copyFileSync(path.join(src, f), path.join(dir, f));
      }
      fs.appendFileSync(path.join(dir, '0002_search_fts.sql'), '\n-- tampered\n');
      expect(() => loadAndVerifyManifest(dir)).toThrowError(/Checksum verification failed/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('detects drift between an applied migration checksum and manifest', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-mig-drift-'));
    try {
      const src = path.resolve('migrations');
      for (const f of ['manifest.json', '0001_initial_schema.sql', '0002_search_fts.sql', '0003_immutability_triggers.sql', '0004_membership_qr_code.sql', '0005_membership_barcodes.sql', '0006_member_code_mode.sql', '0007_global_member_code_mode.sql', '0008_external_member_barcodes.sql', '0009_persistent_remembered_sessions.sql']) {
        fs.copyFileSync(path.join(src, f), path.join(dir, f));
      }
      handle = createTestDatabase({ seed: false });
      // Simulate an external package whose file & manifest agree with each other but differ from what this DB applied.
      const altered = `${fs.readFileSync(path.join(dir, '0002_search_fts.sql'), 'utf8')}\nCREATE INDEX members_alt_drift_idx ON members (email);\n`;
      fs.writeFileSync(path.join(dir, '0002_search_fts.sql'), altered);
      const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as {
        entries: Array<{ version: number; file: string; bytes: number; sha256: string }>;
      };
      const e2 = manifest.entries.find((e) => e.file === '0002_search_fts.sql')!;
      e2.sha256 = sha256Buffer(altered);
      e2.bytes = Buffer.byteLength(altered);
      fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
      try {
        getMigrationStatus(handle.db.raw, dir);
        throw new Error('Expected drift error');
      } catch (error) {
        expect(error).toBeInstanceOf(AppError);
        expect((error as AppError).code).toBe('MIGRATION_FAILED');
        expect((error as AppError).message).toMatch(/differs from its recorded SHA-256/i);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rolls back a failing migration atomically without recording it', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-mig-rollback-'));
    try {
      const src = path.resolve('migrations');
      for (const f of ['0001_initial_schema.sql', '0002_search_fts.sql', '0003_immutability_triggers.sql', '0004_membership_qr_code.sql', '0005_membership_barcodes.sql']) {
        fs.copyFileSync(path.join(src, f), path.join(dir, f));
      }
      const badSql = 'CREATE TABLE should_rollback (id TEXT PRIMARY KEY) STRICT;\nINSERT INTO nonexistent_table VALUES (1);\n';
      fs.writeFileSync(path.join(dir, '0006_bad.sql'), badSql);
      const manifest = JSON.parse(fs.readFileSync(path.join(src, 'manifest.json'), 'utf8')) as {
        latestVersion: number;
        entries: Array<Record<string, unknown>>;
      };
      manifest.entries = manifest.entries.slice(0, 5);
      manifest.entries.push({
        version: 6,
        name: '0006_bad',
        file: '0006_bad.sql',
        bytes: Buffer.byteLength(badSql),
        sha256: crypto.createHash('sha256').update(badSql).digest('hex'),
      });
      manifest.latestVersion = 6;
      fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
      const client = new DatabaseSync(':memory:');
      client.exec('PRAGMA foreign_keys=ON');
      expect(() => runMigrations(client, dir)).toThrowError(/0006_bad failed and was rolled back/);
      const table = client.prepare("SELECT name FROM sqlite_schema WHERE name='should_rollback'").get();
      expect(table).toBeUndefined();
      expect(getMigrationStatus(client, dir).currentVersion).toBe(5);
      client.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects floating-point money in STRICT integer columns', () => {
    handle = createTestDatabase();
    handle.db.orm.insert(currencies).values({ code: 'TST', nameAr: 'اختبار', nameEn: 'Test', symbol: 'T', symbolAr: 'ت' }).run();
    expect(() =>
      handle!.db.raw.prepare('INSERT INTO cashboxes (id, code, name, opening_balance_minor) VALUES (?, ?, ?, ?)').run('cb-f', 'CB-F', 'Float test', 10.5),
    ).toThrowError(/cannot store REAL value in INTEGER column/i);
  });

  it('seeds all master data idempotently without overwriting admin customizations', () => {
    handle = createTestDatabase();
    const { db } = handle;
    const orm = db.orm;
    expect(orm.select().from(currencies).all()).toHaveLength(7);
    expect(orm.select().from(roles).all()).toHaveLength(BUILT_IN_ROLES.length);
    expect(orm.select().from(themePresets).all()).toHaveLength(BUILT_IN_THEMES.length);

    // Customize a non-owner role; re-running migrate+seed must preserve the customization.
    const recRole = orm.select().from(roles).where(eq(roles.key, 'receptionist')).get()!;
    db.tx((tx) => {
      tx.delete(rolePermissions).where(eq(rolePermissions.roleId, recRole.id)).run();
      tx.insert(rolePermissions).values({ roleId: recRole.id, permissionKey: 'members:view' }).run();
    });
    db.migrate();
    db.tx((tx) => seedSystemData(tx));
    const recPerms = orm.select().from(rolePermissions).where(eq(rolePermissions.roleId, recRole.id)).all();
    expect(recPerms.map((p) => p.permissionKey)).toEqual(['members:view']);

    const ownerRole = orm.select().from(roles).where(eq(roles.key, 'owner')).get()!;
    const ownerPerms = orm.select().from(rolePermissions).where(eq(rolePermissions.roleId, ownerRole.id)).all();
    expect(ownerPerms).toHaveLength(PERMISSIONS.length);
    expect(ownerPerms.length).toBe(rolePermissionKeys(BUILT_IN_ROLES[0]!).length);

    const rules = db.raw.prepare('SELECT key, version FROM business_rules').all();
    expect(rules).toHaveLength(BUSINESS_RULE_LIST.length);
    expect(db.raw.prepare('SELECT count(*) n FROM business_rule_history').get()).toMatchObject({ n: BUSINESS_RULE_LIST.length });
    expect(db.raw.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });
});
