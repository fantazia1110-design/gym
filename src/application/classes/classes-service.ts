import { and, asc, eq, gt, inArray, lt, sql } from 'drizzle-orm';
import type { ServiceRuntime } from '../context';
import type { Actor } from '../../security/rbac';
import { requirePermission } from '../../security/rbac';
import { classBookings, classSchedules, groupClasses, members, trainers } from '../../db/schema';
import type { ClassBookingDto, ClassScheduleDto, GroupClassDto } from '../../shared/ipc/contracts';
import { AppError } from '../../shared/errors';
import { newId } from '../../shared/ids';
import { zonedParts } from '../../domain/dates/gym-date';

function classDto(row: typeof groupClasses.$inferSelect): GroupClassDto {
  return { id: row.id, code: row.code, name: row.name, nameEn: row.nameEn, durationMinutes: row.defaultDurationMinutes,
    capacity: row.defaultCapacity, dropInPriceMinor: row.dropInPriceMinor, isActive: row.isActive };
}
function scheduleDto(row: typeof classSchedules.$inferSelect, className: string, trainerName: string): ClassScheduleDto {
  return { id: row.id, classId: row.classId, className, trainerId: row.trainerId, trainerName, startAt: row.startAt,
    endAt: row.endAt, capacity: row.capacity, bookedCount: row.bookedCount, attendedCount: row.attendedCount, status: row.status, room: row.room };
}
function bookingDto(row: typeof classBookings.$inferSelect, memberName: string): ClassBookingDto {
  return { id: row.id, scheduleId: row.scheduleId, classId: row.classId, memberId: row.memberId, memberName,
    status: row.status, waitlistPosition: row.waitlistPosition, priceMinor: row.priceMinor, paidMinor: row.paidMinor };
}

export class ClassesService {
  constructor(private readonly runtime: ServiceRuntime) {}

  list(actor: Actor): GroupClassDto[] {
    requirePermission(actor, 'classes:view'); this.runtime.assertModuleEnabled('classes');
    return this.runtime.db.orm.select().from(groupClasses).where(eq(groupClasses.isActive, true)).orderBy(asc(groupClasses.name)).all().map(classDto);
  }

  schedules(actor: Actor, options: { from?: string; to?: string }): ClassScheduleDto[] {
    requirePermission(actor, 'classes:view'); this.runtime.assertModuleEnabled('classes');
    const filters = [];
    if (options.from) filters.push(gt(classSchedules.startAt, options.from));
    if (options.to) filters.push(lt(classSchedules.startAt, options.to));
    return this.runtime.db.orm.select({ row: classSchedules, className: groupClasses.name, trainerName: trainers.fullName })
      .from(classSchedules).innerJoin(groupClasses, eq(classSchedules.classId, groupClasses.id)).innerJoin(trainers, eq(classSchedules.trainerId, trainers.id))
      .where(filters.length ? and(...filters) : undefined).orderBy(asc(classSchedules.startAt)).limit(300).all()
      .map((r) => scheduleDto(r.row, r.className, r.trainerName));
  }

