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
import { bool, createdAt, idColumn, updatedAt } from './helpers';
import { users } from './core';
import { members } from './members';

export const notifications = sqliteTable('notifications', {
  id: idColumn(),
  dedupeKey: text('dedupe_key').notNull(),
  type: text('type', {
    enum: ['membership_expired', 'membership_expiring', 'payment_overdue', 'low_stock', 'pt_upcoming', 'class_upcoming', 'payroll_due', 'maintenance_due', 'warranty_expiring', 'backup_failed', 'backup_overdue', 'system_error', 'outbox_failed', 'security_alert', 'info'],
  }).notNull(),
  priority: text('priority', { enum: ['low', 'normal', 'high', 'urgent'] }).notNull().default('normal'),
  titleAr: text('title_ar').notNull(),
  titleEn: text('title_en').notNull(),
  bodyAr: text('body_ar').notNull(),
  bodyEn: text('body_en').notNull(),
  entityType: text('entity_type'),
  entityId: text('entity_id'),
  route: text('route'),
  requiredPermission: text('required_permission'),
  targetUserId: text('target_user_id').references(() => users.id, { onDelete: 'cascade' }),
  status: text('status', { enum: ['active', 'resolved'] }).notNull().default('active'),
  soundKey: text('sound_key'),
  generatedAt: text('generated_at').notNull(),
  expiresAt: text('expires_at'),
}, (t) => [
  uniqueIndex('notifications_dedupe_uq').on(t.dedupeKey),
  index('notifications_active_idx').on(t.status, t.priority, t.generatedAt),
  index('notifications_target_idx').on(t.targetUserId, t.status),
  index('notifications_entity_idx').on(t.entityType, t.entityId),
]);

