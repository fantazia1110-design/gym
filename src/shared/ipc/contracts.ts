import { z } from 'zod';
import type { FieldIssue, Result } from '../errors';
import type { SetupStatusDto } from '../setup/wizard';
import { firstRunPayloadSchema } from '../setup/wizard';
import type { Locale } from '../i18n/messages';
import type { DensityKey, ThemeMode } from '../design-tokens/types';
import type { BackupTrigger } from './types';

export const GYM_CMD_CHANNEL = 'gym:cmd';
export const GYM_EVENT_CHANNEL = 'gym:event';
export const GYM_UPDATE_CHANNEL = 'gym:update';
export const GYM_UPDATE_EVENT_CHANNEL = 'gym:update-state';
export const GYM_LICENSE_CHANNEL = 'gym:license';
export const GYM_LICENSE_EVENT_CHANNEL = 'gym:license-state';
export const GYM_EDIT_MENU_CHANNEL = 'gym:edit-menu';

export interface EditMenuBridge {
  open(): Promise<boolean>;
}

export interface LicenseStatusDto {
  enforced: boolean;
  canUse: boolean;
  status: 'unmanaged' | 'activation-required' | 'active' | 'offline' | 'offline-expired' | 'subscription-expired' | 'blocked' | 'clock-error' | 'service-error';
  licenseId: string | null;
  licenseType: 'lifetime' | 'monthly' | null;
  validUntil: string | null;
  message: string | null;
}

export type LicenseAction = 'state' | 'activate';
export interface LicenseBridge {
  getState(): Promise<LicenseStatusDto>;
  activate(activationCode: string): Promise<LicenseStatusDto>;
  onState(listener: (state: LicenseStatusDto) => void): () => void;
}

export type AppUpdateStatus = 'unsupported' | 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'installing' | 'error';
export type AppUpdateAction = 'state' | 'check' | 'download' | 'install';
export interface AppUpdateState {
  status: AppUpdateStatus;
  currentVersion: string;
  availableVersion: string | null;
  percent: number | null;
  message: string | null;
}
export interface AppUpdateBridge {
  getState(): Promise<AppUpdateState>;
  check(): Promise<AppUpdateState>;
  download(): Promise<AppUpdateState>;
  install(): Promise<AppUpdateState>;
  onState(listener: (state: AppUpdateState) => void): () => void;
}
export const IPC_PAYLOAD_MAX_CHARS = 1_000_000;

const emptyInput = z.object({}).strict();
const sessionTokenInput = z.string().min(20).max(200);
const optionalSessionTokenInput = z.string().max(200).optional();