  createClass(actor: Actor, input: { code: string; name: string; nameEn?: string | null; durationMinutes: number; capacity: number; dropInPriceMinor: number; trainerId?: string | null }): GroupClassDto {
    requirePermission(actor, 'classes:create'); this.runtime.assertModuleEnabled('classes');
    const code = input.code.trim().toUpperCase(); const name = input.name.trim();
    if (!/^[A-Z0-9_-]{2,24}$/.test(code) || name.length < 2 || !Number.isInteger(input.durationMinutes) || input.durationMinutes < 15 || input.durationMinutes > 240 || !Number.isInteger(input.capacity) || input.capacity < 1 || input.capacity > 500 || !Number.isSafeInteger(input.dropInPriceMinor) || input.dropInPriceMinor < 0) throw new AppError('VALIDATION_ERROR', 'Class details are outside supported limits.');
    return this.runtime.db.tx((tx) => {
      if (input.trainerId && !tx.select({ id: trainers.id }).from(trainers).where(and(eq(trainers.id, input.trainerId), eq(trainers.status, 'active'), sql`${trainers.archivedAt} is null`)).get()) throw new AppError('NOT_FOUND', 'Active trainer was not found.');
      const id = newId(); const now = this.runtime.nowIso();
      tx.insert(groupClasses).values({ id, code, name, nameEn: input.nameEn?.trim() || null, defaultTrainerId: input.trainerId ?? null,
        defaultDurationMinutes: input.durationMinutes, defaultCapacity: input.capacity, dropInPriceMinor: input.dropInPriceMinor,
        includedInPlansJson: ['all'], isActive: true, createdBy: actor.userId, createdAt: now, updatedAt: now }).run();
      this.runtime.audit(tx, actor, { action: 'class.created', entityType: 'group_class', entityId: id, after: { code, name, durationMinutes: input.durationMinutes, capacity: input.capacity, dropInPriceMinor: input.dropInPriceMinor } });
      const row = tx.select().from(groupClasses).where(eq(groupClasses.id, id)).get();
      if (!row) throw new AppError('INTEGRITY_ERROR', 'Class could not be read after saving.');
      return classDto(row);
    });
  }

  schedule(actor: Actor, input: { classId: string; trainerId: string; startAt: string; room?: string | null; capacity?: number }): ClassScheduleDto {
    requirePermission(actor, 'classes:create'); this.runtime.assertModuleEnabled('classes');
    const start = new Date(input.startAt);
    if (!Number.isFinite(start.getTime())) throw new AppError('VALIDATION_ERROR', 'Enter a valid class date and time.');
    const startAt = start.toISOString();
    return this.runtime.db.tx((tx) => {
      const row = tx.select({ cls: groupClasses, trainer: trainers }).from(groupClasses).innerJoin(trainers, eq(trainers.id, input.trainerId))
        .where(and(eq(groupClasses.id, input.classId), eq(groupClasses.isActive, true), eq(trainers.status, 'active'), sql`${trainers.archivedAt} is null`)).get();
      if (!row) throw new AppError('NOT_FOUND', 'Active class and trainer are required.');
      const capacity = input.capacity ?? row.cls.defaultCapacity;
      if (!Number.isInteger(capacity) || capacity < 1 || capacity > 500) throw new AppError('VALIDATION_ERROR', 'Invalid class capacity.');
      const endAt = new Date(start.getTime() + row.cls.defaultDurationMinutes * 60_000).toISOString();
      const collision = tx.select({ id: classSchedules.id }).from(classSchedules).where(and(eq(classSchedules.trainerId, input.trainerId), inArray(classSchedules.status, ['scheduled', 'in_progress']), lt(classSchedules.startAt, endAt), gt(classSchedules.endAt, startAt))).limit(1).get();
      if (collision) throw new AppError('STATE_CONFLICT', 'Trainer is already assigned to another class during this time.');
      const weekday = zonedParts(start, this.runtime.timezone(tx)).weekday;
      const id = newId(); const now = this.runtime.nowIso();
      tx.insert(classSchedules).values({ id, classId: row.cls.id, trainerId: input.trainerId, recurrenceGroupId: null, weekday,
        startAt, endAt, durationMinutes: row.cls.defaultDurationMinutes, capacity, bookedCount: 0, attendedCount: 0,
        room: input.room?.trim() || null, status: 'scheduled', createdBy: actor.userId, createdAt: now, updatedAt: now }).run();
      this.runtime.audit(tx, actor, { action: 'class.scheduled', entityType: 'class_schedule', entityId: id, after: { classId: row.cls.id, trainerId: input.trainerId, startAt, endAt, capacity } });
      const saved = tx.select().from(classSchedules).where(eq(classSchedules.id, id)).get();
      if (!saved) throw new AppError('INTEGRITY_ERROR', 'Class schedule could not be read.');
      return scheduleDto(saved, row.cls.name, row.trainer.fullName);
    });
  }