export const notificationStates = sqliteTable('notification_states', {
  notificationId: text('notification_id').notNull().references(() => notifications.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  readAt: text('read_at'),
  snoozedUntil: text('snoozed_until'),
}, (t) => [
  primaryKey({ columns: [t.notificationId, t.userId] }),
  index('notification_states_user_idx').on(t.userId, t.readAt, t.snoozedUntil),
]);

export const messageTemplates = sqliteTable('message_templates', {
  id: idColumn(),
  key: text('key').notNull(),
  name: text('name').notNull(),
  locale: text('locale', { enum: ['ar', 'en'] }).notNull().default('ar'),
  bodyTemplate: text('body_template').notNull(),
  metaTemplateName: text('meta_template_name'),
  metaLanguageCode: text('meta_language_code').notNull().default('ar'),
  isActive: bool('is_active', true),
  updatedBy: text('updated_by').references((): AnySQLiteColumn => users.id),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex('message_templates_key_locale_uq').on(t.key, t.locale),
]);

export const messageQueue = sqliteTable('message_queue', {
  id: idColumn(),
  dedupeKey: text('dedupe_key').notNull(),
  channel: text('channel', { enum: ['whatsapp'] }).notNull().default('whatsapp'),
  memberId: text('member_id').references(() => members.id, { onDelete: 'set null' }),
  recipientPhoneE164: text('recipient_phone_e164').notNull(),
  templateKey: text('template_key').notNull(),
  locale: text('locale', { enum: ['ar', 'en'] }).notNull().default('ar'),
  renderedBody: text('rendered_body').notNull(),
  metaTemplateName: text('meta_template_name'),
  metaParamsJson: text('meta_params_json'),
  referenceType: text('reference_type'),
  referenceId: text('reference_id'),
  priority: integer('priority').notNull().default(0),
  status: text('status', { enum: ['queued', 'sending', 'sent', 'failed', 'cancelled', 'blocked_unconfigured'] }).notNull().default('queued'),
  attempts: integer('attempts').notNull().default(0),
  maxAttempts: integer('max_attempts').notNull().default(5),
  nextAttemptAt: text('next_attempt_at').notNull(),
  lastErrorCode: text('last_error_code'),
  lastErrorSafe: text('last_error_safe'),
  providerMessageId: text('provider_message_id'),
  scheduledFor: text('scheduled_for'),
  sentAt: text('sent_at'),
  createdBy: text('created_by').references((): AnySQLiteColumn => users.id),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex('message_queue_dedupe_uq').on(t.dedupeKey),
  index('message_queue_poll_idx').on(t.status, t.nextAttemptAt, t.priority),
  index('message_queue_member_idx').on(t.memberId, t.createdAt),
  check('message_queue_phone_ck', sql`length(${t.recipientPhoneE164}) between 8 and 16`),
  check('message_queue_attempts_ck', sql`${t.attempts} >= 0 and ${t.maxAttempts} between 1 and 10`),
]);

export const messageLogs = sqliteTable('message_logs', {
  id: idColumn(),
  queueId: text('queue_id').notNull().references(() => messageQueue.id, { onDelete: 'cascade' }),
  attemptNo: integer('attempt_no').notNull().default(0),
  outcome: text('outcome', { enum: ['queued', 'attempt', 'sent', 'retry_scheduled', 'failed_permanent', 'skipped_offline', 'skipped_unconfigured', 'cancelled'] }).notNull(),
  httpStatus: integer('http_status'),
  providerCode: text('provider_code'),
  providerMessageId: text('provider_message_id'),
  safeDetail: text('safe_detail'),
  durationMs: integer('duration_ms'),
  createdAt: createdAt(),
}, (t) => [
  index('message_logs_queue_idx').on(t.queueId, t.createdAt),
]);

export const backupRecords = sqliteTable('backup_records', {
  id: idColumn(),
  fileName: text('file_name').notNull(),
  filePath: text('file_path').notNull(),
  directory: text('directory').notNull(),
  triggerType: text('trigger_type', { enum: ['first_run', 'manual', 'scheduled_daily', 'app_close', 'pre_migration', 'pre_update', 'pre_restore', 'pre_destructive'] }).notNull(),
  status: text('status', { enum: ['verified', 'failed', 'missing', 'corrupted'] }).notNull(),
  sizeBytes: integer('size_bytes').notNull().default(0),
  sha256: text('sha256'),
  dbSchemaVersion: integer('db_schema_version').notNull().default(0),
  integrityOk: bool('integrity_ok', false),
  foreignKeysOk: bool('foreign_keys_ok', false),
  appVersion: text('app_version').notNull().default('1.0.0'),
  gfsBucket: text('gfs_bucket', { enum: ['daily', 'weekly', 'monthly', 'pinned'] }).notNull().default('daily'),
  isPinned: bool('is_pinned', false),
  startedAt: text('started_at').notNull(),
  completedAt: text('completed_at'),
  verifiedAt: text('verified_at'),
  errorSafe: text('error_safe'),
  createdBy: text('created_by').references((): AnySQLiteColumn => users.id),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('backup_records_file_uq').on(t.directory, t.fileName),
  index('backup_records_status_time_idx').on(t.status, t.createdAt),
  index('backup_records_bucket_idx').on(t.gfsBucket, t.isPinned, t.createdAt),
  check('backup_records_size_ck', sql`${t.sizeBytes} >= 0`),
]);

export const restoreRecords = sqliteTable('restore_records', {
  id: idColumn(),
  backupRecordId: text('backup_record_id').references((): AnySQLiteColumn => backupRecords.id),
  sourceFilePath: text('source_file_path').notNull(),
  sourceSha256: text('source_sha256'),
  preRestoreBackupId: text('pre_restore_backup_id'),
  status: text('status', { enum: ['verifying', 'completed', 'failed', 'rolled_back'] }).notNull().default('verifying'),
  postIntegrityOk: bool('post_integrity_ok', false),
  postForeignKeysOk: bool('post_foreign_keys_ok', false),
  errorSafe: text('error_safe'),
  startedBy: text('started_by').references((): AnySQLiteColumn => users.id),
  startedAt: text('started_at').notNull(),
  completedAt: text('completed_at'),
}, (t) => [
  index('restore_records_time_idx').on(t.startedAt),
]);
