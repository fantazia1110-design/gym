import path from 'node:path';
import { eq } from 'drizzle-orm';
import type { IntegrityReport } from '../../db/client';
import {
  appSettings,
  cashTransactions,
  cashboxes,
  currencies,
  expenseCategories,
  gymProfile,
  incomeCategories,
  membershipPlans,
  paymentMethods,
  roles,
  themePresets,
  userPreferences,
  users,
} from '../../db/schema';
import { seedSystemData } from '../../db/seed';
import { BUILT_IN_THEMES } from '../../shared/design-tokens/presets';
import { AppError } from '../../shared/errors';
import { newId } from '../../shared/ids';
import { type FirstRunPayload, type SetupStatusDto, firstRunPayloadSchema } from '../../shared/setup/wizard';
import { assertYmd, zonedParts } from '../../domain/dates/gym-date';
import { computeTermEnd, type PlanTermInput } from '../../domain/memberships/engine';
import { assertMinorInt } from '../../domain/money/minor';
import { normalizeUsername } from '../../domain/text/normalize';
import { assertStrongPassword, hashPassword, verifyPassword } from '../../security/password';
import { generateRecoveryKey, hashRecoveryKey } from '../../security/recovery';
import { SYSTEM_ACTOR, type Actor } from '../../security/rbac';
import type { BackupService, VerifiedBackupResult } from '../../infrastructure/backup/backup-service';
import { BusinessRulesService } from '../business-rules';
import type { ServiceRuntime } from '../context';

export interface SetupPreflightReport {
  currentVersion: number;
  latestVersion: number;
  appliedCount: number;
  upToDate: boolean;
  seed: { roles: number; permissions: number; businessRules: number; themes: number; modules: number };
  integrity: IntegrityReport;
}

export interface FirstRunCompletionResult {
  ownerUserId: string;
  ownerUsername: string;
  /** Present ONLY when the Owner was created in this call; shown once by the wizard, never persisted in plaintext. */
  recoveryKey: string | null;
  recoveryKeyAlreadyIssued: boolean;
  setupCompletedAt: string;
  preflight: SetupPreflightReport;
  backup: VerifiedBackupResult;
}

const MAIN_CASHBOX_ID = 'cashbox-main';
const MAIN_OPENING_TX_ID = 'cashopen-cashbox-main';

const KIND_DEFAULT_TERM: Record<string, { durationDays?: number; durationMonths?: number }> = {
  daily: { durationDays: 1 },
  weekly: { durationDays: 7 },
  monthly: { durationMonths: 1 },
  quarterly: { durationMonths: 3 },
  semiannual: { durationMonths: 6 },
  annual: { durationMonths: 12 },
};

export class BootstrapService {
  private readonly rules: BusinessRulesService;

  constructor(
    private readonly runtime: ServiceRuntime,
    private readonly backups: BackupService,
    private readonly options: { now?: () => Date } = {},
  ) {
    this.rules = new BusinessRulesService(runtime);
  }

  private get db() {
    return this.runtime.db;
  }

  private now(): Date {
    return this.options.now?.() ?? this.runtime.nowDate();
  }

  getStatus(): SetupStatusDto {
    const ms = this.db.migrationStatus();
    const quick = this.db.checkIntegrity(false);
    const profile = this.db.orm.select().from(gymProfile).where(eq(gymProfile.id, 'main')).get();
    const ownerRow = this.findOwner();
    const firstBackupSetting = this.db.orm.select().from(appSettings).where(eq(appSettings.key, 'system.first_backup_id')).get();
    const setupCompleted = Boolean(profile?.setupCompletedAt);
    let nextStep: SetupStatusDto['nextStep'] = 'complete';
    if (!setupCompleted) {
      if (!ownerRow) nextStep = 1;
      else if (!firstBackupSetting) nextStep = 4;
      else nextStep = 5;
    }
    return {
      setupCompleted,
      setupCompletedAt: profile?.setupCompletedAt ?? null,
      hasOwner: Boolean(ownerRow),
      pendingFirstBackup: Boolean(ownerRow && !profile?.setupCompletedAt),
      nextStep,
      database: {
        currentVersion: ms.currentVersion,
        latestVersion: ms.latestVersion,
        upToDate: ms.upToDate,
        integrityOk: quick.integrityOk,
        foreignKeysOk: quick.foreignKeysOk,
      },
      firstVerifiedBackupId: firstBackupSetting ? (JSON.parse(firstBackupSetting.valueJson) as string) : null,
    };
  }

