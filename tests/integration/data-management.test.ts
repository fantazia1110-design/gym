import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { asc } from 'drizzle-orm';
import { createMainServices, type MainServices } from '../../src/main/service-container';
import { resolveRuntimePaths } from '../../src/main/runtime-paths';
import { MembersService } from '../../src/application/members/members-service';
import { SYSTEM_ACTOR } from '../../src/security/rbac';
import { verifyAuditChain } from '../../src/security/audit';
import { DATA_MANAGEMENT_ACTIONS } from '../../src/shared/settings/data-management';
import { auditLogs } from '../../src/db/schema';
import { TEST_OWNER_PASSWORD, testFirstRunPayload } from '../helpers/setup-fixture';

const roots: string[] = [];
const openServices: MainServices[] = [];
const fields = {
  fullName: 'عميل اختبار', fullNameEn: null, phone: '01001234567', phoneAlt: null, email: null,
  birthDate: null, gender: null, address: null, joinDate: '2026-12-10', status: 'active' as const,
  emergencyContactName: null, emergencyContactPhone: null, emergencyContactRelation: null, notes: null,
};

async function makeServices(options: { onFactoryReset?: () => void } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-data-management-'));
  roots.push(root);
  const paths = resolveRuntimePaths({
    platform: process.platform,
    appDataDir: path.join(root, 'appdata'),
    userHomeDir: path.join(root, 'home'),
    env: { GYM_DATA_DIR: path.join(root, 'data'), GYM_BACKUP_DIR: path.join(root, 'backups') },
  });
  const svc = await createMainServices(paths, { appVersion: '1.0.0-test', migrationsDir: path.resolve('migrations'), ...options });
  openServices.push(svc);
  await svc.bootstrap.completeFirstRun(testFirstRunPayload(paths.backupDir));
  const auth = await svc.handlers['auth.login']({ username: 'gym.owner', password: TEST_OWNER_PASSWORD });
  return { svc, paths, token: auth.token };
}

afterEach(() => {
  while (openServices.length) openServices.pop()!.close();
  while (roots.length) fs.rmSync(roots.pop()!, { recursive: true, force: true });
});