export const IPC_COMMANDS = {
  'app.getBootstrap': emptyInput,
  'app.retryStartup': emptyInput,
  'setup.validateStep': z.object({
    step: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
    data: z.unknown(),
  }).strict(),
  'setup.chooseBackupDirectory': emptyInput,
  'setup.preflight': emptyInput,
  'setup.complete': firstRunPayloadSchema,
  'setup.resumeFirstBackup': z.object({
    password: z.string().min(1).max(256),
    backupDirectory: z.string().trim().max(500).optional(),
    confirmedLocalOnlyDatabase: z.literal(true),
  }).strict(),
  'auth.login': z.object({
    username: z.string().trim().min(1).max(80),
    password: z.string().min(1).max(256),
    remember: z.boolean().optional(),
  }).strict(),
  'auth.restoreRemembered': emptyInput,
  'auth.me': z.object({ sessionToken: sessionTokenInput }).strict(),
  'auth.logout': z.object({ sessionToken: z.string().max(200) }).strict(),
  'auth.lock': z.object({ sessionToken: sessionTokenInput }).strict(),
  'auth.unlock': z.object({
    sessionToken: sessionTokenInput,
    password: z.string().min(1).max(256),
  }).strict(),
  'auth.recoverOwner': z.object({
    username: z.string().trim().min(1).max(80),
    recoveryKey: z.string().trim().min(10).max(80),
    newPassword: z.string().min(1).max(256),
    confirmPassword: z.string().min(1).max(256),
  }).strict(),
  'auth.changePassword': z.object({ sessionToken: sessionTokenInput, currentPassword: z.string().min(1).max(128), newPassword: z.string().min(1).max(128) }).strict(),
  'users.list': z.object({ sessionToken: sessionTokenInput }).strict(),
  'users.create': z.object({
    sessionToken: sessionTokenInput, username: z.string().trim().min(3).max(80),
    displayName: z.string().trim().min(1).max(120), password: z.string().min(1).max(128),
    roleId: z.string().min(1).max(80), phone: z.string().trim().max(40).optional(), email: z.string().trim().email().max(254).optional(),
  }).strict(),
  'users.update': z.object({
    sessionToken: sessionTokenInput, userId: z.string().min(1).max(80), displayName: z.string().trim().min(1).max(120),
    roleId: z.string().min(1).max(80), status: z.enum(['active', 'disabled']), phone: z.string().trim().max(40).optional(),
    email: z.string().trim().email().max(254).optional(),
  }).strict(),
  'users.resetPassword': z.object({ sessionToken: sessionTokenInput, userId: z.string().min(1).max(80), newPassword: z.string().min(1).max(128) }).strict(),
  'backups.list': z.object({
    sessionToken: optionalSessionTokenInput,
    limit: z.number().int().min(1).max(500).optional(),
  }).strict(),
  'backups.create': z.object({
    sessionToken: optionalSessionTokenInput,
    note: z.string().trim().max(300).optional(),
    pin: z.boolean().optional(),
  }).strict(),
  'backups.verify': z.object({
    sessionToken: optionalSessionTokenInput,
    id: z.string().trim().min(1).max(80),
  }).strict(),
  'backups.restore': z.object({
    sessionToken: sessionTokenInput, id: z.string().trim().min(1).max(80),
    password: z.string().min(1).max(256), confirmation: z.string().trim().min(1).max(100),
  }).strict(),
  'backups.policy.get': z.object({ sessionToken: sessionTokenInput }).strict(),
  'backups.policy.update': z.object({
    sessionToken: sessionTokenInput,
    dailyEnabled: z.boolean(),
    dailyTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  }).strict(),
  'members.codeSettings.get': z.object({ sessionToken: sessionTokenInput }).strict(),
  'members.codeSettings.update': z.object({ sessionToken: sessionTokenInput, mode: z.enum(['barcode', 'qr']) }).strict(),
  'settings.dataManagement.execute': z.object({
    sessionToken: sessionTokenInput,
    action: z.enum(['customers', 'settings', 'factory']),
    password: z.string().min(1).max(256),
    confirmation: z.string().max(80),
  }).strict(),
  'club.profile.update': z.object({
    sessionToken: sessionTokenInput,
    name: z.string().trim().min(2).max(120),
    phone: z.string().trim().max(25),
    logoRelativePath: z.string().trim().max(260),
    logoImageDataUrl: z.string().max(1_000_000),
    defaultCurrencyCode: z.string().regex(/^[A-Z]{3}$/),
    timeFormat: z.enum(['12h', '24h']),
    dateFormat: z.enum(['yyyy-MM-dd', 'dd/MM/yyyy', 'dd-MM-yyyy', 'MM/dd/yyyy']),
    workingHours: z.record(z.enum(['0', '1', '2', '3', '4', '5', '6']), z.object({
      closed: z.boolean(),
      open: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      close: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    })).refine((value) => Object.keys(value).length === 7),
    holidays: z.array(z.iso.date()).max(120),
  }).strict(),
  'dashboard.summary': z.object({
    sessionToken: sessionTokenInput,
    fromDate: z.iso.date(),
    toDate: z.iso.date(),
  }).strict().refine((value) => value.fromDate <= value.toDate, {
    path: ['toDate'],
    message: 'End date must not precede start date.',
  }),
  'finance.overview': z.object({ sessionToken: sessionTokenInput, fromDate: z.iso.date(), toDate: z.iso.date() }).strict()
    .refine((value) => value.fromDate <= value.toDate, { path: ['toDate'], message: 'End date must not precede start date.' }),
  'finance.record': z.object({
    sessionToken: sessionTokenInput, direction: z.enum(['in', 'out']), cashboxId: z.string().min(1).max(80), categoryId: z.string().min(1).max(80),
    paymentMethodId: z.string().min(1).max(80), amountMinor: z.number().int().positive().max(100_000_000_000), description: z.string().trim().min(3).max(240),
    businessDate: z.iso.date(), reference: z.string().trim().max(120).nullable().optional(), reason: z.string().trim().max(300).nullable().optional(),
    sourceType: z.enum(['manual', 'class']).optional(),
  }).strict(),
  'finance.collectInvoice': z.object({ sessionToken: sessionTokenInput, invoiceId: z.string().min(1).max(80), cashboxId: z.string().min(1).max(80),
    paymentMethodId: z.string().min(1).max(80), amountMinor: z.number().int().positive().max(100_000_000_000), paidAtDate: z.iso.date(), reference: z.string().trim().max(120).nullable().optional() }).strict(),
  'finance.transfer': z.object({ sessionToken: sessionTokenInput, fromCashboxId: z.string().min(1).max(80), toCashboxId: z.string().min(1).max(80),
    amountMinor: z.number().int().positive().max(100_000_000_000), businessDate: z.iso.date(), reason: z.string().trim().min(3).max(240) }).strict(),
  'finance.closeDay': z.object({ sessionToken: sessionTokenInput, cashboxId: z.string().min(1).max(80), businessDate: z.iso.date(),
    countedBalanceMinor: z.number().int().nonnegative().max(100_000_000_000), reason: z.string().trim().max(300).nullable().optional() }).strict(),
  'payments.overview': z.object({ sessionToken: sessionTokenInput, query: z.string().trim().max(100).optional(), fromDate: z.iso.date(), toDate: z.iso.date() }).strict()
    .refine((value) => value.fromDate <= value.toDate, { path: ['toDate'], message: 'End date must not precede start date.' }),
  'payments.collect': z.object({ sessionToken: sessionTokenInput, invoiceId: z.string().min(1).max(80), cashboxId: z.string().min(1).max(80),
    paymentMethodId: z.string().min(1).max(80), amountMinor: z.number().int().positive().max(100_000_000_000), paidAtDate: z.iso.date(), reference: z.string().trim().max(120).nullable().optional() }).strict(),
  'reports.overview': z.object({ sessionToken: sessionTokenInput, fromDate: z.iso.date(), toDate: z.iso.date() }).strict()
    .refine((value) => value.fromDate <= value.toDate, { path: ['toDate'], message: 'End date must not precede start date.' }),
  'members.list': z.object({
    sessionToken: sessionTokenInput,
    query: z.string().trim().max(100).optional(),
    status: z.enum(['active', 'inactive', 'vip', 'blacklisted']).optional(),
    includeArchived: z.boolean().optional(),
    limit: z.number().int().min(1).max(100).optional(),
    offset: z.number().int().min(0).max(10_000_000).optional(),
  }).strict(),
  'members.get': z.object({ sessionToken: sessionTokenInput, id: z.string().uuid() }).strict(),
  'members.profile': z.object({ sessionToken: sessionTokenInput, id: z.string().uuid(), attendanceOffset: z.number().int().min(0).max(10_000_000).optional(), attendanceLimit: z.number().int().min(1).max(100).optional() }).strict(),
  'members.create': z.object({ sessionToken: sessionTokenInput, fields: z.object({
    fullName: z.string().trim().min(2).max(160),
    fullNameEn: z.string().trim().max(160).nullable(),
    phone: z.string().trim().min(5).max(30),
    barcode: z.string().trim().max(120).nullable().optional(),
    phoneAlt: z.string().trim().max(30).nullable(),
    email: z.union([z.literal(''), z.email()]).nullable(),
    birthDate: z.iso.date().nullable(),
    gender: z.enum(['male', 'female', 'other']).nullable(),
    address: z.string().trim().max(500).nullable(),
    joinDate: z.iso.date(),
    status: z.enum(['active', 'inactive', 'vip', 'blacklisted']),
    emergencyContactName: z.string().trim().max(160).nullable(),
    emergencyContactPhone: z.string().trim().max(30).nullable(),
    emergencyContactRelation: z.string().trim().max(80).nullable(),
    notes: z.string().trim().max(2000).nullable(),
  }).strict() }).strict(),
  'members.update': z.object({
    sessionToken: sessionTokenInput,
    id: z.string().uuid(),
    fields: z.object({
      fullName: z.string().trim().min(2).max(160),
      fullNameEn: z.string().trim().max(160).nullable(),
      phone: z.string().trim().min(5).max(30),
      barcode: z.string().trim().max(120).nullable().optional(),
      phoneAlt: z.string().trim().max(30).nullable(),
      email: z.union([z.literal(''), z.email()]).nullable(),
      birthDate: z.iso.date().nullable(),
      gender: z.enum(['male', 'female', 'other']).nullable(),
      address: z.string().trim().max(500).nullable(),
      joinDate: z.iso.date(),
      status: z.enum(['active', 'inactive', 'vip', 'blacklisted']),
      emergencyContactName: z.string().trim().max(160).nullable(),
      emergencyContactPhone: z.string().trim().max(30).nullable(),
      emergencyContactRelation: z.string().trim().max(80).nullable(),
      notes: z.string().trim().max(2000).nullable(),
    }).strict(),
  }).strict(),
  'members.archive': z.object({ sessionToken: sessionTokenInput, id: z.string().uuid(), reason: z.string().trim().min(3).max(300) }).strict(),
  'members.restore': z.object({ sessionToken: sessionTokenInput, id: z.string().uuid() }).strict(),
  'members.delete': z.object({ sessionToken: sessionTokenInput, id: z.string().uuid() }).strict(),
  'memberships.plans.list': z.object({ sessionToken: sessionTokenInput }).strict(),
  'memberships.plans.create': z.object({
    sessionToken: sessionTokenInput,
    fields: z.object({
      code: z.string().trim().min(2).max(24), name: z.string().trim().min(2).max(100), nameEn: z.string().trim().max(100).nullable(),
      kind: z.enum(['daily', 'weekly', 'monthly', 'quarterly', 'semiannual', 'annual', 'visits', 'custom']),
      durationDays: z.number().int().positive().nullable(), durationMonths: z.number().int().positive().nullable(), visitCount: z.number().int().positive().nullable(),
      priceMinor: z.number().int().nonnegative().max(100_000_000), taxRateBps: z.number().int().min(0).max(10_000),
      maxFreezeDays: z.number().int().min(0).max(365), maxFreezesPerTerm: z.number().int().min(0).max(100), minFreezeDays: z.number().int().min(1).max(365),
    }).strict().refine((f) => f.durationDays != null || f.durationMonths != null || f.visitCount != null, { message: 'Provide a duration or visit count.' }),
  }).strict(),
  'memberships.list': z.object({
    sessionToken: sessionTokenInput, query: z.string().trim().max(100).optional(),
    status: z.enum(['pending', 'active', 'frozen', 'expiring_soon', 'expired', 'cancelled', 'suspended', 'all']).optional(),
    limit: z.number().int().min(1).max(100).optional(), offset: z.number().int().min(0).max(10_000_000).optional(),
  }).strict(),
  'memberships.create': z.object({
    // Bootstrap-created plans use stable IDs like `plan-init-monthly`; don't require UUIDs here.
    sessionToken: sessionTokenInput, memberId: z.string().uuid(), planId: z.string().trim().min(1).max(80), startDate: z.iso.date().nullable().optional(),
    discountMinor: z.number().int().min(0).max(100_000_000).optional(), discountReason: z.string().trim().min(5).max(300).nullable().optional(),
    changeTiming: z.enum(['immediate', 'after_current']).optional(),
  }).strict(),
  'memberships.cancel': z.object({ sessionToken: sessionTokenInput, membershipId: z.string().uuid(), reason: z.string().trim().min(3).max(300) }).strict(),
  'memberships.freeze': z.object({ sessionToken: sessionTokenInput, membershipId: z.string().uuid(), requestedDays: z.number().int().min(1).max(365), reason: z.string().trim().min(3).max(300) }).strict(),
  'memberships.unfreeze': z.object({ sessionToken: sessionTokenInput, membershipId: z.string().uuid(), reason: z.string().trim().min(3).max(300) }).strict(),
  'memberships.qr.reissue': z.object({ sessionToken: sessionTokenInput, membershipId: z.string().uuid() }).strict(),
  'memberships.barcode.reissue': z.object({ sessionToken: sessionTokenInput, membershipId: z.string().uuid() }).strict(),
  'memberships.barcode.cancel': z.object({ sessionToken: sessionTokenInput, barcodeId: z.string().uuid(), reason: z.string().trim().min(3).max(300) }).strict(),
  'memberships.barcode.printed': z.object({ sessionToken: sessionTokenInput, barcodeId: z.string().uuid() }).strict(),
  'memberships.barcode.history': z.object({ sessionToken: sessionTokenInput, membershipId: z.string().uuid() }).strict(),
  'attendance.list': z.object({ sessionToken: sessionTokenInput, businessDate: z.iso.date().optional(), query: z.string().trim().max(100).optional(), openOnly: z.boolean().optional(), limit: z.number().int().min(1).max(200).optional() }).strict(),
  'attendance.checkIn': z.object({
    sessionToken: sessionTokenInput, lookup: z.string().trim().min(2).max(120), method: z.enum(['search', 'member_no', 'barcode', 'qr', 'manual']),
    overrideReason: z.string().trim().min(3).max(300).nullable().optional(),
  }).strict(),
  'attendance.checkOut': z.object({ sessionToken: sessionTokenInput, attendanceId: z.string().uuid() }).strict(),
  'trainers.list': z.object({ sessionToken: sessionTokenInput, query: z.string().trim().max(100).optional(), status: z.enum(['active', 'on_leave', 'inactive']).optional(), includeArchived: z.boolean().optional(), limit: z.number().int().min(1).max(100).optional(), offset: z.number().int().min(0).max(10_000_000).optional() }).strict(),
  'trainers.create': z.object({ sessionToken: sessionTokenInput, fields: z.object({
    fullName: z.string().trim().min(2).max(160), fullNameEn: z.string().trim().max(160).nullable(), phone: z.string().trim().min(5).max(30),
    email: z.union([z.literal(''), z.email()]).nullable(), hireDate: z.iso.date(), employmentType: z.enum(['full_time', 'part_time', 'freelance']),
    specialties: z.array(z.string().trim().min(1).max(80)).max(30), certifications: z.string().trim().max(2000).nullable(),
    notes: z.string().trim().max(2000).nullable(), status: z.enum(['active', 'on_leave', 'inactive']),
  }).strict() }).strict(),
  'trainers.update': z.object({ sessionToken: sessionTokenInput, id: z.string().uuid(), fields: z.object({
    fullName: z.string().trim().min(2).max(160), fullNameEn: z.string().trim().max(160).nullable(), phone: z.string().trim().min(5).max(30),
    email: z.union([z.literal(''), z.email()]).nullable(), hireDate: z.iso.date(), employmentType: z.enum(['full_time', 'part_time', 'freelance']),
    specialties: z.array(z.string().trim().min(1).max(80)).max(30), certifications: z.string().trim().max(2000).nullable(),
    notes: z.string().trim().max(2000).nullable(), status: z.enum(['active', 'on_leave', 'inactive']),
  }).strict() }).strict(),
  'trainers.archive': z.object({ sessionToken: sessionTokenInput, id: z.string().uuid(), reason: z.string().trim().min(3).max(300) }).strict(),
  'trainers.restore': z.object({ sessionToken: sessionTokenInput, id: z.string().uuid() }).strict(),
  'trainers.assignMember': z.object({ sessionToken: sessionTokenInput, trainerId: z.string().uuid(), memberId: z.string().uuid(), assignmentType: z.enum(['primary', 'pt', 'class']), notes: z.string().trim().max(500).nullable().optional() }).strict(),
  'pt.packages.list': z.object({ sessionToken: sessionTokenInput }).strict(),
  'pt.sessions.list': z.object({ sessionToken: sessionTokenInput, from: z.iso.datetime().optional(), to: z.iso.datetime().optional(), trainerId: z.string().uuid().optional() }).strict(),
  'pt.packages.create': z.object({ sessionToken: sessionTokenInput, memberId: z.string().uuid(), trainerId: z.string().uuid(), name: z.string().trim().min(2).max(120), totalSessions: z.number().int().min(1).max(500), priceMinor: z.number().int().min(0).max(100_000_000), startDate: z.iso.date() }).strict(),
  'pt.sessions.schedule': z.object({ sessionToken: sessionTokenInput, packageId: z.string().uuid(), scheduledStart: z.iso.datetime(), durationMinutes: z.number().int().min(15).max(240) }).strict(),
  'pt.sessions.complete': z.object({ sessionToken: sessionTokenInput, id: z.string().uuid(), trainerNotes: z.string().trim().max(2000).nullable().optional() }).strict(),
  'pt.sessions.cancel': z.object({ sessionToken: sessionTokenInput, id: z.string().uuid(), reason: z.string().trim().min(3).max(300) }).strict(),
  'classes.list': z.object({ sessionToken: sessionTokenInput }).strict(),
  'classes.schedules.list': z.object({ sessionToken: sessionTokenInput, from: z.iso.datetime().optional(), to: z.iso.datetime().optional() }).strict(),
  'classes.create': z.object({ sessionToken: sessionTokenInput, code: z.string().trim().min(2).max(24), name: z.string().trim().min(2).max(120), nameEn: z.string().trim().max(120).nullable().optional(), durationMinutes: z.number().int().min(15).max(240), capacity: z.number().int().min(1).max(500), dropInPriceMinor: z.number().int().min(0).max(100_000_000), trainerId: z.string().uuid().nullable().optional() }).strict(),
  'classes.schedule': z.object({ sessionToken: sessionTokenInput, classId: z.string().uuid(), trainerId: z.string().uuid(), startAt: z.iso.datetime(), room: z.string().trim().max(100).nullable().optional(), capacity: z.number().int().min(1).max(500).optional() }).strict(),
  'classes.bookings.list': z.object({ sessionToken: sessionTokenInput, scheduleId: z.string().uuid() }).strict(),
  'classes.book': z.object({ sessionToken: sessionTokenInput, scheduleId: z.string().uuid(), memberId: z.string().uuid() }).strict(),
  'classes.attendance.mark': z.object({ sessionToken: sessionTokenInput, bookingId: z.string().uuid() }).strict(),
} as const;

