import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { BootstrapService } from '../../src/application/bootstrap/bootstrap-service';
import { BusinessRulesService } from '../../src/application/business-rules';
import { ServiceRuntime } from '../../src/application/context';
import { BackupService } from '../../src/infrastructure/backup/backup-service';
import {
  appSettings,
  auditLogs,
  cashTransactions,
  cashboxes,
  gymProfile,
  idempotencyKeys,
  membershipPlans,
  paymentMethods,
  themePresets,
  users,
} from '../../src/db/schema';
import { verifyPassword } from '../../src/security/password';
import { verifyRecoveryKey } from '../../src/security/recovery';
import { createTestDatabase, type TestDatabaseHandle } from '../helpers/test-db';

let handle: TestDatabaseHandle | undefined;
afterEach(() => {
  handle?.cleanup();
  handle = undefined;
});

const OWNER_PASSWORD = 'N7#kQ9!vR2#mX4';

function makeServices(h: TestDatabaseHandle) {
  const backupDir = path.join(h.dir, 'backups');
  const runtime = new ServiceRuntime(h.db, { now: () => new Date('2026-12-09T20:00:00.000Z') });
  const backups = new BackupService(() => h.db, backupDir);
  const bootstrap = new BootstrapService(runtime, backups, { now: () => new Date('2026-12-09T20:00:00.000Z') });
  return { runtime, backups, bootstrap, backupDir };
}

function validPayload(backupDir?: string) {
  return {
    profile: {
      name: 'نادي القوة للياقة البدنية',
      nameEn: 'Strength Fitness Club',
      phone: '01001234567',
      address: 'الجيزة — المهندسين',
      city: 'الجيزة',
      country: 'EG',
      defaultCurrencyCode: 'EGP',
      timezone: 'Africa/Cairo',
      dateFormat: 'dd/MM/yyyy',
      weekStartsOn: 6,
      workingHours: {
        '0': { closed: false, open: '08:00', close: '23:00' },
        '1': { closed: false, open: '08:00', close: '23:00' },
        '2': { closed: false, open: '08:00', close: '23:00' },
        '3': { closed: false, open: '08:00', close: '23:00' },
        '4': { closed: false, open: '08:00', close: '23:00' },
        '5': { closed: false, open: '10:00', close: '22:00' },
        '6': { closed: false, open: '08:00', close: '23:00' },
      },
      holidays: ['2027-01-07'],
    },
    owner: {
      username: 'gym.owner',
      displayName: 'مالك النادي',
      phone: '01001112233',
      password: OWNER_PASSWORD,
      recoveryKeySaved: true as const,
    },
    finance: {
      cashboxName: 'الخزينة الرئيسية',
      cashboxNameEn: 'Main Cashbox',
      openingBalanceMinor: 250_000,
      paymentMethodCodes: ['cash', 'instapay'],
      customIncomeCategories: [{ code: 'locker_rental', name: 'تأجير الخزائن', nameEn: 'Locker rental', sourceType: 'service' as const }],
      customExpenseCategories: [{ code: 'cleaning', name: 'نظافة وتعقيم', nameEn: 'Cleaning & sanitation', kind: 'other' as const }],
      initialPlans: [
        { code: 'MONTHLY', name: 'اشتراك شهري', kind: 'monthly' as const, priceMinor: 80_000, gracePeriodDays: 2, maxFreezeDays: 15 },
        { code: 'VISITS12', name: 'باقة 12 زيارة', kind: 'visits' as const, visitCount: 12, priceMinor: 60_000 },
      ],
      defaultTaxBps: 1400,
      pricesIncludeTax: false,
    },
    database: {
      ...(backupDir ? { backupDirectory: backupDir } : {}),
      confirmedLocalOnlyDatabase: true as const,
    },
    appearance: { themeKey: 'royal-purple', locale: 'ar' as const, density: 'comfortable' as const },
  };
}