  book(actor: Actor, input: { scheduleId: string; memberId: string }): ClassBookingDto {
    requirePermission(actor, 'classes:create'); this.runtime.assertModuleEnabled('classes');
    return this.runtime.db.tx((tx) => {
      const schedule = tx.select({ row: classSchedules, classRow: groupClasses }).from(classSchedules).innerJoin(groupClasses, eq(classSchedules.classId, groupClasses.id)).where(eq(classSchedules.id, input.scheduleId)).get();
      const member = tx.select().from(members).where(and(eq(members.id, input.memberId), sql`${members.archivedAt} is null`)).get();
      if (!schedule || schedule.row.status !== 'scheduled' || !member) throw new AppError('STATE_CONFLICT', 'A scheduled class and active member are required to book.');
      const existing = tx.select({ id: classBookings.id }).from(classBookings).where(and(eq(classBookings.scheduleId, schedule.row.id), eq(classBookings.memberId, member.id), inArray(classBookings.status, ['booked', 'waitlist', 'attended']))).get();
      if (existing) throw new AppError('STATE_CONFLICT', 'Member already has an active booking for this class.');
      const status = schedule.row.bookedCount < schedule.row.capacity ? 'booked' as const : 'waitlist' as const;
      const waitlistPosition = status === 'waitlist' ? (tx.select({ n: sql<number>`count(*)` }).from(classBookings).where(and(eq(classBookings.scheduleId, schedule.row.id), eq(classBookings.status, 'waitlist'))).get()?.n ?? 0) + 1 : null;
      const id = newId(); const now = this.runtime.nowIso(); const priceMinor = schedule.classRow.dropInPriceMinor;
      tx.insert(classBookings).values({ id, scheduleId: schedule.row.id, classId: schedule.row.classId, memberId: member.id, membershipId: null,
        status, waitlistPosition, priceMinor, paidMinor: 0, bookedAt: now, notes: null }).run();
      if (status === 'booked') tx.update(classSchedules).set({ bookedCount: schedule.row.bookedCount + 1, updatedAt: now }).where(eq(classSchedules.id, schedule.row.id)).run();
      this.runtime.audit(tx, actor, { action: 'class.member_booked', entityType: 'class_booking', entityId: id, after: { scheduleId: schedule.row.id, memberId: member.id, status, waitlistPosition, priceMinor } });
      const saved = tx.select().from(classBookings).where(eq(classBookings.id, id)).get();
      if (!saved) throw new AppError('INTEGRITY_ERROR', 'Class booking could not be read.');
      return bookingDto(saved, member.fullName);
    });
  }

  bookings(actor: Actor, scheduleId: string): ClassBookingDto[] {
    requirePermission(actor, 'classes:view');
    return this.runtime.db.orm.select({ booking: classBookings, memberName: members.fullName }).from(classBookings)
      .innerJoin(members, eq(classBookings.memberId, members.id)).where(eq(classBookings.scheduleId, scheduleId))
      .orderBy(asc(classBookings.waitlistPosition), asc(classBookings.bookedAt)).all().map((r) => bookingDto(r.booking, r.memberName));
  }

  markAttendance(actor: Actor, id: string): ClassBookingDto {
    requirePermission(actor, 'classes:update');
    return this.runtime.db.tx((tx) => {
      const row = tx.select({ booking: classBookings, memberName: members.fullName }).from(classBookings).innerJoin(members, eq(classBookings.memberId, members.id)).where(eq(classBookings.id, id)).get();
      if (!row || row.booking.status !== 'booked') throw new AppError('STATE_CONFLICT', 'Only a booked class participant can be marked attended.');
      const now = this.runtime.nowIso();
      tx.update(classBookings).set({ status: 'attended', attendedAt: now, markedBy: actor.userId }).where(eq(classBookings.id, id)).run();
      tx.update(classSchedules).set({ attendedCount: sql`${classSchedules.attendedCount} + 1`, updatedAt: now }).where(eq(classSchedules.id, row.booking.scheduleId)).run();
      this.runtime.audit(tx, actor, { action: 'class.attendance_marked', entityType: 'class_booking', entityId: id, after: { status: 'attended', attendedAt: now } });
      return bookingDto({ ...row.booking, status: 'attended', attendedAt: now, markedBy: actor.userId }, row.memberName);
    });
  }
}
