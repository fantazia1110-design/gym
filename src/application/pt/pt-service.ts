import { and, asc, desc, eq, gt, lt, or, sql } from 'drizzle-orm';
import type { ServiceRuntime } from '../context';
import type { Actor } from '../../security/rbac';
import { requirePermission } from '../../security/rbac';
import { gymProfile, invoiceItems, invoices, members, ptPackages, ptSessions, trainers } from '../../db/schema';
import type { PTPackageDto, PTSessionDto } from '../../shared/ipc/contracts';
import { AppError } from '../../shared/errors';
import { newId } from '../../shared/ids';

function packageDto(row: typeof ptPackages.$inferSelect, memberName: string, trainerName: string): PTPackageDto {
  return { id: row.id, memberId: row.memberId, memberName, trainerId: row.trainerId, trainerName, name: row.name,
    totalSessions: row.totalSessions, usedSessions: row.usedSessions, priceMinor: row.priceMinor, paidMinor: row.paidMinor,
    startDate: row.startDate, expiryDate: row.expiryDate, status: row.status, invoiceId: row.invoiceId };
}
function sessionDto(row: typeof ptSessions.$inferSelect, memberName: string, trainerName: string): PTSessionDto {
  return { id: row.id, packageId: row.packageId, memberId: row.memberId, memberName, trainerId: row.trainerId, trainerName,
    scheduledStart: row.scheduledStart, scheduledEnd: row.scheduledEnd, durationMinutes: row.durationMinutes,
    status: row.status, priceMinor: row.priceMinor, trainerNotes: row.trainerNotes };
}

export class PTService {
  constructor(private readonly runtime: ServiceRuntime) {}

  packages(actor: Actor): PTPackageDto[] {
    requirePermission(actor, 'pt:view');
    this.runtime.assertModuleEnabled('pt');
    return this.runtime.db.orm.select({ pkg: ptPackages, memberName: members.fullName, trainerName: trainers.fullName })
      .from(ptPackages).innerJoin(members, eq(ptPackages.memberId, members.id)).innerJoin(trainers, eq(ptPackages.trainerId, trainers.id))
      .orderBy(desc(ptPackages.createdAt)).limit(200).all().map((r) => packageDto(r.pkg, r.memberName, r.trainerName));
  }

  sessions(actor: Actor, options: { from?: string; to?: string; trainerId?: string }): PTSessionDto[] {
    requirePermission(actor, 'pt:view');
    this.runtime.assertModuleEnabled('pt');
    const filters = [];
    if (options.from) filters.push(gt(ptSessions.scheduledStart, options.from));
    if (options.to) filters.push(lt(ptSessions.scheduledStart, options.to));
    if (options.trainerId) filters.push(eq(ptSessions.trainerId, options.trainerId));
    return this.runtime.db.orm.select({ session: ptSessions, memberName: members.fullName, trainerName: trainers.fullName })
      .from(ptSessions).innerJoin(members, eq(ptSessions.memberId, members.id)).innerJoin(trainers, eq(ptSessions.trainerId, trainers.id))
      .where(filters.length ? and(...filters) : undefined).orderBy(asc(ptSessions.scheduledStart)).limit(300).all()
      .map((r) => sessionDto(r.session, r.memberName, r.trainerName));
  }

