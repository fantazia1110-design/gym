import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { eq } from 'drizzle-orm';
import { GymDatabase } from '../../src/db/client';
import { seedSystemData } from '../../src/db/seed';
import { appSettings, backupRecords, restoreRecords } from '../../src/db/schema';
import { loadAndVerifyManifest, type MigrationManifest } from '../../src/db/migrator';
import {
  createMainServices,
  createResilientCommandHandlers,
  type MainServices,
} from '../../src/main/service-container';
import { resolveRuntimePaths, type RuntimePaths } from '../../src/main/runtime-paths';
import { AppError, toErrorPayload, type ErrorPayload } from '../../src/shared/errors';
import { RESTORE_DATABASE_CONFIRMATIONS } from '../../src/shared/backup/restore';
import { TEST_OWNER_PASSWORD, testFirstRunPayload } from '../helpers/setup-fixture';

const fullMigrations = path.resolve('migrations');
const tempRoots: string[] = [];
const openServices: MainServices[] = [];

function makeRoot(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-main-services-'));
  tempRoots.push(dir);
  return dir;
}

function pathsFor(root: string, backupOverride?: string) {
  return resolveRuntimePaths({
    platform: process.platform,
    appDataDir: path.join(root, 'appdata'),
    userHomeDir: path.join(root, 'home'),
    installDir: path.join(root, 'install'),
    env: {
      GYM_DATA_DIR: path.join(root, 'data'),
      GYM_BACKUP_DIR: backupOverride ?? path.join(root, 'backups'),
    },
  });
}

/** Builds a populated v2 database (0001 + 0002 + seed + one Owner user), leaving 0003 pending. */
function buildPopulatedV2Database(root: string): string {
  const paths = pathsFor(root);
  fs.mkdirSync(path.dirname(paths.dbPath), { recursive: true });
  const v2Dir = path.join(root, 'migrations-v2');
  fs.mkdirSync(v2Dir, { recursive: true });
  const { manifest } = loadAndVerifyManifest(fullMigrations);
  const v2: MigrationManifest = {
    ...manifest,
    latestVersion: 2,
    entries: manifest.entries.filter((e) => e.version <= 2),
  };
  for (const entry of v2.entries) fs.copyFileSync(path.join(fullMigrations, entry.file), path.join(v2Dir, entry.file));
  fs.writeFileSync(path.join(v2Dir, 'manifest.json'), JSON.stringify(v2, null, 2));

  const db = new GymDatabase({ dbPath: paths.dbPath, migrationsDir: v2Dir, appVersion: '1.0.0-old', autoMigrate: true });
  db.tx((tx) => seedSystemData(tx));
  const now = '2026-12-09T10:00:00.000Z';
  db.raw
    .prepare(
      `INSERT INTO users (id, username, username_norm, display_name, password_hash, password_algo, password_changed_at, role_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'argon2id', ?, 'role-owner', ?, ?)`,
    )
    .run('u-pre-mig', 'gym.owner', 'gym.owner', 'Owner', '$argon2id$v=19$m=19456,t=2,p=1$placeholder', now, now, now);
  expect(db.migrationStatus()).toMatchObject({ currentVersion: 2, latestVersion: 2, upToDate: true });
  db.close();
  return paths.dbPath;
}

afterEach(() => {
  while (openServices.length) openServices.pop()!.close();
  while (tempRoots.length) fs.rmSync(tempRoots.pop()!, { recursive: true, force: true });
});

