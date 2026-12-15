import { afterEach, describe, expect, it } from 'vitest';
import { MembersService } from '../../src/application/members/members-service';
import { MembershipsService } from '../../src/application/memberships/memberships-service';
import { ServiceRuntime } from '../../src/application/context';
import { createTestDatabase, type TestDatabaseHandle } from '../helpers/test-db';
import { verifyAuditChain } from '../../src/security/audit';
import { SYSTEM_ACTOR } from '../../src/security/rbac';
import { auditLogs, cashboxes, paymentMethods } from '../../src/db/schema';
import { FinanceService } from '../../src/application/finance/finance-service';
import { TrainersService } from '../../src/application/trainers/trainers-service';
import { PTService } from '../../src/application/pt/pt-service';
import { asc } from 'drizzle-orm';

let handle: TestDatabaseHandle | null = null;
afterEach(() => {
  handle?.cleanup();
  handle = null;
});

const fields = {
  fullName: 'مريم حسن', fullNameEn: 'Mariam Hassan', phone: '01001234567', phoneAlt: null,
  email: 'Mariam@Example.com', birthDate: '1998-05-20', gender: 'female' as const,
  address: 'الجيزة', joinDate: '2026-12-10', status: 'active' as const,
  emergencyContactName: 'حسن', emergencyContactPhone: '01005554444', emergencyContactRelation: 'أب',
  notes: 'اختبار عضو',
};