  createPackage(actor: Actor, input: { memberId: string; trainerId: string; name: string; totalSessions: number; priceMinor: number; startDate: string }): PTPackageDto {
    requirePermission(actor, 'pt:create');
    this.runtime.assertModuleEnabled('pt');
    if (input.name.trim().length < 2 || !Number.isInteger(input.totalSessions) || input.totalSessions < 1 || input.totalSessions > 500 || !Number.isSafeInteger(input.priceMinor) || input.priceMinor < 0) {
      throw new AppError('VALIDATION_ERROR', 'Package name, session count, or amount is invalid.');
    }
    return this.runtime.db.tx((tx) => {
      const member = tx.select().from(members).where(and(eq(members.id, input.memberId), sql`${members.archivedAt} is null`)).get();
      const trainer = tx.select().from(trainers).where(and(eq(trainers.id, input.trainerId), eq(trainers.status, 'active'), sql`${trainers.archivedAt} is null`)).get();
      if (!member || !trainer) throw new AppError('NOT_FOUND', 'Active member and trainer are required for a PT package.');
      const currencyCode = tx.select({ code: gymProfile.defaultCurrencyCode }).from(gymProfile).where(eq(gymProfile.id, 'main')).get()?.code ?? 'EGP';
      const id = newId(); const invoiceId = newId(); const now = this.runtime.nowIso();
      const invoiceNo = this.runtime.nextNumber(tx, 'invoice_no');
      tx.insert(ptPackages).values({ id, memberId: member.id, trainerId: trainer.id, name: input.name.trim(), totalSessions: input.totalSessions,
        usedSessions: 0, priceMinor: input.priceMinor, paidMinor: 0, currencyCode, startDate: input.startDate, expiryDate: null,
        status: 'active', invoiceId, notes: null, createdBy: actor.userId, createdAt: now, updatedAt: now }).run();
      tx.insert(invoices).values({ id: invoiceId, invoiceNo, kind: 'pt', direction: 'receivable', memberId: member.id,
        referenceType: 'pt_package', referenceId: id, issueDate: this.runtime.today(tx), dueDate: null, currencyCode,
        subtotalMinor: input.priceMinor, discountMinor: 0, taxMinor: 0, totalMinor: input.priceMinor, paidMinor: 0,
        status: 'posted', notes: `PT package ${input.name}`, createdBy: actor.userId, createdAt: now, updatedAt: now }).run();
      tx.insert(invoiceItems).values({ id: newId(), invoiceId, lineNo: 1, description: input.name.trim(), descriptionEn: null,
        itemType: 'pt_package', itemId: id, quantityMilli: 1000, unitPriceMinor: input.priceMinor, discountMinor: 0,
        taxRateBps: 0, taxMinor: 0, lineTotalMinor: input.priceMinor, costMinor: 0 }).run();
      this.runtime.audit(tx, actor, { action: 'pt.package_created', entityType: 'pt_package', entityId: id,
        after: { memberId: member.id, trainerId: trainer.id, totalSessions: input.totalSessions, priceMinor: input.priceMinor, invoiceId } });
      return packageDto({ id, memberId: member.id, trainerId: trainer.id, name: input.name.trim(), totalSessions: input.totalSessions,
        usedSessions: 0, priceMinor: input.priceMinor, paidMinor: 0, currencyCode, startDate: input.startDate, expiryDate: null,
        status: 'active', invoiceId, notes: null, createdBy: actor.userId, createdAt: now, updatedAt: now }, member.fullName, trainer.fullName);
    });
  }

  schedule(actor: Actor, input: { packageId: string; scheduledStart: string; durationMinutes: number; priceMinor?: number }): PTSessionDto {
    requirePermission(actor, 'pt:create');
    this.runtime.assertModuleEnabled('pt');
    const start = new Date(input.scheduledStart);
    if (!Number.isFinite(start.getTime()) || !Number.isInteger(input.durationMinutes) || input.durationMinutes < 15 || input.durationMinutes > 240) throw new AppError('VALIDATION_ERROR', 'Choose a valid date/time and a session length between 15 and 240 minutes.');
    const startIso = start.toISOString(); const endIso = new Date(start.getTime() + input.durationMinutes * 60_000).toISOString();
    return this.runtime.db.tx((tx) => {
      const result = tx.select({ pkg: ptPackages, member: members, trainer: trainers }).from(ptPackages)
        .innerJoin(members, eq(ptPackages.memberId, members.id)).innerJoin(trainers, eq(ptPackages.trainerId, trainers.id))
        .where(eq(ptPackages.id, input.packageId)).get();
      if (!result || result.pkg.status !== 'active' || result.pkg.usedSessions >= result.pkg.totalSessions || result.trainer.status !== 'active') throw new AppError('STATE_CONFLICT', 'An active PT package with sessions remaining and active trainer is required.');
      const collision = tx.select({ id: ptSessions.id }).from(ptSessions).where(and(
        or(eq(ptSessions.trainerId, result.trainer.id), eq(ptSessions.memberId, result.member.id)),
        sql`${ptSessions.status} in ('scheduled','checked_in')`, lt(ptSessions.scheduledStart, endIso), gt(ptSessions.scheduledEnd, startIso),
      )).limit(1).get();
      if (collision) throw new AppError('STATE_CONFLICT', 'The trainer or member already has a session during this time.');
      const id = newId(); const now = this.runtime.nowIso();
      const sessionPrice = input.priceMinor ?? Math.round(result.pkg.priceMinor / result.pkg.totalSessions);
      tx.insert(ptSessions).values({ id, packageId: result.pkg.id, memberId: result.member.id, trainerId: result.trainer.id,
        scheduledStart: startIso, scheduledEnd: endIso, durationMinutes: input.durationMinutes, priceMinor: sessionPrice,
        paidMinor: 0, currencyCode: result.pkg.currencyCode, status: 'scheduled', createdBy: actor.userId, createdAt: now, updatedAt: now }).run();
      this.runtime.audit(tx, actor, { action: 'pt.session_scheduled', entityType: 'pt_session', entityId: id,
        after: { packageId: result.pkg.id, memberId: result.member.id, trainerId: result.trainer.id, scheduledStart: startIso, scheduledEnd: endIso } });
      const row = tx.select().from(ptSessions).where(eq(ptSessions.id, id)).get();
      if (!row) throw new AppError('INTEGRITY_ERROR', 'Scheduled session could not be read.');
      return sessionDto(row, result.member.fullName, result.trainer.fullName);
    });
  }

