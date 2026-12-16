import { sql } from 'drizzle-orm';
import {
  type AnySQLiteColumn,
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { bool, createdAt, idColumn, isoNow, jsonText, updatedAt } from './helpers';

export const currencies = sqliteTable('currencies', {
  code: text('code').primaryKey(),
  nameAr: text('name_ar').notNull(),
  nameEn: text('name_en').notNull(),
  symbol: text('symbol').notNull(),
  symbolAr: text('symbol_ar').notNull(),
  fractionDigits: integer('fraction_digits').notNull().default(2),
  exchangeRateToBaseMicros: integer('exchange_rate_to_base_micros').notNull().default(1_000_000),
  isBase: bool('is_base', false),
  isActive: bool('is_active', true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  check('currencies_fraction_digits_ck', sql`${t.fractionDigits} between 0 and 3`),
  check('currencies_rate_ck', sql`${t.exchangeRateToBaseMicros} > 0`),
]);

export const gymProfile = sqliteTable('gym_profile', {
  id: text('id').primaryKey().default('main'),
  name: text('name').notNull(),
  nameEn: text('name_en'),
  legalName: text('legal_name'),
  logoPath: text('logo_path'),
  address: text('address').notNull().default(''),
  city: text('city'),
  country: text('country').notNull().default('EG'),
  phone: text('phone').notNull(),
  phoneAlt: text('phone_alt'),
  email: text('email'),
  website: text('website'),
  taxRegistrationNo: text('tax_registration_no'),
  commercialRegistrationNo: text('commercial_registration_no'),
  defaultCurrencyCode: text('default_currency_code').notNull().default('EGP').references(() => currencies.code),
  timezone: text('timezone').notNull().default('Africa/Cairo'),
  dateFormat: text('date_format').notNull().default('yyyy-MM-dd'),
  numberFormat: text('number_format').notNull().default('latn'),
  weekStartsOn: integer('week_starts_on').notNull().default(6),
  workingHoursJson: jsonText<Record<string, { open: string; close: string; closed: boolean }>>('working_hours_json').notNull().default({}),
  holidaysJson: jsonText<string[]>('holidays_json').notNull().default([]),
  contactLinksJson: jsonText<Record<string, string>>('contact_links_json').notNull().default({}),
  setupCompletedAt: text('setup_completed_at'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  check('gym_profile_week_start_ck', sql`${t.weekStartsOn} between 0 and 6`),
  check('gym_profile_singleton_ck', sql`${t.id} = 'main'`),
]);

export const roles = sqliteTable('roles', {
  id: idColumn(),
  key: text('key').notNull(),
  nameAr: text('name_ar').notNull(),
  nameEn: text('name_en').notNull(),
  description: text('description'),
  isSystem: bool('is_system', false),
  isActive: bool('is_active', true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex('roles_key_uq').on(sql`${t.key} collate nocase`),
]);

export const permissions = sqliteTable('permissions', {
  key: text('key').primaryKey(),
  module: text('module').notNull(),
  action: text('action').notNull(),
  labelAr: text('label_ar').notNull(),
  labelEn: text('label_en').notNull(),
  isSensitive: bool('is_sensitive', false),
}, (t) => [
  index('permissions_module_idx').on(t.module),
]);

export const rolePermissions = sqliteTable('role_permissions', {
  roleId: text('role_id').notNull().references(() => roles.id, { onDelete: 'cascade' }),
  permissionKey: text('permission_key').notNull().references(() => permissions.key, { onDelete: 'cascade' }),
}, (t) => [
  primaryKey({ columns: [t.roleId, t.permissionKey] }),
  index('role_permissions_perm_idx').on(t.permissionKey),
]);

export const users = sqliteTable('users', {
  id: idColumn(),
  username: text('username').notNull(),
  usernameNorm: text('username_norm').notNull(),
  displayName: text('display_name').notNull(),
  passwordHash: text('password_hash').notNull(),
  passwordAlgo: text('password_algo').notNull().default('argon2id'),
  passwordChangedAt: text('password_changed_at').notNull().default(isoNow),
  roleId: text('role_id').notNull().references(() => roles.id, { onDelete: 'restrict' }),
  phone: text('phone'),
  email: text('email'),
  status: text('status', { enum: ['active', 'disabled', 'locked'] }).notNull().default('active'),
  failedLoginCount: integer('failed_login_count').notNull().default(0),
  lockedUntil: text('locked_until'),
  lastLoginAt: text('last_login_at'),
  lastLogoutAt: text('last_logout_at'),
  recoveryKeyHash: text('recovery_key_hash'),
  recoveryKeyIssuedAt: text('recovery_key_issued_at'),
  recoveryUsedAt: text('recovery_used_at'),
  mustChangePassword: bool('must_change_password', false),
  tokenVersion: integer('token_version').notNull().default(1),
  archivedAt: text('archived_at'),
  archivedBy: text('archived_by').references((): AnySQLiteColumn => users.id),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex('users_username_norm_uq').on(t.usernameNorm),
  index('users_role_idx').on(t.roleId),
  index('users_status_idx').on(t.status, t.archivedAt),
  check('users_failed_count_ck', sql`${t.failedLoginCount} >= 0`),
  check('users_username_ck', sql`length(trim(${t.username})) >= 3`),
]);

export const userPermissions = sqliteTable('user_permissions', {
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  permissionKey: text('permission_key').notNull().references(() => permissions.key, { onDelete: 'cascade' }),
  effect: text('effect', { enum: ['allow', 'deny'] }).notNull(),
  reason: text('reason'),
  grantedBy: text('granted_by').references((): AnySQLiteColumn => users.id),
  createdAt: createdAt(),
}, (t) => [
  primaryKey({ columns: [t.userId, t.permissionKey] }),
]);

export const sessions = sqliteTable('sessions', {
  id: idColumn(),
  tokenHash: text('token_hash').notNull(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tokenVersion: integer('token_version').notNull().default(1),
  createdAt: createdAt(),
  lastActivityAt: text('last_activity_at').notNull().default(isoNow),
  expiresAt: text('expires_at').notNull(),
  idleExpiresAt: text('idle_expires_at').notNull(),
  persistent: bool('persistent', false),
  lockedAt: text('locked_at'),
  revokedAt: text('revoked_at'),
  revokeReason: text('revoke_reason'),
  clientInfo: text('client_info'),
}, (t) => [
  uniqueIndex('sessions_token_hash_uq').on(t.tokenHash),
  index('sessions_user_idx').on(t.userId, t.revokedAt),
  index('sessions_expiry_idx').on(t.expiresAt),
]);

export const auditLogs = sqliteTable('audit_logs', {
  seq: integer('seq').primaryKey({ autoIncrement: true }),
  id: text('id').notNull(),
  actorUserId: text('actor_user_id').references((): AnySQLiteColumn => users.id, { onDelete: 'set null' }),
  actorUsername: text('actor_username').notNull().default('system'),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id'),
  summaryAr: text('summary_ar').notNull().default(''),
  summaryEn: text('summary_en').notNull().default(''),
  beforeJson: text('before_json'),
  afterJson: text('after_json'),
  reason: text('reason'),
  source: text('source', { enum: ['ui', 'import', 'system', 'backup', 'restore', 'recovery', 'scheduler', 'test'] }).notNull().default('ui'),
  idempotencyKey: text('idempotency_key'),
  sessionId: text('session_id'),
  prevHash: text('prev_hash'),
  entryHash: text('entry_hash').notNull(),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('audit_logs_id_uq').on(t.id),
  index('audit_logs_entity_idx').on(t.entityType, t.entityId, t.seq),
  index('audit_logs_actor_idx').on(t.actorUserId, t.createdAt),
  index('audit_logs_action_time_idx').on(t.action, t.createdAt),
  index('audit_logs_created_idx').on(t.createdAt),
]);

export const idempotencyKeys = sqliteTable('idempotency_keys', {
  operation: text('operation').notNull(),
  key: text('key').notNull(),
  actorUserId: text('actor_user_id'),
  requestHash: text('request_hash').notNull(),
  status: text('status', { enum: ['completed'] }).notNull().default('completed'),
  responseJson: text('response_json').notNull(),
  entityType: text('entity_type'),
  entityId: text('entity_id'),
  createdAt: createdAt(),
}, (t) => [
  primaryKey({ columns: [t.operation, t.key] }),
  check('idempotency_key_len_ck', sql`length(${t.key}) between 8 and 128`),
]);

export const sequences = sqliteTable('sequences', {
  name: text('name').primaryKey(),
  prefix: text('prefix').notNull(),
  nextValue: integer('next_value').notNull().default(1),
  padding: integer('padding').notNull().default(6),
  updatedAt: updatedAt(),
}, (t) => [
  check('sequences_next_ck', sql`${t.nextValue} >= 1`),
  check('sequences_padding_ck', sql`${t.padding} between 3 and 12`),
]);

export const appSettings = sqliteTable('app_settings', {
  key: text('key').primaryKey(),
  valueJson: text('value_json').notNull(),
  valueType: text('value_type', { enum: ['string', 'number', 'boolean', 'object', 'array'] }).notNull(),
  scope: text('scope', { enum: ['system', 'module', 'security', 'backup', 'printing', 'integration', 'reporting'] }).notNull().default('system'),
  isSecret: bool('is_secret', false),
  version: integer('version').notNull().default(1),
  updatedBy: text('updated_by').references((): AnySQLiteColumn => users.id),
  updatedAt: updatedAt(),
});

export const settingHistory = sqliteTable('setting_history', {
  id: idColumn(),
  settingKey: text('setting_key').notNull(),
  oldValueJson: text('old_value_json'),
  newValueJson: text('new_value_json'),
  reason: text('reason'),
  changedBy: text('changed_by').references((): AnySQLiteColumn => users.id),
  createdAt: createdAt(),
}, (t) => [
  index('setting_history_key_idx').on(t.settingKey, t.createdAt),
]);

export const businessRules = sqliteTable('business_rules', {
  key: text('key').primaryKey(),
  module: text('module').notNull(),
  valueJson: text('value_json').notNull(),
  version: integer('version').notNull().default(1),
  updatedBy: text('updated_by').references((): AnySQLiteColumn => users.id),
  updatedAt: updatedAt(),
});

export const businessRuleHistory = sqliteTable('business_rule_history', {
  id: idColumn(),
  ruleKey: text('rule_key').notNull(),
  version: integer('version').notNull(),
  beforeJson: text('before_json'),
  afterJson: text('after_json').notNull(),
  reason: text('reason').notNull(),
  changedBy: text('changed_by').references((): AnySQLiteColumn => users.id),
  createdAt: createdAt(),
}, (t) => [
  index('business_rule_history_key_idx').on(t.ruleKey, t.version),
  check('business_rule_reason_ck', sql`length(trim(${t.reason})) >= 3`),
]);

export const moduleControls = sqliteTable('module_controls', {
  moduleKey: text('module_key').primaryKey(),
  enabled: bool('enabled', true),
  hiddenFromMenu: bool('hidden_from_menu', false),
  allowedRoleIdsJson: jsonText<string[]>('allowed_role_ids_json').notNull().default([]),
  settingsJson: jsonText<Record<string, unknown>>('settings_json').notNull().default({}),
  notificationPrefsJson: jsonText<Record<string, boolean>>('notification_prefs_json').notNull().default({}),
  updatedBy: text('updated_by').references((): AnySQLiteColumn => users.id),
  updatedAt: updatedAt(),
});

export const userPreferences = sqliteTable('user_preferences', {
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  key: text('key').notNull(),
  valueJson: text('value_json').notNull(),
  updatedAt: updatedAt(),
}, (t) => [
  primaryKey({ columns: [t.userId, t.key] }),
]);

export const themePresets = sqliteTable('theme_presets', {
  id: idColumn(),
  key: text('key').notNull(),
  name: text('name').notNull(),
  nameAr: text('name_ar').notNull(),
  mode: text('mode', { enum: ['light', 'dark'] }).notNull(),
  isBuiltIn: bool('is_built_in', false),
  isDefault: bool('is_default', false),
  ownerUserId: text('owner_user_id').references((): AnySQLiteColumn => users.id, { onDelete: 'cascade' }),
  definitionJson: text('definition_json').notNull(),
  createdBy: text('created_by').references((): AnySQLiteColumn => users.id),
  archivedAt: text('archived_at'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex('theme_presets_key_uq').on(t.key),
  index('theme_presets_owner_idx').on(t.ownerUserId, t.archivedAt),
]);

export const reportTemplates = sqliteTable('report_templates', {
  id: idColumn(),
  reportKey: text('report_key').notNull(),
  name: text('name').notNull(),
  ownerUserId: text('owner_user_id').references(() => users.id, { onDelete: 'cascade' }),
  isShared: bool('is_shared', false),
  isFavorite: bool('is_favorite', false),
  configJson: jsonText<Record<string, unknown>>('config_json').notNull().default({}),
  createdBy: text('created_by').references((): AnySQLiteColumn => users.id),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index('report_templates_lookup_idx').on(t.reportKey, t.ownerUserId),
]);

export const printTemplates = sqliteTable('print_templates', {
  id: idColumn(),
  documentType: text('document_type', {
    enum: ['member_card', 'payment_receipt', 'sale_invoice', 'refund_receipt', 'statement', 'attendance_report', 'financial_report', 'membership_report', 'inventory_report', 'payslip'],
  }).notNull(),
  name: text('name').notNull(),
  paperSize: text('paper_size', { enum: ['A4', 'A5', 'thermal80', 'thermal58'] }).notNull().default('A4'),
  isDefault: bool('is_default', false),
  configJson: jsonText<Record<string, unknown>>('config_json').notNull().default({}),
  updatedBy: text('updated_by').references((): AnySQLiteColumn => users.id),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index('print_templates_type_idx').on(t.documentType, t.isDefault),
]);

export const systemEvents = sqliteTable('system_events', {
  id: idColumn(),
  level: text('level', { enum: ['info', 'warning', 'error', 'critical'] }).notNull(),
  category: text('category', { enum: ['auth', 'backup', 'restore', 'migration', 'system', 'integration', 'maintenance', 'security'] }).notNull(),
  code: text('code').notNull(),
  message: text('message').notNull(),
  contextJson: jsonText<Record<string, unknown>>('context_json'),
  createdAt: createdAt(),
}, (t) => [
  index('system_events_time_idx').on(t.createdAt),
  index('system_events_level_idx').on(t.level, t.category, t.createdAt),
]);

export const attachments = sqliteTable('attachments', {
  id: idColumn(),
  ownerType: text('owner_type', { enum: ['member', 'gym', 'document', 'progress', 'asset', 'product', 'expense'] }).notNull(),
  ownerId: text('owner_id').notNull(),
  kind: text('kind', { enum: ['photo', 'document', 'logo', 'progress_photo', 'receipt'] }).notNull(),
  storagePath: text('storage_path').notNull(),
  originalName: text('original_name').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  sha256: text('sha256').notNull(),
  consentAt: text('consent_at'),
  consentBy: text('consent_by').references((): AnySQLiteColumn => users.id),
  createdBy: text('created_by').references((): AnySQLiteColumn => users.id),
  deletedAt: text('deleted_at'),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('attachments_path_uq').on(t.storagePath),
  index('attachments_owner_idx').on(t.ownerType, t.ownerId),
  check('attachments_size_ck', sql`${t.sizeBytes} > 0`),
]);