describe('MembersService', () => {
  it('creates searchable members, updates details, and archives/restores without deleting their history', () => {
    handle = createTestDatabase();
    const service = new MembersService(new ServiceRuntime(handle.db));

    const created = service.create(SYSTEM_ACTOR, fields);
    expect(created).toMatchObject({ memberNo: 'MEM-000001', fullName: 'مريم حسن', phone: '01001234567', email: 'mariam@example.com', status: 'active' });
    expect(handle.db.raw.prepare('SELECT count(*) AS count FROM members').get()).toMatchObject({ count: 1 });
    expect(handle.db.raw.prepare('SELECT count(*) AS count FROM global_search_fts WHERE entity_type = \'member\'').get()).toMatchObject({ count: 1 });

    const found = service.list(SYSTEM_ACTOR, { query: '01001234567' });
    expect(found).toMatchObject({ total: 1, rows: [{ id: created.id, fullName: 'مريم حسن' }] });

    const updated = service.update(SYSTEM_ACTOR, created.id, { ...fields, fullName: 'مريم حسن علي', status: 'vip', barcode: 'CARD-MARIAM-001' });
    expect(updated).toMatchObject({ fullName: 'مريم حسن علي', status: 'vip', barcode: 'CARD-MARIAM-001' });
    expect(service.list(SYSTEM_ACTOR, { query: 'CARD-MARIAM-001' })).toMatchObject({ total: 1, rows: [{ id: created.id, barcode: 'CARD-MARIAM-001' }] });
    expect(() => service.create(SYSTEM_ACTOR, { ...fields, barcode: 'CARD-MARIAM-001', phone: '01009990000' })).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    const archived = service.archive(SYSTEM_ACTOR, created.id, 'طلب العضو إيقاف الملف');
    expect(archived.archivedAt).toBeTruthy();
    expect(service.list(SYSTEM_ACTOR, {}).total).toBe(0);
    expect(service.list(SYSTEM_ACTOR, { includeArchived: true }).total).toBe(1);
    expect(handle.db.raw.prepare('SELECT count(*) AS count FROM global_search_fts WHERE entity_type = \'member\'').get()).toMatchObject({ count: 0 });

    const restored = service.restore(SYSTEM_ACTOR, created.id);
    expect(restored).toMatchObject({ id: created.id, fullName: 'مريم حسن علي', status: 'vip', archivedAt: null });
    expect(service.list(SYSTEM_ACTOR, { query: 'MEM-000001' }).total).toBe(1);
    expect(handle.db.raw.prepare('SELECT count(*) AS count FROM members').get()).toMatchObject({ count: 1 });

    const audit = handle.db.orm.select().from(auditLogs).orderBy(asc(auditLogs.seq)).all();
    expect(verifyAuditChain(audit)).toMatchObject({ valid: true, checked: 4 });
  });

  it('permanently deletes a member with no linked operational history and retains a deletion audit event', () => {
    handle = createTestDatabase();
    const service = new MembersService(new ServiceRuntime(handle.db));
    const created = service.create(SYSTEM_ACTOR, fields);

    expect(service.delete(SYSTEM_ACTOR, created.id)).toEqual({ deleted: true });
    expect(handle.db.raw.prepare('SELECT count(*) AS count FROM members').get()).toMatchObject({ count: 0 });
    expect(handle.db.raw.prepare("SELECT count(*) AS count FROM global_search_fts WHERE entity_type = 'member'").get()).toMatchObject({ count: 0 });
    const deletionAudit = handle.db.raw.prepare("SELECT action, entity_id AS entityId FROM audit_logs WHERE action = 'members.delete'").get();
    expect(deletionAudit).toMatchObject({ action: 'members.delete', entityId: created.id });
    const audit = handle.db.orm.select().from(auditLogs).orderBy(asc(auditLogs.seq)).all();
    expect(verifyAuditChain(audit)).toMatchObject({ valid: true, checked: 1 });
  });

  it('reuses a permanently deleted member number before advancing the sequence', () => {
    handle = createTestDatabase();
    const service = new MembersService(new ServiceRuntime(handle.db));
    const first = service.create(SYSTEM_ACTOR, fields);
    const second = service.create(SYSTEM_ACTOR, { ...fields, fullName: 'أحمد حسن', phone: '01002223344' });

    expect(first.memberNo).toBe('MEM-000001');
    expect(second.memberNo).toBe('MEM-000002');
    expect(service.delete(SYSTEM_ACTOR, second.id)).toEqual({ deleted: true });

    const replacement = service.create(SYSTEM_ACTOR, { ...fields, fullName: 'عضو بديل', phone: '01003334455' });
    expect(replacement.memberNo).toBe(second.memberNo);
    expect(handle.db.raw.prepare('SELECT next_value AS nextValue FROM sequences WHERE name = ?').get('member_no')).toMatchObject({ nextValue: 3 });
  });

  it('deletes a member with a sold membership, invoice, barcode and audit history', () => {
    handle = createTestDatabase();
    const runtime = new ServiceRuntime(handle.db);
    const members = new MembersService(runtime);
    const memberships = new MembershipsService(runtime);
    const member = members.create(SYSTEM_ACTOR, fields);
    const plan = memberships.createPlan(SYSTEM_ACTOR, {
      code: 'DELETE-PLAN', name: 'Deletion regression plan', nameEn: null, kind: 'monthly', durationDays: null,
      durationMonths: 1, visitCount: null, priceMinor: 25000, taxRateBps: 0, maxFreezeDays: 0,
      maxFreezesPerTerm: 0, minFreezeDays: 1,
    });
    const membership = memberships.create(SYSTEM_ACTOR, { memberId: member.id, planId: plan.id });
    handle.db.orm.insert(cashboxes).values({ id: 'delete-member-cashbox', code: 'delete-member', name: 'Delete test cashbox', currencyCode: 'EGP' }).run();
    const paymentMethod = handle.db.orm.select().from(paymentMethods).get()!;
    new FinanceService(runtime).collectInvoice(SYSTEM_ACTOR, { invoiceId: membership.invoiceId, cashboxId: 'delete-member-cashbox', paymentMethodId: paymentMethod.id, amountMinor: 5000, paidAtDate: '2026-12-10' });
    const trainer = new TrainersService(runtime).create(SYSTEM_ACTOR, { fullName: 'مدرب الحذف', fullNameEn: null, phone: '01008887776', email: null, hireDate: '2026-12-10', employmentType: 'full_time', specialties: [], certifications: null, notes: null, status: 'active' });
    const ptService = new PTService(runtime);
    const ptPackage = ptService.createPackage(SYSTEM_ACTOR, { memberId: member.id, trainerId: trainer.id, name: 'باقة مرتبطة بالعضو', totalSessions: 2, priceMinor: 40000, startDate: '2026-12-10' });
    const ptSession = ptService.schedule(SYSTEM_ACTOR, { packageId: ptPackage.id, scheduledStart: '2026-12-20T10:00:00.000Z', durationMinutes: 60 });
    handle.db.raw.exec(`CREATE TABLE a_dependent_member_records (
      id TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members, parent_record_id TEXT NOT NULL REFERENCES z_parent_member_records(id)
    )`);
    handle.db.raw.exec('CREATE TABLE z_parent_member_records (id TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members)');
    handle.db.raw.exec('CREATE TABLE legacy_member_links (id TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members)');
    handle.db.raw.prepare('INSERT INTO legacy_member_links (id, member_id) VALUES (?, ?)').run('legacy-link-1', member.id);
    handle.db.raw.prepare('INSERT INTO z_parent_member_records (id, member_id) VALUES (?, ?)').run('parent-link-1', member.id);
    handle.db.raw.prepare('INSERT INTO a_dependent_member_records (id, member_id, parent_record_id) VALUES (?, ?, ?)').run('dependent-link-1', member.id, 'parent-link-1');

    expect(() => members.delete(SYSTEM_ACTOR, member.id)).not.toThrow();
    expect(handle.db.raw.prepare('SELECT count(*) AS count FROM members WHERE id = ?').get(member.id)).toMatchObject({ count: 0 });
    expect(handle.db.raw.prepare('SELECT count(*) AS count FROM memberships WHERE member_id = ?').get(member.id)).toMatchObject({ count: 0 });
    expect(handle.db.raw.prepare('SELECT count(*) AS count FROM invoices WHERE id = ?').get(membership.invoiceId)).toMatchObject({ count: 0 });
    expect(handle.db.raw.prepare('SELECT count(*) AS count FROM pt_sessions WHERE id = ?').get(ptSession.id)).toMatchObject({ count: 0 });
    expect(handle.db.raw.prepare('SELECT count(*) AS count FROM pt_packages WHERE id = ?').get(ptPackage.id)).toMatchObject({ count: 0 });
    expect(handle.db.raw.prepare('SELECT count(*) AS count FROM legacy_member_links WHERE member_id = ?').get(member.id)).toMatchObject({ count: 0 });
    expect(handle.db.raw.prepare('SELECT count(*) AS count FROM a_dependent_member_records').get()).toMatchObject({ count: 0 });
    expect(handle.db.raw.prepare('SELECT count(*) AS count FROM z_parent_member_records').get()).toMatchObject({ count: 0 });
    expect(handle.db.raw.prepare("SELECT count(*) AS count FROM audit_logs WHERE entity_id = ? AND action <> 'members.delete'").get(member.id)).toMatchObject({ count: 0 });
    const audit = handle.db.orm.select().from(auditLogs).orderBy(asc(auditLogs.seq)).all();
    expect(verifyAuditChain(audit).valid).toBe(true);
  });

  it('deletes linked records but preserves independent member profiles that referred to the deleted member', () => {
    handle = createTestDatabase();
    const service = new MembersService(new ServiceRuntime(handle.db));
    const member = service.create(SYSTEM_ACTOR, fields);
    const referrer = service.create(SYSTEM_ACTOR, { ...fields, fullName: 'أحمد حسن', phone: '01002223344' });
    handle.db.raw.prepare('UPDATE members SET referred_by_member_id = ? WHERE id = ?').run(member.id, referrer.id);

    expect(service.delete(SYSTEM_ACTOR, member.id)).toEqual({ deleted: true });
    expect(handle.db.raw.prepare('SELECT count(*) AS count FROM members').get()).toMatchObject({ count: 1 });
    expect(handle.db.raw.prepare('SELECT referred_by_member_id AS referredBy FROM members WHERE id = ?').get(referrer.id)).toMatchObject({ referredBy: null });
    expect(handle.db.raw.prepare("SELECT count(*) AS count FROM global_search_fts WHERE entity_type = 'member'").get()).toMatchObject({ count: 1 });
    const audit = handle.db.orm.select().from(auditLogs).orderBy(asc(auditLogs.seq)).all();
    expect(verifyAuditChain(audit).valid).toBe(true);
  });

  it('builds a complete member profile with lifetime attendance totals and paged visit history', () => {
    handle = createTestDatabase();
    const service = new MembersService(new ServiceRuntime(handle.db));
    const member = service.create(SYSTEM_ACTOR, fields);
    handle.db.raw.prepare(`INSERT INTO attendance (id, member_id, check_in_at, check_out_at, business_date, method, duration_minutes)
      VALUES (?, ?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?, ?)`)
      .run('attendance-profile-1', member.id, '2026-12-08T10:00:00.000Z', '2026-12-08T11:00:00.000Z', '2026-12-08', 'qr', 60,
        'attendance-profile-2', member.id, '2026-12-08T12:00:00.000Z', '2026-12-08T12:30:00.000Z', '2026-12-08', 'barcode', 30);

    const profile = service.profile(SYSTEM_ACTOR, member.id, { attendanceLimit: 1 });
    expect(profile.member).toMatchObject({ id: member.id, fullName: 'مريم حسن' });
    expect(profile.attendanceSummary).toMatchObject({ checkIns: 2, attendedDays: 1, totalMinutes: 90 });
    expect(profile.attendance).toMatchObject({ total: 2, limit: 1, rows: [{ memberId: member.id }] });
    expect(profile.permissions).toEqual({ memberships: true, attendance: true, finance: true, coaching: true, classes: true, pt: true });
  });

  it('summarizes attendance and recorded absence days overall and within the active membership', () => {
    handle = createTestDatabase();
    const runtime = new ServiceRuntime(handle.db, { now: () => new Date('2026-12-15T12:00:00.000Z') });
    const service = new MembersService(runtime);
    const member = service.create(SYSTEM_ACTOR, fields);
    handle.db.raw.prepare(`INSERT INTO membership_plans (id, code, name, kind, duration_days, price_minor, currency_code)
      VALUES ('plan-attendance', 'ATTENDANCE', 'Attendance plan', 'monthly', 30, 10000, 'EGP')`).run();
    handle.db.raw.prepare(`INSERT INTO memberships (id, membership_no, member_id, plan_id, start_date, end_date, base_end_date, lifecycle)
      VALUES ('membership-attendance', 'SUB-ATTENDANCE', ?, 'plan-attendance', '2026-12-10', '2026-12-31', '2026-12-31', 'active')`).run(member.id);
    handle.db.raw.prepare(`INSERT INTO attendance (id, member_id, check_in_at, check_out_at, business_date, method, duration_minutes)
      VALUES ('att-1', ?, '2026-12-10T08:00:00.000Z', '2026-12-10T08:45:00.000Z', '2026-12-10', 'qr', 45),
        ('att-2', ?, '2026-12-10T13:00:00.000Z', '2026-12-10T13:30:00.000Z', '2026-12-10', 'qr', 30),
        ('att-3', ?, '2026-12-11T08:00:00.000Z', '2026-12-11T08:45:00.000Z', '2026-12-11', 'qr', 45)`)
      .run(member.id, member.id, member.id);
    handle.db.raw.prepare(`INSERT INTO trainers (id, trainer_no, full_name, phone, hire_date)
      VALUES ('trainer-attendance', 'TR-ATTENDANCE', 'Trainer', '01005550000', '2026-01-01')`).run();
    handle.db.raw.prepare(`INSERT INTO pt_sessions (id, member_id, trainer_id, scheduled_start, scheduled_end, duration_minutes, status)
      VALUES ('pt-miss-1', ?, 'trainer-attendance', '2026-12-11T09:00:00.000Z', '2026-12-11T10:00:00.000Z', 60, 'no_show'),
        ('pt-miss-2', ?, 'trainer-attendance', '2026-12-11T11:00:00.000Z', '2026-12-11T12:00:00.000Z', 60, 'no_show'),
        ('pt-miss-3', ?, 'trainer-attendance', '2026-12-12T09:00:00.000Z', '2026-12-12T10:00:00.000Z', 60, 'no_show')`)
      .run(member.id, member.id, member.id);

    const profile = service.profile(SYSTEM_ACTOR, member.id);
    expect(profile.attendanceSummary).toMatchObject({ attendedDays: 2, checkIns: 3, ptNoShows: 3, recordedNoShowDays: 2 });
    expect(profile.currentMembershipAttendance).toEqual({ membershipId: 'membership-attendance', startDate: '2026-12-10', endDate: '2026-12-31', attendedDays: 2, recordedNoShowDays: 2 });
  });

  it('keeps profile sections limited to the viewer permissions', () => {
    handle = createTestDatabase();
    const service = new MembersService(new ServiceRuntime(handle.db));
    const member = service.create(SYSTEM_ACTOR, fields);
    const viewer = { ...SYSTEM_ACTOR, permissions: new Set<string>(['members:view']) };

    const profile = service.profile(viewer, member.id);
    expect(profile.permissions).toEqual({ memberships: false, attendance: false, finance: false, coaching: false, classes: false, pt: false });
    expect(profile.memberships).toEqual([]);
    expect(profile.financeTotals).toEqual([]);
    expect(profile.attendance.rows).toEqual([]);
    expect(profile.currentMembershipAttendance).toBeNull();
    expect(profile.attendanceSummary.recordedNoShowDays).toBe(0);
  });

  it('removes member notes along with the member and keeps the audit hash chain valid', () => {
    handle = createTestDatabase();
    const service = new MembersService(new ServiceRuntime(handle.db));
    const member = service.create(SYSTEM_ACTOR, fields);
    handle.db.raw.prepare('INSERT INTO member_notes (id, member_id, note) VALUES (?, ?, ?)').run('note-for-member', member.id, 'ملاحظة مرتبطة');
    handle.db.raw.prepare(`INSERT INTO attendance (id, member_id, check_in_at, check_out_at, business_date, method, duration_minutes)
      VALUES ('attendance-for-member', ?, '2026-12-10T08:00:00.000Z', '2026-12-10T09:00:00.000Z', '2026-12-10', 'qr', 60)`).run(member.id);

    expect(service.delete(SYSTEM_ACTOR, member.id)).toEqual({ deleted: true });
    expect(handle.db.raw.prepare('SELECT count(*) AS count FROM member_notes WHERE member_id = ?').get(member.id)).toMatchObject({ count: 0 });
    expect(handle.db.raw.prepare('SELECT count(*) AS count FROM attendance WHERE member_id = ?').get(member.id)).toMatchObject({ count: 0 });
    expect(handle.db.raw.prepare('SELECT count(*) AS count FROM members WHERE id = ?').get(member.id)).toMatchObject({ count: 0 });
    const audit = handle.db.orm.select().from(auditLogs).orderBy(asc(auditLogs.seq)).all();
    expect(verifyAuditChain(audit)).toMatchObject({ valid: true, checked: 1 });
  });

  it('enforces permission checks in the application service', () => {
    handle = createTestDatabase();
    const service = new MembersService(new ServiceRuntime(handle.db));
    const restrictedActor = { ...SYSTEM_ACTOR, userId: 'restricted-user', roleKey: 'trainer', permissions: new Set<string>() };
    expect(() => service.list(restrictedActor, {})).toThrowError(expect.objectContaining({ code: 'FORBIDDEN' }));
  });

  it('rejects invalid phone numbers before writing a record', () => {
    handle = createTestDatabase();
    const service = new MembersService(new ServiceRuntime(handle.db));
    expect(() => service.create(SYSTEM_ACTOR, { ...fields, phone: '12' })).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
    expect(handle.db.raw.prepare('SELECT count(*) AS count FROM members').get()).toMatchObject({ count: 0 });
  });
});