export type IpcCommandKey = keyof typeof IPC_COMMANDS;
export type IpcCommandInput<K extends IpcCommandKey> = z.input<(typeof IPC_COMMANDS)[K]>;

export interface CurrencyOptionDto {
  code: string;
  nameAr: string;
  nameEn: string;
  symbolAr: string;
  symbol: string;
  fractionDigits: number;
  isBase: boolean;
  isActive: boolean;
}

export interface PaymentMethodOptionDto {
  code: string;
  name: string;
  nameEn: string;
  kind: string;
  requiresReference: boolean;
  isActive: boolean;
}

export interface CategoryOptionDto {
  code: string;
  name: string;
  nameEn: string;
  group: string;
  isActive: boolean;
}

export interface ThemeOptionDto {
  key: string;
  name: string;
  nameAr: string;
  mode: ThemeMode;
  isDefault: boolean;
}

export interface BootstrapInfoDto {
  appVersion: string;
  platform: string;
  gymName: string | null;
  gymNameEn: string | null;
  clubProfile?: ClubProfileSettingsDto;
  clubLogoDataUrl?: string | null;
  setup: SetupStatusDto;
  defaultBackupDir: string;
  defaults: {
    currencyCode: string;
    timezone: string;
    dateFormat: string;
    locale: Locale;
    themeKey: string;
    density: DensityKey;
  };
  catalogs: {
    currencies: CurrencyOptionDto[];
    paymentMethods: PaymentMethodOptionDto[];
    incomeCategories: CategoryOptionDto[];
    expenseCategories: CategoryOptionDto[];
    themes: ThemeOptionDto[];
  };
}