  /** Step 4 preflight: verified migrations + essential-only seed + full integrity & FK check. */
  preflight(): SetupPreflightReport {
    const ms = this.db.migrationStatus();
    if (!ms.upToDate) {
      const after = this.db.migrate();
      if (!after.upToDate) throw new AppError('MIGRATION_FAILED', 'Pending migrations could not be applied.');
    }
    let seed: SetupPreflightReport['seed'] | undefined;
    this.db.tx((tx) => {
      const s = seedSystemData(tx);
      seed = {
        roles: s.roles, permissions: s.permissions, businessRules: s.businessRules,
        themes: s.themes, modules: s.modules,
      };
    });
    const integrity = this.db.checkIntegrity(true);
    if (!integrity.integrityOk || !integrity.foreignKeysOk) {
      throw new AppError('INTEGRITY_ERROR', 'Database failed full integrity_check or foreign_key_check before first-run completion.');
    }
    const finalMs = this.db.migrationStatus();
    return {
      currentVersion: finalMs.currentVersion,
      latestVersion: finalMs.latestVersion,
      appliedCount: finalMs.applied.length,
      upToDate: finalMs.upToDate,
      seed: seed!,
      integrity,
    };
  }

  async completeFirstRun(rawPayload: unknown): Promise<FirstRunCompletionResult> {
    const payload = firstRunPayloadSchema.parse(rawPayload);
    const preflight = this.preflight();
    const existingProfile = this.db.orm.select().from(gymProfile).where(eq(gymProfile.id, 'main')).get();
    if (existingProfile?.setupCompletedAt) {
      throw new AppError('SETUP_ALREADY_COMPLETED', 'Initial setup has already been completed for this installation.');
    }

    this.validatePayload(payload);

    const security = this.runtime.rule('security.policy');
    const existingOwner = this.findOwner();
    const usernameNorm = normalizeUsername(payload.owner.username);
    if (existingOwner && existingOwner.usernameNorm !== usernameNorm) {
      throw new AppError(
        'STATE_CONFLICT',
        'An Owner account is already committed from an earlier setup attempt awaiting its first verified backup. Sign in with that Owner password to finish.',
      );
    }

    let passwordHash: string | null = null;
    let recoveryKey: string | null = null;
    let recoveryKeyHash: string | null = null;
    if (!existingOwner) {
      assertStrongPassword(payload.owner.password, {
        minLength: security.minPasswordLength,
        username: payload.owner.username,
        displayName: payload.owner.displayName,
        gymName: payload.profile.name,
      });
      // Run KDFs outside the synchronous SQLite write transaction.
      passwordHash = await hashPassword(payload.owner.password);
      recoveryKey = generateRecoveryKey();
      recoveryKeyHash = await hashRecoveryKey(recoveryKey);
    } else {
      const matches = await verifyPassword(existingOwner.passwordHash, payload.owner.password);
      if (!matches) {
        throw new AppError('INVALID_CREDENTIALS', 'Owner password does not match the pending setup account.');
      }
    }

    const now = this.now();
    const nowIso = now.toISOString();
    const local = zonedParts(nowIso, payload.profile.timezone);
    const ownerId = existingOwner?.id ?? newId();
    const ownerActor: Actor = {
      userId: ownerId,
      username: payload.owner.username,
      displayName: payload.owner.displayName,
      roleId: 'role-owner',
      roleKey: 'owner',
      permissions: new Set(),
      sessionId: null,
      source: 'system',
    };

    let openingEntryNo: string | null = null;
    this.db.tx((tx) => {
      seedSystemData(tx);

      const ownerRole = tx.select({ id: roles.id }).from(roles).where(eq(roles.key, 'owner')).get();
      if (!ownerRole) throw new AppError('INTEGRITY_ERROR', 'System owner role is missing after seed.');

      if (!existingOwner) {
        tx.insert(users)
          .values({
            id: ownerId,
            username: payload.owner.username.trim(),
            usernameNorm,
            displayName: payload.owner.displayName,
            passwordHash: passwordHash!,
            passwordAlgo: 'argon2id',
            passwordChangedAt: nowIso,
            roleId: ownerRole.id,
            phone: emptyToNull(payload.owner.phone),
            email: emptyToNull(payload.owner.email),
            status: 'active',
            recoveryKeyHash,
            recoveryKeyIssuedAt: nowIso,
            mustChangePassword: false,
            createdAt: nowIso,
            updatedAt: nowIso,
          })
          .run();
        this.runtime.audit(tx, SYSTEM_ACTOR, {
          action: 'setup.owner_created',
          entityType: 'user',
          entityId: ownerId,
          summaryAr: 'إنشاء حساب المالك وإصدار مفتاح استرداد لمرة واحدة',
          summaryEn: 'Created Owner account and issued one-time recovery key',
          after: { username: payload.owner.username, displayName: payload.owner.displayName, role: 'owner', recoveryKeyIssued: true },
        });
      }

      // Activate non-base currency ONLY when an explicit rate was supplied (never invent FX rates).
      if (payload.profile.nonBaseExchangeRateMicros) {
        tx.update(currencies)
          .set({ isActive: true, exchangeRateToBaseMicros: payload.profile.nonBaseExchangeRateMicros, updatedAt: nowIso })
          .where(eq(currencies.code, payload.profile.defaultCurrencyCode))
          .run();
      }

      const workingHours: Record<string, { open: string; close: string; closed: boolean }> = {};
      for (const [day, v] of Object.entries(payload.profile.workingHours)) {
        workingHours[day] = { open: v.open, close: v.close, closed: v.closed };
      }
      tx.insert(gymProfile)
        .values({
          id: 'main',
          name: payload.profile.name,
          nameEn: emptyToNull(payload.profile.nameEn),
          legalName: emptyToNull(payload.profile.legalName),
          logoPath: this.validateLogoPath(payload.profile.logoRelativePath),
          address: payload.profile.address,
          city: emptyToNull(payload.profile.city),
          country: payload.profile.country.toUpperCase(),
          phone: payload.profile.phone,
          phoneAlt: emptyToNull(payload.profile.phoneAlt),
          email: emptyToNull(payload.profile.email),
          taxRegistrationNo: emptyToNull(payload.profile.taxRegistrationNo),
          commercialRegistrationNo: emptyToNull(payload.profile.commercialRegistrationNo),
          defaultCurrencyCode: payload.profile.defaultCurrencyCode,
          timezone: payload.profile.timezone,
          dateFormat: payload.profile.dateFormat,
          numberFormat: payload.profile.numberFormat,
          weekStartsOn: payload.profile.weekStartsOn,
          workingHoursJson: workingHours,
          holidaysJson: [...new Set(payload.profile.holidays)].sort(),
          setupCompletedAt: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        })
        .onConflictDoUpdate({
          target: gymProfile.id,
          set: {
            name: payload.profile.name,
            nameEn: emptyToNull(payload.profile.nameEn),
            legalName: emptyToNull(payload.profile.legalName),
            logoPath: this.validateLogoPath(payload.profile.logoRelativePath),
            address: payload.profile.address,
            city: emptyToNull(payload.profile.city),
            country: payload.profile.country.toUpperCase(),
            phone: payload.profile.phone,
            phoneAlt: emptyToNull(payload.profile.phoneAlt),
            email: emptyToNull(payload.profile.email),
            taxRegistrationNo: emptyToNull(payload.profile.taxRegistrationNo),
            commercialRegistrationNo: emptyToNull(payload.profile.commercialRegistrationNo),
            defaultCurrencyCode: payload.profile.defaultCurrencyCode,
            timezone: payload.profile.timezone,
            dateFormat: payload.profile.dateFormat,
            numberFormat: payload.profile.numberFormat,
            weekStartsOn: payload.profile.weekStartsOn,
            workingHoursJson: workingHours,
            holidaysJson: [...new Set(payload.profile.holidays)].sort(),
            updatedAt: nowIso,
          },
        })
        .run();

      const opening = assertMinorInt(payload.finance.openingBalanceMinor, 'openingBalanceMinor');
      const priorCashbox = tx.select().from(cashboxes).where(eq(cashboxes.id, MAIN_CASHBOX_ID)).get();
      if (priorCashbox && opening !== priorCashbox.openingBalanceMinor) {
        throw new AppError(
          'STATE_CONFLICT',
          'Opening cashbox balance was already posted during the pending setup. Keep the original amount; after setup, correct balances only via a documented adjustment.',
        );
      }
      const currentBalance = priorCashbox ? priorCashbox.currentBalanceMinor : opening;
      tx.insert(cashboxes)
        .values({
          id: MAIN_CASHBOX_ID,
          code: 'MAIN',
          name: payload.finance.cashboxName,
          nameEn: payload.finance.cashboxNameEn,
          kind: 'main',
          currencyCode: payload.profile.defaultCurrencyCode,
          openingBalanceMinor: priorCashbox?.openingBalanceMinor ?? opening,
          currentBalanceMinor: currentBalance,
          isDefault: true,
          isActive: true,
          allowNegative: false,
          createdBy: ownerId,
          createdAt: nowIso,
          updatedAt: nowIso,
        })
        .onConflictDoUpdate({
          target: cashboxes.id,
          set: { name: payload.finance.cashboxName, nameEn: payload.finance.cashboxNameEn, updatedAt: nowIso },
        })
        .run();

      if (opening > 0) {
        const existingOpening = tx.select({ entryNo: cashTransactions.entryNo }).from(cashTransactions).where(eq(cashTransactions.id, MAIN_OPENING_TX_ID)).get();
        openingEntryNo = existingOpening?.entryNo ?? this.runtime.nextNumber(tx, 'cash_entry_no');
        tx.insert(cashTransactions)
          .values({
            id: MAIN_OPENING_TX_ID,
            entryNo: openingEntryNo,
            cashboxId: MAIN_CASHBOX_ID,
            direction: 'in',
            entryKind: 'opening',
            amountMinor: opening,
            signedAmountMinor: opening,
            balanceAfterMinor: opening,
            currencyCode: payload.profile.defaultCurrencyCode,
            isOperational: false, // Opening capital is excluded from operating profit.
            sourceType: 'opening',
            sourceId: MAIN_CASHBOX_ID,
            occurredAt: nowIso,
            businessDate: local.ymd,
            status: 'posted',
            description: 'رصيد افتتاحي للخزينة الرئيسية — الإعداد الأول',
            createdBy: ownerId,
            createdAt: nowIso,
          })
          .onConflictDoNothing({ target: cashTransactions.id })
          .run();
      }

      const enabledMethods = new Set(payload.finance.paymentMethodCodes);
      const allMethods = tx.select().from(paymentMethods).all();
      for (const m of allMethods) {
        const active = enabledMethods.has(m.code);
        tx.update(paymentMethods)
          .set({
            isActive: active,
            defaultCashboxId: active && m.kind === 'cash' ? MAIN_CASHBOX_ID : m.defaultCashboxId,
            updatedAt: nowIso,
          })
          .where(eq(paymentMethods.id, m.id))
          .run();
      }

      payload.finance.customIncomeCategories.forEach((c, i) => {
        tx.insert(incomeCategories)
          .values({ id: `inc-cust-${c.code}`, code: c.code, name: c.name, nameEn: c.nameEn, sourceType: c.sourceType, sortOrder: 100 + i })
          .onConflictDoNothing({ target: incomeCategories.code })
          .run();
      });
      payload.finance.customExpenseCategories.forEach((c, i) => {
        tx.insert(expenseCategories)
          .values({ id: `exp-cust-${c.code}`, code: c.code, name: c.name, nameEn: c.nameEn, kind: c.kind, sortOrder: 100 + i })
          .onConflictDoNothing({ target: expenseCategories.code })
          .run();
      });

      payload.finance.initialPlans.forEach((p, i) => {
        const preset = KIND_DEFAULT_TERM[p.kind] ?? {};
        const durationDays = p.durationDays ?? preset.durationDays ?? null;
        const durationMonths = p.durationMonths ?? preset.durationMonths ?? null;
        tx.insert(membershipPlans)
          .values({
            id: `plan-init-${p.code.toLowerCase()}`,
            code: p.code,
            name: p.name,
            nameEn: emptyToNull(p.nameEn),
            kind: p.kind,
            durationDays,
            durationMonths,
            visitCount: p.visitCount ?? null,
            priceMinor: p.priceMinor,
            currencyCode: payload.profile.defaultCurrencyCode,
            taxRateBps: p.taxRateBps ?? payload.finance.defaultTaxBps,
            gracePeriodDays: p.gracePeriodDays,
            maxFreezeDays: p.maxFreezeDays,
            allowInstallments: p.allowInstallments,
            sortOrder: i + 1,
            createdBy: ownerId,
            updatedBy: ownerId,
            createdAt: nowIso,
            updatedAt: nowIso,
          })
          .onConflictDoNothing({ target: membershipPlans.code })
          .run();
      });

      this.rules.applyValueInTx(
        tx,
        SYSTEM_ACTOR,
        'accounting.policy',
        { defaultTaxBps: payload.finance.defaultTaxBps, pricesIncludeTax: payload.finance.pricesIncludeTax },
        { reason: 'First-run wizard initial tax configuration' },
      );

      const theme = BUILT_IN_THEMES.find((t) => t.key === payload.appearance.themeKey)!;
      tx.update(themePresets).set({ isDefault: false, updatedAt: nowIso }).run();
      tx.update(themePresets).set({ isDefault: true, updatedAt: nowIso }).where(eq(themePresets.key, theme.key)).run();

      this.upsertSetting(tx, 'system.locale', payload.appearance.locale, 'string', ownerId, nowIso);
      this.upsertSetting(tx, 'system.theme_key', theme.key, 'string', ownerId, nowIso);
      this.upsertSetting(tx, 'system.density', payload.appearance.density, 'string', ownerId, nowIso);
      const backupDirectory = payload.database.backupDirectory?.trim();
      this.upsertSetting(
        tx,
        'system.backup_directory',
        backupDirectory ? path.resolve(backupDirectory) : '',
        'string',
        ownerId,
        nowIso,
      );
      this.upsertSetting(tx, 'system.setup_step', 'awaiting_first_backup', 'string', ownerId, nowIso);

      for (const [key, value] of [
        ['locale', payload.appearance.locale],
        ['themeKey', theme.key],
        ['themeMode', theme.mode],
        ['density', payload.appearance.density],
      ] as const) {
        tx.insert(userPreferences)
          .values({ userId: ownerId, key, valueJson: JSON.stringify(value), updatedAt: nowIso })
          .onConflictDoUpdate({ target: [userPreferences.userId, userPreferences.key], set: { valueJson: JSON.stringify(value), updatedAt: nowIso } })
          .run();
      }

      this.runtime.audit(tx, ownerActor, {
        action: 'setup.configured',
        entityType: 'gym_profile',
        entityId: 'main',
        summaryAr: 'حفظ إعدادات الجيم والخزينة والمظهر الأولي بانتظار النسخة الاحتياطية الأولى',
        summaryEn: 'Saved gym, cashbox and initial theme settings awaiting first verified backup',
        after: {
          gymName: payload.profile.name,
          currency: payload.profile.defaultCurrencyCode,
          timezone: payload.profile.timezone,
          cashboxId: MAIN_CASHBOX_ID,
          openingBalanceMinor: opening,
          openingEntryNo,
          paymentMethods: [...enabledMethods],
          initialPlanCodes: payload.finance.initialPlans.map((p) => p.code),
          themeKey: theme.key,
          locale: payload.appearance.locale,
        },
      });
    });

    this.runtime.invalidateTimezoneCache();

    // Step 4: first verified Online Backup. If this fails, setupCompletedAt stays NULL and retry is safe.
    const backup = await this.backups.createVerifiedBackup({
      directory: payload.database.backupDirectory ?? '',
      triggerType: 'first_run',
      actor: ownerActor,
      note: 'First-run baseline backup',
      pin: true,
      now: () => this.now(),
    });

    const completedAt = this.now().toISOString();
    const postHealth = this.db.checkIntegrity(false);
    if (!postHealth.integrityOk || !postHealth.foreignKeysOk) {
      throw new AppError('INTEGRITY_ERROR', 'Live database failed post-backup health check; setup remains pending.');
    }
    this.db.tx((tx) => {
      tx.update(gymProfile).set({ setupCompletedAt: completedAt, updatedAt: completedAt }).where(eq(gymProfile.id, 'main')).run();
      this.upsertSetting(tx, 'system.first_backup_id', backup.recordId, 'string', ownerId, completedAt);
      this.upsertSetting(tx, 'system.setup_step', 'complete', 'string', ownerId, completedAt);
      this.runtime.audit(tx, ownerActor, {
        action: 'setup.completed',
        entityType: 'gym_profile',
        entityId: 'main',
        summaryAr: 'اكتمل الإعداد الأول بنجاح مع نسخة احتياطية موثّقة',
        summaryEn: 'First-run setup completed with verified baseline backup',
        after: { setupCompletedAt: completedAt, firstBackupId: backup.recordId, backupSha256: backup.sha256 },
      });
    });

    return {
      ownerUserId: ownerId,
      ownerUsername: payload.owner.username.trim(),
      recoveryKey,
      recoveryKeyAlreadyIssued: recoveryKey === null,
      setupCompletedAt: completedAt,
      preflight,
      backup,
    };
  }

