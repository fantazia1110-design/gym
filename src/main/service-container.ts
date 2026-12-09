import fs from 'node:fs';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { AuthService, type LoginResult } from '../application/auth/auth-service';
import { BusinessRulesService } from '../application/business-rules';
import { BootstrapService, type SetupPreflightReport } from '../application/bootstrap/bootstrap-service';
import { ServiceRuntime } from '../application/context';
import { GymDatabase } from '../db/client';
import {
  appSettings,
  currencies,
  expenseCategories,
  gymProfile,
  incomeCategories,
  paymentMethods,
  themePresets,
} from '../db/schema';
import { seedSystemData } from '../db/seed';
import { BackupService, type VerifiedBackupResult } from '../infrastructure/backup/backup-service';
import { DEFAULT_CURRENCY, DEFAULT_DATE_FORMAT, DEFAULT_TIMEZONE } from '../shared/constants';
import { AppError, type ErrorPayload, type FieldIssue } from '../shared/errors';
import type { Locale } from '../shared/i18n/messages';
import type {
  BackupRecordDto,
  BootstrapInfoDto,
  CommandHandlers,
} from './ipc/contracts-internal';
import type {
  AuthResultDto,
  FirstRunResultDto,
  SessionDto,
  SetupPreflightDto,
  StepValidationResultDto,
  VerifiedBackupDto,
} from '../shared/ipc/contracts';
import {
  wizardStep1Schema,
  wizardStep2Schema,
  wizardStep3Schema,
  wizardStep4Schema,
  wizardStep5Schema,
} from '../shared/setup/wizard';
import { zonedParts } from '../domain/dates/gym-date';
import { validatePasswordStrength } from '../security/password';
import { requirePermission, SYSTEM_ACTOR, type Actor } from '../security/rbac';
import { DEFAULT_THEME_KEY } from '../shared/design-tokens/presets';
import type { RuntimePaths } from './runtime-paths';

export interface MainServices {
  paths: RuntimePaths;
  db: GymDatabase;
  runtime: ServiceRuntime;
  backups: BackupService;
  bootstrap: BootstrapService;
  auth: AuthService;
  rules: BusinessRulesService;
  handlers: CommandHandlers;
  preMigrationBackupId: string | null;
  close: () => void;
}

export interface MainServicesOptions {
  appVersion: string;
  migrationsDir: string;
  platform?: string;
  now?: () => Date;
}

function hasCommittedUserData(raw: import('node:sqlite').DatabaseSync): boolean {
  const hasTable = (name: string) =>
    Boolean(raw.prepare("SELECT 1 AS x FROM sqlite_master WHERE type='table' AND name = ?").get(name));
  if (hasTable('users')) {
    const r = raw.prepare('SELECT count(*) n FROM users').get() as { n: number };
    if (Number(r.n) > 0) return true;
  }
  if (hasTable('members')) {
    const r = raw.prepare('SELECT count(*) n FROM members').get() as { n: number };
    if (Number(r.n) > 0) return true;
  }
  return false;
}

function readJsonSetting(db: GymDatabase, key: string): string | undefined {
  const row = db.orm.select({ v: appSettings.valueJson }).from(appSettings).where(eqKey(key)).get();
  if (!row) return undefined;
  try {
    const v: unknown = JSON.parse(row.v);
    return typeof v === 'string' ? v : undefined;
  } catch {
    return undefined;
  }
}

function eqKey(key: string) {
  return eq(appSettings.key, key);
}

/**
 * Opens the local DB safely. If an existing populated DB has pending migrations, creates and verifies
 * a pre_migration Online Backup BEFORE running any migration; aborts startup migration if backup fails.
 */
