import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { AuthService, type LoginResult } from '../application/auth/auth-service';
import { purgeMemberHistory } from '../application/members/member-purge';
import { BusinessRulesService } from '../application/business-rules';
import { DashboardService } from '../application/dashboard/dashboard-service';
import { MembersService } from '../application/members/members-service';
import { MembershipsService } from '../application/memberships/memberships-service';
import { AttendanceService } from '../application/attendance/attendance-service';
import { TrainersService } from '../application/trainers/trainers-service';
import { PTService } from '../application/pt/pt-service';
import { ClassesService } from '../application/classes/classes-service';
import { FinanceService } from '../application/finance/finance-service';
import { PaymentsService } from '../application/finance/payments-service';
import { ReportsService } from '../application/reports/reports-service';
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
  roles,
  users,
  backupRecords,
  restoreRecords,
} from '../db/schema';
import { seedSystemData } from '../db/seed';
import { BackupService, type VerifiedBackupResult } from '../infrastructure/backup/backup-service';
import { AutomaticBackupScheduler } from '../infrastructure/backup/automatic-backup-scheduler';
import { MembershipFreezeScheduler } from '../infrastructure/memberships/membership-freeze-scheduler';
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
  BackupPolicySettingsDto,
  ClubProfileSettingsDto,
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
import { todayInTimezone, zonedParts } from '../domain/dates/gym-date';
import { hashPassword, validatePasswordStrength, verifyPassword } from '../security/password';
import { normalizeUsername } from '../domain/text/normalize';
import { DATA_MANAGEMENT_ACTIONS } from '../shared/settings/data-management';
import { RESTORE_DATABASE_CONFIRMATIONS } from '../shared/backup/restore';
import { requirePermission, SYSTEM_ACTOR, type Actor } from '../security/rbac';
import { DEFAULT_THEME_KEY } from '../shared/design-tokens/presets';
import type { RuntimePaths } from './runtime-paths';
import type { RememberedSessionVault } from './remembered-session-vault';

export interface MainServices {
  paths: RuntimePaths;
  db: GymDatabase;
  runtime: ServiceRuntime;
  backups: BackupService;
  backupScheduler: AutomaticBackupScheduler;
  membershipFreezeScheduler: MembershipFreezeScheduler;
  bootstrap: BootstrapService;
  auth: AuthService;
  rules: BusinessRulesService;
  handlers: CommandHandlers;
  preMigrationBackupId: string | null;
  /** Temporary, isolated browser-preview auth only; unavailable to desktop IPC. */
  previewLogin: () => AuthResultDto;
  close: () => void;
}

export interface MainServicesOptions {
  appVersion: string;
  migrationsDir: string;
  platform?: string;
  now?: () => Date;
  allowPreviewLogin?: boolean;
  rememberedSessionVault?: RememberedSessionVault;
  selectBackupDirectory?: (defaultPath: string) => Promise<string | null>;
  onFactoryReset?: () => void;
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

function listManagedFiles(rootPath: string): Array<{ absolutePath: string; relativePath: string }> {
  if (!fs.existsSync(rootPath)) return [];
  if (fs.lstatSync(rootPath).isSymbolicLink()) throw new AppError('STATE_CONFLICT', 'Factory reset refuses a symbolic-link attachments directory.');
  const root = path.resolve(rootPath);
  const files: Array<{ absolutePath: string; relativePath: string }> = [];
  const walk = (directory: string) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const absolutePath = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) throw new AppError('STATE_CONFLICT', 'Factory reset cannot safely archive symbolic links inside the managed attachments directory.');
      if (entry.isDirectory()) walk(absolutePath);
      else if (entry.isFile()) files.push({ absolutePath, relativePath: path.relative(root, absolutePath) });
    }
  };
  walk(root);
  return files;
}

function hashFile(filePath: string): Promise<{ sha256: string; sizeBytes: number }> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    let sizeBytes = 0;
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk: string | Buffer) => { sizeBytes += Buffer.byteLength(chunk); hash.update(chunk); });
    stream.on('error', reject);
    stream.on('end', () => resolve({ sha256: hash.digest('hex'), sizeBytes }));
  });
}

async function archiveManagedFiles(rootPath: string, backupDirectory: string, backupFileName: string): Promise<string | null> {
  const files = listManagedFiles(rootPath);
  if (files.length === 0) return null;
  const archiveName = `${backupFileName}.attachments`;
  const archivePath = path.join(backupDirectory, archiveName);
  fs.mkdirSync(archivePath, { recursive: false });
  try {
    const manifestFiles: Array<{ path: string; sizeBytes: number; sha256: string }> = [];
    const mediaRoot = path.join(archivePath, 'files');
    for (const file of files) {
      const destination = path.resolve(mediaRoot, file.relativePath);
      const relative = path.relative(mediaRoot, destination);
      if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
        throw new AppError('INTEGRITY_ERROR', 'Attachment archive path validation failed.');
      }
      await fs.promises.mkdir(path.dirname(destination), { recursive: true });
      await fs.promises.copyFile(file.absolutePath, destination, fs.constants.COPYFILE_EXCL);
      const [source, copy] = await Promise.all([hashFile(file.absolutePath), hashFile(destination)]);
      if (source.sha256 !== copy.sha256 || source.sizeBytes !== copy.sizeBytes) {
        throw new AppError('INTEGRITY_ERROR', 'Attachment archive verification failed.');
      }
      manifestFiles.push({ path: file.relativePath, sizeBytes: copy.sizeBytes, sha256: copy.sha256 });
    }
    fs.writeFileSync(path.join(archivePath, 'manifest.json'), JSON.stringify({
      format: 'gym-managed-attachments-archive', version: 1, databaseBackup: backupFileName,
      createdAt: new Date().toISOString(), files: manifestFiles,
    }, null, 2), { flag: 'wx' });
    return archiveName;
  } catch (error) {
    fs.rmSync(archivePath, { recursive: true, force: true });
    throw error;
  }
}

function clearManagedFiles(rootPath: string): number {
  if (!fs.existsSync(rootPath)) return 0;
  if (fs.lstatSync(rootPath).isSymbolicLink()) return 1;
  let failures = 0;
  for (const entry of fs.readdirSync(rootPath)) {
    try { fs.rmSync(path.join(rootPath, entry), { recursive: true, force: true }); }
    catch { failures += 1; }
  }
  return failures;
}

function removeManagedAttachment(attachmentsRoot: string, storagePath: string): boolean {
  try {
    const root = path.resolve(attachmentsRoot);
    if (fs.existsSync(root) && fs.lstatSync(root).isSymbolicLink()) return false;
    const target = path.resolve(root, storagePath);
    const relative = path.relative(root, target);
    if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return false;
    if (!fs.existsSync(target)) return true;
    const realRoot = fs.realpathSync(root);
    const realParent = fs.realpathSync(path.dirname(target));
    const parentRelative = path.relative(realRoot, realParent);
    if (parentRelative === '..' || parentRelative.startsWith(`..${path.sep}`) || path.isAbsolute(parentRelative)) return false;
    fs.unlinkSync(target);
    return true;
  } catch {
    return false;
  }
}

