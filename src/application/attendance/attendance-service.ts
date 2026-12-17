import { and, desc, eq, like, or, sql } from 'drizzle-orm';
import type { ServiceRuntime } from '../context';
import type { Actor } from '../../security/rbac';
import { requirePermission, SYSTEM_ACTOR } from '../../security/rbac';
import { attendance, attendanceAttempts, invoices, membershipBarcodes, membershipFreezes, membershipPlans, memberships, members, paymentMethods, payments } from '../../db/schema';
import { newId } from '../../shared/ids';
import { evaluateEntry } from '../../domain/attendance/policy';
import { digitsOnly, normalizeSearchText } from '../../domain/text/normalize';
import { zonedParts } from '../../domain/dates/gym-date';
import { AppError } from '../../shared/errors';
import type { AttendanceEntryDto } from '../../shared/ipc/contracts';
import { expireDueMembershipFreezes } from '../memberships/freeze-expiry';

function toDto(row: typeof attendance.$inferSelect, memberName: string, memberNo: string): AttendanceEntryDto {
  return { id: row.id, memberId: row.memberId, memberName, memberNo, membershipId: row.membershipId, checkInAt: row.checkInAt,
    checkOutAt: row.checkOutAt, businessDate: row.businessDate, method: row.method, durationMinutes: row.durationMinutes,
    isManualOverride: row.isManualOverride };
}

export class AttendanceService {
  constructor(private readonly runtime: ServiceRuntime) {}

  list(actor: Actor, options: { businessDate?: string; query?: string; openOnly?: boolean; limit?: number }): AttendanceEntryDto[] {
    requirePermission(actor, 'attendance:view');
    this.runtime.assertModuleEnabled('attendance');
    const limit = Math.max(1, Math.min(200, options.limit ?? 100));
    const filters = [];
    if (options.businessDate) filters.push(eq(attendance.businessDate, options.businessDate));
    if (options.openOnly) filters.push(sql`${attendance.checkOutAt} is null`);
    const query = options.query?.trim();
    if (query) {
      const term = `%${normalizeSearchText(query) || query}%`;
      const digits = digitsOnly(query);
      filters.push(or(like(members.fullName, term), like(members.memberNo, `%${query}%`), ...(digits ? [like(members.phoneNorm, `%${digits}%`)] : []))!);
    }
    return this.runtime.db.orm.select({ row: attendance, memberName: members.fullName, memberNo: members.memberNo })
      .from(attendance).innerJoin(members, eq(attendance.memberId, members.id))
      .where(filters.length ? and(...filters) : undefined).orderBy(desc(attendance.checkInAt)).limit(limit).all()
      .map((item) => toDto(item.row, item.memberName, item.memberNo));
  }

