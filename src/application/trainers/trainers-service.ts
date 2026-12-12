import { and, asc, desc, eq, like, or, sql } from 'drizzle-orm';
import type { ServiceRuntime } from '../context';
import type { Actor } from '../../security/rbac';
import { requirePermission } from '../../security/rbac';
import { members, trainerMembers, trainers } from '../../db/schema';
import type { TrainerDto } from '../../shared/ipc/contracts';
import { AppError } from '../../shared/errors';
import { newId } from '../../shared/ids';

export interface TrainerFields {
  fullName: string; fullNameEn: string | null; phone: string; email: string | null; hireDate: string;
  employmentType: 'full_time' | 'part_time' | 'freelance'; specialties: string[]; certifications: string | null;
  notes: string | null; status: 'active' | 'on_leave' | 'inactive';
}

function toDto(row: typeof trainers.$inferSelect, canViewSalary: boolean): TrainerDto {
  return { id: row.id, trainerNo: row.trainerNo, fullName: row.fullName, fullNameEn: row.fullNameEn,
    phone: row.phone, email: row.email, hireDate: row.hireDate, employmentType: row.employmentType,
    specialties: row.specialtiesJson, certifications: row.certifications, notes: row.notes,
    status: row.status, archivedAt: row.archivedAt, baseSalaryMinor: canViewSalary ? row.baseSalaryMinor : null,
    currencyCode: row.currencyCode, createdAt: row.createdAt };
}

export class TrainersService {
  constructor(private readonly runtime: ServiceRuntime) {}

  list(actor: Actor, options: { query?: string; status?: 'active' | 'on_leave' | 'inactive'; includeArchived?: boolean; limit?: number; offset?: number }): { rows: TrainerDto[]; total: number; limit: number; offset: number } {
    requirePermission(actor, 'trainers:view');
    this.runtime.assertModuleEnabled('trainers');
    const limit = Math.max(1, Math.min(100, options.limit ?? 50));
    const offset = Math.max(0, options.offset ?? 0);
    const filters = [];
    if (!options.includeArchived) filters.push(sql`${trainers.archivedAt} is null`);
    if (options.status) filters.push(eq(trainers.status, options.status));
    if (options.query?.trim()) {
      const pattern = `%${options.query.trim()}%`;
      filters.push(or(like(trainers.fullName, pattern), like(trainers.trainerNo, pattern), like(trainers.phone, pattern))!);
    }
    const where = filters.length ? and(...filters) : undefined;
    const orm = this.runtime.db.orm;
    const all = orm.select().from(trainers).where(where).orderBy(desc(trainers.hireDate), asc(trainers.fullName)).all();
    return { rows: all.slice(offset, offset + limit).map((row) => toDto(row, actor.permissions.has('trainers:viewSalary'))), total: all.length, limit, offset };
  }

  create(actor: Actor, fields: TrainerFields): TrainerDto {
    requirePermission(actor, 'trainers:create');
    this.runtime.assertModuleEnabled('trainers');
    const fullName = fields.fullName.trim();
    const phone = fields.phone.trim();
    if (fullName.length < 2 || fullName.length > 160 || phone.length < 5 || phone.length > 30) throw new AppError('VALIDATION_ERROR', 'Enter a valid trainer name and phone.');
    const id = newId();
    const now = this.runtime.nowIso();
    return this.runtime.db.tx((tx) => {
      const trainerNo = this.runtime.nextNumber(tx, 'trainer_no');
      tx.insert(trainers).values({
        id, trainerNo, fullName, fullNameEn: fields.fullNameEn?.trim() || null, phone,
        email: fields.email?.trim().toLowerCase() || null, hireDate: fields.hireDate, employmentType: fields.employmentType,
        specialtiesJson: fields.specialties.map((item) => item.trim()).filter(Boolean).slice(0, 30),
        certifications: fields.certifications?.trim() || null, notes: fields.notes?.trim() || null, status: fields.status,
        createdBy: actor.userId, createdAt: now, updatedAt: now,
      }).run();
      this.runtime.audit(tx, actor, { action: 'trainer.created', entityType: 'trainer', entityId: id,
        after: { trainerNo, fullName, phone, employmentType: fields.employmentType, status: fields.status } });
      const row = tx.select().from(trainers).where(eq(trainers.id, id)).get();
      if (!row) throw new AppError('INTEGRITY_ERROR', 'Trainer could not be read after saving.');
      return toDto(row, actor.permissions.has('trainers:viewSalary'));
    });
  }