function persistClubLogo(dataUrl: string, logosDir: string): string {
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match) throw new AppError('VALIDATION_ERROR', 'Use a valid PNG, JPEG, or WebP logo image.');
  const bytes = Buffer.from(match[2]!, 'base64');
  const format = match[1]!;
  const validMagic = format === 'png'
    ? bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    : format === 'jpeg'
      ? bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
      : bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
  if (!validMagic || bytes.length > 700 * 1024 || bytes.toString('base64') !== match[2]) {
    throw new AppError('VALIDATION_ERROR', 'Logo image content is invalid or exceeds 700 KB.');
  }
  fs.mkdirSync(logosDir, { recursive: true });
  const extension = format === 'jpeg' ? 'jpg' : format;
  const logoRelativePath = `club-${randomUUID()}.${extension}`;
  fs.writeFileSync(path.join(logosDir, logoRelativePath), bytes, { flag: 'wx', mode: 0o600 });
  return logoRelativePath;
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
  const runtimeDefaultBackupDir = paths.backupDir;
  let backups!: BackupService;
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
      try {
        const savedBackupDirectory = readJsonSetting(db, 'system.backup_directory');
        if (savedBackupDirectory) paths.backupDir = path.resolve(savedBackupDirectory);
      } catch {
        // Older database schemas may not contain the backup-directory setting yet.
      }
    }
    backups = new BackupService(() => db, paths.backupDir);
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
    clientInfo: options.platform === 'browser-preview' ? 'browser-preview' : `desktop-${options.platform ?? process.platform}`,
    ...(options.allowPreviewLogin ? { allowPreviewLogin: true } : {}),
  });
  const rules = new BusinessRulesService(runtime);
  const backupScheduler = new AutomaticBackupScheduler(runtime, backups, () => paths.backupDir);
  const membershipFreezeScheduler = new MembershipFreezeScheduler(runtime);
  if ((options.platform ?? process.platform) === process.platform) {
    backupScheduler.start();
    membershipFreezeScheduler.start();
  }
  const dashboard = new DashboardService(db);
  const memberService = new MembersService(runtime);
  const membershipsService = new MembershipsService(runtime);
  const attendanceService = new AttendanceService(runtime);
  const trainersService = new TrainersService(runtime);
  const ptService = new PTService(runtime);
  const classesService = new ClassesService(runtime);
  const financeService = new FinanceService(runtime);
  const paymentsService = new PaymentsService(runtime);
  const reportsService = new ReportsService(runtime);

  const getBootstrap = (): BootstrapInfoDto => {
    db.tx((tx) => seedSystemData(tx));
    const profile = db.orm.select().from(gymProfile).where(eq(gymProfile.id, 'main')).get();
    let clubLogoDataUrl: string | null = null;
    if (profile?.logoPath) {
      try {
        const brandingRoot = fs.realpathSync(paths.logosDir);
        const logoFile = fs.realpathSync(path.resolve(brandingRoot, profile.logoPath));
        const relative = path.relative(brandingRoot, logoFile);
        const extension = path.extname(logoFile).toLowerCase();
        const mime = extension === '.png' ? 'image/png' : extension === '.jpg' || extension === '.jpeg' ? 'image/jpeg' : extension === '.webp' ? 'image/webp' : null;
        if (mime && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)) {
          const image = fs.readFileSync(logoFile);
          if (image.length <= 700 * 1024) clubLogoDataUrl = `data:${mime};base64,${image.toString('base64')}`;
        }
      } catch { /* a missing/invalid managed logo should not block bootstrap */ }
    }
    const locale = (readJsonSetting(db, 'system.locale') === 'en' ? 'en' : 'ar') as Locale;
    const densityRaw = readJsonSetting(db, 'system.density');
    const density = densityRaw === 'compact' || densityRaw === 'spacious' ? densityRaw : 'comfortable';
    return {
      appVersion: options.appVersion,
      platform: options.platform ?? process.platform,
      gymName: profile?.name?.trim() ? profile.name : null,
      gymNameEn: profile?.nameEn?.trim() ? profile.nameEn : null,
      clubProfile: profile ? {
        name: profile.name,
        nameEn: profile.nameEn,
        legalName: profile.legalName,
        logoRelativePath: profile.logoPath,
        address: profile.address,
        city: profile.city,
        country: profile.country,
        phone: profile.phone,
        phoneAlt: profile.phoneAlt,
        email: profile.email,
        website: profile.website,
        taxRegistrationNo: profile.taxRegistrationNo,
        commercialRegistrationNo: profile.commercialRegistrationNo,
        defaultCurrencyCode: profile.defaultCurrencyCode,
        timezone: profile.timezone,
        dateFormat: profile.dateFormat as ClubProfileSettingsDto['dateFormat'],
        timeFormat: readJsonSetting(db, 'system.time_format') === '24h' ? '24h' : '12h',
        numberFormat: profile.numberFormat as 'latn' | 'arab',
        weekStartsOn: profile.weekStartsOn,
        workingHours: profile.workingHoursJson as ClubProfileSettingsDto['workingHours'],
        holidays: profile.holidaysJson,
        contactLinks: profile.contactLinksJson,
      } : undefined,
      clubLogoDataUrl,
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
    expiresAt: s.expiresAt, idleExpiresAt: s.idleExpiresAt, persistent: s.persistent, locked: Boolean(s.lockedAt),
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
  const restoreRememberedSession = (): AuthResultDto | null => {
    const vault = options.rememberedSessionVault;
    const token = vault?.read();
    if (!vault || !token) return null;
    try {
      let resolved: ReturnType<AuthService['resolveSession']>;
      try {
        resolved = auth.resolveSession(token, { touch: false, allowLocked: true });
      } catch (error) {
        // A long idle period may lock the session during the first resolution; resolve it again
        // so the renderer can show the normal password-unlock screen instead of losing the session.
        if (!(error instanceof AppError) || error.code !== 'SESSION_LOCKED') throw error;
        resolved = auth.resolveSession(token, { touch: false, allowLocked: true });
      }
      return toAuthDto({ token, actor: resolved.actor, session: resolved.session, mustChangePassword: resolved.user.mustChangePassword });
    } catch {
      vault.clear();
      return null;
    }
  };
  let dataManagementInProgress = false;
  const requireSessionActor = (token: string | undefined, permission: string): Actor => {
    if (dataManagementInProgress) throw new AppError('STATE_CONFLICT', 'A protected data-management operation is in progress.');
    if (!token) throw new AppError('UNAUTHENTICATED', 'Sign in is required to perform this action.');
    const { actor } = auth.resolveSession(token);
    return requirePermission(actor, permission);
  };
  const getBackupPolicySettings = (): BackupPolicySettingsDto => {
    const policy = runtime.rule('backup.policy');
    const lastScheduledBackup = backups.list(100).find((record) => record.triggerType === 'scheduled_daily');
    return {
      dailyEnabled: policy.dailyEnabled,
      dailyTime: policy.dailyTime,
      lastScheduledBackup: lastScheduledBackup ? toBackupRecordDto(lastScheduledBackup) : null,
    };
  };

  const handlers: CommandHandlers = {
    'app.getBootstrap': () => getBootstrap(),
    'app.retryStartup': () => getBootstrap(),
    'setup.validateStep': ({ step, data }) => validateStep(step, data),
    'setup.chooseBackupDirectory': async () => {
      if (bootstrap.getStatus().setupCompleted) {
        throw new AppError('SETUP_ALREADY_COMPLETED', 'The initial setup has already been completed.');
      }
      return (await options.selectBackupDirectory?.(paths.backupDir)) ?? null;
    },
    'setup.preflight': () => toPreflightDto(bootstrap.preflight()),
    'setup.complete': async (payload): Promise<FirstRunResultDto> => {
      const logoRelativePath = payload.profile.logoImageDataUrl
        ? persistClubLogo(payload.profile.logoImageDataUrl, paths.logosDir)
        : payload.profile.logoRelativePath ?? '';
      const r = await bootstrap.completeFirstRun({
        ...payload,
        profile: { ...payload.profile, logoRelativePath, logoImageDataUrl: '' },
      });
      paths.backupDir = payload.database.backupDirectory?.trim()
        ? path.resolve(payload.database.backupDirectory)
        : runtimeDefaultBackupDir;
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
    'setup.resumeFirstBackup': async (payload): Promise<FirstRunResultDto> => {
      const r = await bootstrap.resumeFirstBackup(payload);
      paths.backupDir = path.dirname(r.backup.filePath);
      return {
        ownerUserId: r.ownerUserId,
        ownerUsername: r.ownerUsername,
        recoveryKey: null,
        recoveryKeyAlreadyIssued: true,
        setupCompletedAt: r.setupCompletedAt,
        preflight: toPreflightDto(r.preflight),
        backup: toVerifiedBackupDto(r.backup),
      };
    },
    'auth.login': async ({ remember, ...credentials }) => {
      const result = await auth.login({
        ...credentials,
        persistent: remember === true && Boolean(options.rememberedSessionVault),
      });
      if (remember && options.rememberedSessionVault) {
        try {
          options.rememberedSessionVault.write(result.token);
        } catch {
          auth.logout(result.token);
          throw new AppError('STATE_CONFLICT', 'Secure remember-me storage is unavailable. Sign in without selecting remember me.');
        }
      } else if (remember && !options.allowPreviewLogin) {
        auth.logout(result.token);
        throw new AppError('STATE_CONFLICT', 'Secure remember-me storage is unavailable. Sign in without selecting remember me.');
      } else if (!remember) {
        options.rememberedSessionVault?.clear();
      }
      return toAuthDto(result);
    },
    'auth.restoreRemembered': () => restoreRememberedSession(),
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
      options.rememberedSessionVault?.clear();
      return { loggedOut: true as const };
    },

    'auth.lock': ({ sessionToken }) => toSessionDto(auth.lock(sessionToken)),
    'auth.unlock': async ({ sessionToken, password }) => toAuthDto(await auth.unlock(sessionToken, password)),
    'auth.changePassword': async ({ sessionToken, currentPassword, newPassword }) => {
      const { actor, user } = auth.resolveSession(sessionToken);
      if (!(await verifyPassword(user.passwordHash, currentPassword))) throw new AppError('INVALID_CREDENTIALS', 'Current password is incorrect.');
      if (currentPassword === newPassword) throw new AppError('WEAK_PASSWORD', 'Choose a password different from the current one.');
      const profile = db.orm.select({ name: gymProfile.name }).from(gymProfile).where(eq(gymProfile.id, 'main')).get();
      const fields = validatePasswordStrength(newPassword, {
        minLength: runtime.rule('security.policy').minPasswordLength, username: user.username, displayName: user.displayName, gymName: profile?.name,
      });
      if (fields.length) throw new AppError('WEAK_PASSWORD', 'Choose a stronger password.', { fields });
      const passwordHash = await hashPassword(newPassword);
      const nowIso = runtime.nowIso();
      db.tx((tx) => {
        tx.update(users).set({ passwordHash, passwordAlgo: 'argon2id', passwordChangedAt: nowIso, mustChangePassword: false, tokenVersion: user.tokenVersion + 1, updatedAt: nowIso }).where(eq(users.id, user.id)).run();
        runtime.audit(tx, actor, {
          action: 'auth.password_changed', entityType: 'user', entityId: user.id,
          summaryAr: `تغيير كلمة المرور للحساب: ${user.username}`, summaryEn: `Change password for account: ${user.username}`,
          after: { passwordChanged: true }, nowIso,
        });
      });
      options.rememberedSessionVault?.clear();
      return { passwordChanged: true as const };
    },
    'auth.recoverOwner': (p) => {
      const result = auth.recoverOwner(p);
      options.rememberedSessionVault?.clear();
      return result;
    },
    'users.list': ({ sessionToken }) => {
      requireSessionActor(sessionToken, 'users:view');
      const userRows = db.orm.select().from(users).all();
      const roleRows = db.orm.select().from(roles).all();
      const roleMap = new Map(roleRows.map((role) => [role.id, role]));
      return {
        users: userRows.filter((user) => !user.archivedAt).map((user) => {
          const role = roleMap.get(user.roleId);
          return {
            id: user.id, username: user.username, displayName: user.displayName, roleId: user.roleId,
            roleNameAr: role?.nameAr ?? 'بدون دور', roleNameEn: role?.nameEn ?? 'No role',
            status: user.status, phone: user.phone, email: user.email, lastLoginAt: user.lastLoginAt,
          };
        }),
        roles: roleRows.filter((role) => role.isActive).map(({ id, key, nameAr, nameEn }) => ({ id, key, nameAr, nameEn })),
      };
    },
    'users.create': async ({ sessionToken, username, displayName, password, roleId, phone, email }) => {
      const actor = requireSessionActor(sessionToken, 'users:create');
      const normalized = normalizeUsername(username);
      if (!normalized) throw new AppError('VALIDATION_ERROR', 'Enter a valid username.');
      const role = db.orm.select().from(roles).where(eq(roles.id, roleId)).get();
      if (!role?.isActive) throw new AppError('VALIDATION_ERROR', 'Select an active role.');
      const profile = db.orm.select({ name: gymProfile.name }).from(gymProfile).where(eq(gymProfile.id, 'main')).get();
      const passwordIssues = validatePasswordStrength(password, {
        minLength: runtime.rule('security.policy').minPasswordLength, username: normalized, displayName, gymName: profile?.name,
      });
      if (passwordIssues.length) throw new AppError('WEAK_PASSWORD', 'Choose a stronger password.', { fields: passwordIssues });
      const userId = randomUUID();
      const nowIso = runtime.nowIso();
      const passwordHash = await hashPassword(password);
      db.tx((tx) => {
        tx.insert(users).values({
          id: userId, username: username.trim(), usernameNorm: normalized, displayName: displayName.trim(),
          passwordHash, passwordAlgo: 'argon2id', passwordChangedAt: nowIso, roleId: role.id,
          phone: phone?.trim() || null, email: email?.trim() || null, mustChangePassword: true, createdAt: nowIso, updatedAt: nowIso,
        }).run();
        runtime.audit(tx, actor, {
          action: 'users.create', entityType: 'user', entityId: userId,
          summaryAr: `إنشاء حساب مستخدم: ${normalized}`, summaryEn: `Create user account: ${normalized}`,
          after: { username: normalized, roleKey: role.key, status: 'active' }, nowIso,
        });
      });
      return { userId, username: username.trim() };
    },
    'users.update': ({ sessionToken, userId, displayName, roleId, status, phone, email }) => {
      const actor = requireSessionActor(sessionToken, 'users:update');
      const current = db.orm.select().from(users).where(eq(users.id, userId)).get();
      if (!current || current.archivedAt) throw new AppError('NOT_FOUND', 'User account was not found.');
      const role = db.orm.select().from(roles).where(eq(roles.id, roleId)).get();
      if (!role?.isActive) throw new AppError('VALIDATION_ERROR', 'Select an active role.');
      if (actor.userId === userId && (roleId !== current.roleId || status !== current.status)) {
        throw new AppError('FORBIDDEN', 'You cannot change your own role or account status.');
      }
      if (current.roleId === 'role-owner' && status === 'disabled') {
        const owners = db.orm.select().from(users).where(and(eq(users.roleId, current.roleId), eq(users.status, 'active'), isNull(users.archivedAt))).all();
        if (owners.length <= 1) throw new AppError('STATE_CONFLICT', 'The last active Owner account cannot be disabled.');
      }
      const nowIso = runtime.nowIso();
      const accessChanged = roleId !== current.roleId || status !== current.status;
      db.tx((tx) => {
        tx.update(users).set({
          displayName: displayName.trim(), roleId, status, phone: phone?.trim() || null, email: email?.trim() || null,
          ...(accessChanged ? { tokenVersion: current.tokenVersion + 1 } : {}), updatedAt: nowIso,
        }).where(eq(users.id, userId)).run();
        runtime.audit(tx, actor, {
          action: 'users.update', entityType: 'user', entityId: userId,
          summaryAr: `تعديل حساب المستخدم: ${current.username}`, summaryEn: `Update user account: ${current.username}`,
          before: { displayName: current.displayName, roleId: current.roleId, status: current.status, phone: current.phone, email: current.email },
          after: { displayName: displayName.trim(), roleId, roleKey: role.key, status, phone: phone?.trim() || null, email: email?.trim() || null }, nowIso,
        });
      });
      return { userId, status };
    },
    'users.resetPassword': async ({ sessionToken, userId, newPassword }) => {
      const actor = requireSessionActor(sessionToken, 'users:reset');
      if (actor.userId === userId) throw new AppError('FORBIDDEN', 'Use Owner recovery to reset your own password.');
      const target = db.orm.select().from(users).where(eq(users.id, userId)).get();
      if (!target || target.archivedAt) throw new AppError('NOT_FOUND', 'User account was not found.');
      const profile = db.orm.select({ name: gymProfile.name }).from(gymProfile).where(eq(gymProfile.id, 'main')).get();
      const passwordIssues = validatePasswordStrength(newPassword, {
        minLength: runtime.rule('security.policy').minPasswordLength, username: target.username, displayName: target.displayName, gymName: profile?.name,
      });
      if (passwordIssues.length) throw new AppError('WEAK_PASSWORD', 'Choose a stronger password.', { fields: passwordIssues });
      const passwordHash = await hashPassword(newPassword);
      const nowIso = runtime.nowIso();
      db.tx((tx) => {
        tx.update(users).set({ passwordHash, passwordAlgo: 'argon2id', passwordChangedAt: nowIso, mustChangePassword: true, tokenVersion: target.tokenVersion + 1, updatedAt: nowIso }).where(eq(users.id, userId)).run();
        runtime.audit(tx, actor, {
          action: 'users.password_reset', entityType: 'user', entityId: userId,
          summaryAr: `إعادة تعيين كلمة مرور المستخدم: ${target.username}`, summaryEn: `Reset user password: ${target.username}`,
          after: { mustChangePassword: true }, nowIso,
        });
      });
      return { userId, passwordChanged: true as const };
    },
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
    'backups.restore': async ({ sessionToken, id, password, confirmation }) => {
      const actor = requireSessionActor(sessionToken, 'backups:manage');
      if (actor.roleKey !== 'owner' || !actor.userId) throw new AppError('FORBIDDEN', 'Only the Owner can restore a database backup.');
      if (!Object.values(RESTORE_DATABASE_CONFIRMATIONS).includes(confirmation as typeof RESTORE_DATABASE_CONFIRMATIONS[keyof typeof RESTORE_DATABASE_CONFIRMATIONS])) throw new AppError('VALIDATION_ERROR', 'The typed confirmation phrase does not match exactly.');
      const reauthenticated = await auth.unlock(sessionToken, password);
      if (reauthenticated.actor.userId !== actor.userId || reauthenticated.actor.roleKey !== 'owner') {
        throw new AppError('FORBIDDEN', 'Owner reauthentication is required to restore a database backup.');
      }
      if (db.dbPath === ':memory:') throw new AppError('STATE_CONFLICT', 'Database restore is unavailable for an in-memory database.');
      const verifiedRecord = backups.reverifyRecordedBackup(id, actor, () => runtime.nowDate());
      if (!verifiedRecord.verified) throw new AppError('BACKUP_VERIFICATION_FAILED', `Backup verification failed: ${verifiedRecord.errors.join(' | ')}`);
      const inspection = backups.verifyBackupFile(verifiedRecord.record.filePath, verifiedRecord.record.sha256 ?? undefined);
      const latestVersion = db.migrationStatus().latestVersion;
      if (!inspection.verified || inspection.schemaVersion > latestVersion) {
        throw new AppError('BACKUP_VERIFICATION_FAILED', 'The selected backup is invalid or uses a newer database schema than this application supports.');
      }
      dataManagementInProgress = true;
      let restored = false;
      let connectionClosed = false;
      let stagePath: string | null = null;
      let rollbackPath: string | null = null;
      const livePath = db.dbPath;
      const liveSidecars = [`${livePath}-wal`, `${livePath}-shm`];
      const rollbackSidecars: string[] = [];
      try {
        const preRestore = await backups.createVerifiedBackup({
          directory: paths.backupDir, triggerType: 'pre_restore', actor, pin: true,
          note: `Verified safety copy before restoring ${verifiedRecord.record.fileName}`,
          now: () => runtime.nowDate(),
        });
        stagePath = `${livePath}.restore-${randomUUID()}.sqlite`;
        rollbackPath = `${livePath}.pre-restore-${randomUUID()}`;
        fs.copyFileSync(verifiedRecord.record.filePath, stagePath, fs.constants.COPYFILE_EXCL);
        const stagedInspection = backups.verifyBackupFile(stagePath);
        if (!stagedInspection.quickCheckOk || !stagedInspection.integrityOk || !stagedInspection.foreignKeysOk || stagedInspection.sha256 !== verifiedRecord.record.sha256) {
          throw new AppError('BACKUP_VERIFICATION_FAILED', 'The staged backup failed its SQLite integrity checks.');
        }
        db.close();
        connectionClosed = true;
        fs.renameSync(livePath, rollbackPath);
        for (const sidecar of liveSidecars) {
          const rollbackSidecar = `${rollbackPath}${sidecar.endsWith('-wal') ? '-wal' : '-shm'}`;
          rollbackSidecars.push(rollbackSidecar);
          if (fs.existsSync(sidecar)) fs.renameSync(sidecar, rollbackSidecar);
        }
        fs.renameSync(stagePath, livePath);
        stagePath = null;
        db.reopen();
        const restoredAt = runtime.nowIso();
        db.tx((tx) => {
          tx.insert(backupRecords).values({
            id: preRestore.recordId, fileName: preRestore.fileName, filePath: preRestore.filePath, directory: preRestore.directory,
            triggerType: 'pre_restore', status: 'verified', sizeBytes: preRestore.sizeBytes, sha256: preRestore.sha256,
            dbSchemaVersion: preRestore.dbSchemaVersion, integrityOk: true, foreignKeysOk: true, appVersion: preRestore.appVersion,
            gfsBucket: 'pinned', isPinned: true, startedAt: preRestore.startedAt, completedAt: preRestore.completedAt,
            verifiedAt: preRestore.completedAt, createdBy: null, createdAt: preRestore.completedAt,
          }).run();
          const sourceRecord = tx.select({ id: backupRecords.id }).from(backupRecords).where(eq(backupRecords.id, id)).get();
          const restoredActorExists = tx.select({ id: users.id }).from(users).where(eq(users.id, actor.userId!)).get();
          tx.insert(restoreRecords).values({
            id: randomUUID(), backupRecordId: sourceRecord?.id ?? null, sourceFilePath: verifiedRecord.record.filePath,
            sourceSha256: verifiedRecord.record.sha256, preRestoreBackupId: preRestore.recordId, status: 'completed',
            postIntegrityOk: true, postForeignKeysOk: true, startedBy: restoredActorExists?.id ?? null,
            startedAt: restoredAt, completedAt: restoredAt,
          }).run();
          runtime.audit(tx, SYSTEM_ACTOR, {
            action: 'backup.restored', entityType: 'backup', entityId: id,
            summaryAr: `استعادة قاعدة البيانات من النسخة: ${verifiedRecord.record.fileName}`,
            summaryEn: `Database restored from backup: ${verifiedRecord.record.fileName}`,
            after: { sourceFileName: verifiedRecord.record.fileName, sourceSha256: verifiedRecord.record.sha256, preRestoreBackupFileName: preRestore.fileName },
            nowIso: restoredAt,
          });
        });
        restored = true;
        connectionClosed = false;
        for (const file of [rollbackPath, ...rollbackSidecars]) if (file) { try { fs.rmSync(file, { force: true }); } catch { /* verified pre-restore backup remains the recovery path */ } }
        options.onFactoryReset?.();
        return { restored: true as const, restartRequired: true as const, backupFileName: verifiedRecord.record.fileName, preRestoreBackupFileName: preRestore.fileName };
      } catch (error) {
        if (!restored && rollbackPath && fs.existsSync(rollbackPath)) {
          try {
            db.close();
            connectionClosed = true;
            fs.rmSync(livePath, { force: true });
            fs.rmSync(`${livePath}-wal`, { force: true });
            fs.rmSync(`${livePath}-shm`, { force: true });
            fs.renameSync(rollbackPath, livePath);
            for (const rollbackSidecar of rollbackSidecars) {
              const suffix = rollbackSidecar.endsWith('-wal') ? '-wal' : '-shm';
              if (fs.existsSync(rollbackSidecar)) fs.renameSync(rollbackSidecar, `${livePath}${suffix}`);
            }
            db.reopen();
            connectionClosed = false;
          } catch (rollbackError) {
            throw new AppError('INTEGRITY_ERROR', `Restore failed and automatic rollback could not reopen the original database: ${String(rollbackError).slice(0, 200)}`, { cause: error });
          }
        } else if (connectionClosed) {
          try { db.reopen(); connectionClosed = false; } catch (reopenError) {
            throw new AppError('INTEGRITY_ERROR', `Restore failed and the original database could not be reopened: ${String(reopenError).slice(0, 200)}`, { cause: error });
          }
        }
        throw error;
      } finally {
        if (stagePath) fs.rmSync(stagePath, { force: true });
        if (!restored) dataManagementInProgress = false;
      }
    },
    'backups.policy.get': ({ sessionToken }) => {
      requireSessionActor(sessionToken, 'backups:view');
      return getBackupPolicySettings();
    },
    'backups.policy.update': async ({ sessionToken, dailyEnabled, dailyTime }) => {
      const actor = requireSessionActor(sessionToken, 'backups:manage');
      rules.update(actor, 'backup.policy', { dailyEnabled, dailyTime }, {
        reason: 'Updated daily backup schedule in Control Center',
      });
      await backupScheduler.runDue();
      return getBackupPolicySettings();
    },
    'members.codeSettings.get': ({ sessionToken }) => {
      requireSessionActor(sessionToken, 'members:view');
      const mode = readJsonSetting(db, 'members.code_mode');
      return { mode: mode === 'qr' ? 'qr' : 'barcode' };
    },
    'members.codeSettings.update': ({ sessionToken, mode }) => {
      const actor = requireSessionActor(sessionToken, 'settings:update');
      db.tx((tx) => {
        const previous = readJsonSetting(db, 'members.code_mode') ?? 'barcode';
        tx.insert(appSettings).values({ key: 'members.code_mode', valueJson: JSON.stringify(mode), valueType: 'string', scope: 'printing', updatedBy: actor.userId, updatedAt: runtime.nowIso() })
          .onConflictDoUpdate({ target: appSettings.key, set: { valueJson: JSON.stringify(mode), valueType: 'string', scope: 'printing', updatedBy: actor.userId, updatedAt: runtime.nowIso() } }).run();
        runtime.audit(tx, actor, { action: 'members.code_settings_updated', entityType: 'setting', entityId: 'members.code_mode', summaryAr: 'تعديل إعداد رموز الأعضاء', summaryEn: 'Update member code settings', before: { mode: previous }, after: { mode } });
      });
      return { mode };
    },
    'settings.dataManagement.execute': async ({ sessionToken, action, password, confirmation }) => {
      const actor = requireSessionActor(sessionToken, 'settings:update');
      if (actor.roleKey !== 'owner' || !actor.userId) throw new AppError('FORBIDDEN', 'Only the Owner can perform data management actions.');
      if (confirmation !== DATA_MANAGEMENT_ACTIONS[action].confirmation) {
        throw new AppError('VALIDATION_ERROR', 'The typed confirmation phrase does not match exactly.');
      }
      const reauthenticated = await auth.unlock(sessionToken, password);
      if (reauthenticated.actor.userId !== actor.userId || reauthenticated.actor.roleKey !== 'owner') {
        throw new AppError('FORBIDDEN', 'Owner reauthentication is required for this operation.');
      }
      dataManagementInProgress = true;
      let factoryResetCompleted = false;
      try {
        const backup = await backups.createVerifiedBackup({
          directory: paths.backupDir, triggerType: 'pre_destructive', actor,
          note: action === 'customers' ? 'Before clearing all customer data' : action === 'factory' ? 'Before factory reset' : 'Before restoring default settings',
          now: () => runtime.nowDate(),
        });
        const attachmentArchiveName = action === 'customers' || action === 'factory'
          ? await archiveManagedFiles(paths.attachmentsDir, paths.backupDir, backup.fileName)
          : null;
        let affectedMembers = 0;
        let attachmentFilesRemoved = 0;
        let attachmentFileCleanupFailures = 0;
        if (action === 'customers') {
          const memberIds = (db.raw.prepare('SELECT id FROM members ORDER BY id').all() as Array<{ id: string }>).map((row) => row.id);
          const storagePaths = memberIds.flatMap((memberId) => {
            const progressIds = (db.raw.prepare('SELECT id FROM progress_photos WHERE member_id = ?').all(memberId) as Array<{ id: string }>).map((row) => row.id);
            const attached = db.raw.prepare("SELECT storage_path AS storagePath FROM attachments WHERE owner_type = 'member' AND owner_id = ?").all(memberId) as Array<{ storagePath: string }>;
            const progress = progressIds.flatMap((id) => db.raw.prepare("SELECT storage_path AS storagePath FROM attachments WHERE owner_type = 'progress' AND owner_id = ?").all(id) as Array<{ storagePath: string }>);
            return [...attached, ...progress].map((row) => row.storagePath);
          });
          db.tx((tx) => {
            for (const memberId of memberIds) purgeMemberHistory(db.raw, memberId);
            runtime.audit(tx, actor, {
              action: 'members.bulk_purged', entityType: 'member_collection', entityId: null,
              summaryAr: 'مسح شامل لبيانات العملاء بناءً على طلب المالك', summaryEn: 'Owner-requested purge of all customer data',
              after: { affectedMembers: memberIds.length, backupRecordId: backup.recordId },
            });
          });
          affectedMembers = memberIds.length;
          for (const storagePath of storagePaths) {
            if (removeManagedAttachment(paths.attachmentsDir, storagePath)) attachmentFilesRemoved += 1;
            else attachmentFileCleanupFailures += 1;
          }
        } else if (action === 'settings') {
          db.tx((tx) => {
            const keys = ['members.code_mode', 'system.time_format'];
            const before = tx.select().from(appSettings).all().filter((row) => keys.includes(row.key));
            for (const key of keys) tx.delete(appSettings).where(eq(appSettings.key, key)).run();
            runtime.audit(tx, actor, {
              action: 'settings.defaults_restored', entityType: 'setting', entityId: 'appearance_and_codes',
              summaryAr: 'استعادة تفضيلات الرموز والتنسيق الافتراضية', summaryEn: 'Restore default code and formatting preferences',
              before: { keys: before.map((row) => row.key) }, after: { defaults: true, backupRecordId: backup.recordId },
            });
          });
        } else {
          const retainedBackupDirectory = paths.backupDir;
          const tableList = db.raw.prepare('PRAGMA table_list').all() as Array<{ schema: string; name: string; type: string }>;
          const resetTables = tableList.filter((row) => row.schema === 'main' && row.type === 'table' && !row.name.startsWith('sqlite_') && !['schema_migrations', 'backup_records'].includes(row.name)).map((row) => row.name);
          const resetVirtualTables = tableList.filter((row) => row.schema === 'main' && row.type === 'virtual' && !row.name.startsWith('sqlite_')).map((row) => row.name);
          db.tx((tx) => {
            const triggers = db.raw.prepare("SELECT name, sql FROM sqlite_schema WHERE type = 'trigger' AND sql IS NOT NULL").all() as Array<{ name: string; sql: string }>;
            for (const trigger of triggers) db.raw.exec(`DROP TRIGGER \"${trigger.name.replaceAll('\"', '\"\"')}\"`);
            try {
              db.raw.exec('PRAGMA defer_foreign_keys = ON');
              db.raw.prepare('UPDATE backup_records SET created_by = NULL').run();
              for (const table of resetTables) db.raw.exec(`DELETE FROM \"${table.replaceAll('\"', '\"\"')}\"`);
              db.raw.exec('DELETE FROM sqlite_sequence');
              for (const table of resetVirtualTables) db.raw.exec(`DELETE FROM \"${table.replaceAll('\"', '\"\"')}\"`);
              tx.insert(appSettings).values({ key: 'system.backup_directory', valueJson: JSON.stringify(retainedBackupDirectory), valueType: 'string', scope: 'backup', updatedBy: null, updatedAt: runtime.nowIso() }).run();
              seedSystemData(tx);
              // The owner row was intentionally removed; use the system identity for this final audit event.
              runtime.audit(tx, SYSTEM_ACTOR, {
                action: 'system.factory_reset', entityType: 'system', entityId: 'factory',
                summaryAr: 'إعادة ضبط المصنع مع الاحتفاظ بملفات النسخ الاحتياطية', summaryEn: 'Factory reset while keeping backup files',
                after: { backupRecordId: backup.recordId },
              });
            } finally {
              for (const trigger of triggers) db.raw.exec(trigger.sql);
            }
          });
          attachmentFileCleanupFailures = clearManagedFiles(paths.attachmentsDir);
          factoryResetCompleted = true;
          options.onFactoryReset?.();
        }
        return { action, affectedMembers, attachmentFilesRemoved, attachmentFileCleanupFailures, attachmentArchiveName, backupFileName: backup.fileName, restartRequired: action === 'factory' };
      } finally {
        if (action !== 'factory' || !factoryResetCompleted) dataManagementInProgress = false;
      }
    },
    'club.profile.update': (input) => {
      const { sessionToken, logoImageDataUrl, ...draft } = input;
      const actor = requireSessionActor(sessionToken, 'settings:update');
      const previousTimeFormat = readJsonSetting(db, 'system.time_format') === '24h' ? '24h' : '12h';
      if (!db.orm.select({ code: currencies.code }).from(currencies).where(eq(currencies.code, draft.defaultCurrencyCode)).get()) {
        throw new AppError('VALIDATION_ERROR', 'Select an available club currency.');
      }
      if (draft.logoRelativePath && (/^[\\/]/.test(draft.logoRelativePath) || draft.logoRelativePath.includes('..') || /^[a-zA-Z]:/.test(draft.logoRelativePath) || draft.logoRelativePath.includes('\0'))) {
        throw new AppError('VALIDATION_ERROR', 'Logo path must be a managed relative path.');
      }
      let persistedLogoRelativePath = draft.logoRelativePath.trim() || null;
      if (logoImageDataUrl) {
        const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(logoImageDataUrl);
        if (!match) throw new AppError('VALIDATION_ERROR', 'Use a valid PNG, JPEG, or WebP logo image.');
        const bytes = Buffer.from(match[2]!, 'base64');
        const format = match[1]!;
        const validMagic = format === 'png'
          ? bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
          : format === 'jpeg'
            ? bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
            : bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
        if (!validMagic || bytes.length > 700 * 1024 || bytes.toString('base64') !== match[2]) {
          throw new AppError('VALIDATION_ERROR', 'Logo image content is invalid or exceeds 700 KB.');
        }
        const extension = format === 'jpeg' ? 'jpg' : format;
        persistedLogoRelativePath = `club-${randomUUID()}.${extension}`;
        fs.writeFileSync(path.join(paths.logosDir, persistedLogoRelativePath), bytes, { flag: 'wx', mode: 0o600 });
      }
      const result = db.tx((tx) => {
        const current = tx.select().from(gymProfile).where(eq(gymProfile.id, 'main')).get();
        if (!current) throw new AppError('STATE_CONFLICT', 'Club profile is not initialized.');
        const savedName = draft.name.trim();
        const savedHolidays = [...new Set(draft.holidays)].sort();
        const before = {
          name: current.name, phone: current.phone, logoRelativePath: current.logoPath,
          defaultCurrencyCode: current.defaultCurrencyCode, timeFormat: previousTimeFormat,
          dateFormat: current.dateFormat, workingHours: current.workingHoursJson, holidays: current.holidaysJson,
        };
        tx.update(gymProfile).set({
          name: savedName,
          phone: draft.phone.trim(),
          logoPath: persistedLogoRelativePath,
          defaultCurrencyCode: draft.defaultCurrencyCode,
          dateFormat: draft.dateFormat,
          workingHoursJson: draft.workingHours,
          holidaysJson: savedHolidays,
          updatedAt: runtime.nowIso(),
        }).where(eq(gymProfile.id, 'main')).run();
        tx.insert(appSettings).values({
          key: 'system.time_format', valueJson: JSON.stringify(draft.timeFormat), valueType: 'string', scope: 'system',
          updatedBy: actor.userId, updatedAt: runtime.nowIso(),
        }).onConflictDoUpdate({
          target: appSettings.key,
          set: { valueJson: JSON.stringify(draft.timeFormat), updatedBy: actor.userId, updatedAt: runtime.nowIso() },
        }).run();
        const after = {
          name: savedName, phone: draft.phone.trim(), logoRelativePath: persistedLogoRelativePath,
          defaultCurrencyCode: draft.defaultCurrencyCode, timeFormat: draft.timeFormat,
          dateFormat: draft.dateFormat, workingHours: draft.workingHours, holidays: savedHolidays,
        };
        runtime.audit(tx, actor, {
          action: 'club.profile.updated', entityType: 'gym_profile', entityId: 'main',
          summaryAr: 'تعديل إعدادات النادي', summaryEn: 'Update club settings', before, after,
        });
        return {
          name: savedName, nameEn: current.nameEn, legalName: current.legalName,
          logoRelativePath: persistedLogoRelativePath, address: current.address, city: current.city,
          country: current.country, phone: draft.phone.trim(), phoneAlt: current.phoneAlt, email: current.email,
          website: current.website, taxRegistrationNo: current.taxRegistrationNo,
          commercialRegistrationNo: current.commercialRegistrationNo,
          defaultCurrencyCode: draft.defaultCurrencyCode, timezone: current.timezone,
          timeFormat: draft.timeFormat, dateFormat: draft.dateFormat, numberFormat: current.numberFormat as 'latn' | 'arab',
          weekStartsOn: current.weekStartsOn,
          workingHours: draft.workingHours, holidays: savedHolidays, contactLinks: current.contactLinksJson,
        } satisfies ClubProfileSettingsDto;
      });
      return result;
    },
    'dashboard.summary': ({ sessionToken, fromDate, toDate }) => {
      const actor = requireSessionActor(sessionToken, 'dashboard:view');
      const profile = db.orm.select({ timezone: gymProfile.timezone }).from(gymProfile).where(eq(gymProfile.id, 'main')).get();
      const today = todayInTimezone(profile?.timezone || DEFAULT_TIMEZONE, runtime.nowDate());
      return dashboard.getSummary({ fromDate, toDate, today }, {
        includeMemberRoster: actor.permissions.has('members:view'),
        includeFinancials: actor.permissions.has('finance:view'),
      });
    },
    'finance.overview': ({ sessionToken, fromDate, toDate }) => financeService.overview(requireSessionActor(sessionToken, 'finance:view'), { fromDate, toDate }),
    'finance.record': ({ sessionToken, ...input }) => financeService.record(requireSessionActor(sessionToken, 'finance:create'), input),
    'finance.collectInvoice': ({ sessionToken, ...input }) => financeService.collectInvoice(requireSessionActor(sessionToken, 'finance:create'), input),
    'finance.transfer': ({ sessionToken, ...input }) => financeService.transfer(requireSessionActor(sessionToken, 'finance:create'), input),
    'finance.closeDay': ({ sessionToken, ...input }) => financeService.closeDay(requireSessionActor(sessionToken, 'finance:closeDay'), input),
    'payments.overview': ({ sessionToken, ...input }) => paymentsService.overview(requireSessionActor(sessionToken, 'finance:view'), input),
    'payments.collect': ({ sessionToken, ...input }) => financeService.collectInvoice(requireSessionActor(sessionToken, 'finance:create'), input),
    'reports.overview': ({ sessionToken, ...range }) => reportsService.overview(requireSessionActor(sessionToken, 'reports:view'), range),
    'members.list': ({ sessionToken, ...options }) => memberService.list(requireSessionActor(sessionToken, 'members:view'), options),
    'members.get': ({ sessionToken, id }) => memberService.get(requireSessionActor(sessionToken, 'members:view'), id),
    'members.profile': ({ sessionToken, id, attendanceOffset, attendanceLimit }) => memberService.profile(requireSessionActor(sessionToken, 'members:view'), id, { attendanceOffset, attendanceLimit }),
    'members.create': ({ sessionToken, fields }) => memberService.create(requireSessionActor(sessionToken, 'members:create'), fields),
    'members.update': ({ sessionToken, id, fields }) => memberService.update(requireSessionActor(sessionToken, 'members:update'), id, fields),
    'members.archive': ({ sessionToken, id, reason }) => memberService.archive(requireSessionActor(sessionToken, 'members:archive'), id, reason),
    'members.restore': ({ sessionToken, id }) => memberService.restore(requireSessionActor(sessionToken, 'members:archive'), id),
    'members.delete': ({ sessionToken, id }) => memberService.delete(requireSessionActor(sessionToken, 'members:archive'), id),
    'memberships.plans.list': ({ sessionToken }) => membershipsService.listPlans(requireSessionActor(sessionToken, 'plans:view')),
    'memberships.plans.create': ({ sessionToken, fields }) => membershipsService.createPlan(requireSessionActor(sessionToken, 'plans:create'), fields),
    'memberships.list': ({ sessionToken, ...options }) => membershipsService.list(requireSessionActor(sessionToken, 'memberships:view'), options),
    'memberships.create': ({ sessionToken, ...input }) => membershipsService.create(requireSessionActor(sessionToken, 'memberships:create'), input),
    'memberships.cancel': ({ sessionToken, membershipId, reason }) => membershipsService.cancel(requireSessionActor(sessionToken, 'memberships:update'), membershipId, reason),
    'memberships.freeze': ({ sessionToken, membershipId, requestedDays, reason }) => membershipsService.freeze(requireSessionActor(sessionToken, 'memberships:update'), membershipId, requestedDays, reason),
    'memberships.unfreeze': ({ sessionToken, membershipId, reason }) => membershipsService.unfreeze(requireSessionActor(sessionToken, 'memberships:update'), membershipId, reason),
    'memberships.qr.reissue': ({ sessionToken, membershipId }) => membershipsService.reissueQr(requireSessionActor(sessionToken, 'memberships:update'), membershipId),
    'memberships.barcode.reissue': ({ sessionToken, membershipId }) => membershipsService.reissueBarcode(requireSessionActor(sessionToken, 'memberships:update'), membershipId),
    'memberships.barcode.cancel': ({ sessionToken, barcodeId, reason }) => membershipsService.cancelBarcode(requireSessionActor(sessionToken, 'memberships:update'), barcodeId, reason),
    'memberships.barcode.printed': ({ sessionToken, barcodeId }) => membershipsService.recordBarcodePrinted(requireSessionActor(sessionToken, 'memberships:update'), barcodeId),
    'memberships.barcode.history': ({ sessionToken, membershipId }) => membershipsService.barcodeHistory(requireSessionActor(sessionToken, 'memberships:view'), membershipId),
    'attendance.list': ({ sessionToken, ...options }) => attendanceService.list(requireSessionActor(sessionToken, 'attendance:view'), options),
    'attendance.checkIn': ({ sessionToken, ...input }) => attendanceService.checkIn(requireSessionActor(sessionToken, 'attendance:create'), input),
    'attendance.checkOut': ({ sessionToken, ...input }) => attendanceService.checkOut(requireSessionActor(sessionToken, 'attendance:update'), input),
    'trainers.list': ({ sessionToken, ...options }) => trainersService.list(requireSessionActor(sessionToken, 'trainers:view'), options),
    'trainers.create': ({ sessionToken, fields }) => trainersService.create(requireSessionActor(sessionToken, 'trainers:create'), fields),
    'trainers.update': ({ sessionToken, id, fields }) => trainersService.update(requireSessionActor(sessionToken, 'trainers:update'), id, fields),
    'trainers.archive': ({ sessionToken, id, reason }) => trainersService.archive(requireSessionActor(sessionToken, 'trainers:archive'), id, reason),
    'trainers.restore': ({ sessionToken, id }) => trainersService.restore(requireSessionActor(sessionToken, 'trainers:archive'), id),
    'trainers.assignMember': ({ sessionToken, ...input }) => trainersService.assignMember(requireSessionActor(sessionToken, 'trainers:update'), input),
    'pt.packages.list': ({ sessionToken }) => ptService.packages(requireSessionActor(sessionToken, 'pt:view')),
    'pt.sessions.list': ({ sessionToken, ...options }) => ptService.sessions(requireSessionActor(sessionToken, 'pt:view'), options),
    'pt.packages.create': ({ sessionToken, ...input }) => ptService.createPackage(requireSessionActor(sessionToken, 'pt:create'), input),
    'pt.sessions.schedule': ({ sessionToken, ...input }) => ptService.schedule(requireSessionActor(sessionToken, 'pt:create'), input),
    'pt.sessions.complete': ({ sessionToken, id, trainerNotes }) => ptService.complete(requireSessionActor(sessionToken, 'pt:update'), id, trainerNotes),
    'pt.sessions.cancel': ({ sessionToken, id, reason }) => ptService.cancel(requireSessionActor(sessionToken, 'pt:cancel'), id, reason),
    'classes.list': ({ sessionToken }) => classesService.list(requireSessionActor(sessionToken, 'classes:view')),
    'classes.schedules.list': ({ sessionToken, ...options }) => classesService.schedules(requireSessionActor(sessionToken, 'classes:view'), options),
    'classes.create': ({ sessionToken, ...input }) => classesService.createClass(requireSessionActor(sessionToken, 'classes:create'), input),
    'classes.schedule': ({ sessionToken, ...input }) => classesService.schedule(requireSessionActor(sessionToken, 'classes:create'), input),
    'classes.bookings.list': ({ sessionToken, scheduleId }) => classesService.bookings(requireSessionActor(sessionToken, 'classes:view'), scheduleId),
    'classes.book': ({ sessionToken, ...input }) => classesService.book(requireSessionActor(sessionToken, 'classes:create'), input),
    'classes.attendance.mark': ({ sessionToken, bookingId }) => classesService.markAttendance(requireSessionActor(sessionToken, 'classes:update'), bookingId),
  };

  return {
    paths, db, runtime, backups, backupScheduler, membershipFreezeScheduler, bootstrap, auth, rules, handlers, preMigrationBackupId,
    previewLogin: () => toAuthDto(auth.previewLogin()),
    close: () => { membershipFreezeScheduler.stop(); backupScheduler.stop(); db.close(); },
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
    'setup.chooseBackupDirectory': () => requireServices().handlers['setup.chooseBackupDirectory']({}),
    'setup.preflight': () => requireServices().handlers['setup.preflight']({}),
    'setup.complete': (p) => requireServices().handlers['setup.complete'](p),
    'setup.resumeFirstBackup': (p) => requireServices().handlers['setup.resumeFirstBackup'](p),
    'auth.login': (p) => requireServices().handlers['auth.login'](p),
    'auth.restoreRemembered': (p) => requireServices().handlers['auth.restoreRemembered'](p),
    'auth.me': (p) => requireServices().handlers['auth.me'](p),
    'auth.logout': (p) => requireServices().handlers['auth.logout'](p),
    'auth.lock': (p) => requireServices().handlers['auth.lock'](p),
    'auth.unlock': (p) => requireServices().handlers['auth.unlock'](p),
    'auth.recoverOwner': (p) => requireServices().handlers['auth.recoverOwner'](p),
    'auth.changePassword': (p) => requireServices().handlers['auth.changePassword'](p),
    'users.list': (p) => requireServices().handlers['users.list'](p),
    'users.create': (p) => requireServices().handlers['users.create'](p),
    'users.update': (p) => requireServices().handlers['users.update'](p),
    'users.resetPassword': (p) => requireServices().handlers['users.resetPassword'](p),
    'backups.list': (p) => requireServices().handlers['backups.list'](p),
    'backups.create': (p) => requireServices().handlers['backups.create'](p),
    'backups.verify': (p) => requireServices().handlers['backups.verify'](p),
    'backups.restore': (p) => requireServices().handlers['backups.restore'](p),
    'backups.policy.get': (p) => requireServices().handlers['backups.policy.get'](p),
    'backups.policy.update': (p) => requireServices().handlers['backups.policy.update'](p),
    'members.codeSettings.get': (p) => requireServices().handlers['members.codeSettings.get'](p),
    'members.codeSettings.update': (p) => requireServices().handlers['members.codeSettings.update'](p),
    'settings.dataManagement.execute': (p) => requireServices().handlers['settings.dataManagement.execute'](p),
    'club.profile.update': (p) => requireServices().handlers['club.profile.update'](p),
    'dashboard.summary': (p) => requireServices().handlers['dashboard.summary'](p),
    'finance.overview': (p) => requireServices().handlers['finance.overview'](p),
    'finance.record': (p) => requireServices().handlers['finance.record'](p),
    'finance.collectInvoice': (p) => requireServices().handlers['finance.collectInvoice'](p),
    'finance.transfer': (p) => requireServices().handlers['finance.transfer'](p),
    'finance.closeDay': (p) => requireServices().handlers['finance.closeDay'](p),
    'payments.overview': (p) => requireServices().handlers['payments.overview'](p),
    'payments.collect': (p) => requireServices().handlers['payments.collect'](p),
    'reports.overview': (p) => requireServices().handlers['reports.overview'](p),
    'members.list': (p) => requireServices().handlers['members.list'](p),
    'members.get': (p) => requireServices().handlers['members.get'](p),
    'members.profile': (p) => requireServices().handlers['members.profile'](p),
    'members.create': (p) => requireServices().handlers['members.create'](p),
    'members.update': (p) => requireServices().handlers['members.update'](p),
    'members.archive': (p) => requireServices().handlers['members.archive'](p),
    'members.restore': (p) => requireServices().handlers['members.restore'](p),
    'members.delete': (p) => requireServices().handlers['members.delete'](p),
    'memberships.plans.list': (p) => requireServices().handlers['memberships.plans.list'](p),
    'memberships.plans.create': (p) => requireServices().handlers['memberships.plans.create'](p),
    'memberships.list': (p) => requireServices().handlers['memberships.list'](p),
    'memberships.create': (p) => requireServices().handlers['memberships.create'](p),
    'memberships.cancel': (p) => requireServices().handlers['memberships.cancel'](p),
    'memberships.freeze': (p) => requireServices().handlers['memberships.freeze'](p),
    'memberships.unfreeze': (p) => requireServices().handlers['memberships.unfreeze'](p),
    'memberships.qr.reissue': (p) => requireServices().handlers['memberships.qr.reissue'](p),
    'memberships.barcode.reissue': (p) => requireServices().handlers['memberships.barcode.reissue'](p),
    'memberships.barcode.cancel': (p) => requireServices().handlers['memberships.barcode.cancel'](p),
    'memberships.barcode.printed': (p) => requireServices().handlers['memberships.barcode.printed'](p),
    'memberships.barcode.history': (p) => requireServices().handlers['memberships.barcode.history'](p),
    'attendance.list': (p) => requireServices().handlers['attendance.list'](p),
    'attendance.checkIn': (p) => requireServices().handlers['attendance.checkIn'](p),
    'attendance.checkOut': (p) => requireServices().handlers['attendance.checkOut'](p),
    'trainers.list': (p) => requireServices().handlers['trainers.list'](p),
    'trainers.create': (p) => requireServices().handlers['trainers.create'](p),
    'trainers.update': (p) => requireServices().handlers['trainers.update'](p),
    'trainers.archive': (p) => requireServices().handlers['trainers.archive'](p),
    'trainers.restore': (p) => requireServices().handlers['trainers.restore'](p),
    'trainers.assignMember': (p) => requireServices().handlers['trainers.assignMember'](p),
    'pt.packages.list': (p) => requireServices().handlers['pt.packages.list'](p),
    'pt.sessions.list': (p) => requireServices().handlers['pt.sessions.list'](p),
    'pt.packages.create': (p) => requireServices().handlers['pt.packages.create'](p),
    'pt.sessions.schedule': (p) => requireServices().handlers['pt.sessions.schedule'](p),
    'pt.sessions.complete': (p) => requireServices().handlers['pt.sessions.complete'](p),
    'pt.sessions.cancel': (p) => requireServices().handlers['pt.sessions.cancel'](p),
    'classes.list': (p) => requireServices().handlers['classes.list'](p),
    'classes.schedules.list': (p) => requireServices().handlers['classes.schedules.list'](p),
    'classes.create': (p) => requireServices().handlers['classes.create'](p),
    'classes.schedule': (p) => requireServices().handlers['classes.schedule'](p),
    'classes.bookings.list': (p) => requireServices().handlers['classes.bookings.list'](p),
    'classes.book': (p) => requireServices().handlers['classes.book'](p),
    'classes.attendance.mark': (p) => requireServices().handlers['classes.attendance.mark'](p),
  };
}