  checkIn(actor: Actor, input: { lookup: string; method: 'search' | 'member_no' | 'barcode' | 'qr' | 'manual'; overrideReason?: string | null }):
    { allowed: true; entry: AttendanceEntryDto; warnings: string[] } | { allowed: false; reasonCode: string; messageAr: string; messageEn: string } {
    requirePermission(actor, input.method === 'manual' ? ['attendance:create', 'attendance:manual'] : 'attendance:create');
    this.runtime.assertModuleEnabled('attendance');
    const now = this.runtime.nowDate();
    const nowIso = now.toISOString();
    const zone = this.runtime.timezone();
    const parts = zonedParts(now, zone);
    const today = parts.ymd;
    const hm = parts.hm;
    const query = input.lookup.trim();
    if (query.length < 2 || query.length > 120) throw new AppError('VALIDATION_ERROR', 'Enter a member name, phone, member number, or scan code.');
    return this.runtime.db.tx((tx) => {
      expireDueMembershipFreezes(this.runtime, tx, SYSTEM_ACTOR, today);
      const normalized = normalizeSearchText(query);
      const digits = digitsOnly(query);
      const qrPrefix = 'gym-membership:v1:';
      const qrToken = query.startsWith(qrPrefix) ? query.slice(qrPrefix.length) : null;
      const qrMembership = qrToken ? tx.select().from(memberships).where(eq(memberships.qrCode, qrToken)).get() : undefined;
      const barcodeRecord = tx.select().from(membershipBarcodes).where(eq(membershipBarcodes.barcodeValue, query.toUpperCase())).get();
      const barcodeMembership = barcodeRecord ? tx.select().from(memberships).where(eq(memberships.id, barcodeRecord.membershipId)).get() : undefined;
      const exactMembership = qrMembership ?? barcodeMembership;
      const exactMemberBarcode = tx.select().from(members).where(eq(members.externalBarcode, query)).get();
      const effectiveMethod = exactMemberBarcode || barcodeRecord || /^GMB-/i.test(query) ? 'barcode' as const : input.method;
      const member = exactMembership
        ? tx.select().from(members).where(eq(members.id, exactMembership.memberId)).get()
        : exactMemberBarcode ?? tx.select().from(members).where(or(
          eq(members.externalBarcode, query), eq(members.memberNo, query), eq(members.qrCode, query),
          like(members.searchNorm, `%${normalized}%`), ...(digits ? [like(members.phoneNorm, `%${digits}%`)] : []),
        )).limit(1).get();
      const policy = this.runtime.rule('attendance.access', tx);
      let selected: { membership: typeof memberships.$inferSelect; plan: typeof membershipPlans.$inferSelect } | undefined;
      if (member) {
        const candidates = tx.select({ membership: memberships, plan: membershipPlans }).from(memberships)
          .innerJoin(membershipPlans, eq(memberships.planId, membershipPlans.id)).where(eq(memberships.memberId, member.id))
          .orderBy(desc(memberships.startDate), desc(memberships.createdAt)).all();
        selected = candidates.find(({ membership }) => (exactMembership ? membership.id === exactMembership.id : true) &&
          (exactMembership || (membership.lifecycle === 'active' && (membership.totalVisits == null || membership.usedVisits < membership.totalVisits) && membership.startDate <= today)));
      }
      const open = member ? tx.select({ id: attendance.id, checkInAt: attendance.checkInAt }).from(attendance)
        .where(and(eq(attendance.memberId, member.id), sql`${attendance.checkOutAt} is null`)).get() : undefined;
      let openAttendanceId = open?.id ?? null;
      if (open && (now.getTime() - new Date(open.checkInAt).getTime()) >= policy.autoCheckoutAfterHours * 3_600_000) {
        const durationMinutes = Math.max(0, Math.floor((now.getTime() - new Date(open.checkInAt).getTime()) / 60_000));
        tx.update(attendance).set({ checkOutAt: nowIso, durationMinutes, checkedOutBy: actor.userId }).where(eq(attendance.id, open.id)).run();
        this.runtime.audit(tx, actor, { action: 'attendance.auto_checked_out', entityType: 'attendance', entityId: open.id,
          after: { checkOutAt: nowIso, durationMinutes, reason: 'policy_auto_checkout' } });
        openAttendanceId = null;
      }
      const last = member ? tx.select({ checkInAt: attendance.checkInAt }).from(attendance)
        .where(eq(attendance.memberId, member.id)).orderBy(desc(attendance.checkInAt)).limit(1).get() : undefined;
      const frozen = selected ? Boolean(tx.select({ id: membershipFreezes.id }).from(membershipFreezes)
        .where(and(eq(membershipFreezes.membershipId, selected.membership.id), eq(membershipFreezes.status, 'active'))).get()) : false;
      const daysRemaining = selected ? Math.floor((Date.parse(`${selected.membership.endDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000) : null;
      const scanStatus = !selected || (barcodeRecord && barcodeRecord.status !== 'active') || selected.membership.lifecycle === 'cancelled' || selected.membership.lifecycle === 'suspended'
        ? 'none' as const : frozen ? 'frozen' as const : selected.membership.startDate > today ? 'none' as const : daysRemaining! < 0 ? 'expired' as const : daysRemaining! <= 7 ? 'expiring_soon' as const : 'active' as const;
      const membershipInvoiceId = selected?.membership.invoiceId ?? null;
      const membershipInvoice = membershipInvoiceId ? tx.select({ totalMinor: invoices.totalMinor, paidMinor: invoices.paidMinor })
        .from(invoices).where(eq(invoices.id, membershipInvoiceId)).get() : undefined;
      const membershipPaymentLink = selected
        ? membershipInvoiceId
          ? or(eq(payments.membershipId, selected.membership.id), eq(payments.invoiceId, membershipInvoiceId))!
          : eq(payments.membershipId, selected.membership.id)
        : undefined;
      const membershipPayments = membershipPaymentLink ? tx.select({
        name: paymentMethods.name,
        nameEn: paymentMethods.nameEn,
        amountMinor: sql<number>`coalesce(sum(${payments.amountMinor}), 0)`,
      }).from(payments).innerJoin(paymentMethods, eq(payments.paymentMethodId, paymentMethods.id))
        .where(and(eq(payments.direction, 'in'), eq(payments.status, 'posted'), membershipPaymentLink))
        .groupBy(paymentMethods.id, paymentMethods.name, paymentMethods.nameEn).all() : [];
      const totalAmountMinor = membershipInvoice?.totalMinor ?? selected?.membership.totalAmountMinor ?? null;
      const paidAmountMinor = membershipInvoice?.paidMinor ?? selected?.membership.paidAmountMinor ?? null;
      const paymentStatus = totalAmountMinor == null || paidAmountMinor == null ? 'unknown' as const
        : paidAmountMinor >= totalAmountMinor ? 'paid' as const : paidAmountMinor > 0 ? 'partial' as const : 'unpaid' as const;
      const scanDetails = member ? { memberName: member.fullName, memberNo: member.memberNo, planName: selected?.plan.name ?? null,
        startDate: selected?.membership.startDate ?? null, endDate: selected?.membership.endDate ?? null,
        daysRemaining: daysRemaining == null ? null : Math.max(0, daysRemaining),
        visitsRemaining: selected?.membership.totalVisits == null ? null : Math.max(0, selected.membership.totalVisits - selected.membership.usedVisits),
        status: scanStatus, lastAttendanceAt: last?.checkInAt ?? null, paymentStatus, totalAmountMinor, paidAmountMinor,
        outstandingAmountMinor: totalAmountMinor == null || paidAmountMinor == null ? null : Math.max(0, totalAmountMinor - paidAmountMinor),
        paymentMethods: membershipPayments } : undefined;
      const debt = member ? tx.select({ amount: sql<number>`coalesce(sum(${invoices.totalMinor} - ${invoices.paidMinor}), 0)` })
        .from(invoices).where(and(eq(invoices.memberId, member.id), eq(invoices.direction, 'receivable'), sql`${invoices.status} in ('posted','partially_paid') and ${invoices.dueDate} is not null and ${invoices.dueDate} <= ${today}`)).get()?.amount ?? 0 : 0;
      const evaluatedDecision = evaluateEntry({
        member: member ? { id: member.id, archivedAt: member.archivedAt, status: member.status } : null,
        membership: selected ? { id: selected.membership.id, lifecycle: selected.membership.lifecycle, startDate: selected.membership.startDate,
          endDate: selected.membership.endDate, totalVisits: selected.membership.totalVisits, usedVisits: selected.membership.usedVisits } : null,
        plan: selected ? { gracePeriodDays: selected.plan.gracePeriodDays, allowedDays: selected.plan.allowedDaysJson,
          allowedStartTime: selected.plan.allowedStartTime, allowedEndTime: selected.plan.allowedEndTime } : null,
        hasActiveFreeze: frozen, timeBound: selected ? Boolean(barcodeRecord || exactMemberBarcode) || selected.plan.durationDays != null || selected.plan.durationMonths != null : true,
        openAttendanceId, lastScanIso: last?.checkInAt,
        overdueDebtMinor: debt, nowIso, todayYmd: today, weekday: parts.weekday, hm, policy,
        isManual: effectiveMethod === 'manual', canManual: actor.permissions.has('attendance:manual'),
      });
      const invalidBarcode = effectiveMethod === 'barcode' && !exactMemberBarcode && (!barcodeRecord || barcodeRecord.status !== 'active');
      const decision = invalidBarcode
        ? { allowed: false as const, reasonCode: 'INVALID_BARCODE', messageAr: 'الباركود غير صالح أو ملغى أو تم استبداله.', messageEn: 'Barcode is invalid, cancelled, or replaced.' }
        : evaluatedDecision;
      const nowDb = this.runtime.nowIso();
      const recordedLookup = effectiveMethod === 'barcode' ? `barcode:${barcodeRecord?.id ?? exactMemberBarcode?.id ?? 'unknown'}` : query.slice(0, 120);
      if (!decision.allowed) {
        tx.insert(attendanceAttempts).values({
          id: newId(), lookupValue: recordedLookup, memberId: member?.id ?? null,
          membershipId: selected?.membership.id ?? null, attemptedAt: nowIso, method: effectiveMethod,
          outcome: 'rejected', reasonCode: decision.reasonCode, messageAr: decision.messageAr,
          messageEn: decision.messageEn, actorUserId: actor.userId, createdAt: nowDb,
        }).run();
        return scanDetails ? { ...decision, scanDetails } : decision;
      }
      const id = newId();
      const isManualOverride = effectiveMethod === 'manual';
      if (isManualOverride && (!input.overrideReason || input.overrideReason.trim().length < 3)) {
        throw new AppError('VALIDATION_ERROR', 'Manual attendance requires a reason of at least 3 characters.');
      }
      tx.insert(attendance).values({
        id, memberId: member!.id, membershipId: selected!.membership.id, checkInAt: nowIso, checkOutAt: null,
        businessDate: today, method: effectiveMethod, isManualOverride, overrideReason: isManualOverride ? input.overrideReason!.trim() : null,
        checkedInBy: actor.userId, createdAt: nowDb,
      }).run();
      if (decision.consumeVisit && selected!.membership.totalVisits != null) {
        tx.update(memberships).set({ usedVisits: selected!.membership.usedVisits + 1, updatedBy: actor.userId, updatedAt: nowDb })
          .where(eq(memberships.id, selected!.membership.id)).run();
      }
      tx.insert(attendanceAttempts).values({
        id: newId(), lookupValue: recordedLookup, memberId: member!.id, membershipId: selected!.membership.id,
        attemptedAt: nowIso, method: effectiveMethod, outcome: isManualOverride ? 'override' : 'allowed', reasonCode: 'ALLOWED',
        messageAr: decision.viaGracePeriod ? 'تم السماح بالدخول خلال فترة السماح.' : 'تم تسجيل الحضور.',
        messageEn: decision.viaGracePeriod ? 'Entry allowed during the grace period.' : 'Attendance recorded.',
        actorUserId: actor.userId, createdAt: nowDb,
      }).run();
      this.runtime.audit(tx, actor, { action: 'attendance.checked_in', entityType: 'attendance', entityId: id,
        after: { memberId: member!.id, membershipId: selected!.membership.id, method: effectiveMethod, businessDate: today, isManualOverride, warnings: decision.warnings },
        reason: isManualOverride ? input.overrideReason!.trim() : undefined });
      return { allowed: true as const, warnings: decision.warnings, scanDetails: scanDetails ? { ...scanDetails, lastAttendanceAt: nowIso } : undefined, entry: toDto({
        id, memberId: member!.id, membershipId: selected!.membership.id, checkInAt: nowIso, checkOutAt: null,
        businessDate: today, method: effectiveMethod, isManualOverride, overrideReason: isManualOverride ? input.overrideReason!.trim() : null,
        durationMinutes: null, checkedInBy: actor.userId, checkedOutBy: null, notes: null, createdAt: nowDb,
      }, member!.fullName, member!.memberNo) };
    });
  }

  checkOut(actor: Actor, input: { attendanceId: string }): AttendanceEntryDto {
    requirePermission(actor, 'attendance:update');
    this.runtime.assertModuleEnabled('attendance');
    return this.runtime.db.tx((tx) => {
      const row = tx.select({ entry: attendance, memberName: members.fullName, memberNo: members.memberNo })
        .from(attendance).innerJoin(members, eq(attendance.memberId, members.id)).where(eq(attendance.id, input.attendanceId)).get();
      if (!row) throw new AppError('NOT_FOUND', 'Open attendance record was not found.');
      if (row.entry.checkOutAt) throw new AppError('STATE_CONFLICT', 'Member has already checked out.');
      const now = this.runtime.nowDate();
      const checkedOutAt = now.toISOString();
      const durationMinutes = Math.max(0, Math.floor((now.getTime() - new Date(row.entry.checkInAt).getTime()) / 60_000));
      tx.update(attendance).set({ checkOutAt: checkedOutAt, durationMinutes, checkedOutBy: actor.userId }).where(eq(attendance.id, input.attendanceId)).run();
      this.runtime.audit(tx, actor, { action: 'attendance.checked_out', entityType: 'attendance', entityId: input.attendanceId,
        before: { checkOutAt: null }, after: { checkOutAt: checkedOutAt, durationMinutes } });
      return toDto({ ...row.entry, checkOutAt: checkedOutAt, durationMinutes, checkedOutBy: actor.userId }, row.memberName, row.memberNo);
    });
  }
}