describe('Main service container startup gates', () => {
  it('restores the saved backup destination after the app restarts', async () => {
    const root = makeRoot();
    const paths = pathsFor(root);
    const firstRun = await createMainServices(paths, { appVersion: '1.0.0-test', migrationsDir: fullMigrations });
    openServices.push(firstRun);
    const selectedDirectory = path.join(root, 'saved-backups');
    firstRun.db.orm.insert(appSettings).values({
      key: 'system.backup_directory',
      valueJson: JSON.stringify(selectedDirectory),
      valueType: 'string',
      scope: 'system',
      updatedAt: '2026-12-10T00:00:00.000Z',
    }).run();
    firstRun.close();
    openServices.splice(openServices.indexOf(firstRun), 1);

    const restarted = await createMainServices(paths, { appVersion: '1.0.0-test', migrationsDir: fullMigrations });
    openServices.push(restarted);
    expect(restarted.paths.backupDir).toBe(selectedDirectory);
  });

  it('returns the selected backup directory from the native picker while initial setup is pending', async () => {
    const root = makeRoot();
    const paths = pathsFor(root);
    let pickerDefaultPath = '';
    const svc = await createMainServices(paths, {
      appVersion: '1.0.0-test',
      migrationsDir: fullMigrations,
      selectBackupDirectory: async (defaultPath) => {
        pickerDefaultPath = defaultPath;
        return path.join(root, 'chosen-backups');
      },
    });
    openServices.push(svc);

    await expect(svc.handlers['setup.chooseBackupDirectory']({})).resolves.toBe(path.join(root, 'chosen-backups'));
    expect(pickerDefaultPath).toBe(paths.backupDir);
  });

  it('restores a verified backup only after Owner reauthentication and retains a verified safety copy', async () => {
    const root = makeRoot();
    const paths = pathsFor(root);
    let restartRequested = false;
    const svc = await createMainServices(paths, {
      appVersion: '1.0.0-test', migrationsDir: fullMigrations,
      onFactoryReset: () => { restartRequested = true; },
    });
    openServices.push(svc);
    const setup = await svc.bootstrap.completeFirstRun(testFirstRunPayload(paths.backupDir));
    const login = await svc.auth.login({ username: 'gym.owner', password: TEST_OWNER_PASSWORD });
    svc.db.raw.prepare("UPDATE users SET display_name = 'Changed before restore' WHERE username_norm = 'gym.owner'").run();

    await expect(svc.handlers['backups.restore']({
      sessionToken: login.token, id: setup.backup.recordId, password: 'wrong password',
      confirmation: RESTORE_DATABASE_CONFIRMATIONS.ar,
    })).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(svc.db.raw.prepare("SELECT display_name FROM users WHERE username_norm = 'gym.owner'").get()).toMatchObject({ display_name: 'Changed before restore' });

    const restored = await svc.handlers['backups.restore']({
      sessionToken: login.token, id: setup.backup.recordId, password: TEST_OWNER_PASSWORD,
      confirmation: RESTORE_DATABASE_CONFIRMATIONS.ar,
    });
    expect(restored).toMatchObject({ restored: true, restartRequired: true, backupFileName: setup.backup.fileName });
    expect(restored.preRestoreBackupFileName).toMatch(/\.sqlite$/);
    expect(svc.db.raw.prepare("SELECT display_name FROM users WHERE username_norm = 'gym.owner'").get()).not.toMatchObject({ display_name: 'Changed before restore' });
    expect(fs.existsSync(path.join(paths.backupDir, restored.preRestoreBackupFileName))).toBe(true);
    expect(svc.db.orm.select().from(backupRecords).where(eq(backupRecords.fileName, restored.preRestoreBackupFileName)).get()).toMatchObject({ status: 'verified', isPinned: true });
    expect(svc.db.orm.select().from(restoreRecords).all()).toHaveLength(1);
    expect(restartRequested).toBe(true);
  });

  it('boots a fresh local DB, applies all migrations, seeds catalog data only, and serves typed bootstrap info', async () => {
    const root = makeRoot();
    const paths = pathsFor(root);
    const svc = await createMainServices(paths, { appVersion: '1.0.0-test', migrationsDir: fullMigrations, platform: 'win32' });
    openServices.push(svc);

    expect(svc.preMigrationBackupId).toBeNull();
    expect(svc.db.migrationStatus()).toMatchObject({ currentVersion: 9, latestVersion: 9, upToDate: true });
    const info = svc.handlers['app.getBootstrap']();
    expect(info.platform).toBe('win32');
    expect(info.setup).toMatchObject({ setupCompleted: false, hasOwner: false, pendingFirstBackup: false, nextStep: 1 });
    expect(info.catalogs.currencies.some((c) => c.code === 'EGP' && c.isBase)).toBe(true);
    expect(info.catalogs.paymentMethods.length).toBeGreaterThan(0);
    expect(info.catalogs.themes).toHaveLength(9);
    expect(info.catalogs.currencies.length).toBeGreaterThan(1);
    expect(() => svc.handlers['dashboard.summary']({
      sessionToken: 'invalid-session-token-for-dashboard', fromDate: '2026-12-01', toDate: '2026-12-10',
    })).toThrowError(expect.objectContaining({ code: 'UNAUTHENTICATED' }));
    // Essential catalog only — never fake members/plans/demo transactions.
    expect(svc.db.raw.prepare('SELECT count(*) n FROM users').get()).toMatchObject({ n: 0 });
    expect(svc.db.raw.prepare('SELECT count(*) n FROM members').get()).toMatchObject({ n: 0 });

    const step1 = svc.handlers['setup.validateStep']({ step: 1, data: { name: 'Gym', country: 'EG' } });
    expect(step1.valid).toBe(false);
    expect(step1.fields.map((f) => f.path)).toContain('phone');
  });

  it('stores a first-run gym logo as a managed local file and returns it through bootstrap info', async () => {
    const root = makeRoot();
    const paths = pathsFor(root);
    const svc = await createMainServices(paths, { appVersion: '1.0.0-test', migrationsDir: fullMigrations });
    openServices.push(svc);
    const logoImageDataUrl = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString('base64')}`;
    const workingHours = Object.fromEntries(Array.from({ length: 7 }, (_, day) => [String(day), { closed: false, open: '08:00', close: '23:00' }]));

    await svc.handlers['setup.complete']({
      profile: {
        name: 'نادي القوة', phone: '01001234567', country: 'EG', logoImageDataUrl,
        defaultCurrencyCode: 'EGP', timezone: 'Africa/Cairo', dateFormat: 'yyyy-MM-dd', weekStartsOn: 6,
        workingHours, holidays: [],
      },
      owner: { username: 'gym.owner', displayName: 'Owner', password: 'N7#kQ9!vR2#mX4', recoveryKeySaved: true },
      finance: { cashboxName: 'الخزينة الرئيسية', openingBalanceMinor: 0, paymentMethodCodes: ['cash'], customIncomeCategories: [], customExpenseCategories: [], initialPlans: [], defaultTaxBps: 0, pricesIncludeTax: false },
      database: { backupDirectory: path.join(root, 'first-backup'), confirmedLocalOnlyDatabase: true },
      appearance: { themeKey: 'dark-professional', locale: 'ar', density: 'comfortable' },
    });

    const profile = svc.db.raw.prepare("SELECT logo_path AS logoPath FROM gym_profile WHERE id = 'main'").get() as { logoPath: string };
    expect(profile.logoPath).toMatch(/^club-[a-f0-9-]+\.png$/);
    expect(fs.readFileSync(path.join(paths.logosDir, profile.logoPath))).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(svc.handlers['app.getBootstrap']().clubLogoDataUrl).toBe(logoImageDataUrl);
  });

  it('creates a verified pre_migration backup BEFORE upgrading a populated v2 DB to v3', async () => {
    const root = makeRoot();
    buildPopulatedV2Database(root);
    const paths = pathsFor(root);

    const svc = await createMainServices(paths, { appVersion: '1.0.0-test', migrationsDir: fullMigrations });
    openServices.push(svc);
    expect(svc.preMigrationBackupId).toBeTruthy();
    expect(svc.db.migrationStatus()).toMatchObject({ currentVersion: 9, latestVersion: 9, upToDate: true });

    // IPC backups.list is session-gated even for pre-migration records; internal service inspects them.
    expect(() => svc.handlers['backups.list']({})).toThrowError(expect.objectContaining({ code: 'UNAUTHENTICATED' }));
    const listed = svc.backups.list();
    const pre = listed.find((b) => b.id === svc.preMigrationBackupId)!;
    expect(pre).toBeDefined();
    expect(pre.triggerType).toBe('pre_migration');
    expect(pre.dbSchemaVersion).toBe(2);
    expect(pre.status).toBe('verified');
    const inspection = svc.backups.verifyBackupFile(pre.filePath, pre.sha256);
    expect(inspection.verified).toBe(true);
    expect(inspection.integrityOk).toBe(true);
    expect(inspection.foreignKeysOk).toBe(true);

    // Backup snapshot is at v2 and still holds the pre-upgrade user; live DB is at v3 with same user preserved.
    const snap = new DatabaseSync(pre.filePath, { readOnly: true });
    try {
      expect((snap.prepare('SELECT max(version) v FROM schema_migrations').get() as { v: number }).v).toBe(2);
      expect((snap.prepare("SELECT count(*) n FROM users WHERE id='u-pre-mig'").get() as { n: number }).n).toBe(1);
    } finally {
      snap.close();
    }
    expect(svc.db.raw.prepare("SELECT count(*) n FROM users WHERE id='u-pre-mig'").get()).toMatchObject({ n: 1 });
  });

  it('aborts migration and keeps DB at v2 when a pre_migration backup cannot be safely verified', async () => {
    const root = makeRoot();
    const dbPath = buildPopulatedV2Database(root);
    // Backup directory == live DB directory is rejected by BackupService (CONFLICT).
    const paths = pathsFor(root, path.dirname(dbPath));
    await expect(
      createMainServices(paths, { appVersion: '1.0.0-test', migrationsDir: fullMigrations }),
    ).rejects.toBeInstanceOf(AppError);

    const raw = new DatabaseSync(dbPath, { readOnly: true });
    try {
      expect((raw.prepare('SELECT max(version) v FROM schema_migrations').get() as { v: number }).v).toBe(2);
      expect((raw.prepare("SELECT count(*) n FROM users WHERE id='u-pre-mig'").get() as { n: number }).n).toBe(1);
    } finally {
      raw.close();
    }
  });

  it('keeps startup failure visible, blocks data commands while down, and recovers via app.retryStartup', async () => {
    const root = makeRoot();
    const dbPath = buildPopulatedV2Database(root);
    let activePaths: RuntimePaths = pathsFor(root, path.dirname(dbPath)); // invalid: inside live DB dir
    let services: MainServices | null = null;
    let startupError: ErrorPayload | null = null;

    const boot = async (): Promise<MainServices> => {
      try {
        const svc = await createMainServices(activePaths, { appVersion: '1.0.0-test', migrationsDir: fullMigrations });
        services = svc;
        startupError = null;
        openServices.push(svc);
        return svc;
      } catch (error) {
        startupError = toErrorPayload(error);
        throw error;
      }
    };
    await expect(boot()).rejects.toBeInstanceOf(AppError);
    expect(startupError?.code).toBe('CONFLICT');

    const handlers = createResilientCommandHandlers({
      getServices: () => services,
      getStartupError: () => startupError,
      retryStartup: boot,
      onRecovered: (svc) => {
        services = svc;
        startupError = null;
      },
    });

    expect(() => handlers['app.getBootstrap']({})).toThrowError(expect.objectContaining({ code: 'CONFLICT' }));
    expect(() => handlers['backups.list']({})).toThrowError(expect.objectContaining({ code: 'CONFLICT' }));
    expect(() => handlers['setup.preflight']({})).toThrowError(expect.objectContaining({ code: 'CONFLICT' }));

    // User fixes the backup destination and presses Retry — no process restart required.
    activePaths = pathsFor(root);
    const info = await handlers['app.retryStartup']({});
    expect(info.setup.database).toMatchObject({ currentVersion: 9, latestVersion: 9, upToDate: true });
    expect(services!.preMigrationBackupId).toBeTruthy();
    expect(() => handlers['backups.list']({})).toThrowError(expect.objectContaining({ code: 'UNAUTHENTICATED' }));
    expect(services!.backups.list().some((b) => b.id === services!.preMigrationBackupId && b.status === 'verified')).toBe(true);
  });
});
