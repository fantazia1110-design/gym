import { afterEach, describe, expect, it } from 'vitest';
import { MembershipsService } from '../../src/application/memberships/memberships-service';
import { AttendanceService } from '../../src/application/attendance/attendance-service';
import { MembersService } from '../../src/application/members/members-service';
import { ServiceRuntime } from '../../src/application/context';
import { createTestDatabase, type TestDatabaseHandle } from '../helpers/test-db';
import { SYSTEM_ACTOR } from '../../src/security/rbac';
import { appSettings, auditLogs, cashboxes, membershipBarcodes, membershipFreezes, paymentMethods } from '../../src/db/schema';
import { FinanceService } from '../../src/application/finance/finance-service';
import { asc, eq } from 'drizzle-orm';
import { verifyAuditChain } from '../../src/security/audit';
import { MembershipFreezeScheduler } from '../../src/infrastructure/memberships/membership-freeze-scheduler';

let handle: TestDatabaseHandle | null = null;
afterEach(() => { handle?.cleanup(); handle = null; });

describe('MembershipsService', () => {
  it('creates plans and sells memberships into the shared receivables ledger with overlap queuing and audit', () => {
    handle = createTestDatabase();
    let now = new Date('2026-12-10T12:00:00.000Z');
    const runtime = new ServiceRuntime(handle.db, { now: () => now });
    const membersService = new MembersService(runtime);
    const service = new MembershipsService(runtime);
    const member = membersService.create(SYSTEM_ACTOR, {
      fullName: 'مريم حسن', fullNameEn: null, phone: '01001234567', barcode: 'MARIAM-CARD-001', phoneAlt: null, email: null,
      birthDate: null, gender: null, address: null, joinDate: '2026-12-10', status: 'active',
      emergencyContactName: null, emergencyContactPhone: null, emergencyContactRelation: null, notes: null,
    });
    const plan = service.createPlan(SYSTEM_ACTOR, {
      code: 'MONTHLY', name: 'باقة شهرية', nameEn: 'Monthly', kind: 'monthly',
      durationDays: null, durationMonths: 1, visitCount: null, priceMinor: 50000, taxRateBps: 1400,
      maxFreezeDays: 30, maxFreezesPerTerm: 1, minFreezeDays: 3,
    });
    expect(service.listPlans(SYSTEM_ACTOR)).toMatchObject([{ id: plan.id, code: 'MONTHLY' }]);

    handle.db.orm.insert(appSettings).values({ key: 'members.code_mode', valueJson: JSON.stringify('qr'), valueType: 'string', scope: 'printing' }).run();
    const first = service.create(SYSTEM_ACTOR, { memberId: member.id, planId: plan.id });
    expect(first).toMatchObject({ membershipNo: 'SUB-000001', startDate: '2026-12-10', endDate: '2027-01-09', totalAmountMinor: 57000, paidAmountMinor: 0, status: 'active' });
    expect(first.qrPayload).toBeNull();
    expect(first.barcodeValue).toBeNull();
    handle.db.orm.update(appSettings).set({ valueJson: JSON.stringify('barcode') }).where(eq(appSettings.key, 'members.code_mode')).run();
    const second = service.create(SYSTEM_ACTOR, { memberId: member.id, planId: plan.id });
    expect(second).toMatchObject({ membershipNo: 'SUB-000002', startDate: '2027-01-10', endDate: '2027-02-09' });

    const invoice = handle.db.raw.prepare('SELECT kind,direction,total_minor,paid_minor,status,reference_type,reference_id FROM invoices WHERE id = ?').get(first.invoiceId) as Record<string, unknown>;
    expect(invoice).toMatchObject({ kind: 'membership', direction: 'receivable', total_minor: 57000, paid_minor: 0, status: 'posted', reference_type: 'membership', reference_id: first.id });
    expect(handle.db.raw.prepare('SELECT count(*) AS n FROM invoice_items WHERE invoice_id = ?').get(first.invoiceId)).toMatchObject({ n: 1 });
    expect(service.list(SYSTEM_ACTOR, { status: 'active' })).toMatchObject({ total: 1, rows: [{ membershipNo: 'SUB-000001' }] });
    expect(service.list(SYSTEM_ACTOR, { query: 'مريم' }).total).toBe(2);
    expect(service.list(SYSTEM_ACTOR, { status: 'pending' })).toMatchObject({ total: 1, rows: [{ membershipNo: 'SUB-000002' }] });

    const attendanceService = new AttendanceService(runtime);
    const checkedIn = attendanceService.checkIn(SYSTEM_ACTOR, { lookup: 'MARIAM-CARD-001', method: 'barcode' });
    expect(checkedIn).toMatchObject({ allowed: true, entry: { memberId: member.id, memberNo: member.memberNo, method: 'barcode', checkOutAt: null }, scanDetails: { planName: 'باقة شهرية', status: 'active', endDate: '2027-01-09', paymentStatus: 'unpaid', totalAmountMinor: 57000, paidAmountMinor: 0, outstandingAmountMinor: 57000, paymentMethods: [] } });
    handle.db.orm.insert(cashboxes).values({ id: 'cashbox-scan-test', code: 'scan-test', name: 'خزينة الاختبار', currencyCode: 'EGP' }).run();
    const wallet = handle.db.orm.select().from(paymentMethods).where(eq(paymentMethods.code, 'wallet')).get()!;
    new FinanceService(runtime).collectInvoice(SYSTEM_ACTOR, { invoiceId: first.invoiceId, cashboxId: 'cashbox-scan-test', paymentMethodId: wallet.id, amountMinor: 20000, paidAtDate: '2026-12-10', reference: 'WALLET-REF-001' });
    const duplicate = attendanceService.checkIn(SYSTEM_ACTOR, { lookup: 'MARIAM-CARD-001', method: 'barcode' });
    expect(duplicate).toMatchObject({ allowed: false, reasonCode: 'ALREADY_INSIDE', scanDetails: { paymentStatus: 'partial', totalAmountMinor: 57000, paidAmountMinor: 20000, outstandingAmountMinor: 37000, paymentMethods: [{ name: 'محفظة إلكترونية', nameEn: 'Mobile wallet', amountMinor: 20000 }] } });
    now = new Date('2026-12-10T13:00:00.000Z');
    const checkedOut = attendanceService.checkOut(SYSTEM_ACTOR, { attendanceId: checkedIn.allowed ? checkedIn.entry.id : '' });
    expect(checkedOut).toMatchObject({ memberId: member.id, durationMinutes: 60, checkOutAt: '2026-12-10T13:00:00.000Z' });
    expect(handle.db.raw.prepare('SELECT count(*) AS n FROM attendance WHERE membership_id = ?').get(first.id)).toMatchObject({ n: 1 });
    expect(second.qrPayload).toBeNull();
    expect(second.barcodeValue).toBeNull();

    const audit = handle.db.orm.select().from(auditLogs).orderBy(asc(auditLogs.seq)).all();
    expect(verifyAuditChain(audit).valid).toBe(true);
  });

  it('supports explicit immediate and after-current membership changes and retains the old invoice', () => {
    handle = createTestDatabase();
    const runtime = new ServiceRuntime(handle.db, { now: () => new Date('2026-12-10T12:00:00.000Z') });
    const members = new MembersService(runtime);
    const service = new MembershipsService(runtime);
    const member = members.create(SYSTEM_ACTOR, {
      fullName: 'ليلى سالم', fullNameEn: null, phone: '01003334444', phoneAlt: null, email: null,
      birthDate: null, gender: null, address: null, joinDate: '2026-12-10', status: 'active',
      emergencyContactName: null, emergencyContactPhone: null, emergencyContactRelation: null, notes: null,
    });
    const plan = service.createPlan(SYSTEM_ACTOR, {
      code: 'CHANGE-PLAN', name: 'باقة التغيير', nameEn: null, kind: 'monthly', durationDays: null, durationMonths: 1,
      visitCount: null, priceMinor: 30000, taxRateBps: 0, maxFreezeDays: 0, maxFreezesPerTerm: 0, minFreezeDays: 1,
    });
    const first = service.create(SYSTEM_ACTOR, { memberId: member.id, planId: plan.id });
    const queued = service.create(SYSTEM_ACTOR, { memberId: member.id, planId: plan.id, changeTiming: 'after_current' });
    expect(queued.startDate).toBe('2027-01-10');
    const immediate = service.create(SYSTEM_ACTOR, { memberId: member.id, planId: plan.id, changeTiming: 'immediate' });
    expect(immediate.startDate).toBe('2026-12-10');
    expect(handle.db.raw.prepare('SELECT lifecycle,end_date FROM memberships WHERE id = ?').get(queued.id)).toMatchObject({ lifecycle: 'cancelled', end_date: '2027-02-09' });
    expect(handle.db.raw.prepare('SELECT lifecycle,end_date FROM memberships WHERE id = ?').get(first.id)).toMatchObject({ lifecycle: 'cancelled', end_date: '2027-01-09' });
    expect(handle.db.raw.prepare('SELECT status,total_minor FROM invoices WHERE id = ?').get(queued.invoiceId)).toMatchObject({ status: 'posted', total_minor: 30000 });
    expect(handle.db.raw.prepare('SELECT count(*) AS n FROM membership_events WHERE membership_id = ? AND event_type = ?').get(queued.id, 'cancelled')).toMatchObject({ n: 1 });
  });

  it('cancels an active membership immediately, records the reason and audit event, and preserves the invoice', () => {
    handle = createTestDatabase();
    const runtime = new ServiceRuntime(handle.db, { now: () => new Date('2026-12-10T12:00:00.000Z') });
    const membersService = new MembersService(runtime);
    const service = new MembershipsService(runtime);
    const member = membersService.create(SYSTEM_ACTOR, {
      fullName: 'اختبار إلغاء', fullNameEn: null, phone: '01009998877', phoneAlt: null, email: null,
      birthDate: null, gender: null, address: null, joinDate: '2026-12-10', status: 'active',
      emergencyContactName: null, emergencyContactPhone: null, emergencyContactRelation: null, notes: null,
    });
    const plan = service.createPlan(SYSTEM_ACTOR, {
      code: 'CANCEL-TEST', name: 'باقة الإلغاء', nameEn: null, kind: 'monthly', durationDays: null, durationMonths: 1,
      visitCount: null, priceMinor: 25000, taxRateBps: 0, maxFreezeDays: 10, maxFreezesPerTerm: 1, minFreezeDays: 3,
    });
    const membership = service.create(SYSTEM_ACTOR, { memberId: member.id, planId: plan.id });
    service.freeze(SYSTEM_ACTOR, membership.id, 3, 'تعليق قبل الإلغاء');
    const invoiceBefore = handle.db.raw.prepare('SELECT status,total_minor,paid_minor FROM invoices WHERE id = ?').get(membership.invoiceId);

    expect(service.cancel(SYSTEM_ACTOR, membership.id, 'طلب إلغاء العضو')).toEqual({
      membershipId: membership.id, membershipNo: membership.membershipNo, status: 'cancelled',
    });
    expect(service.list(SYSTEM_ACTOR, { status: 'cancelled' }).rows).toMatchObject([{ id: membership.id, lifecycle: 'cancelled', status: 'cancelled' }]);
    expect(handle.db.raw.prepare('SELECT lifecycle,cancellation_reason,cancelled_by FROM memberships WHERE id = ?').get(membership.id)).toMatchObject({
      lifecycle: 'cancelled', cancellation_reason: 'طلب إلغاء العضو', cancelled_by: SYSTEM_ACTOR.userId,
    });
    expect(handle.db.raw.prepare('SELECT status,total_minor,paid_minor FROM invoices WHERE id = ?').get(membership.invoiceId)).toEqual(invoiceBefore);
    expect(handle.db.orm.select().from(membershipFreezes).where(eq(membershipFreezes.membershipId, membership.id)).get()).toMatchObject({ status: 'cancelled', appliedDays: 0 });
    expect(handle.db.raw.prepare("SELECT event_type,reason FROM membership_events WHERE membership_id = ? AND event_type = 'cancelled'").get(membership.id)).toMatchObject({ event_type: 'cancelled', reason: 'طلب إلغاء العضو' });
    expect(() => service.cancel(SYSTEM_ACTOR, membership.id, 'إلغاء مرة أخرى')).toThrowError(expect.objectContaining({ code: 'STATE_CONFLICT' }));
    const audit = handle.db.orm.select().from(auditLogs).orderBy(asc(auditLogs.seq)).all();
    expect(verifyAuditChain(audit).valid).toBe(true);
  });

  it('freezes attendance, enforces freeze policy, extends the term on resume, and records an audit trail', () => {
    handle = createTestDatabase();
    let now = new Date('2026-12-10T12:00:00.000Z');
    const runtime = new ServiceRuntime(handle.db, { now: () => now });
    const membersService = new MembersService(runtime);
    const service = new MembershipsService(runtime);
    const member = membersService.create(SYSTEM_ACTOR, {
      fullName: 'اختبار التجميد', fullNameEn: null, phone: '01002223334', phoneAlt: null, email: null,
      birthDate: null, gender: null, address: null, joinDate: '2026-12-10', status: 'active',
      emergencyContactName: null, emergencyContactPhone: null, emergencyContactRelation: null, notes: null,
    });
    const plan = service.createPlan(SYSTEM_ACTOR, {
      code: 'FREEZE-TEST', name: 'باقة التجميد', nameEn: null, kind: 'monthly', durationDays: null, durationMonths: 1,
      visitCount: null, priceMinor: 25000, taxRateBps: 0, maxFreezeDays: 10, maxFreezesPerTerm: 2, minFreezeDays: 3,
    });
    const membership = service.create(SYSTEM_ACTOR, { memberId: member.id, planId: plan.id });
    const attendance = new AttendanceService(runtime);
    const forbiddenActor = { ...SYSTEM_ACTOR, userId: 'not-authorized-user', roleKey: 'staff', permissions: new Set<string>() };
    expect(() => service.freeze(forbiddenActor, membership.id, 7, 'ظرف صحي مؤقت')).toThrowError(expect.objectContaining({ code: 'FORBIDDEN' }));
    expect(service.freeze(SYSTEM_ACTOR, membership.id, 7, 'ظرف صحي مؤقت')).toMatchObject({ status: 'frozen', endDate: '2026-12-16' });
    expect(service.list(SYSTEM_ACTOR, {}).rows.find((row) => row.id === membership.id)?.status).toBe('frozen');
    expect(attendance.checkIn(SYSTEM_ACTOR, { lookup: member.memberNo, method: 'member_no' })).toMatchObject({ allowed: false, reasonCode: 'FROZEN' });
    expect(() => service.freeze(SYSTEM_ACTOR, membership.id, 3, 'محاولة ثانية')).toThrowError(expect.objectContaining({ code: 'STATE_CONFLICT' }));
    now = new Date('2026-12-12T12:00:00.000Z');
    expect(service.unfreeze(SYSTEM_ACTOR, membership.id, 'انتهاء الظرف الصحي')).toMatchObject({ status: 'active', appliedDays: 3, endDate: '2027-01-12' });
    expect(service.list(SYSTEM_ACTOR, {}).rows.find((row) => row.id === membership.id)?.status).toBe('active');
    expect(handle.db.orm.select().from(membershipFreezes).where(eq(membershipFreezes.membershipId, membership.id)).get()).toMatchObject({ status: 'ended', requestedDays: 7, appliedDays: 3, reason: 'ظرف صحي مؤقت' });
    expect(handle.db.raw.prepare("SELECT count(*) AS n FROM membership_events WHERE membership_id = ? AND event_type IN ('frozen','unfrozen')").get(membership.id)).toMatchObject({ n: 2 });

    service.freeze(SYSTEM_ACTOR, membership.id, 3, 'إجازة ثلاثة أيام');
    now = new Date('2026-12-15T12:00:00.000Z');
    expect(new MembershipFreezeScheduler(runtime).runOnce()).toBe(1);
    expect(attendance.checkIn(SYSTEM_ACTOR, { lookup: member.memberNo, method: 'member_no' })).toMatchObject({ allowed: true });
    expect(service.list(SYSTEM_ACTOR, {}).rows.find((row) => row.id === membership.id)).toMatchObject({ status: 'active', endDate: '2027-01-15' });
    expect(handle.db.orm.select().from(membershipFreezes).where(eq(membershipFreezes.membershipId, membership.id)).all()).toMatchObject([
      { status: 'ended', appliedDays: 3 }, { status: 'ended', appliedDays: 3 },
    ]);
    expect(verifyAuditChain(handle.db.orm.select().from(auditLogs).orderBy(asc(auditLogs.seq)).all()).valid).toBe(true);
  });

  it('never generates member QR or membership barcodes and accepts externally assigned member codes', () => {
    handle = createTestDatabase();
    const runtime = new ServiceRuntime(handle.db, { now: () => new Date('2026-12-10T12:00:00.000Z') });
    const membersService = new MembersService(runtime);
    const service = new MembershipsService(runtime);
    const member = membersService.create(SYSTEM_ACTOR, {
      fullName: 'عضو الباركود', fullNameEn: null, phone: '01001234567', barcode: 'EXTERNAL-998877', phoneAlt: null,
      email: null, birthDate: null, gender: null, address: null, joinDate: '2026-12-10', status: 'active',
      emergencyContactName: null, emergencyContactPhone: null, emergencyContactRelation: null, notes: null,
    });
    expect(member.barcode).toBe('EXTERNAL-998877');
    const plan = service.createPlan(SYSTEM_ACTOR, {
      code: 'NO-CODES', name: 'لا تنشئ رموزًا', nameEn: null, kind: 'monthly', durationDays: null, durationMonths: 1,
      visitCount: null, priceMinor: 1000, taxRateBps: 0, maxFreezeDays: 0, maxFreezesPerTerm: 0, minFreezeDays: 1,
    });
    const membership = service.create(SYSTEM_ACTOR, { memberId: member.id, planId: plan.id });
    expect(membership).toMatchObject({ qrPayload: null, barcodeValue: null, activeBarcodeId: null });
    expect(handle.db.raw.prepare('SELECT count(*) AS n FROM membership_barcodes WHERE membership_id = ?').get(membership.id)).toMatchObject({ n: 0 });
    expect(() => service.reissueBarcode(SYSTEM_ACTOR, membership.id)).toThrowError(expect.objectContaining({ code: 'BUSINESS_RULE_VIOLATION' }));
    expect(() => service.reissueQr(SYSTEM_ACTOR, membership.id)).toThrowError(expect.objectContaining({ code: 'BUSINESS_RULE_VIOLATION' }));
    expect(new AttendanceService(runtime).checkIn(SYSTEM_ACTOR, { lookup: member.barcode!, method: 'barcode' })).toMatchObject({
      allowed: true, entry: { memberId: member.id, membershipId: membership.id, method: 'barcode' },
    });
  });

  it('rejects expired, frozen, and unknown barcodes without recording attendance and persists each failed scan', () => {
    handle = createTestDatabase();
    const now = new Date('2026-12-10T12:00:00.000Z');
    const runtime = new ServiceRuntime(handle.db, { now: () => now });
    const membersService = new MembersService(runtime);
    const service = new MembershipsService(runtime);
    const attendanceService = new AttendanceService(runtime);
    const makeMember = (fullName: string, phone: string, barcode: string) => membersService.create(SYSTEM_ACTOR, {
      fullName, fullNameEn: null, phone, barcode, phoneAlt: null, email: null, birthDate: null, gender: null,
      address: null, joinDate: '2026-12-10', status: 'active', emergencyContactName: null,
      emergencyContactPhone: null, emergencyContactRelation: null, notes: null,
    });
    const plan = service.createPlan(SYSTEM_ACTOR, {
      code: 'SCAN-MONTHLY', name: 'باقة المسح', nameEn: null, kind: 'monthly', durationDays: null, durationMonths: 1,
      visitCount: null, priceMinor: 50000, taxRateBps: 0, maxFreezeDays: 30, maxFreezesPerTerm: 1, minFreezeDays: 1,
    });
    handle.db.orm.insert(appSettings).values({ key: 'members.code_mode', valueJson: JSON.stringify('barcode'), valueType: 'string', scope: 'printing' }).run();
    const expiredMember = makeMember('عضو منتهي', '01005550001', 'EXPIRED-CARD-001');
    const frozenMember = makeMember('عضو مجمد', '01005550002', 'FROZEN-CARD-001');
    const expiredMembership = service.create(SYSTEM_ACTOR, { memberId: expiredMember.id, planId: plan.id });
    const frozenMembership = service.create(SYSTEM_ACTOR, { memberId: frozenMember.id, planId: plan.id });
    handle.db.raw.prepare('UPDATE memberships SET start_date = ?, end_date = ?, base_end_date = ? WHERE id = ?').run('2026-12-01', '2026-12-09', '2026-12-09', expiredMembership.id);
    handle.db.orm.insert(membershipFreezes).values({
      id: 'freeze-test-id', membershipId: frozenMembership.id, memberId: frozenMember.id,
      startDate: '2026-12-10', endDate: null, requestedDays: 3, appliedDays: 0, reason: 'اختبار تجميد',
      status: 'active', approvedBy: null, createdBy: null, endedAt: null, createdAt: now.toISOString(),
    }).run();
    const expiredCode = expiredMember.barcode!;
    const frozenCode = frozenMember.barcode!;
    expect(attendanceService.checkIn(SYSTEM_ACTOR, { lookup: expiredCode, method: 'barcode' })).toMatchObject({ allowed: false, reasonCode: 'EXPIRED', scanDetails: { status: 'expired' } });
    expect(attendanceService.checkIn(SYSTEM_ACTOR, { lookup: frozenCode, method: 'barcode' })).toMatchObject({ allowed: false, reasonCode: 'FROZEN', scanDetails: { status: 'frozen' } });
    expect(attendanceService.checkIn(SYSTEM_ACTOR, { lookup: 'GMB-UNKNOWN-CODE-1234567890', method: 'barcode' })).toMatchObject({ allowed: false, reasonCode: 'INVALID_BARCODE' });
    expect(handle.db.raw.prepare('SELECT count(*) AS n FROM attendance').get()).toMatchObject({ n: 0 });
    expect(handle.db.raw.prepare("SELECT count(*) AS n FROM attendance_attempts WHERE outcome = 'rejected'").get()).toMatchObject({ n: 3 });
    const storedLookups = handle.db.raw.prepare('SELECT lookup_value FROM attendance_attempts').all() as Array<{ lookup_value: string }>;
    expect(storedLookups.every((row) => !row.lookup_value.startsWith('GMB-'))).toBe(true);
  });

  it('rejects unauthorized access and policy-invalid discounts without creating financial records', () => {
    handle = createTestDatabase();
    const service = new MembershipsService(new ServiceRuntime(handle.db));
    const actor = { ...SYSTEM_ACTOR, userId: 'trainer-user', roleKey: 'trainer', source: 'ui' as const, permissions: new Set<string>() };
    expect(() => service.listPlans(actor)).toThrowError(expect.objectContaining({ code: 'FORBIDDEN' }));
    const runtime = new ServiceRuntime(handle.db);
    const member = new MembersService(runtime).create(SYSTEM_ACTOR, {
      fullName: 'سارة علي', fullNameEn: null, phone: '01002223334', phoneAlt: null, email: null,
      birthDate: null, gender: null, address: null, joinDate: '2026-12-10', status: 'active',
      emergencyContactName: null, emergencyContactPhone: null, emergencyContactRelation: null, notes: null,
    });
    const plan = service.createPlan(SYSTEM_ACTOR, {
      code: 'BASIC', name: 'أساسية', nameEn: null, kind: 'monthly', durationDays: null, durationMonths: 1,
      visitCount: null, priceMinor: 50000, taxRateBps: 0, maxFreezeDays: 0, maxFreezesPerTerm: 0, minFreezeDays: 1,
    });
    expect(() => service.create(SYSTEM_ACTOR, { memberId: member.id, planId: plan.id, discountMinor: 60000, discountReason: 'خصم تجريبي موثق' }))
      .toThrowError(expect.objectContaining({ code: 'BUSINESS_RULE_VIOLATION' }));
    expect(handle.db.raw.prepare('SELECT count(*) AS n FROM invoices').get()).toMatchObject({ n: 0 });
  });
});
