import { z } from 'zod';
import type { FieldIssue, Result } from '../errors';
import type { SetupStatusDto } from '../setup/wizard';
import { firstRunPayloadSchema } from '../setup/wizard';
import type { Locale } from '../i18n/messages';
import type { DensityKey, ThemeMode } from '../design-tokens/types';
import type { BackupTrigger } from './types';

export const GYM_CMD_CHANNEL = 'gym:cmd';
export const GYM_EVENT_CHANNEL = 'gym:event';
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
  'setup.preflight': emptyInput,
  'setup.complete': firstRunPayloadSchema,
  'auth.login': z.object({
    username: z.string().trim().min(1).max(80),
    password: z.string().min(1).max(256),
  }).strict(),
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

export interface IpcCommandOutputs {
  'app.getBootstrap': BootstrapInfoDto;
  'app.retryStartup': BootstrapInfoDto;
  'setup.validateStep': StepValidationResultDto;
  'setup.preflight': SetupPreflightDto;
  'setup.complete': FirstRunResultDto;
  'auth.login': AuthResultDto;
  'auth.me': AuthResultDto;
  'auth.logout': { loggedOut: true };
  'auth.lock': SessionDto;
  'auth.unlock': AuthResultDto;
  'auth.recoverOwner': OwnerRecoveryResultDto;
  'backups.list': BackupRecordDto[];
  'backups.create': VerifiedBackupDto;
  'backups.verify': BackupVerifyResultDto;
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
}

export function isAllowedCommand(command: string): command is IpcCommandKey {
  return Object.hasOwn(IPC_COMMANDS, command);
}

export function isAllowedEvent(event: string): event is GymEventName {
  return (GYM_EVENTS as readonly string[]).includes(event);
}