  complete(actor: Actor, id: string, trainerNotes?: string | null): PTSessionDto {
    requirePermission(actor, 'pt:update');
    return this.runtime.db.tx((tx) => {
      const row = tx.select({ session: ptSessions, memberName: members.fullName, trainerName: trainers.fullName }).from(ptSessions)
        .innerJoin(members, eq(ptSessions.memberId, members.id)).innerJoin(trainers, eq(ptSessions.trainerId, trainers.id)).where(eq(ptSessions.id, id)).get();
      if (!row || !['scheduled', 'checked_in'].includes(row.session.status)) throw new AppError('STATE_CONFLICT', 'Only scheduled sessions can be completed.');
      const now = this.runtime.nowIso();
      tx.update(ptSessions).set({ status: 'completed', completedAt: now, attendanceMarkedAt: now, trainerNotes: trainerNotes?.trim() || null, updatedAt: now }).where(eq(ptSessions.id, id)).run();
      if (row.session.packageId) {
        const pkg = tx.select().from(ptPackages).where(eq(ptPackages.id, row.session.packageId)).get();
        if (!pkg || pkg.status !== 'active' || pkg.usedSessions >= pkg.totalSessions) throw new AppError('STATE_CONFLICT', 'PT package has no remaining sessions.');
        const usedSessions = pkg.usedSessions + 1;
        tx.update(ptPackages).set({ usedSessions, status: usedSessions >= pkg.totalSessions ? 'completed' : 'active', updatedAt: now }).where(eq(ptPackages.id, pkg.id)).run();
      }
      this.runtime.audit(tx, actor, { action: 'pt.session_completed', entityType: 'pt_session', entityId: id,
        before: { status: row.session.status }, after: { status: 'completed', completedAt: now, trainerNotes: trainerNotes?.trim() || null } });
      return sessionDto({ ...row.session, status: 'completed', completedAt: now, trainerNotes: trainerNotes?.trim() || null }, row.memberName, row.trainerName);
    });
  }

  cancel(actor: Actor, id: string, reason: string): PTSessionDto {
    requirePermission(actor, 'pt:cancel');
    if (reason.trim().length < 3) throw new AppError('VALIDATION_ERROR', 'Cancellation reason is required.');
    return this.runtime.db.tx((tx) => {
      const row = tx.select({ session: ptSessions, memberName: members.fullName, trainerName: trainers.fullName }).from(ptSessions)
        .innerJoin(members, eq(ptSessions.memberId, members.id)).innerJoin(trainers, eq(ptSessions.trainerId, trainers.id)).where(eq(ptSessions.id, id)).get();
      if (!row || !['scheduled', 'checked_in'].includes(row.session.status)) throw new AppError('STATE_CONFLICT', 'Only an upcoming session can be cancelled.');
      const now = this.runtime.nowIso();
      tx.update(ptSessions).set({ status: 'cancelled', cancelledAt: now, cancelReason: reason.trim(), updatedAt: now }).where(eq(ptSessions.id, id)).run();
      this.runtime.audit(tx, actor, { action: 'pt.session_cancelled', entityType: 'pt_session', entityId: id,
        before: { status: row.session.status }, after: { status: 'cancelled', cancelReason: reason.trim() } });
      return sessionDto({ ...row.session, status: 'cancelled', cancelledAt: now, cancelReason: reason.trim() }, row.memberName, row.trainerName);
    });
  }
}
