import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { BackupService } from '../../src/infrastructure/backup/backup-service';
import { members } from '../../src/db/schema';
import { SYSTEM_ACTOR } from '../../src/security/rbac';
import { createTestDatabase, type TestDatabaseHandle } from '../helpers/test-db';

let handle: TestDatabaseHandle | undefined;
let backupDir: string | undefined;

afterEach(() => {
  handle?.cleanup();
  handle = undefined;
  if (backupDir) fs.rmSync(backupDir, { recursive: true, force: true });
  backupDir = undefined;
});

function setup() {
  handle = createTestDatabase();
  backupDir = path.join(handle.dir, 'backups');
  const service = new BackupService(() => handle!.db, backupDir);
  return { handle: handle!, service, backupDir };
}

describe('BackupService — verified Online Backups without risking prior good backups', () => {
  it('captures committed WAL rows that are not yet checkpointed into main file and verifies sidecar + SHA-256', async () => {
    const { handle: h, service } = setup();
    h.db.orm.insert(members).values({
      id: 'm-wal', memberNo: 'MEM-000777', fullName: 'عضو داخل WAL', phone: '01009998877',
      phoneNorm: '01009998877', joinDate: '2026-12-09', barcode: 'BC-WAL', qrCode: 'QR-WAL',
    }).run();
    // Ensure the row lives in -wal, not yet checkpointed into test.sqlite.
    const walSize = fs.existsSync(`${h.db.dbPath}-wal`) ? fs.statSync(`${h.db.dbPath}-wal`).size : 0;
    expect(walSize).toBeGreaterThan(0);

    const result = await service.createVerifiedBackup({
      directory: backupDir!, triggerType: 'manual', actor: SYSTEM_ACTOR, note: 'WAL consistency check',
    });
    expect(result.integrityOk && result.foreignKeysOk && result.quickCheckOk).toBe(true);
    expect(result.sizeBytes).toBeGreaterThan(1000);
    expect(result.dbSchemaVersion).toBe(9);
    expect(fs.existsSync(result.filePath)).toBe(true);
    expect(fs.existsSync(result.manifestPath)).toBe(true);
    expect(fs.readdirSync(backupDir!).some((f) => f.endsWith('.partial'))).toBe(false);

    const inspection = service.verifyBackupFile(result.filePath, result.sha256);
    expect(inspection.verified).toBe(true);
    expect(inspection.manifestMatches).toBe(true);
    expect(inspection.errors).toEqual([]);

    const copy = new DatabaseSync(result.filePath, { readOnly: true });
    try {
      const row = copy.prepare("SELECT member_no AS no FROM members WHERE id = 'm-wal'").get() as { no: string } | undefined;
      expect(row?.no).toBe('MEM-000777');
    } finally {
      copy.close();
    }

    // Rehearse restoring the verified artifact into an isolated SQLite file, never over the live test DB.
    const restoredCopyPath = path.join(h.dir, 'restored-copy.sqlite');
    fs.copyFileSync(result.filePath, restoredCopyPath);
    const restoredCopy = new DatabaseSync(restoredCopyPath);
    try {
      expect(restoredCopy.prepare('PRAGMA quick_check').get()).toMatchObject({ quick_check: 'ok' });
      expect(restoredCopy.prepare("SELECT member_no AS no FROM members WHERE id = 'm-wal'").get()).toMatchObject({ no: 'MEM-000777' });
    } finally {
      restoredCopy.close();
    }
    expect(service.latestVerified()?.id).toBe(result.recordId);
    expect(service.list()[0]).toMatchObject({ id: result.recordId, status: 'verified', existsOnDisk: true });
  });

  it('rejects writing backups into the live database directory', async () => {
    const { handle: h, service } = setup();
    await expect(
      service.createVerifiedBackup({ directory: path.dirname(h.db.dbPath), triggerType: 'manual', actor: SYSTEM_ACTOR }),
    ).rejects.toThrowError(/separate from the live database folder/);
  });

  it('detects corrupted SQLite content, bad headers, wrong SHA-256 and missing sidecar manifests', async () => {
    const { service } = setup();
    const good = await service.createVerifiedBackup({ directory: backupDir!, triggerType: 'manual', actor: SYSTEM_ACTOR });

    // Truncate mid-file to corrupt B-tree pages while keeping SQLite header intact.
    const corrupted = path.join(backupDir!, 'corrupted.sqlite');
    const buf = fs.readFileSync(good.filePath);
    const damaged = Buffer.from(buf);
    damaged.fill(0xab, Math.floor(damaged.length / 2), Math.floor(damaged.length / 2) + 8192);
    fs.writeFileSync(corrupted, damaged);
    const badCopy = service.verifyBackupFile(corrupted);
    expect(badCopy.verified).toBe(false);
    expect(badCopy.integrityOk && badCopy.quickCheckOk).toBe(false);

    const notSqlite = path.join(backupDir!, 'fake.sqlite');
    fs.writeFileSync(notSqlite, 'this is not a sqlite database at all........');
    expect(service.verifyBackupFile(notSqlite)).toMatchObject({ verified: false, integrityOk: false });

    expect(service.verifyBackupFile(good.filePath, '0'.repeat(64))).toMatchObject({ verified: false });

    const noSidecar = path.join(backupDir!, 'no-sidecar.sqlite');
    fs.copyFileSync(good.filePath, noSidecar);
    const ns = service.verifyBackupFile(noSidecar);
    expect(ns.integrityOk).toBe(true);
    expect(ns.verified).toBe(false);
    expect(ns.errors.join(' ')).toMatch(/Sidecar manifest/);
  });

  it('keeps prior verified backup intact and logs safe failure metadata when a later backup fails', async () => {
    const { service } = setup();
    const first = await service.createVerifiedBackup({ directory: backupDir!, triggerType: 'scheduled_daily', actor: SYSTEM_ACTOR });
    const firstBytes = fs.readFileSync(first.filePath);

    const blockerFile = path.join(handle!.dir, 'not-a-directory');
    fs.writeFileSync(blockerFile, 'x');
    await expect(
      service.createVerifiedBackup({ directory: path.join(blockerFile, 'sub'), triggerType: 'scheduled_daily', actor: SYSTEM_ACTOR }),
    ).rejects.toThrowError(/Could not create and verify backup/);

    expect(fs.readFileSync(first.filePath)).toEqual(firstBytes);
    expect(service.verifyBackupFile(first.filePath, first.sha256).verified).toBe(true);
    expect(service.latestVerified()?.id).toBe(first.recordId);
    const all = service.list();
    expect(all.some((r) => r.status === 'failed' && r.triggerType === 'scheduled_daily')).toBe(true);
    expect(all.find((r) => r.status === 'failed')?.errorSafe ?? '').not.toContain(handle!.dir);
  });
});