  /** Retry only the first verified backup after the initial setup transaction already committed. */
  async resumeFirstBackup(input: {
    password: string;
    backupDirectory?: string;
    confirmedLocalOnlyDatabase: true;
  }): Promise<FirstRunCompletionResult> {
    const profile = this.db.orm.select().from(gymProfile).where(eq(gymProfile.id, 'main')).get();
    const owner = this.findOwner();
    if (!profile || profile.setupCompletedAt || !owner) {
      throw new AppError('STATE_CONFLICT', 'There is no pending first backup to resume.');
    }
    if (!input.confirmedLocalOnlyDatabase) {
      throw new AppError('VALIDATION_ERROR', 'Confirm the local database notice before retrying the first backup.');
    }

    const passwordMatches = await verifyPassword(owner.passwordHash, input.password);
    if (!passwordMatches) {
      throw new AppError('INVALID_CREDENTIALS', 'Owner password does not match the pending setup account.');
    }

    const savedDirectoryRow = this.db.orm
      .select({ valueJson: appSettings.valueJson })
      .from(appSettings)
      .where(eq(appSettings.key, 'system.backup_directory'))
      .get();
    let savedDirectory = '';
    if (savedDirectoryRow) {
      try {
        const value: unknown = JSON.parse(savedDirectoryRow.valueJson);
        if (typeof value === 'string') savedDirectory = value.trim();
      } catch {
        // Invalid persisted preference falls through to the explicit path supplied by the user.
      }
    }
    const directory = input.backupDirectory?.trim() || savedDirectory;
    if (!directory) {
      throw new AppError('VALIDATION_ERROR', 'Choose a destination for the first verified backup.');
    }

    const preflight = this.preflight();
    const ownerActor: Actor = {
      userId: owner.id,
      username: owner.username,
      displayName: owner.displayName,
      roleId: 'role-owner',
      roleKey: 'owner',
      permissions: new Set(),
      sessionId: null,
      source: 'system',
    };
    const nowIso = this.now().toISOString();
    this.db.tx((tx) => {
      this.upsertSetting(tx, 'system.backup_directory', path.resolve(directory), 'string', owner.id, nowIso);
      this.upsertSetting(tx, 'system.setup_step', 'awaiting_first_backup', 'string', owner.id, nowIso);
    });

    const backup = await this.backups.createVerifiedBackup({
      directory: path.resolve(directory),
      triggerType: 'first_run',
      actor: ownerActor,
      note: 'First-run baseline backup retry',
      pin: true,
      now: () => this.now(),
    });
    const completedAt = this.now().toISOString();
    const postHealth = this.db.checkIntegrity(false);
    if (!postHealth.integrityOk || !postHealth.foreignKeysOk) {
      throw new AppError('INTEGRITY_ERROR', 'Live database failed post-backup health check; setup remains pending.');
    }
    this.db.tx((tx) => {
      tx.update(gymProfile).set({ setupCompletedAt: completedAt, updatedAt: completedAt }).where(eq(gymProfile.id, 'main')).run();
      this.upsertSetting(tx, 'system.first_backup_id', backup.recordId, 'string', owner.id, completedAt);
      this.upsertSetting(tx, 'system.setup_step', 'complete', 'string', owner.id, completedAt);
      this.runtime.audit(tx, ownerActor, {
        action: 'setup.completed',
        entityType: 'gym_profile',
        entityId: 'main',
        summaryAr: 'اكتمل الإعداد الأول بنجاح مع نسخة احتياطية موثّقة',
        summaryEn: 'First-run setup completed with verified baseline backup',
        after: { setupCompletedAt: completedAt, firstBackupId: backup.recordId, backupSha256: backup.sha256, resumed: true },
      });
    });

    return {
      ownerUserId: owner.id,
      ownerUsername: owner.username,
      recoveryKey: null,
      recoveryKeyAlreadyIssued: true,
      setupCompletedAt: completedAt,
      preflight,
      backup,
    };
  }