export interface SetupPreflightDto {
  currentVersion: number;
  latestVersion: number;
  appliedCount: number;
  upToDate: boolean;
  seed: { roles: number; permissions: number; businessRules: number; themes: number; modules: number };
  integrity: {
    integrityOk: boolean;
    foreignKeysOk: boolean;
    quickCheckMs: number;
    fullCheckMs?: number;
  };
}

export interface VerifiedBackupDto {
  recordId: string;
  fileName: string;
  filePath: string;
  manifestPath: string;
  sizeBytes: number;
  sha256: string;
  dbSchemaVersion: number;
  integrityOk: boolean;
  foreignKeysOk: boolean;
  durationMs: number;
}

export interface FirstRunResultDto {
  ownerUserId: string;
  ownerUsername: string;
  recoveryKey: string | null;
  recoveryKeyAlreadyIssued: boolean;
  setupCompletedAt: string;
  preflight: SetupPreflightDto;
  backup: VerifiedBackupDto;
}

export interface StepValidationResultDto {
  valid: boolean;
  fields: FieldIssue[];
  normalized?: unknown;
}

export interface BackupRecordDto {
  id: string;
  fileName: string;
  filePath: string;
  directory: string;
  triggerType: BackupTrigger;
  status: 'verified' | 'failed' | 'missing' | 'corrupted';
  sizeBytes: number;
  sha256: string | null;
  dbSchemaVersion: number;
  integrityOk: boolean;
  foreignKeysOk: boolean;
  isPinned: boolean;
  verifiedAt: string | null;
  completedAt: string | null;
  errorSafe: string | null;
  existsOnDisk: boolean;
}