describe('Phase 04 — First-Run Wizard, Owner bootstrap & first verified backup', () => {
  it('starts unconfigured and rejects passwords shorter than 8 characters / unpriced inactive currencies before writing any Owner', async () => {
    handle = createTestDatabase({ seed: false });
    const { bootstrap } = makeServices(handle);
    const initial = bootstrap.getStatus();
    expect(initial).toMatchObject({
      setupCompleted: false, hasOwner: false, pendingFirstBackup: false, nextStep: 1,
      database: { currentVersion: 8, latestVersion: 8, upToDate: true, integrityOk: true, foreignKeysOk: true },
    });

    await expect(
      bootstrap.completeFirstRun({ ...validPayload(), owner: { ...validPayload().owner, password: 'short' } }),
    ).rejects.toThrowError(/>=8 characters/);
    expect(handle.db.orm.select().from(users).all()).toHaveLength(0);
    expect(handle.db.orm.select().from(cashboxes).all()).toHaveLength(0);

    await expect(
      bootstrap.completeFirstRun({
        ...validPayload(),
        profile: { ...validPayload().profile, defaultCurrencyCode: 'SAR' },
      }),
    ).rejects.toThrowError(/explicit exchange rate/);
    expect(handle.db.orm.select().from(users).all()).toHaveLength(0);
  });

  it('completes all 5 wizard steps atomically, stores only Argon2id secrets, posts non-operational opening balance, versions tax policy, and verifies first backup', async () => {
    handle = createTestDatabase({ seed: false });
    const { bootstrap, backups, runtime } = makeServices(handle);
    const selectedBackupDirectory = path.join(handle.dir, 'user-selected-backups');
    const result = await bootstrap.completeFirstRun(validPayload(selectedBackupDirectory));
    expect(result.backup.directory).toBe(selectedBackupDirectory);
    const savedBackupDirectory = handle.db.orm.select().from(appSettings).where(eq(appSettings.key, 'system.backup_directory')).get();
    expect(JSON.parse(savedBackupDirectory!.valueJson)).toBe(selectedBackupDirectory);

    expect(result.preflight).toMatchObject({ currentVersion: 8, latestVersion: 8, appliedCount: 8, upToDate: true });
    expect(result.recoveryKeyAlreadyIssued).toBe(false);
    expect(result.recoveryKey).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}(?:-[0-9A-HJKMNP-TV-Z]{5}){3}-[0-9A-HJKMNP-TV-Z]{6}$/);

    const allUsers = handle.db.orm.select().from(users).all();
    expect(allUsers).toHaveLength(1);
    const owner = allUsers[0]!;
    expect(owner.id).toBe(result.ownerUserId);
    expect(owner.usernameNorm).toBe('gym.owner');
    expect(owner.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(owner.passwordHash, OWNER_PASSWORD)).toBe(true);
    expect(await verifyRecoveryKey(owner.recoveryKeyHash, result.recoveryKey!)).toBe(true);
    expect(owner.recoveryUsedAt).toBeNull();

    // No secret plaintext anywhere in persisted security/audit/idempotency tables.
    for (const table of [users, auditLogs, appSettings, idempotencyKeys]) {
      const json = JSON.stringify(handle.db.orm.select().from(table).all());
      expect(json).not.toContain(OWNER_PASSWORD);
      expect(json).not.toContain(result.recoveryKey!);
      expect(json).not.toContain(result.recoveryKey!.replace(/-/g, ''));
    }

    const profile = handle.db.orm.select().from(gymProfile).where(eq(gymProfile.id, 'main')).get()!;
    expect(profile.setupCompletedAt).toBe(result.setupCompletedAt);
    expect(profile.dateFormat).toBe('dd/MM/yyyy');
    expect(profile.holidaysJson).toEqual(['2027-01-07']);

    const box = handle.db.orm.select().from(cashboxes).where(eq(cashboxes.id, 'cashbox-main')).get()!;
    expect(box).toMatchObject({ code: 'MAIN', openingBalanceMinor: 250_000, currentBalanceMinor: 250_000, isDefault: true });
    const entries = handle.db.orm.select().from(cashTransactions).all();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      id: 'cashopen-cashbox-main', entryNo: 'TX-000001', entryKind: 'opening', direction: 'in',
      amountMinor: 250_000, signedAmountMinor: 250_000, balanceAfterMinor: 250_000,
      isOperational: false, businessDate: '2026-12-09', status: 'posted',
    });

    const methods = handle.db.orm.select().from(paymentMethods).all();
    expect(methods.filter((m) => m.isActive).map((m) => m.code).sort()).toEqual(['bank_transfer', 'card', 'cash', 'instapay', 'wallet']);
    expect(methods.find((m) => m.code === 'cash')?.defaultCashboxId).toBe('cashbox-main');

    const plans = handle.db.orm.select().from(membershipPlans).all();
    expect(plans).toHaveLength(2);
    expect(plans.find((p) => p.code === 'MONTHLY')).toMatchObject({ durationMonths: 1, taxRateBps: 1400, priceMinor: 80_000 });
    expect(plans.find((p) => p.code === 'VISITS12')).toMatchObject({ visitCount: 12, priceMinor: 60_000 });

    const taxRule = new BusinessRulesService(runtime).get(
      { userId: owner.id, username: owner.username, displayName: owner.displayName, roleId: 'role-owner', roleKey: 'owner', permissions: new Set(), sessionId: null, source: 'test' },
      'accounting.policy',
    );
    expect(taxRule.version).toBe(2);
    expect(taxRule.currentValue.defaultTaxBps).toBe(1400);

    const defaults = handle.db.orm.select().from(themePresets).all().filter((t) => t.isDefault);
    expect(defaults.map((t) => t.key)).toEqual(['royal-purple']);

    const inspection = backups.verifyBackupFile(result.backup.filePath, result.backup.sha256);
    expect(inspection.verified).toBe(true);
    expect(result.backup.triggerType).toBe('first_run');
    const listed = backups.list();
    expect(listed.find((b) => b.id === result.backup.recordId)).toMatchObject({ status: 'verified', isPinned: true, gfsBucket: 'pinned' });

    const status = bootstrap.getStatus();
    expect(status).toMatchObject({
      setupCompleted: true, hasOwner: true, pendingFirstBackup: false, nextStep: 'complete',
      firstVerifiedBackupId: result.backup.recordId,
    });
    await expect(bootstrap.completeFirstRun(validPayload())).rejects.toThrowError(/already been completed/);

    // Baseline snapshot contains full setup data and resumes cleanly at step 4 if ever restored.
    const snap = new DatabaseSync(result.backup.filePath, { readOnly: true });
    try {
      const row = snap.prepare('SELECT name, setup_completed_at AS done FROM gym_profile WHERE id = ?').get('main') as { name: string; done: string | null };
      expect(row.name).toBe('نادي القوة للياقة البدنية');
      expect(row.done).toBeNull();
    } finally {
      snap.close();
    }
  });

  it('keeps setup pending when first backup fails, rejects wrong password on resume, and retries without duplicating Owner or opening entry', async () => {
    handle = createTestDatabase({ seed: false });
    const { bootstrap, backupDir } = makeServices(handle);
    const blocker = path.join(handle.dir, 'blocked-target');
    fs.writeFileSync(blocker, 'not a folder');

    await expect(
      bootstrap.completeFirstRun(validPayload(path.join(blocker, 'sub'))),
    ).rejects.toThrowError(/Could not create and verify backup/);

    const pending = bootstrap.getStatus();
    expect(pending).toMatchObject({ setupCompleted: false, hasOwner: true, pendingFirstBackup: true, nextStep: 4 });
    expect(handle.db.orm.select().from(gymProfile).get()?.setupCompletedAt).toBeNull();

    await expect(
      bootstrap.resumeFirstBackup({
        password: 'Wr0ng!Passw0rd#99',
        backupDirectory: backupDir,
        confirmedLocalOnlyDatabase: true,
      }),
    ).rejects.toThrowError(/does not match the pending setup/);

    const resumed = await bootstrap.resumeFirstBackup({
      password: validPayload().owner.password,
      backupDirectory: backupDir,
      confirmedLocalOnlyDatabase: true,
    });
    expect(resumed.recoveryKey).toBeNull();
    expect(resumed.recoveryKeyAlreadyIssued).toBe(true);
    expect(handle.db.orm.select().from(users).all()).toHaveLength(1);
    const entries = handle.db.orm.select().from(cashTransactions).all();
    expect(entries).toHaveLength(1);
    expect(entries[0]!.entryNo).toBe('TX-000001');
    expect(handle.db.orm.select().from(cashboxes).all()).toHaveLength(1);
    expect(bootstrap.getStatus()).toMatchObject({ setupCompleted: true, nextStep: 'complete' });
  });
});
