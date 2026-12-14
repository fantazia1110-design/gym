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
      fullName: 'مريم حسن', fullNameEn: null, phone: '01001234567', phoneAlt: null, email: null,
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
    expect(first.qrPayload).toMatch(/^gym-membership:v1:[A-Za-z0-9_-]{40,}$/);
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
    handle.db.orm.insert(appSettings).values({ key: 'members.code_mode', valueJson: JSON.stringify('qr'), valueType: 'string', scope: 'printing' })
      .onConflictDoUpdate({ target: appSettings.key, set: { valueJson: JSON.stringify('qr') } }).run();
    const reissued = service.reissueQr(SYSTEM_ACTOR, first.id);
    expect(reissued.qrPayload).not.toBe(first.qrPayload);
    expect(attendanceService.checkIn(SYSTEM_ACTOR, { lookup: first.qrPayload!, method: 'qr' })).toMatchObject({ allowed: false, reasonCode: 'MEMBER_NOT_FOUND' });
    const checkedIn = attendanceService.checkIn(SYSTEM_ACTOR, { lookup: reissued.qrPayload, method: 'qr' });
    expect(checkedIn).toMatchObject({ allowed: true, entry: { memberId: member.id, memberNo: member.memberNo, checkOutAt: null }, scanDetails: { planName: 'باقة شهرية', status: 'active', endDate: '2027-01-09', paymentStatus: 'unpaid', totalAmountMinor: 57000, paidAmountMinor: 0, outstandingAmountMinor: 57000, paymentMethods: [] } });
    handle.db.orm.insert(cashboxes).values({ id: 'cashbox-scan-test', code: 'scan-test', name: 'خزينة الاختبار', currencyCode: 'EGP' }).run();
    const wallet = handle.db.orm.select().from(paymentMethods).where(eq(paymentMethods.code, 'wallet')).get()!;
    new FinanceService(runtime).collectInvoice(SYSTEM_ACTOR, { invoiceId: first.invoiceId, cashboxId: 'cashbox-scan-test', paymentMethodId: wallet.id, amountMinor: 20000, paidAtDate: '2026-12-10', reference: 'WALLET-REF-001' });
    const duplicate = attendanceService.checkIn(SYSTEM_ACTOR, { lookup: reissued.qrPayload, method: 'qr' });
    expect(duplicate).toMatchObject({ allowed: false, reasonCode: 'ALREADY_INSIDE', scanDetails: { paymentStatus: 'partial', totalAmountMinor: 57000, paidAmountMinor: 20000, outstandingAmountMinor: 37000, paymentMethods: [{ name: 'محفظة إلكترونية', nameEn: 'Mobile wallet', amountMinor: 20000 }] } });
    now = new Date('2026-12-10T13:00:00.000Z');
    const checkedOut = attendanceService.checkOut(SYSTEM_ACTOR, { attendanceId: checkedIn.allowed ? checkedIn.entry.id : '' });
    expect(checkedOut).toMatchObject({ memberId: member.id, durationMinutes: 60, checkOutAt: '2026-12-10T13:00:00.000Z' });
    handle.db.orm.insert(appSettings).values({ key: 'members.code_mode', valueJson: JSON.stringify('barcode'), valueType: 'string', scope: 'printing' })
      .onConflictDoUpdate({ target: appSettings.key, set: { valueJson: JSON.stringify('barcode') } }).run();
    expect(first.barcodeValue).toBeNull();
    expect(second.barcodeValue).toMatch(/^GMB-[A-F0-9]{48}$/);
    expect(second.barcodeValue).not.toContain(member.fullName);
    expect(second.barcodeValue).not.toContain(member.phone);
    const initialBarcode = service.reissueBarcode(SYSTEM_ACTOR, first.id);
    expect(initialBarcode.barcodeValue).toMatch(/^GMB-[A-F0-9]{48}$/);

    now = new Date('2026-12-10T14:00:00.000Z');
    const barcodeEntry = attendanceService.checkIn(SYSTEM_ACTOR, { lookup: initialBarcode.barcodeValue, method: 'barcode' });
    expect(barcodeEntry).toMatchObject({ allowed: true, entry: { membershipId: first.id, method: 'barcode' } });
    expect(attendanceService.checkIn(SYSTEM_ACTOR, { lookup: initialBarcode.barcodeValue, method: 'barcode' })).toMatchObject({ allowed: false, reasonCode: 'ALREADY_INSIDE' });
    now = new Date('2026-12-10T14:30:00.000Z');
    if (barcodeEntry.allowed) attendanceService.checkOut(SYSTEM_ACTOR, { attendanceId: barcodeEntry.entry.id });

    const replaced = service.reissueBarcode(SYSTEM_ACTOR, first.id);
    expect(replaced.barcodeValue).not.toBe(initialBarcode.barcodeValue);
    expect(attendanceService.checkIn(SYSTEM_ACTOR, { lookup: initialBarcode.barcodeValue, method: 'barcode' })).toMatchObject({ allowed: false, reasonCode: 'INVALID_BARCODE' });
    now = new Date('2026-12-10T15:00:00.000Z');
    const replacementEntry = attendanceService.checkIn(SYSTEM_ACTOR, { lookup: replaced.barcodeValue, method: 'barcode' });
    expect(replacementEntry).toMatchObject({ allowed: true, entry: { membershipId: first.id, method: 'barcode' } });
    now = new Date('2026-12-10T16:00:00.000Z');
    if (replacementEntry.allowed) attendanceService.checkOut(SYSTEM_ACTOR, { attendanceId: replacementEntry.entry.id });
    const activeBarcode = handle.db.orm.select().from(membershipBarcodes).where(eq(membershipBarcodes.barcodeValue, replaced.barcodeValue)).get()!;
    service.cancelBarcode(SYSTEM_ACTOR, activeBarcode.id, 'طلب إلغاء من الإدارة');
    expect(attendanceService.checkIn(SYSTEM_ACTOR, { lookup: replaced.barcodeValue, method: 'barcode' })).toMatchObject({ allowed: false, reasonCode: 'INVALID_BARCODE' });
    const history = service.barcodeHistory(SYSTEM_ACTOR, first.id);
    expect(history.map((item) => item.status)).toEqual(['cancelled', 'replaced']);
    expect(handle.db.raw.prepare('SELECT count(*) AS n FROM membership_barcodes WHERE membership_id = ?').get(first.id)).toMatchObject({ n: 2 });
    expect(handle.db.raw.prepare('SELECT count(*) AS n FROM attendance WHERE membership_id = ?').get(first.id)).toMatchObject({ n: 3 });
    const oldDates = handle.db.raw.prepare('SELECT start_date, end_date FROM memberships WHERE id = ?').get(first.id) as { start_date: string; end_date: string };
    expect(oldDates).toEqual({ start_date: first.startDate, end_date: first.endDate });

    now = new Date('2027-01-10T12:00:00.000Z');
    expect(attendanceService.checkIn(SYSTEM_ACTOR, { lookup: initialBarcode.barcodeValue, method: 'barcode' })).toMatchObject({ allowed: false, reasonCode: 'INVALID_BARCODE' });
    const renewedMembershipEntry = attendanceService.checkIn(SYSTEM_ACTOR, { lookup: second.barcodeValue!, method: 'barcode' });
    expect(renewedMembershipEntry).toMatchObject({ allowed: true, entry: { membershipId: second.id, method: 'barcode' } });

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
      visitCount: null, priceMinor: 25000, taxRateBps: 0, maxFreezeDays: 0, maxFreezesPerTerm: 0, minFreezeDays: 1,
    });
    const membership = service.create(SYSTEM_ACTOR, { memberId: member.id, planId: plan.id });
    const invoiceBefore = handle.db.raw.prepare('SELECT status,total_minor,paid_minor FROM invoices WHERE id = ?').get(membership.invoiceId);

    expect(service.cancel(SYSTEM_ACTOR, membership.id, 'طلب إلغاء العضو')).toEqual({
      membershipId: membership.id, membershipNo: membership.membershipNo, status: 'cancelled',
    });
    expect(service.list(SYSTEM_ACTOR, { status: 'cancelled' }).rows).toMatchObject([{ id: membership.id, lifecycle: 'cancelled', status: 'cancelled' }]);
    expect(handle.db.raw.prepare('SELECT lifecycle,cancellation_reason,cancelled_by FROM memberships WHERE id = ?').get(membership.id)).toMatchObject({
      lifecycle: 'cancelled', cancellation_reason: 'طلب إلغاء العضو', cancelled_by: SYSTEM_ACTOR.userId,
    });
    expect(handle.db.raw.prepare('SELECT status,total_minor,paid_minor FROM invoices WHERE id = ?').get(membership.invoiceId)).toEqual(invoiceBefore);
    expect(handle.db.raw.prepare("SELECT event_type,reason FROM membership_events WHERE membership_id = ? AND event_type = 'cancelled'").get(membership.id)).toMatchObject({ event_type: 'cancelled', reason: 'طلب إلغاء العضو' });
    expect(() => service.cancel(SYSTEM_ACTOR, membership.id, 'إلغاء مرة أخرى')).toThrowError(expect.objectContaining({ code: 'STATE_CONFLICT' }));
    const audit = handle.db.orm.select().from(auditLogs).orderBy(asc(auditLogs.seq)).all();
    expect(verifyAuditChain(audit).valid).toBe(true);
  });

  it('applies the main member-code setting uniformly across members and new memberships', () => {
    handle = createTestDatabase();
    const runtime = new ServiceRuntime(handle.db, { now: () => new Date('2026-12-10T12:00:00.000Z') });
    const membersService = new MembersService(runtime);
    const service = new MembershipsService(runtime);
    const fields = (fullName: string, phone: string) => ({
      fullName, fullNameEn: null, phone, phoneAlt: null, email: null, birthDate: null, gender: null,
      address: null, joinDate: '2026-12-10', status: 'active' as const, emergencyContactName: null,
      emergencyContactPhone: null, emergencyContactRelation: null, notes: null,
    });
    const firstMember = membersService.create(SYSTEM_ACTOR, fields('عضو أول', '01001234567'));
    const secondMember = membersService.create(SYSTEM_ACTOR, fields('عضو ثانٍ', '01001234568'));
    const plan = service.createPlan(SYSTEM_ACTOR, {
      code: 'CODES', name: 'رموز', nameEn: 'Codes', kind: 'monthly', durationDays: null, durationMonths: 1,
      visitCount: null, priceMinor: 1000, taxRateBps: 0, maxFreezeDays: 0, maxFreezesPerTerm: 0, minFreezeDays: 1,
    });
    const setMainCodeMode = (mode: 'qr' | 'barcode') => {
      handle!.db.orm.insert(appSettings).values({ key: 'members.code_mode', valueJson: JSON.stringify(mode), valueType: 'string', scope: 'printing' })
        .onConflictDoUpdate({ target: appSettings.key, set: { valueJson: JSON.stringify(mode) } }).run();
    };

    const defaultMembership = service.create(SYSTEM_ACTOR, { memberId: firstMember.id, planId: plan.id });
    expect(defaultMembership.qrPayload).toBeNull();
    expect(defaultMembership.barcodeValue).toMatch(/^GMB-[A-F0-9]{48}$/);

    setMainCodeMode('qr');
    const firstQrMembership = service.create(SYSTEM_ACTOR, { memberId: firstMember.id, planId: plan.id });
    const secondQrMembership = service.create(SYSTEM_ACTOR, { memberId: secondMember.id, planId: plan.id });
    expect(firstQrMembership.qrPayload).toMatch(/^gym-membership:v1:/);
    expect(firstQrMembership.barcodeValue).toBeNull();
    expect(secondQrMembership.qrPayload).toMatch(/^gym-membership:v1:/);
    expect(secondQrMembership.barcodeValue).toBeNull();
    expect(() => service.reissueBarcode(SYSTEM_ACTOR, firstQrMembership.id)).toThrowError(expect.objectContaining({ code: 'BUSINESS_RULE_VIOLATION' }));

    setMainCodeMode('barcode');
    const barcodeMembership = service.create(SYSTEM_ACTOR, { memberId: firstMember.id, planId: plan.id });
    expect(barcodeMembership.qrPayload).toBeNull();
    expect(barcodeMembership.barcodeValue).toMatch(/^GMB-[A-F0-9]{48}$/);
    expect(barcodeMembership.activeBarcodeId).toEqual(expect.any(String));
    expect(() => service.reissueQr(SYSTEM_ACTOR, barcodeMembership.id)).toThrowError(expect.objectContaining({ code: 'BUSINESS_RULE_VIOLATION' }));
  });

  it('rejects expired, frozen, and unknown barcodes without recording attendance and persists each failed scan', () => {
    handle = createTestDatabase();
    const now = new Date('2026-12-10T12:00:00.000Z');
    const runtime = new ServiceRuntime(handle.db, { now: () => now });
    const membersService = new MembersService(runtime);
    const service = new MembershipsService(runtime);
    const attendanceService = new AttendanceService(runtime);
    const makeMember = (fullName: string, phone: string) => membersService.create(SYSTEM_ACTOR, {
      fullName, fullNameEn: null, phone, phoneAlt: null, email: null, birthDate: null, gender: null,
      address: null, joinDate: '2026-12-10', status: 'active', emergencyContactName: null,
      emergencyContactPhone: null, emergencyContactRelation: null, notes: null,
    });
    const plan = service.createPlan(SYSTEM_ACTOR, {
      code: 'SCAN-MONTHLY', name: 'باقة المسح', nameEn: null, kind: 'monthly', durationDays: null, durationMonths: 1,
      visitCount: null, priceMinor: 50000, taxRateBps: 0, maxFreezeDays: 30, maxFreezesPerTerm: 1, minFreezeDays: 1,
    });
    handle.db.orm.insert(appSettings).values({ key: 'members.code_mode', valueJson: JSON.stringify('barcode'), valueType: 'string', scope: 'printing' }).run();
    const expiredMember = makeMember('عضو منتهي', '01005550001');
    const frozenMember = makeMember('عضو مجمد', '01005550002');
    const expiredMembership = service.create(SYSTEM_ACTOR, { memberId: expiredMember.id, planId: plan.id });
    const frozenMembership = service.create(SYSTEM_ACTOR, { memberId: frozenMember.id, planId: plan.id });
    handle.db.raw.prepare('UPDATE memberships SET start_date = ?, end_date = ?, base_end_date = ? WHERE id = ?').run('2026-12-01', '2026-12-09', '2026-12-09', expiredMembership.id);
    handle.db.orm.insert(membershipFreezes).values({
      id: 'freeze-test-id', membershipId: frozenMembership.id, memberId: frozenMember.id,
      startDate: '2026-12-10', endDate: null, requestedDays: 3, appliedDays: 0, reason: 'اختبار تجميد',
      status: 'active', approvedBy: null, createdBy: null, endedAt: null, createdAt: now.toISOString(),
    }).run();
    const expiredCode = handle.db.orm.select().from(membershipBarcodes).where(eq(membershipBarcodes.membershipId, expiredMembership.id)).get()!.barcodeValue;
    const frozenCode = handle.db.orm.select().from(membershipBarcodes).where(eq(membershipBarcodes.membershipId, frozenMembership.id)).get()!.barcodeValue;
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
