import { afterEach, describe, expect, it } from 'vitest';
import { PTService } from '../../src/application/pt/pt-service';
import { MembersService } from '../../src/application/members/members-service';
import { TrainersService } from '../../src/application/trainers/trainers-service';
import { ServiceRuntime } from '../../src/application/context';
import { createTestDatabase, type TestDatabaseHandle } from '../helpers/test-db';
import { SYSTEM_ACTOR } from '../../src/security/rbac';
import { auditLogs, ptPackages } from '../../src/db/schema';
import { asc, eq } from 'drizzle-orm';
import { verifyAuditChain } from '../../src/security/audit';

let handle: TestDatabaseHandle | null = null;
afterEach(() => { handle?.cleanup(); handle = null; });

describe('PTService', () => {
  it('creates receivable packages, schedules without collisions, completes and cancels sessions atomically', () => {
    handle = createTestDatabase();
    const runtime = new ServiceRuntime(handle.db, { now: () => new Date('2026-12-10T12:00:00.000Z') });
    const member = new MembersService(runtime).create(SYSTEM_ACTOR, {
      fullName: 'عضو PT', fullNameEn: null, phone: '01006665555', phoneAlt: null, email: null,
      birthDate: null, gender: null, address: null, joinDate: '2026-12-10', status: 'active',
      emergencyContactName: null, emergencyContactPhone: null, emergencyContactRelation: null, notes: null,
    });
    const trainer = new TrainersService(runtime).create(SYSTEM_ACTOR, {
      fullName: 'مدرب PT', fullNameEn: null, phone: '01007776655', email: null, hireDate: '2026-12-10',
      employmentType: 'full_time', specialties: ['قوة'], certifications: null, notes: null, status: 'active',
    });
    const service = new PTService(runtime);
    const pkg = service.createPackage(SYSTEM_ACTOR, { memberId: member.id, trainerId: trainer.id, name: 'باقة ثماني جلسات', totalSessions: 2, priceMinor: 60000, startDate: '2026-12-10' });
    expect(pkg).toMatchObject({ totalSessions: 2, usedSessions: 0, priceMinor: 60000, paidMinor: 0, status: 'active' });
    const first = service.schedule(SYSTEM_ACTOR, { packageId: pkg.id, scheduledStart: '2026-12-11T10:00:00.000Z', durationMinutes: 60 });
    expect(first).toMatchObject({ status: 'scheduled', priceMinor: 30000 });
    expect(() => service.schedule(SYSTEM_ACTOR, { packageId: pkg.id, scheduledStart: '2026-12-11T10:30:00.000Z', durationMinutes: 45 }))
      .toThrowError(expect.objectContaining({ code: 'STATE_CONFLICT' }));
    expect(service.complete(SYSTEM_ACTOR, first.id, 'تم التدريب بنجاح')).toMatchObject({ status: 'completed' });
    const second = service.schedule(SYSTEM_ACTOR, { packageId: pkg.id, scheduledStart: '2026-12-11T11:15:00.000Z', durationMinutes: 45 });
    expect(service.cancel(SYSTEM_ACTOR, second.id, 'طلب العميل إلغاء الموعد')).toMatchObject({ status: 'cancelled' });
    expect(handle.db.orm.select().from(ptPackages).where(eq(ptPackages.id, pkg.id)).get()).toMatchObject({ usedSessions: 1, status: 'active' });
    expect(handle.db.raw.prepare('SELECT kind,total_minor,paid_minor,status FROM invoices WHERE id=?').get(pkg.invoiceId)).toMatchObject({ kind: 'pt', total_minor: 60000, paid_minor: 0, status: 'posted' });
    const audit = handle.db.orm.select().from(auditLogs).orderBy(asc(auditLogs.seq)).all();
    expect(verifyAuditChain(audit)).toMatchObject({ valid: true, checked: 7 });
  });
});
