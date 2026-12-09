import { sql } from 'drizzle-orm';
import { type AnySQLiteColumn, check, index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { bool, createdAt, idColumn, updatedAt } from './helpers';
import { attachments, users } from './core';
import { members } from './members';
import { trainers } from './coaching';

export const bodyMeasurements = sqliteTable('body_measurements', {
  id: idColumn(),
  memberId: text('member_id').notNull().references(() => members.id, { onDelete: 'cascade' }),
  measuredAt: text('measured_at').notNull(),
  weightGrams: integer('weight_grams'),
  heightMm: integer('height_mm'),
  bodyFatBp: integer('body_fat_bp'),
  muscleMassGrams: integer('muscle_mass_grams'),
  bmiBp: integer('bmi_bp'),
  chestMm: integer('chest_mm'),
  waistMm: integer('waist_mm'),
  hipsMm: integer('hips_mm'),
  armRightMm: integer('arm_right_mm'),
  armLeftMm: integer('arm_left_mm'),
  thighRightMm: integer('thigh_right_mm'),
  thighLeftMm: integer('thigh_left_mm'),
  calfMm: integer('calf_mm'),
  neckMm: integer('neck_mm'),
  shouldersMm: integer('shoulders_mm'),
  visceralFatTenths: integer('visceral_fat_tenths'),
  restingHeartRate: integer('resting_heart_rate'),
  trainerId: text('trainer_id').references(() => trainers.id, { onDelete: 'set null' }),
  trainerNotes: text('trainer_notes'),
  createdBy: text('created_by').references((): AnySQLiteColumn => users.id),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index('body_measurements_member_date_idx').on(t.memberId, t.measuredAt),
  check('body_measurements_weight_ck', sql`${t.weightGrams} is null or ${t.weightGrams} between 10000 and 400000`),
  check('body_measurements_height_ck', sql`${t.heightMm} is null or ${t.heightMm} between 500 and 2600`),
  check('body_measurements_fat_ck', sql`${t.bodyFatBp} is null or ${t.bodyFatBp} between 200 and 7000`),
  check('body_measurements_positive_ck', sql`
    (${t.muscleMassGrams} is null or ${t.muscleMassGrams} > 0) and
    (${t.chestMm} is null or ${t.chestMm} > 0) and (${t.waistMm} is null or ${t.waistMm} > 0) and
    (${t.hipsMm} is null or ${t.hipsMm} > 0) and (${t.armRightMm} is null or ${t.armRightMm} > 0) and
    (${t.armLeftMm} is null or ${t.armLeftMm} > 0) and (${t.thighRightMm} is null or ${t.thighRightMm} > 0) and
    (${t.thighLeftMm} is null or ${t.thighLeftMm} > 0) and (${t.calfMm} is null or ${t.calfMm} > 0) and
    (${t.neckMm} is null or ${t.neckMm} > 0) and (${t.shouldersMm} is null or ${t.shouldersMm} > 0)
  `),
]);

export const progressPhotos = sqliteTable('progress_photos', {
  id: idColumn(),
  memberId: text('member_id').notNull().references(() => members.id, { onDelete: 'cascade' }),
  measurementId: text('measurement_id').references(() => bodyMeasurements.id, { onDelete: 'set null' }),
  attachmentId: text('attachment_id').notNull().references(() => attachments.id, { onDelete: 'restrict' }),
  pose: text('pose', { enum: ['front', 'side', 'back', 'other'] }).notNull().default('front'),
  takenAt: text('taken_at').notNull(),
  consentConfirmed: bool('consent_confirmed', false),
  consentNote: text('consent_note'),
  createdBy: text('created_by').references((): AnySQLiteColumn => users.id),
  deletedAt: text('deleted_at'),
  createdAt: createdAt(),
}, (t) => [
  index('progress_photos_member_idx').on(t.memberId, t.takenAt),
  check('progress_photos_consent_ck', sql`${t.consentConfirmed} = 1`),
]);