export async function createMainServices(paths: RuntimePaths, options: MainServicesOptions): Promise<MainServices> {
  for (const dir of [
    paths.dataDir, paths.attachmentsDir, paths.memberPhotosDir, paths.documentsDir,
    paths.progressPhotosDir, paths.logosDir, paths.logsDir, paths.tempDir,
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new GymDatabase({
    dbPath: paths.dbPath,
    migrationsDir: options.migrationsDir,
    appVersion: options.appVersion,
    autoMigrate: false,
  });
  const runtime = new ServiceRuntime(db, options.now ? { now: options.now } : {});
  const backups = new BackupService(() => db, paths.backupDir);
  let preMigrationBackupId: string | null = null;

  try {
    const existingBytes = fs.existsSync(paths.dbPath) ? fs.statSync(paths.dbPath).size : 0;
    if (existingBytes > 0) {
      const pre = db.checkIntegrity(false);
      if (!pre.integrityOk || !pre.foreignKeysOk) {
        throw new AppError(
          'INTEGRITY_ERROR',
          'Existing database failed quick_check/foreign_key_check before startup. Restore a verified backup from the Restore Center.',
        );
      }
    }
    const status = db.migrationStatus();
    if (!status.upToDate && existingBytes > 0 && hasCommittedUserData(db.raw)) {
      const backup = await backups.createVerifiedBackup({
        directory: paths.backupDir,
        triggerType: 'pre_migration',
        actor: SYSTEM_ACTOR,
        note: `Automatic verified backup before migrating v${status.currentVersion} -> v${status.latestVersion}`,
      });
      preMigrationBackupId = backup.recordId;
    }
    if (!status.upToDate) db.migrate();
    db.tx((tx) => seedSystemData(tx));
  } catch (error) {
    db.close();
    throw error;
  }

  const bootstrap = new BootstrapService(runtime, backups, options.now ? { now: options.now } : {});
  const auth = new AuthService(runtime, {
    ...(options.now ? { now: options.now } : {}),
    clientInfo: `desktop-${options.platform ?? process.platform}`,
  });
  const rules = new BusinessRulesService(runtime);

  const getBootstrap = (): BootstrapInfoDto => {
    db.tx((tx) => seedSystemData(tx));
    const profile = db.orm.select().from(gymProfile).where(eq(gymProfile.id, 'main')).get();
    const locale = (readJsonSetting(db, 'system.locale') === 'en' ? 'en' : 'ar') as Locale;
    const densityRaw = readJsonSetting(db, 'system.density');
    const density = densityRaw === 'compact' || densityRaw === 'spacious' ? densityRaw : 'comfortable';
    return {
      appVersion: options.appVersion,
      platform: options.platform ?? process.platform,
      gymName: profile?.name?.trim() ? profile.name : null,
      gymNameEn: profile?.nameEn?.trim() ? profile.nameEn : null,
      setup: bootstrap.getStatus(),
      defaultBackupDir: paths.backupDir,
      defaults: {
        currencyCode: profile?.defaultCurrencyCode || DEFAULT_CURRENCY,
        timezone: profile?.timezone || DEFAULT_TIMEZONE,
        dateFormat: profile?.dateFormat || DEFAULT_DATE_FORMAT,
        locale,
        themeKey: readJsonSetting(db, 'system.theme_key') || DEFAULT_THEME_KEY,
        density,
      },
      catalogs: {
        currencies: db.orm.select().from(currencies).all().map((c) => ({
          code: c.code, nameAr: c.nameAr, nameEn: c.nameEn, symbolAr: c.symbolAr, symbol: c.symbol,
          fractionDigits: c.fractionDigits, isBase: c.isBase, isActive: c.isActive,
        })),
        paymentMethods: db.orm.select().from(paymentMethods).orderBy(paymentMethods.sortOrder).all().map((m) => ({
          code: m.code, name: m.name, nameEn: m.nameEn, kind: m.kind,
          requiresReference: m.requiresReference, isActive: m.isActive,
        })),
        incomeCategories: db.orm.select().from(incomeCategories).orderBy(incomeCategories.sortOrder).all().map((c) => ({
          code: c.code, name: c.name, nameEn: c.nameEn, group: c.sourceType, isActive: c.isActive,
        })),
        expenseCategories: db.orm.select().from(expenseCategories).orderBy(expenseCategories.sortOrder).all().map((c) => ({
          code: c.code, name: c.name, nameEn: c.nameEn, group: c.kind, isActive: c.isActive,
        })),
        themes: db.orm.select().from(themePresets).all()
          .filter((t) => t.isBuiltIn && !t.archivedAt)
          .map((t) => ({ key: t.key, name: t.name, nameAr: t.nameAr, mode: t.mode, isDefault: t.isDefault })),
      },
    };
  };

  const validateStep = (step: 1 | 2 | 3 | 4 | 5, data: unknown): StepValidationResultDto => {
    const schemaMap = {
      1: wizardStep1Schema, 2: wizardStep2Schema, 3: wizardStep3Schema, 4: wizardStep4Schema, 5: wizardStep5Schema,
    } as const;
    const parsed = schemaMap[step].safeParse(data);
    if (!parsed.success) {
      return {
        valid: false,
        fields: parsed.error.issues.map((i: z.ZodIssue) => ({ path: i.path.map(String).join('.'), message: i.message })),
      };
    }
    const fields: FieldIssue[] = [];
    if (step === 1) {
      const v = parsed.data as z.output<typeof wizardStep1Schema>;
      try {
        zonedParts(new Date().toISOString(), v.timezone);
      } catch {
        fields.push({ path: 'timezone', message: `Unknown IANA timezone: ${v.timezone}` });
      }
      const curr = db.orm.select().from(currencies).where(eq(currencies.code, v.defaultCurrencyCode)).get();
      if (!curr) fields.push({ path: 'defaultCurrencyCode', message: 'Unsupported currency.' });
      else if (!curr.isBase && !curr.isActive && !v.nonBaseExchangeRateMicros) {
        fields.push({ path: 'nonBaseExchangeRateMicros', message: `${curr.code} requires an explicit exchange rate to EGP.` });
      }
    } else if (step === 2) {
      const v = parsed.data as z.output<typeof wizardStep2Schema>;
      const profile = db.orm.select({ name: gymProfile.name }).from(gymProfile).where(eq(gymProfile.id, 'main')).get();
      const sec = runtime.rule('security.policy');
      fields.push(
        ...validatePasswordStrength(v.password, {
          minLength: sec.minPasswordLength,
          username: v.username,
          displayName: v.displayName,
          gymName: profile?.name,
        }),
      );
    } else if (step === 5) {
      const v = parsed.data as z.output<typeof wizardStep5Schema>;
      const found = db.orm.select({ key: themePresets.key }).from(themePresets).where(eq(themePresets.key, v.themeKey)).get();
      if (!found) fields.push({ path: 'themeKey', message: `Unknown theme: ${v.themeKey}` });
    }
    return fields.length > 0
      ? { valid: false, fields }
      : { valid: true, fields: [], normalized: JSON.parse(JSON.stringify(parsed.data)) as unknown };
  };

  const toPreflightDto = (p: SetupPreflightReport): SetupPreflightDto => ({
    currentVersion: p.currentVersion,
    latestVersion: p.latestVersion,
    appliedCount: p.appliedCount,
    upToDate: p.upToDate,
    seed: p.seed,
    integrity: {
      integrityOk: p.integrity.integrityOk,
      foreignKeysOk: p.integrity.foreignKeysOk,
      quickCheckMs: p.integrity.quickCheckMs,
      ...(p.integrity.fullCheckMs !== undefined ? { fullCheckMs: p.integrity.fullCheckMs } : {}),
    },
  });

  type BackupListRow = ReturnType<BackupService['list']>[number];
  const toBackupRecordDto = (b: BackupListRow): BackupRecordDto => ({
    id: b.id, fileName: b.fileName, filePath: b.filePath, directory: b.directory,
    triggerType: b.triggerType, status: b.status, sizeBytes: b.sizeBytes, sha256: b.sha256,
    dbSchemaVersion: b.dbSchemaVersion, integrityOk: b.integrityOk, foreignKeysOk: b.foreignKeysOk,
    isPinned: b.isPinned, verifiedAt: b.verifiedAt,
    completedAt: b.completedAt, errorSafe: b.errorSafe, existsOnDisk: b.existsOnDisk,
  });
  const toVerifiedBackupDto = (r: VerifiedBackupResult): VerifiedBackupDto => ({
    recordId: r.recordId, fileName: r.fileName, filePath: r.filePath, manifestPath: r.manifestPath,
    sizeBytes: r.sizeBytes, sha256: r.sha256, dbSchemaVersion: r.dbSchemaVersion,
    integrityOk: r.integrityOk, foreignKeysOk: r.foreignKeysOk, durationMs: r.durationMs,
  });
  const toSessionDto = (s: LoginResult['session']): SessionDto => ({
    id: s.id, createdAt: s.createdAt, lastActivityAt: s.lastActivityAt,
    expiresAt: s.expiresAt, idleExpiresAt: s.idleExpiresAt, locked: Boolean(s.lockedAt),
  });
  const toAuthDto = (r: LoginResult): AuthResultDto => {
    const labels = auth.roleLabels(r.actor.roleKey);
    return {
      token: r.token,
      session: toSessionDto(r.session),
      user: {
        id: r.actor.userId!,
        username: r.actor.username,
        displayName: r.actor.displayName,
        roleKey: r.actor.roleKey ?? 'unknown',
        roleNameAr: labels.nameAr,
        roleNameEn: labels.nameEn,
        permissions: [...r.actor.permissions].sort(),
        mustChangePassword: r.mustChangePassword,
      },
    };
  };
  const requireSessionActor = (token: string | undefined, permission: string): Actor => {
    if (!token) throw new AppError('UNAUTHENTICATED', 'Sign in is required to perform this action.');
    const { actor } = auth.resolveSession(token);
    return requirePermission(actor, permission);
  };

  const handlers: CommandHandlers = {
    'app.getBootstrap': () => getBootstrap(),
    'app.retryStartup': () => getBootstrap(),
    'setup.validateStep': ({ step, data }) => validateStep(step, data),
    'setup.preflight': () => toPreflightDto(bootstrap.preflight()),
    'setup.complete': async (payload): Promise<FirstRunResultDto> => {
      const r = await bootstrap.completeFirstRun(payload);
      return {
        ownerUserId: r.ownerUserId,
        ownerUsername: r.ownerUsername,
        recoveryKey: r.recoveryKey,
        recoveryKeyAlreadyIssued: r.recoveryKeyAlreadyIssued,
        setupCompletedAt: r.setupCompletedAt,
        preflight: toPreflightDto(r.preflight),
        backup: toVerifiedBackupDto(r.backup),
      };
    },
    'auth.login': async (p) => toAuthDto(await auth.login(p)),
    'auth.me': ({ sessionToken }) => {
      const r = auth.resolveSession(sessionToken);
      return toAuthDto({
        token: sessionToken,
        actor: r.actor,
        session: r.session,
        mustChangePassword: r.user.mustChangePassword,
      });
    },
    'auth.logout': ({ sessionToken }) => {
      auth.logout(sessionToken);
      return { loggedOut: true as const };
    },
    'auth.lock': ({ sessionToken }) => toSessionDto(auth.lock(sessionToken)),
    'auth.unlock': async ({ sessionToken, password }) => toAuthDto(await auth.unlock(sessionToken, password)),
    'auth.recoverOwner': (p) => auth.recoverOwner(p),
    'backups.list': ({ sessionToken, limit }): BackupRecordDto[] => {
      requireSessionActor(sessionToken, 'backups:view');
      return backups.list(limit ?? 100).map(toBackupRecordDto);
    },
    'backups.create': async ({ sessionToken, note, pin }): Promise<VerifiedBackupDto> => {
      const actor = requireSessionActor(sessionToken, 'backups:create');
      const r = await backups.createVerifiedBackup({
        directory: paths.backupDir,
        triggerType: 'manual',
        actor,
        ...(note ? { note } : {}),
        ...(pin !== undefined ? { pin } : {}),
        now: () => runtime.nowDate(),
      });
      return toVerifiedBackupDto(r);
    },
    'backups.verify': ({ sessionToken, id }) => {
      const actor = requireSessionActor(sessionToken, 'backups:view');
      const r = backups.reverifyRecordedBackup(id, actor, () => runtime.nowDate());
      return { record: toBackupRecordDto(r.record), verified: r.verified, errors: r.errors };
    },
  };

  return {
    paths, db, runtime, backups, bootstrap, auth, rules, handlers, preMigrationBackupId,
    close: () => db.close(),
  };
}

export function appErrorFromPayload(payload: ErrorPayload | null): AppError {
  if (!payload) {
    return new AppError('STATE_CONFLICT', 'Application services are still initializing. Retry in a moment.');
  }
  return new AppError(payload.code, payload.message, {
    ...(payload.messageKey ? { messageKey: payload.messageKey } : {}),
    ...(payload.fields ? { fields: payload.fields } : {}),
    ...(payload.retryAfterSeconds !== undefined ? { retryAfterSeconds: payload.retryAfterSeconds } : {}),
  });
}

export interface ResilientHandlersDeps {
  getServices: () => MainServices | null;
  getStartupError: () => ErrorPayload | null;
  retryStartup: () => Promise<MainServices>;
  onRecovered: (svc: MainServices) => void;
}

/**
 * Single-registration IPC facade: registered once on gym:cmd. If startup failed (e.g. corrupt DB or
 * failed pre_migration backup gate), surfaces the safe startup error on app.getBootstrap, blocks data
 * commands with STATE_CONFLICT, and lets the user fix the cause and retry without silently exiting.
 */
export function createResilientCommandHandlers(deps: ResilientHandlersDeps): CommandHandlers {
  const requireServices = (): MainServices => {
    const svc = deps.getServices();
    if (svc) return svc;
    const err = deps.getStartupError();
    if (err) throw appErrorFromPayload(err);
    throw new AppError('STATE_CONFLICT', 'Application services are unavailable because startup has not completed.');
  };
  const retry = async (): Promise<BootstrapInfoDto> => {
    if (!deps.getServices()) {
      const svc = await deps.retryStartup();
      deps.onRecovered(svc);
    }
    return requireServices().handlers['app.getBootstrap']({});
  };
  return {
    'app.getBootstrap': () => requireServices().handlers['app.getBootstrap']({}),
    'app.retryStartup': retry,
    'setup.validateStep': (p) => requireServices().handlers['setup.validateStep'](p),
    'setup.preflight': () => requireServices().handlers['setup.preflight']({}),
    'setup.complete': (p) => requireServices().handlers['setup.complete'](p),
    'auth.login': (p) => requireServices().handlers['auth.login'](p),
    'auth.me': (p) => requireServices().handlers['auth.me'](p),
    'auth.logout': (p) => requireServices().handlers['auth.logout'](p),
    'auth.lock': (p) => requireServices().handlers['auth.lock'](p),
    'auth.unlock': (p) => requireServices().handlers['auth.unlock'](p),
    'auth.recoverOwner': (p) => requireServices().handlers['auth.recoverOwner'](p),
    'backups.list': (p) => requireServices().handlers['backups.list'](p),
    'backups.create': (p) => requireServices().handlers['backups.create'](p),
    'backups.verify': (p) => requireServices().handlers['backups.verify'](p),
  };
}