  private validatePayload(payload: FirstRunPayload): void {
    const nowIso = this.now().toISOString();
    zonedParts(nowIso, payload.profile.timezone);
    for (const h of payload.profile.holidays) assertYmd(h, 'profile.holidays');

    const theme = BUILT_IN_THEMES.find((t) => t.key === payload.appearance.themeKey);
    if (!theme) {
      throw new AppError('VALIDATION_ERROR', `Unknown initial theme '${payload.appearance.themeKey}'.`, {
        fields: [{ path: 'appearance.themeKey', message: 'Choose one of the built-in audited presets' }],
      });
    }

    const curr = this.db.orm.select().from(currencies).where(eq(currencies.code, payload.profile.defaultCurrencyCode)).get();
    if (!curr) {
      throw new AppError('VALIDATION_ERROR', `Unsupported currency '${payload.profile.defaultCurrencyCode}'.`, {
        fields: [{ path: 'profile.defaultCurrencyCode', message: 'Currency is not registered' }],
      });
    }
    if (curr.isBase && payload.profile.nonBaseExchangeRateMicros && payload.profile.nonBaseExchangeRateMicros !== 1_000_000) {
      throw new AppError('VALIDATION_ERROR', 'Base currency exchange rate is fixed at 1.000000.');
    }
    if (!curr.isBase && !curr.isActive && !payload.profile.nonBaseExchangeRateMicros) {
      throw new AppError('VALIDATION_ERROR', `Activating ${curr.code} requires an explicit exchange rate to base (${curr.code} is seeded inactive to avoid fake FX rates).`, {
        fields: [{ path: 'profile.nonBaseExchangeRateMicros', message: 'Explicit exchange rate in micros required' }],
      });
    }

    const methods = this.db.orm.select().from(paymentMethods).all();
    const knownMethods = new Set(methods.map((m) => m.code));
    for (const code of payload.finance.paymentMethodCodes) {
      if (!knownMethods.has(code)) {
        throw new AppError('VALIDATION_ERROR', `Unknown payment method code '${code}'.`, {
          fields: [{ path: 'finance.paymentMethodCodes', message: `Unknown method: ${code}` }],
        });
      }
    }

    const existingIncome = new Map(this.db.orm.select({ c: incomeCategories.code, id: incomeCategories.id }).from(incomeCategories).all().map((r) => [r.c, r.id]));
    for (const c of payload.finance.customIncomeCategories) {
      const existingId = existingIncome.get(c.code);
      if (existingId && existingId !== `inc-cust-${c.code}`) {
        throw new AppError('CONFLICT', `Income category code '${c.code}' already exists.`);
      }
    }
    const existingExpense = new Map(this.db.orm.select({ c: expenseCategories.code, id: expenseCategories.id }).from(expenseCategories).all().map((r) => [r.c, r.id]));
    for (const c of payload.finance.customExpenseCategories) {
      const existingId = existingExpense.get(c.code);
      if (existingId && existingId !== `exp-cust-${c.code}`) {
        throw new AppError('CONFLICT', `Expense category code '${c.code}' already exists.`);
      }
    }

    const planCodes = new Set<string>();
    for (const p of payload.finance.initialPlans) {
      if (planCodes.has(p.code)) throw new AppError('CONFLICT', `Duplicate initial plan code '${p.code}'.`);
      planCodes.add(p.code);
      const preset = KIND_DEFAULT_TERM[p.kind] ?? {};
      const term: PlanTermInput = {
        kind: p.kind,
        durationDays: p.durationDays ?? preset.durationDays ?? null,
        durationMonths: p.durationMonths ?? preset.durationMonths ?? null,
        visitCount: p.visitCount ?? null,
      };
      computeTermEnd('2026-01-01', term);
    }
  }