describe('Owner data-management safeguards and actions', () => {
  it('requires exact confirmation and the Owner password before creating a backup or changing data', async () => {
    const { svc, token } = await makeServices();
    await expect(svc.handlers['settings.dataManagement.execute']({
      sessionToken: token, action: 'customers', password: TEST_OWNER_PASSWORD, confirmation: 'مسح بيانات العملاء',
    })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(svc.handlers['settings.dataManagement.execute']({
      sessionToken: token, action: 'customers', password: 'wrong-password', confirmation: DATA_MANAGEMENT_ACTIONS.customers.confirmation,
    })).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(svc.db.raw.prepare('SELECT count(*) AS count FROM backup_records').get()).toMatchObject({ count: 1 });
    expect(svc.db.raw.prepare('SELECT count(*) AS count FROM users').get()).toMatchObject({ count: 1 });
  });

  it('purges all customer records after a verified backup while preserving the Owner account', async () => {
    const { svc, token } = await makeServices();
    const member = new MembersService(svc.runtime).create(SYSTEM_ACTOR, fields);
    const result = await svc.handlers['settings.dataManagement.execute']({
      sessionToken: token, action: 'customers', password: TEST_OWNER_PASSWORD,
      confirmation: DATA_MANAGEMENT_ACTIONS.customers.confirmation,
    });
    expect(result).toMatchObject({ action: 'customers', affectedMembers: 1, restartRequired: false, attachmentFileCleanupFailures: 0 });
    expect(fs.existsSync(path.join(svc.paths.backupDir, result.backupFileName))).toBe(true);
    expect(svc.db.raw.prepare('SELECT count(*) AS count FROM members').get()).toMatchObject({ count: 0 });
    expect(svc.db.raw.prepare("SELECT count(*) AS count FROM global_search_fts WHERE entity_type = 'member'").get()).toMatchObject({ count: 0 });
    expect(svc.db.raw.prepare('SELECT count(*) AS count FROM users').get()).toMatchObject({ count: 1 });
    expect(svc.db.raw.prepare('SELECT count(*) AS count FROM audit_logs WHERE entity_id = ?').get(member.id)).toMatchObject({ count: 0 });
    expect(svc.db.checkIntegrity()).toMatchObject({ integrityOk: true, foreignKeysOk: true });
    expect(verifyAuditChain(svc.db.orm.select().from(auditLogs).orderBy(asc(auditLogs.seq)).all()).valid).toBe(true);
  });

  it('archives and removes customer attachment files along with their database records', async () => {
    const { svc, token, paths } = await makeServices();
    const member = new MembersService(svc.runtime).create(SYSTEM_ACTOR, fields);
    const storagePath = 'members/customer-photo.bin';
    const filePath = path.join(paths.attachmentsDir, storagePath);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, 'private-customer-file');
    svc.db.raw.prepare(`INSERT INTO attachments (id, owner_type, owner_id, kind, storage_path, original_name, mime_type, size_bytes, sha256)
      VALUES (?, 'member', ?, 'photo', ?, 'customer-photo.bin', 'application/octet-stream', ?, ?)`)
      .run('attachment-customer-photo', member.id, storagePath, Buffer.byteLength('private-customer-file'), '0'.repeat(64));
    const result = await svc.handlers['settings.dataManagement.execute']({
      sessionToken: token, action: 'customers', password: TEST_OWNER_PASSWORD,
      confirmation: DATA_MANAGEMENT_ACTIONS.customers.confirmation,
    });
    expect(result.attachmentArchiveName).toBe(`${result.backupFileName}.attachments`);
    const archiveFile = path.join(paths.backupDir, result.attachmentArchiveName!, 'files', storagePath);
    expect(fs.readFileSync(archiveFile, 'utf8')).toBe('private-customer-file');
    expect(fs.existsSync(filePath)).toBe(false);
    expect(svc.db.raw.prepare('SELECT count(*) AS count FROM attachments').get()).toMatchObject({ count: 0 });
  });

  it('restores only the documented preference defaults and preserves the backup destination', async () => {
    const { svc, token, paths } = await makeServices();
    svc.db.raw.prepare(`INSERT INTO app_settings (key, value_json, value_type, scope) VALUES ('members.code_mode', '"qr"', 'string', 'printing')`).run();
    const result = await svc.handlers['settings.dataManagement.execute']({
      sessionToken: token, action: 'settings', password: TEST_OWNER_PASSWORD,
      confirmation: DATA_MANAGEMENT_ACTIONS.settings.confirmation,
    });
    expect(result.action).toBe('settings');
    expect(svc.db.raw.prepare("SELECT count(*) AS count FROM app_settings WHERE key IN ('members.code_mode', 'system.time_format')").get()).toMatchObject({ count: 0 });
    expect(svc.db.raw.prepare("SELECT value_json AS valueJson FROM app_settings WHERE key = 'system.backup_directory'").get()).toMatchObject({ valueJson: JSON.stringify(paths.backupDir) });
  });

  it('archives managed attachment files before factory reset and clears only their contents, not the data root', async () => {
    const { svc, token, paths } = await makeServices();
    fs.mkdirSync(path.join(paths.attachmentsDir, 'members'), { recursive: true });
    fs.writeFileSync(path.join(paths.attachmentsDir, 'members', 'photo.bin'), 'test-only');
    const result = await svc.handlers['settings.dataManagement.execute']({
      sessionToken: token, action: 'factory', password: TEST_OWNER_PASSWORD,
      confirmation: DATA_MANAGEMENT_ACTIONS.factory.confirmation,
    });
    expect(result.attachmentArchiveName).toBe(`${result.backupFileName}.attachments`);
    const archivePath = path.join(paths.backupDir, result.attachmentArchiveName!);
    expect(fs.readFileSync(path.join(archivePath, 'files', 'members', 'photo.bin'), 'utf8')).toBe('test-only');
    expect(JSON.parse(fs.readFileSync(path.join(archivePath, 'manifest.json'), 'utf8'))).toMatchObject({
      format: 'gym-managed-attachments-archive', databaseBackup: result.backupFileName,
    });
    expect(fs.readdirSync(paths.attachmentsDir)).toEqual([]);
    expect(fs.existsSync(paths.dataDir)).toBe(true);
    expect(svc.db.raw.prepare('SELECT count(*) AS count FROM users').get()).toMatchObject({ count: 0 });
  });

  it('factory resets an attachment-free database, retains backup files, and requests a restart', async () => {
    let restartRequested = 0;
    const { svc, token, paths } = await makeServices({ onFactoryReset: () => { restartRequested += 1; } });
    const result = await svc.handlers['settings.dataManagement.execute']({
      sessionToken: token, action: 'factory', password: TEST_OWNER_PASSWORD,
      confirmation: DATA_MANAGEMENT_ACTIONS.factory.confirmation,
    });
    expect(result).toMatchObject({ action: 'factory', restartRequired: true });
    expect(restartRequested).toBe(1);
    expect(svc.db.raw.prepare('SELECT count(*) AS count FROM users').get()).toMatchObject({ count: 0 });
    expect(svc.db.raw.prepare('SELECT count(*) AS count FROM gym_profile').get()).toMatchObject({ count: 0 });
    expect(svc.db.raw.prepare('SELECT count(*) AS count FROM roles').get().count).toBeGreaterThan(0);
    expect(svc.db.raw.prepare('SELECT count(*) AS count FROM backup_records').get().count).toBeGreaterThan(0);
    expect(fs.readdirSync(paths.backupDir).some((name) => name === result.backupFileName)).toBe(true);
    expect(svc.bootstrap.getStatus()).toMatchObject({ setupCompleted: false, hasOwner: false });
    expect(svc.db.checkIntegrity()).toMatchObject({ integrityOk: true, foreignKeysOk: true });
    expect(verifyAuditChain(svc.db.orm.select().from(auditLogs).orderBy(asc(auditLogs.seq)).all()).valid).toBe(true);
  });
});