  update(actor: Actor, id: string, fields: TrainerFields): TrainerDto {
    requirePermission(actor, 'trainers:update');
    this.runtime.assertModuleEnabled('trainers');
    return this.runtime.db.tx((tx) => {
      const before = tx.select().from(trainers).where(eq(trainers.id, id)).get();
      if (!before || before.archivedAt) throw new AppError('NOT_FOUND', 'Active trainer was not found.');
      const now = this.runtime.nowIso();
      tx.update(trainers).set({ fullName: fields.fullName.trim(), fullNameEn: fields.fullNameEn?.trim() || null,
        phone: fields.phone.trim(), email: fields.email?.trim().toLowerCase() || null, hireDate: fields.hireDate,
        employmentType: fields.employmentType, specialtiesJson: fields.specialties.map((item) => item.trim()).filter(Boolean).slice(0, 30),
        certifications: fields.certifications?.trim() || null, notes: fields.notes?.trim() || null, status: fields.status, updatedAt: now })
        .where(eq(trainers.id, id)).run();
      this.runtime.audit(tx, actor, { action: 'trainer.updated', entityType: 'trainer', entityId: id,
        before: { fullName: before.fullName, phone: before.phone, status: before.status },
        after: { fullName: fields.fullName.trim(), phone: fields.phone.trim(), status: fields.status } });
      const row = tx.select().from(trainers).where(eq(trainers.id, id)).get();
      if (!row) throw new AppError('INTEGRITY_ERROR', 'Trainer could not be read after updating.');
      return toDto(row, actor.permissions.has('trainers:viewSalary'));
    });
  }

  archive(actor: Actor, id: string, reason: string): TrainerDto {
    requirePermission(actor, 'trainers:archive');
    const normalizedReason = reason.trim();
    if (normalizedReason.length < 3) throw new AppError('VALIDATION_ERROR', 'Enter an archive reason.');
    return this.runtime.db.tx((tx) => {
      const before = tx.select().from(trainers).where(eq(trainers.id, id)).get();
      if (!before) throw new AppError('NOT_FOUND', 'Trainer was not found.');
      if (!before.archivedAt) {
        const now = this.runtime.nowIso();
        tx.update(trainers).set({ status: 'inactive', archivedAt: now, updatedAt: now }).where(eq(trainers.id, id)).run();
        tx.update(trainerMembers).set({ endedAt: now }).where(and(eq(trainerMembers.trainerId, id), sql`${trainerMembers.endedAt} is null`)).run();
        this.runtime.audit(tx, actor, { action: 'trainer.archived', entityType: 'trainer', entityId: id, reason: normalizedReason,
          before: { status: before.status }, after: { archivedAt: now, status: 'inactive' } });
      }
      const row = tx.select().from(trainers).where(eq(trainers.id, id)).get();
      if (!row) throw new AppError('INTEGRITY_ERROR', 'Trainer archive could not be read.');
      return toDto(row, actor.permissions.has('trainers:viewSalary'));
    });
  }

  restore(actor: Actor, id: string): TrainerDto {
    requirePermission(actor, 'trainers:archive');
    return this.runtime.db.tx((tx) => {
      const before = tx.select().from(trainers).where(eq(trainers.id, id)).get();
      if (!before) throw new AppError('NOT_FOUND', 'Trainer was not found.');
      if (before.archivedAt) {
        const now = this.runtime.nowIso();
        tx.update(trainers).set({ archivedAt: null, status: 'active', updatedAt: now }).where(eq(trainers.id, id)).run();
        this.runtime.audit(tx, actor, { action: 'trainer.restored', entityType: 'trainer', entityId: id,
          before: { archivedAt: before.archivedAt, status: before.status }, after: { archivedAt: null, status: 'active' } });
      }
      const row = tx.select().from(trainers).where(eq(trainers.id, id)).get();
      if (!row) throw new AppError('INTEGRITY_ERROR', 'Restored trainer could not be read.');
      return toDto(row, actor.permissions.has('trainers:viewSalary'));
    });
  }

  assignMember(actor: Actor, input: { trainerId: string; memberId: string; assignmentType: 'primary' | 'pt' | 'class'; notes?: string | null }): { assigned: true } {
    requirePermission(actor, 'trainers:update');
    const now = this.runtime.nowIso();
    this.runtime.db.tx((tx) => {
      const trainer = tx.select({ id: trainers.id }).from(trainers).where(and(eq(trainers.id, input.trainerId), eq(trainers.status, 'active'), sql`${trainers.archivedAt} is null`)).get();
      const member = tx.select({ id: members.id }).from(members).where(and(eq(members.id, input.memberId), sql`${members.archivedAt} is null`)).get();
      if (!trainer || !member) throw new AppError('NOT_FOUND', 'Active trainer or member was not found.');
      tx.insert(trainerMembers).values({ trainerId: input.trainerId, memberId: input.memberId, assignmentType: input.assignmentType,
        assignedAt: now, endedAt: null, notes: input.notes?.trim() || null, assignedBy: actor.userId })
        .onConflictDoUpdate({ target: [trainerMembers.trainerId, trainerMembers.memberId, trainerMembers.assignmentType], set: { endedAt: null, assignedAt: now, notes: input.notes?.trim() || null, assignedBy: actor.userId } }).run();
      this.runtime.audit(tx, actor, { action: 'trainer.member_assigned', entityType: 'trainer', entityId: input.trainerId,
        after: { memberId: input.memberId, assignmentType: input.assignmentType } });
    });
    return { assigned: true };
  }
}