export type MemberCodeMode = 'barcode' | 'qr';

export interface BackupPolicySettingsDto {
  dailyEnabled: boolean;
  dailyTime: string;
  lastScheduledBackup: BackupRecordDto | null;
}

export interface ClubProfileSettingsDto {
  name: string;
  nameEn: string | null;
  legalName: string | null;
  logoRelativePath: string | null;
  address: string;
  city: string | null;
  country: string;
  phone: string;
  phoneAlt: string | null;
  email: string | null;
  website: string | null;
  taxRegistrationNo: string | null;
  commercialRegistrationNo: string | null;
  defaultCurrencyCode: string;
  timezone: string;
  timeFormat: '12h' | '24h';
  dateFormat: 'yyyy-MM-dd' | 'dd/MM/yyyy' | 'dd-MM-yyyy' | 'MM/dd/yyyy';
  numberFormat: 'latn' | 'arab';
  weekStartsOn: number;
  workingHours: Record<'0' | '1' | '2' | '3' | '4' | '5' | '6', { open: string; close: string; closed: boolean }>;
  holidays: string[];
  contactLinks: Record<string, string>;
}

export interface SessionUserDto {
  id: string;
  username: string;
  displayName: string;
  roleKey: string;
  roleNameAr: string;
  roleNameEn: string;
  permissions: string[];
  mustChangePassword: boolean;
}

export interface SessionDto {
  id: string;
  createdAt: string;
  lastActivityAt: string;
  expiresAt: string;
  idleExpiresAt: string;
  persistent: boolean;
  locked: boolean;
}

export interface AuthResultDto {
  token: string;
  session: SessionDto;
  user: SessionUserDto;
}

export interface OwnerRecoveryResultDto {
  ownerUserId: string;
  ownerUsername: string;
  /** Newly rotated one-time key; the submitted key is consumed immediately and never valid again. */
  recoveryKey: string;
  revokedSessions: number;
}

export interface BackupVerifyResultDto {
  record: BackupRecordDto;
  verified: boolean;
  errors: string[];
}

