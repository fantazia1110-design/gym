import { and, asc, count, desc, eq, like, or, sql } from 'drizzle-orm';
import type { ServiceRuntime } from '../context';
import type { Actor } from '../../security/rbac';
import { requirePermission, SYSTEM_ACTOR } from '../../security/rbac';
import { auditLogs, members } from '../../db/schema';
import type { AttendanceEntryDto, MemberDto, MemberListDto, MemberProfileDto, MembershipDto } from '../../shared/ipc/contracts';
import { deriveMembershipStatus } from '../../domain/memberships/engine';
import { AppError } from '../../shared/errors';
import { newId } from '../../shared/ids';
import { buildMemberSearchNorm, digitsOnly, normalizePhoneForEgypt, normalizeSearchText } from '../../domain/text/normalize';
import { purgeMemberHistory } from './member-purge';
import { expireDueMembershipFreezes } from '../memberships/freeze-expiry';

type MemberFields = {
  fullName: string;
  fullNameEn: string | null;
  phone: string;
  barcode?: string | null;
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
};

function toDto(row: typeof members.$inferSelect): MemberDto {
  return {
    id: row.id,
    memberNo: row.memberNo,
    fullName: row.fullName,
    fullNameEn: row.fullNameEn,
    phone: row.phone,
    barcode: row.externalBarcode,
    phoneAlt: row.phoneAlt,
    email: row.email,
    birthDate: row.birthDate,
    gender: row.gender,
    address: row.address,
    joinDate: row.joinDate,
    status: row.status,
    emergencyContactName: row.emergencyContactName,
    emergencyContactPhone: row.emergencyContactPhone,
    emergencyContactRelation: row.emergencyContactRelation,
    notes: row.notes,
    archivedAt: row.archivedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function memberSearchParts(member: MemberFields): Array<string | null> {
  return [member.fullName, member.fullNameEn, member.phone, member.phoneAlt, member.email];
}

export class MembersService {
  constructor(private readonly runtime: ServiceRuntime) {}

  list(actor: Actor, options: { query?: string; status?: MemberFields['status']; includeArchived?: boolean; limit?: number; offset?: number }): MemberListDto {
    requirePermission(actor, 'members:view');
    const limit = Math.max(1, Math.min(100, Math.trunc(options.limit ?? 50)));
    const offset = Math.max(0, Math.trunc(options.offset ?? 0));
    const filters = [];
    if (!options.includeArchived) filters.push(sql`${members.archivedAt} is null`);
    if (options.status) filters.push(eq(members.status, options.status));
    const query = options.query?.trim() ?? '';
    if (query) {
      const normalized = normalizeSearchText(query);
      const phoneDigits = digitsOnly(query);
      const pattern = `%${normalized || query}%`;
      const clauses = [like(members.searchNorm, pattern), like(sql`lower(${members.memberNo})`, `%${query.toLowerCase()}%`), eq(members.externalBarcode, query)];
      if (phoneDigits) clauses.push(like(members.phoneNorm, `%${phoneDigits}%`));
      filters.push(or(...clauses)!);
    }
    const where = filters.length ? and(...filters) : undefined;
    const orm = this.runtime.db.orm;
    const rows = orm.select().from(members).where(where).orderBy(desc(members.joinDate), asc(members.fullName)).limit(limit).offset(offset).all();
    const totalRow = orm.select({ value: count() }).from(members).where(where).get();
    return { rows: rows.map(toDto), total: totalRow?.value ?? 0, limit, offset };
  }

  get(actor: Actor, id: string): MemberDto {
    requirePermission(actor, 'members:view');
    const row = this.runtime.db.orm.select().from(members).where(eq(members.id, id)).get();
    if (!row) throw new AppError('NOT_FOUND', 'Member record was not found.');
    return toDto(row);
  }

  profile(actor: Actor, id: string, options: { attendanceOffset?: number; attendanceLimit?: number } = {}): MemberProfileDto {
    requirePermission(actor, 'members:view');
    const member = this.get(actor, id);
    const canMemberships = actor.permissions.has('memberships:view');
    const today = this.runtime.db.tx((tx) => {
      const current = this.runtime.today(tx);
      if (canMemberships) expireDueMembershipFreezes(this.runtime, tx, SYSTEM_ACTOR, current);
      return current;
    });
    const attendanceOffset = Math.max(0, Math.trunc(options.attendanceOffset ?? 0));
    const attendanceLimit = Math.max(1, Math.min(100, Math.trunc(options.attendanceLimit ?? 50)));
    const canAttendance = actor.permissions.has('attendance:view');
    const canFinance = actor.permissions.has('finance:view');
    const canCoaching = actor.permissions.has('pt:view') || actor.permissions.has('classes:view');
    const raw = this.runtime.db.raw;
    const countRecordedNoShowDays = (fromDate: string, toDate: string): number => {
      const sources: string[] = [];
      const params: string[] = [];
      if (actor.permissions.has('classes:view')) {
        sources.push(`SELECT substr(cs.start_at, 1, 10) AS missed_day FROM class_bookings cb
          JOIN class_schedules cs ON cs.id = cb.schedule_id
          WHERE cb.member_id = ? AND cb.status = 'no_show' AND cs.status <> 'cancelled'
            AND substr(cs.start_at, 1, 10) >= ? AND substr(cs.start_at, 1, 10) <= ?`);
        params.push(id, fromDate, toDate);
      }
      if (actor.permissions.has('pt:view')) {
        sources.push(`SELECT substr(ps.scheduled_start, 1, 10) AS missed_day FROM pt_sessions ps
          WHERE ps.member_id = ? AND ps.status = 'no_show'
            AND substr(ps.scheduled_start, 1, 10) >= ? AND substr(ps.scheduled_start, 1, 10) <= ?`);
        params.push(id, fromDate, toDate);
      }
      if (!sources.length) return 0;
      const row = raw.prepare(`SELECT count(DISTINCT missed_day) AS total FROM (${sources.join(' UNION ALL ')})`).get(...params) as Record<string, unknown>;
      return Number(row['total'] ?? 0);
    };

    const memberships: MembershipDto[] = canMemberships ? (raw.prepare(`
      SELECT ms.*, mp.name AS plan_name,
        (SELECT mb.id FROM membership_barcodes mb WHERE mb.membership_id = ms.id AND mb.status = 'active' ORDER BY mb.issued_at DESC LIMIT 1) AS active_barcode_id,
        (SELECT mb.barcode_value FROM membership_barcodes mb WHERE mb.membership_id = ms.id AND mb.status = 'active' ORDER BY mb.issued_at DESC LIMIT 1) AS active_barcode,
        EXISTS(SELECT 1 FROM membership_freezes mf WHERE mf.membership_id = ms.id AND mf.status = 'active') AS has_active_freeze
      FROM memberships ms JOIN membership_plans mp ON mp.id = ms.plan_id
      WHERE ms.member_id = ? ORDER BY ms.start_date DESC, ms.created_at DESC
    `).all(id) as Array<Record<string, unknown>>).map((row) => ({
      id: String(row['id']), membershipNo: String(row['membership_no']), memberId: member.id, memberName: member.fullName,
      planId: String(row['plan_id']), planName: String(row['plan_name']), startDate: String(row['start_date']), endDate: String(row['end_date']),
      totalVisits: row['total_visits'] == null ? null : Number(row['total_visits']), usedVisits: Number(row['used_visits'] ?? 0),
      lifecycle: String(row['lifecycle']) as MembershipDto['lifecycle'],
      status: deriveMembershipStatus({ lifecycle: String(row['lifecycle']) as MembershipDto['lifecycle'], startDate: String(row['start_date']), endDate: String(row['end_date']), totalVisits: row['total_visits'] == null ? null : Number(row['total_visits']), usedVisits: Number(row['used_visits'] ?? 0) }, { todayYmd: today, expiringSoonDays: 7, hasActiveFreeze: Boolean(row['has_active_freeze']) }),
      totalAmountMinor: Number(row['total_amount_minor'] ?? 0), paidAmountMinor: Number(row['paid_amount_minor'] ?? 0),
      invoiceId: row['invoice_id'] == null ? null : String(row['invoice_id']), createdAt: String(row['created_at']),
      qrPayload: row['qr_code'] ? `gym-membership:v1:${String(row['qr_code'])}` : null,
      barcodeValue: row['active_barcode'] == null ? null : String(row['active_barcode']),
      activeBarcodeId: row['active_barcode_id'] == null ? null : String(row['active_barcode_id']),
    })) : [];

    const currentMembership = memberships.find((item) => ['active', 'expiring_soon', 'frozen'].includes(item.status)) ?? null;
    const currentMembershipEndDate = currentMembership && currentMembership.endDate < today ? currentMembership.endDate : today;
    const currentMembershipAttendance = currentMembership && canAttendance && currentMembership.startDate <= currentMembershipEndDate ? {
      membershipId: currentMembership.id,
      startDate: currentMembership.startDate,
      endDate: currentMembership.endDate,
      attendedDays: Number((raw.prepare(`SELECT count(DISTINCT business_date) AS total FROM attendance
        WHERE member_id = ? AND business_date >= ? AND business_date <= ?`).get(id, currentMembership.startDate, currentMembershipEndDate) as Record<string, unknown>)['total'] ?? 0),
      recordedNoShowDays: countRecordedNoShowDays(currentMembership.startDate, currentMembershipEndDate),
    } : null;

    const membershipEvents = canMemberships ? raw.prepare(`
      SELECT e.id, ms.membership_no AS membershipNo, e.event_type AS eventType, e.created_at AS createdAt,
        e.amount_minor AS amountMinor, e.reason
      FROM membership_events e JOIN memberships ms ON ms.id = e.membership_id
      WHERE e.member_id = ? ORDER BY e.created_at DESC LIMIT 200
    `).all(id).map((row) => {
      const item = row as Record<string, unknown>;
      return { id: String(item['id']), membershipNo: String(item['membershipNo']), eventType: String(item['eventType']), createdAt: String(item['createdAt']), amountMinor: item['amountMinor'] == null ? null : Number(item['amountMinor']), reason: item['reason'] == null ? null : String(item['reason']) };
    }) : [];
    const freezes = canMemberships ? raw.prepare(`
      SELECT id, start_date AS startDate, end_date AS endDate, requested_days AS requestedDays,
        applied_days AS appliedDays, status, reason FROM membership_freezes WHERE member_id = ? ORDER BY created_at DESC LIMIT 100
    `).all(id).map((row) => {
      const item = row as Record<string, unknown>;
      return { id: String(item['id']), startDate: String(item['startDate']), endDate: item['endDate'] == null ? null : String(item['endDate']), requestedDays: Number(item['requestedDays']), appliedDays: Number(item['appliedDays']), status: String(item['status']), reason: String(item['reason']) };
    }) : [];

    const attendanceSummaryRow = canAttendance ? raw.prepare(`
      SELECT count(*) AS checkIns, count(DISTINCT business_date) AS attendedDays,
        coalesce(sum(duration_minutes), 0) AS totalMinutes, min(check_in_at) AS firstCheckInAt, max(check_in_at) AS lastCheckInAt
      FROM attendance WHERE member_id = ?
    `).get(id) as Record<string, unknown> : {};
    const attendanceRows: AttendanceEntryDto[] = canAttendance ? (raw.prepare(`
      SELECT a.id, a.member_id AS memberId, m.full_name AS memberName, m.member_no AS memberNo,
        a.membership_id AS membershipId, a.check_in_at AS checkInAt, a.check_out_at AS checkOutAt,
        a.business_date AS businessDate, a.method, a.duration_minutes AS durationMinutes, a.is_manual_override AS isManualOverride
      FROM attendance a JOIN members m ON m.id = a.member_id WHERE a.member_id = ?
      ORDER BY a.check_in_at DESC LIMIT ? OFFSET ?
    `).all(id, attendanceLimit, attendanceOffset) as Array<Record<string, unknown>>).map((row) => ({
      id: String(row['id']), memberId: String(row['memberId']), memberName: String(row['memberName']), memberNo: String(row['memberNo']),
      membershipId: row['membershipId'] == null ? null : String(row['membershipId']), checkInAt: String(row['checkInAt']),
      checkOutAt: row['checkOutAt'] == null ? null : String(row['checkOutAt']), businessDate: String(row['businessDate']),
      method: String(row['method']), durationMinutes: row['durationMinutes'] == null ? null : Number(row['durationMinutes']), isManualOverride: Boolean(row['isManualOverride']),
    })) : [];
    const attendanceTotalRow = canAttendance ? raw.prepare('SELECT count(*) AS total FROM attendance WHERE member_id = ?').get(id) as Record<string, unknown> : {};
    const classAbsenceRow = actor.permissions.has('classes:view') ? raw.prepare("SELECT count(*) AS total FROM class_bookings WHERE member_id = ? AND status = 'no_show'").get(id) as Record<string, unknown> : {};
    const classAttendanceRow = actor.permissions.has('classes:view') ? raw.prepare("SELECT count(*) AS total FROM class_bookings WHERE member_id = ? AND status = 'attended'").get(id) as Record<string, unknown> : {};
    const ptAbsenceRow = actor.permissions.has('pt:view') ? raw.prepare("SELECT count(*) AS total FROM pt_sessions WHERE member_id = ? AND status = 'no_show'").get(id) as Record<string, unknown> : {};
    const financeTotals = canFinance ? raw.prepare(`
      SELECT currency_code AS currencyCode, sum(total_minor) AS invoicedMinor, sum(paid_minor) AS paidMinor,
        sum(total_minor - paid_minor) AS outstandingMinor FROM invoices
      WHERE member_id = ? AND direction = 'receivable' AND status IN ('posted','partially_paid','paid') GROUP BY currency_code ORDER BY currency_code
    `).all(id).map((row) => {
      const item = row as Record<string, unknown>;
      return { currencyCode: String(item['currencyCode']), invoicedMinor: Number(item['invoicedMinor'] ?? 0), paidMinor: Number(item['paidMinor'] ?? 0), outstandingMinor: Number(item['outstandingMinor'] ?? 0) };
    }) : [];
    const invoices = canFinance ? raw.prepare(`
      SELECT id, invoice_no AS invoiceNo, kind, issue_date AS issueDate, currency_code AS currencyCode,
        total_minor AS totalMinor, paid_minor AS paidMinor, status FROM invoices
      WHERE member_id = ? ORDER BY issue_date DESC, created_at DESC LIMIT 100
    `).all(id).map((row) => {
      const item = row as Record<string, unknown>;
      return { id: String(item['id']), invoiceNo: String(item['invoiceNo']), kind: String(item['kind']), issueDate: String(item['issueDate']), currencyCode: String(item['currencyCode']), totalMinor: Number(item['totalMinor'] ?? 0), paidMinor: Number(item['paidMinor'] ?? 0), status: String(item['status']) };
    }) : [];
    const payments = canFinance ? raw.prepare(`
      SELECT id, receipt_no AS receiptNo, purpose, direction, paid_at AS paidAt, currency_code AS currencyCode, amount_minor AS amountMinor
      FROM payments WHERE member_id = ? ORDER BY paid_at DESC LIMIT 100
    `).all(id).map((row) => {
      const item = row as Record<string, unknown>;
      return { id: String(item['id']), receiptNo: String(item['receiptNo']), purpose: String(item['purpose']), direction: String(item['direction']), paidAt: String(item['paidAt']), currencyCode: String(item['currencyCode']), amountMinor: Number(item['amountMinor'] ?? 0) };
    }) : [];
    const ptPackages = actor.permissions.has('pt:view') ? raw.prepare(`
      SELECT pp.id, pp.name, t.full_name AS trainerName, pp.total_sessions AS totalSessions,
        pp.used_sessions AS usedSessions, pp.status, pp.start_date AS startDate, pp.expiry_date AS expiryDate
      FROM pt_packages pp JOIN trainers t ON t.id = pp.trainer_id WHERE pp.member_id = ? ORDER BY pp.start_date DESC
    `).all(id).map((row) => {
      const item = row as Record<string, unknown>;
      return { id: String(item['id']), name: String(item['name']), trainerName: String(item['trainerName']), totalSessions: Number(item['totalSessions']), usedSessions: Number(item['usedSessions']), status: String(item['status']), startDate: String(item['startDate']), expiryDate: item['expiryDate'] == null ? null : String(item['expiryDate']) };
    }) : [];
    const ptSessions = actor.permissions.has('pt:view') ? raw.prepare(`
      SELECT ps.id, t.full_name AS trainerName, ps.scheduled_start AS scheduledStart, ps.duration_minutes AS durationMinutes,
        ps.status, ps.trainer_notes AS trainerNotes FROM pt_sessions ps JOIN trainers t ON t.id = ps.trainer_id
      WHERE ps.member_id = ? ORDER BY ps.scheduled_start DESC LIMIT 100
    `).all(id).map((row) => {
      const item = row as Record<string, unknown>;
      return { id: String(item['id']), trainerName: String(item['trainerName']), scheduledStart: String(item['scheduledStart']), durationMinutes: Number(item['durationMinutes']), status: String(item['status']), trainerNotes: item['trainerNotes'] == null ? null : String(item['trainerNotes']) };
    }) : [];
    return {
      member, today, memberships, membershipEvents, freezes,
      attendance: { rows: attendanceRows, total: Number(attendanceTotalRow['total'] ?? 0), offset: attendanceOffset, limit: attendanceLimit },
      attendanceSummary: {
        checkIns: Number(attendanceSummaryRow['checkIns'] ?? 0), attendedDays: Number(attendanceSummaryRow['attendedDays'] ?? 0), totalMinutes: Number(attendanceSummaryRow['totalMinutes'] ?? 0),
        firstCheckInAt: attendanceSummaryRow['firstCheckInAt'] == null ? null : String(attendanceSummaryRow['firstCheckInAt']),
        lastCheckInAt: attendanceSummaryRow['lastCheckInAt'] == null ? null : String(attendanceSummaryRow['lastCheckInAt']),
        classNoShows: Number(classAbsenceRow['total'] ?? 0), ptNoShows: Number(ptAbsenceRow['total'] ?? 0), classAttendance: Number(classAttendanceRow['total'] ?? 0),
        recordedNoShowDays: countRecordedNoShowDays(member.joinDate, today),
      },
      currentMembershipAttendance,
      financeTotals, invoices, payments, ptPackages, ptSessions,
      permissions: { memberships: canMemberships, attendance: canAttendance, finance: canFinance, coaching: canCoaching, classes: actor.permissions.has('classes:view'), pt: actor.permissions.has('pt:view') },
    };
  }

  create(actor: Actor, fields: MemberFields): MemberDto {
    requirePermission(actor, 'members:create');
    const phone = normalizePhoneForEgypt(fields.phone);
    if (!phone) throw new AppError('VALIDATION_ERROR', 'Enter a valid phone number.', { fields: [{ path: 'phone', message: 'Invalid phone number.' }] });
    const phoneAlt = fields.phoneAlt ? normalizePhoneForEgypt(fields.phoneAlt)?.national ?? fields.phoneAlt.trim() : null;
    const id = newId();
    const externalBarcode = fields.barcode?.trim() || null;
    return this.runtime.db.tx((tx) => {
      if (externalBarcode && tx.select({ id: members.id }).from(members).where(eq(members.externalBarcode, externalBarcode)).get()) {
        throw new AppError('VALIDATION_ERROR', 'This barcode is already assigned to another member.', { fields: [{ path: 'barcode', message: 'Barcode must be unique.' }] });
      }
      const occupiedMemberNumbers = new Set(tx.select({ memberNo: members.memberNo }).from(members).all().map((row) => row.memberNo));
      const deletedMemberAudits = tx.select({ beforeJson: auditLogs.beforeJson }).from(auditLogs)
        .where(and(eq(auditLogs.action, 'members.delete'), eq(auditLogs.entityType, 'member')))
        .orderBy(asc(auditLogs.seq)).all();
      let memberNo: string | null = null;
      for (const audit of deletedMemberAudits) {
        if (!audit.beforeJson) continue;
        try {
          const previousMember = JSON.parse(audit.beforeJson) as { memberNo?: unknown };
          if (typeof previousMember.memberNo === 'string' && !occupiedMemberNumbers.has(previousMember.memberNo)) {
            memberNo = previousMember.memberNo;
            break;
          }
        } catch {
          // Ignore malformed legacy audit snapshots; normal sequence allocation remains available.
        }
      }
      memberNo ??= this.runtime.nextNumber(tx, 'member_no');
      const now = this.runtime.nowIso();
      const values = {
        id, memberNo, fullName: fields.fullName.trim(), fullNameEn: fields.fullNameEn?.trim() || null,
        phone: phone.national, barcode: memberNo, externalBarcode, phoneAlt, phoneNorm: `${digitsOnly(phone.national)} ${phone.e164.replace(/\D/g, '')}`,
        email: fields.email?.trim().toLowerCase() || null, birthDate: fields.birthDate, gender: fields.gender,
        address: fields.address?.trim() || null, joinDate: fields.joinDate, status: fields.status,
        emergencyContactName: fields.emergencyContactName?.trim() || null,
        emergencyContactPhone: fields.emergencyContactPhone?.trim() || null,
        emergencyContactRelation: fields.emergencyContactRelation?.trim() || null,
        notes: fields.notes?.trim() || null,
        searchNorm: buildMemberSearchNorm(memberSearchParts({ ...fields, phone: phone.national, phoneAlt })),
        qrCode: memberNo,
        createdBy: actor.userId, updatedBy: actor.userId, createdAt: now, updatedAt: now,
      };
      tx.insert(members).values(values).run();
      this.runtime.search.upsert({ entityType: 'member', entityId: id, requiredPermission: 'members:view', title: values.fullName, searchableParts: [memberNo, ...memberSearchParts({ ...fields, phone: phone.national, phoneAlt })] });
      this.runtime.audit(tx, actor, { action: 'members.create', entityType: 'member', entityId: id, summaryAr: 'إضافة عضو', summaryEn: 'Create member', after: values });
      const created = tx.select().from(members).where(eq(members.id, id)).get();
      if (!created) throw new AppError('INTEGRITY_ERROR', 'New member could not be read after creation.');
      return toDto(created);
    });
  }

  update(actor: Actor, id: string, fields: MemberFields): MemberDto {
    requirePermission(actor, 'members:update');
    const phone = normalizePhoneForEgypt(fields.phone);
    if (!phone) throw new AppError('VALIDATION_ERROR', 'Enter a valid phone number.', { fields: [{ path: 'phone', message: 'Invalid phone number.' }] });
    const phoneAlt = fields.phoneAlt ? normalizePhoneForEgypt(fields.phoneAlt)?.national ?? fields.phoneAlt.trim() : null;
    const externalBarcode = fields.barcode?.trim() || null;
    return this.runtime.db.tx((tx) => {
      const before = tx.select().from(members).where(eq(members.id, id)).get();
      if (!before) throw new AppError('NOT_FOUND', 'Member record was not found.');
      if (externalBarcode && tx.select({ id: members.id }).from(members).where(and(eq(members.externalBarcode, externalBarcode), sql`${members.id} <> ${id}`)).get()) {
        throw new AppError('VALIDATION_ERROR', 'This barcode is already assigned to another member.', { fields: [{ path: 'barcode', message: 'Barcode must be unique.' }] });
      }
      const now = this.runtime.nowIso();
      const updateValues = {
        fullName: fields.fullName.trim(), fullNameEn: fields.fullNameEn?.trim() || null,
        phone: phone.national, phoneAlt,
        externalBarcode: fields.barcode?.trim() || null,
        phoneNorm: `${digitsOnly(phone.national)} ${phone.e164.replace(/\D/g, '')}`,
        email: fields.email?.trim().toLowerCase() || null,
        birthDate: fields.birthDate, gender: fields.gender, address: fields.address?.trim() || null,
        joinDate: fields.joinDate, status: fields.status,
        emergencyContactName: fields.emergencyContactName?.trim() || null,
        emergencyContactPhone: fields.emergencyContactPhone?.trim() || null,
        emergencyContactRelation: fields.emergencyContactRelation?.trim() || null,
        notes: fields.notes?.trim() || null,
        searchNorm: buildMemberSearchNorm(memberSearchParts({ ...fields, phone: phone.national, phoneAlt })),
        updatedBy: actor.userId, updatedAt: now,
      };
      tx.update(members).set(updateValues).where(eq(members.id, id)).run();
      this.runtime.search.upsert({ entityType: 'member', entityId: id, requiredPermission: 'members:view', title: updateValues.fullName, searchableParts: [before.memberNo, ...memberSearchParts({ ...fields, phone: phone.national, phoneAlt })] });
      this.runtime.audit(tx, actor, { action: 'members.update', entityType: 'member', entityId: id, summaryAr: 'تعديل بيانات عضو', summaryEn: 'Update member', before: toDto(before), after: updateValues });
      const updated = tx.select().from(members).where(eq(members.id, id)).get();
      if (!updated) throw new AppError('INTEGRITY_ERROR', 'Updated member could not be read.');
      return toDto(updated);
    });
  }

  archive(actor: Actor, id: string, reason: string): MemberDto {
    requirePermission(actor, 'members:archive');
    const normalizedReason = reason.trim();
    if (normalizedReason.length < 3) throw new AppError('VALIDATION_ERROR', 'An archive reason is required.', { fields: [{ path: 'reason', message: 'Enter at least 3 characters.' }] });
    return this.runtime.db.tx((tx) => {
      const before = tx.select().from(members).where(eq(members.id, id)).get();
      if (!before) throw new AppError('NOT_FOUND', 'Member record was not found.');
      if (before.archivedAt) return toDto(before);
      const now = this.runtime.nowIso();
      tx.update(members).set({ archivedAt: now, archivedBy: actor.userId, archiveReason: normalizedReason, updatedBy: actor.userId, updatedAt: now }).where(eq(members.id, id)).run();
      this.runtime.search.remove('member', id);
      this.runtime.audit(tx, actor, { action: 'members.archive', entityType: 'member', entityId: id, summaryAr: 'أرشفة عضو دون حذف تاريخه', summaryEn: 'Archive member without deleting history', reason: normalizedReason, before: toDto(before), after: { archivedAt: now } });
      const archived = tx.select().from(members).where(eq(members.id, id)).get();
      if (!archived) throw new AppError('INTEGRITY_ERROR', 'Archived member could not be read.');
      return toDto(archived);
    });
  }

  delete(actor: Actor, id: string): { deleted: true } {
    requirePermission(actor, 'members:archive');
    return this.runtime.db.tx((tx) => {
      const before = tx.select().from(members).where(eq(members.id, id)).get();
      if (!before) throw new AppError('NOT_FOUND', 'Member record was not found.');
      const deletedRecords = purgeMemberHistory(this.runtime.db.raw, id);
      this.runtime.search.remove('member', id);
      this.runtime.audit(tx, actor, {
        action: 'members.delete', entityType: 'member', entityId: id,
        summaryAr: 'حذف ملف العضو وسجلاته المرتبطة', summaryEn: 'Permanently delete member and linked records',
        before: toDto(before), after: { deleted: true, linkedRecordsDeleted: Math.max(0, deletedRecords - 1), linkedAuditRecordsDeleted: true },
      });
      return { deleted: true };
    });
  }

  restore(actor: Actor, id: string): MemberDto {
    requirePermission(actor, 'members:archive');
    return this.runtime.db.tx((tx) => {
      const before = tx.select().from(members).where(eq(members.id, id)).get();
      if (!before) throw new AppError('NOT_FOUND', 'Member record was not found.');
      if (!before.archivedAt) return toDto(before);
      const now = this.runtime.nowIso();
      tx.update(members).set({ archivedAt: null, archivedBy: null, archiveReason: null, updatedBy: actor.userId, updatedAt: now }).where(eq(members.id, id)).run();
      this.runtime.search.upsert({ entityType: 'member', entityId: id, requiredPermission: 'members:view', title: before.fullName, searchableParts: [before.memberNo, before.fullName, before.fullNameEn, before.phone, before.phoneAlt, before.email] });
      this.runtime.audit(tx, actor, { action: 'members.restore', entityType: 'member', entityId: id, summaryAr: 'استعادة عضو مع الاحتفاظ بتاريخه', summaryEn: 'Restore member preserving history', before: { archivedAt: before.archivedAt, archiveReason: before.archiveReason }, after: { archivedAt: null } });
      const restored = tx.select().from(members).where(eq(members.id, id)).get();
      if (!restored) throw new AppError('INTEGRITY_ERROR', 'Restored member could not be read.');
      return toDto(restored);
    });
  }
}