  private validateLogoPath(relative: string | undefined): string | null {
    if (!relative) return null;
    if (path.isAbsolute(relative) || relative.includes('..') || /^[a-zA-Z]:/.test(relative)) {
      throw new AppError('VALIDATION_ERROR', 'Logo path must be a managed relative path inside app branding storage.');
    }
    return relative;
  }

  private findOwner() {
    const rows = this.db.raw
      .prepare(
        `SELECT u.id, u.username, u.username_norm AS usernameNorm, u.display_name AS displayName,
                u.password_hash AS passwordHash, u.status, u.archived_at AS archivedAt
         FROM users u JOIN roles r ON r.id = u.role_id
         WHERE r.key = 'owner' AND u.archived_at IS NULL
         ORDER BY u.created_at ASC LIMIT 1`,
      )
      .all() as Array<{
      id: string; username: string; usernameNorm: string; displayName: string;
      passwordHash: string; status: string; archivedAt: string | null;
    }>;
    return rows[0];
  }

  private upsertSetting(
    tx: Parameters<Parameters<ServiceRuntime['db']['tx']>[0]>[0],
    key: string,
    value: string,
    type: 'string',
    actorUserId: string,
    nowIso: string,
  ): void {
    tx.insert(appSettings)
      .values({ key, valueJson: JSON.stringify(value), valueType: type, scope: 'system', updatedBy: actorUserId, updatedAt: nowIso })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: { valueJson: JSON.stringify(value), updatedBy: actorUserId, updatedAt: nowIso },
      })
      .run();
  }
}

function emptyToNull(v: string | undefined | null): string | null {
  const t = v?.trim();
  return t ? t : null;
}