export interface DashboardMemberRowDto {
  memberId: string;
  memberNo: string;
  fullName: string;
  planName: string | null;
  planNameEn: string | null;
  membershipNo: string | null;
  startDate: string | null;
  endDate: string | null;
  daysRemaining: number | null;
  membershipStatus: 'active' | 'expired' | 'upcoming' | 'cancelled' | 'suspended' | 'completed' | 'none';
}

export interface DashboardSummaryDto {
  range: { fromDate: string; toDate: string; today: string };
  trends: Array<{ date: string; newMembers: number; attendance: number; cashInMinor: number; cashOutMinor: number }>;
  members: { total: number; active: number; inactive: number; newInRange: number };
  memberRoster: DashboardMemberRowDto[];
  attendance: { today: number; insideNow: number };
  memberships: { active: number; expiringIn7Days: number; expired: number };
  finance: {
    cashInMinor: number;
    cashOutMinor: number;
    netCashMovementMinor: number;
    outstandingReceivablesMinor: number;
  };
}

export interface MemberDto {
  id: string;
  memberNo: string;
  fullName: string;
  fullNameEn: string | null;
  phone: string;
  barcode: string | null;
  phoneAlt: string | null;
  email: string | null;
  birthDate: string | null;
  gender: 'male' | 'female' | 'other' | null;
  address: string | null;
  joinDate: string;
  status: 'active' | 'inactive' | 'vip' | 'blacklisted';
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  emergencyContactRelation: string | null;
  notes: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MemberListDto {
  rows: MemberDto[];
  total: number;
  limit: number;
  offset: number;
}

export interface MemberProfileDto {
  member: MemberDto;
  today: string;
  memberships: MembershipDto[];
  membershipEvents: Array<{ id: string; membershipNo: string; eventType: string; createdAt: string; amountMinor: number | null; reason: string | null }>;
  freezes: Array<{ id: string; startDate: string; endDate: string | null; requestedDays: number; appliedDays: number; status: string; reason: string }>;
  attendance: { rows: AttendanceEntryDto[]; total: number; offset: number; limit: number };
  attendanceSummary: { checkIns: number; attendedDays: number; totalMinutes: number; firstCheckInAt: string | null; lastCheckInAt: string | null; classNoShows: number; ptNoShows: number; classAttendance: number; recordedNoShowDays: number };
  currentMembershipAttendance: { membershipId: string; startDate: string; endDate: string; attendedDays: number; recordedNoShowDays: number } | null;
  financeTotals: Array<{ currencyCode: string; invoicedMinor: number; paidMinor: number; outstandingMinor: number }>;
  invoices: Array<{ id: string; invoiceNo: string; kind: string; issueDate: string; currencyCode: string; totalMinor: number; paidMinor: number; status: string }>;
  payments: Array<{ id: string; receiptNo: string; purpose: string; direction: string; paidAt: string; currencyCode: string; amountMinor: number }>;
  ptPackages: Array<{ id: string; name: string; trainerName: string; totalSessions: number; usedSessions: number; status: string; startDate: string; expiryDate: string | null }>;
  ptSessions: Array<{ id: string; trainerName: string; scheduledStart: string; durationMinutes: number; status: string; trainerNotes: string | null }>;
  permissions: { memberships: boolean; attendance: boolean; finance: boolean; coaching: boolean; classes: boolean; pt: boolean };
}

export interface MembershipPlanDto {
  id: string; code: string; name: string; nameEn: string | null;
  kind: 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'semiannual' | 'annual' | 'visits' | 'custom';
  durationDays: number | null; durationMonths: number | null; visitCount: number | null;
  priceMinor: number; currencyCode: string; taxRateBps: number;
  maxFreezeDays: number; maxFreezesPerTerm: number; minFreezeDays: number; isActive: boolean;
}

export interface MembershipDto {
  id: string; membershipNo: string; memberId: string; memberName: string;
  planId: string; planName: string; startDate: string; endDate: string;
  totalVisits: number | null; usedVisits: number; lifecycle: 'active' | 'cancelled' | 'suspended' | 'completed';
  status: 'pending' | 'active' | 'frozen' | 'expiring_soon' | 'expired' | 'cancelled' | 'suspended';
  totalAmountMinor: number; paidAmountMinor: number; invoiceId: string | null; createdAt: string;
  qrPayload?: string | null;
  barcodeValue?: string | null;
  activeBarcodeId?: string | null;
}

export interface AttendanceEntryDto {
  id: string; memberId: string; memberName: string; memberNo: string; membershipId: string | null;
  checkInAt: string; checkOutAt: string | null; businessDate: string; method: string;
  durationMinutes: number | null; isManualOverride: boolean;
}

export interface TrainerDto {
  id: string; trainerNo: string; fullName: string; fullNameEn: string | null; phone: string; email: string | null;
  hireDate: string; employmentType: 'full_time' | 'part_time' | 'freelance'; specialties: string[];
  certifications: string | null; notes: string | null; status: 'active' | 'on_leave' | 'inactive'; archivedAt: string | null;
  baseSalaryMinor: number | null; currencyCode: string; createdAt: string;
}

export interface PTPackageDto {
  id: string; memberId: string; memberName: string; trainerId: string; trainerName: string; name: string;
  totalSessions: number; usedSessions: number; priceMinor: number; paidMinor: number; startDate: string;
  expiryDate: string | null; status: 'active' | 'completed' | 'expired' | 'cancelled'; invoiceId: string | null;
}

export interface PTSessionDto {
  id: string; packageId: string | null; memberId: string; memberName: string; trainerId: string; trainerName: string;
  scheduledStart: string; scheduledEnd: string; durationMinutes: number; status: 'scheduled' | 'checked_in' | 'completed' | 'no_show' | 'cancelled' | 'rescheduled';
  priceMinor: number; trainerNotes: string | null;
}

export interface GroupClassDto { id: string; code: string; name: string; nameEn: string | null; durationMinutes: number; capacity: number; dropInPriceMinor: number; isActive: boolean; }
export interface ClassScheduleDto { id: string; classId: string; className: string; trainerId: string; trainerName: string; startAt: string; endAt: string; capacity: number; bookedCount: number; attendedCount: number; status: 'scheduled' | 'in_progress' | 'completed' | 'cancelled'; room: string | null; }
export interface ClassBookingDto { id: string; scheduleId: string; classId: string; memberId: string; memberName: string; status: 'booked' | 'waitlist' | 'attended' | 'no_show' | 'cancelled'; waitlistPosition: number | null; priceMinor: number; paidMinor: number; }

export interface ReportsOverviewDto {
  range: { fromDate: string; toDate: string; today: string };
  summary: { totalMembers: number; activeMembers: number; activeMemberships: number; expiredMemberships: number; expiringIn7Days: number; expiringIn30Days: number; attendanceCount: number; collectedMinor: number; outstandingMinor: number };
  recentMembers: Array<{ id: string; memberNo: string; fullName: string; joinDate: string }>;
  recentRenewals: Array<{ membershipNo: string; memberName: string; planName: string; startDate: string; endDate: string }>;
  expiryAlerts: Array<{ membershipNo: string; memberName: string; memberNo: string; planName: string; endDate: string; paidMinor: number; totalMinor: number }>;
}

export interface PaymentsOverviewDto {
  range: { fromDate: string; toDate: string };
  summary: { receivedMinor: number; paymentCount: number; outstandingMinor: number; openInvoiceCount: number };
  outstandingInvoices: Array<{ id: string; invoiceNo: string; kind: string; memberId: string | null; memberName: string; memberNo: string; issueDate: string; currencyCode: string; totalMinor: number; paidMinor: number; outstandingMinor: number; status: 'posted' | 'partially_paid' }>;
  recentPayments: Array<{ id: string; receiptNo: string; memberName: string; invoiceNo: string; amountMinor: number; currencyCode: string; paidAt: string; businessDate: string; methodName: string; cashboxName: string; reference: string | null }>;
  cashboxes: Array<{ id: string; name: string; nameEn: string | null; currencyCode: string; isDefault: boolean }>;
  paymentMethods: Array<{ id: string; code: string; name: string; nameEn: string; requiresReference: boolean }>;
}

export interface FinanceTransactionDto {
  id: string; entryNo: string; cashboxId: string; cashboxName: string; direction: 'in' | 'out';
  entryKind: string; amountMinor: number; signedAmountMinor: number; balanceAfterMinor: number; currencyCode: string;
  businessDate: string; occurredAt: string; description: string; reason: string | null; sourceType: string; sourceId: string | null;
}
export interface FinanceOverviewDto {
  range: { fromDate: string; toDate: string };
  summary: { cashInMinor: number; cashOutMinor: number; netCashMovementMinor: number; transactionCount: number; walkInIncomeByCurrency: Array<{ currencyCode: string; amountMinor: number }> };
  cashboxes: Array<{ id: string; code: string; name: string; nameEn: string | null; currencyCode: string; balanceMinor: number; isDefault: boolean; allowNegative: boolean }>;
  incomeCategories: Array<{ id: string; code: string; name: string; nameEn: string; sourceType: string }>;
  expenseCategories: Array<{ id: string; code: string; name: string; nameEn: string; kind: string }>;
  paymentMethods: Array<{ id: string; code: string; name: string; nameEn: string; requiresReference: boolean }>;
  transactions: FinanceTransactionDto[];
}

export interface AttendanceScanDetailsDto {
  memberName: string; memberNo: string; planName: string | null; startDate: string | null; endDate: string | null;
  daysRemaining: number | null; visitsRemaining: number | null; status: 'active' | 'expiring_soon' | 'expired' | 'frozen' | 'none'; lastAttendanceAt: string | null;
  paymentStatus: 'paid' | 'partial' | 'unpaid' | 'unknown'; totalAmountMinor: number | null; paidAmountMinor: number | null; outstandingAmountMinor: number | null;
  paymentMethods: Array<{ name: string; nameEn: string; amountMinor: number }>;
}
export type AttendanceCheckInDto =
  | { allowed: true; entry: AttendanceEntryDto; warnings: string[]; scanDetails?: AttendanceScanDetailsDto }
  | { allowed: false; reasonCode: string; messageAr: string; messageEn: string; scanDetails?: AttendanceScanDetailsDto };

export interface IpcCommandOutputs {
  'app.getBootstrap': BootstrapInfoDto;
  'app.retryStartup': BootstrapInfoDto;
  'setup.validateStep': StepValidationResultDto;
  'setup.chooseBackupDirectory': string | null;
  'setup.preflight': SetupPreflightDto;
  'setup.complete': FirstRunResultDto;
  'setup.resumeFirstBackup': FirstRunResultDto;
  'auth.login': AuthResultDto;
  'auth.restoreRemembered': AuthResultDto | null;
  'auth.me': AuthResultDto;
  'auth.logout': { loggedOut: true };
  'auth.lock': SessionDto;
  'auth.unlock': AuthResultDto;
  'auth.recoverOwner': OwnerRecoveryResultDto;
  'auth.changePassword': { passwordChanged: true };
  'users.list': { users: Array<{ id: string; username: string; displayName: string; roleId: string; roleNameAr: string; roleNameEn: string; status: 'active' | 'disabled' | 'locked'; phone: string | null; email: string | null; lastLoginAt: string | null }>; roles: Array<{ id: string; key: string; nameAr: string; nameEn: string }> };
  'users.create': { userId: string; username: string };
  'users.update': { userId: string; status: 'active' | 'disabled' };
  'users.resetPassword': { userId: string; passwordChanged: true };
  'backups.list': BackupRecordDto[];
  'backups.create': VerifiedBackupDto;
  'backups.verify': BackupVerifyResultDto;
  'backups.restore': { restored: true; restartRequired: true; backupFileName: string; preRestoreBackupFileName: string };
  'backups.policy.get': BackupPolicySettingsDto;
  'backups.policy.update': BackupPolicySettingsDto;
  'members.codeSettings.get': { mode: MemberCodeMode };
  'members.codeSettings.update': { mode: MemberCodeMode };
  'settings.dataManagement.execute': { action: 'customers' | 'settings' | 'factory'; affectedMembers: number; attachmentFilesRemoved: number; attachmentFileCleanupFailures: number; attachmentArchiveName: string | null; backupFileName: string; restartRequired: boolean };
  'club.profile.update': ClubProfileSettingsDto;
  'dashboard.summary': DashboardSummaryDto;
  'finance.overview': FinanceOverviewDto;
  'finance.record': FinanceTransactionDto;
  'finance.collectInvoice': { paymentId: string; receiptNo: string; invoiceId: string; paidMinor: number; status: string };
  'finance.transfer': { transferGroupId: string; fromBalanceMinor: number; toBalanceMinor: number };
  'finance.closeDay': { cashboxId: string; businessDate: string; expectedBalanceMinor: number; countedBalanceMinor: number; varianceMinor: number; transactionCount: number };
  'payments.overview': PaymentsOverviewDto;
  'payments.collect': { paymentId: string; receiptNo: string; invoiceId: string; paidMinor: number; status: string };
  'reports.overview': ReportsOverviewDto;
  'members.list': MemberListDto;
  'members.get': MemberDto;
  'members.profile': MemberProfileDto;
  'members.create': MemberDto;
  'members.update': MemberDto;
  'members.archive': MemberDto;
  'members.restore': MemberDto;
  'members.delete': { deleted: true };
  'memberships.plans.list': MembershipPlanDto[];
  'memberships.plans.create': MembershipPlanDto;
  'memberships.list': { rows: MembershipDto[]; total: number; limit: number; offset: number };
  'memberships.create': MembershipDto;
  'memberships.cancel': { membershipId: string; membershipNo: string; status: 'cancelled' };
  'memberships.freeze': { membershipId: string; membershipNo: string; status: 'frozen'; endDate: string };
  'memberships.unfreeze': { membershipId: string; membershipNo: string; status: 'active'; appliedDays: number; endDate: string };
  'memberships.qr.reissue': { membershipId: string; membershipNo: string; qrPayload: string };
  'memberships.barcode.reissue': { membershipId: string; membershipNo: string; barcodeId: string; barcodeValue: string };
  'memberships.barcode.cancel': { barcodeId: string; status: 'cancelled' };
  'memberships.barcode.printed': { barcodeId: string; printedAt: string };
  'memberships.barcode.history': Array<{ id: string; barcodeValue: string; status: 'active' | 'cancelled' | 'replaced'; issuedAt: string; cancelledAt: string | null; cancellationReason: string | null; events: Array<{ eventType: string; detail: string | null; createdAt: string }> }>;
  'attendance.list': AttendanceEntryDto[];
  'attendance.checkIn': AttendanceCheckInDto;
  'attendance.checkOut': AttendanceEntryDto;
  'trainers.list': { rows: TrainerDto[]; total: number; limit: number; offset: number };
  'trainers.create': TrainerDto;
  'trainers.update': TrainerDto;
  'trainers.archive': TrainerDto;
  'trainers.restore': TrainerDto;
  'trainers.assignMember': { assigned: true };
  'pt.packages.list': PTPackageDto[];
  'pt.sessions.list': PTSessionDto[];
  'pt.packages.create': PTPackageDto;
  'pt.sessions.schedule': PTSessionDto;
  'pt.sessions.complete': PTSessionDto;
  'pt.sessions.cancel': PTSessionDto;
  'classes.list': GroupClassDto[];
  'classes.schedules.list': ClassScheduleDto[];
  'classes.create': GroupClassDto;
  'classes.schedule': ClassScheduleDto;
  'classes.bookings.list': ClassBookingDto[];
  'classes.book': ClassBookingDto;
  'classes.attendance.mark': ClassBookingDto;
}

export interface IpcRequestEnvelope {
  command: string;
  payload: unknown;
}

export const GYM_EVENTS = ['setup:changed', 'backup:progress', 'session:locked', 'notifications:new'] as const;
export type GymEventName = (typeof GYM_EVENTS)[number];

export interface GymBridge {
  readonly platform: string;
  invoke<K extends IpcCommandKey>(command: K, payload: IpcCommandInput<K>): Promise<Result<IpcCommandOutputs[K]>>;
  onEvent(event: GymEventName, listener: (data: unknown) => void): () => void;
  readonly updates?: AppUpdateBridge;
  readonly license?: LicenseBridge;
  readonly edit?: EditMenuBridge;
}

export function isAllowedCommand(command: string): command is IpcCommandKey {
  return Object.hasOwn(IPC_COMMANDS, command);
}

export function isAllowedEvent(event: string): event is GymEventName {
  return (GYM_EVENTS as readonly string[]).includes(event);
}
