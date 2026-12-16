import { afterEach, describe, expect, it } from 'vitest';
import { ClassesService } from '../../src/application/classes/classes-service';
import { MembersService } from '../../src/application/members/members-service';
import { TrainersService } from '../../src/application/trainers/trainers-service';
import { ServiceRuntime } from '../../src/application/context';
import { createTestDatabase, type TestDatabaseHandle } from '../helpers/test-db';
import { SYSTEM_ACTOR } from '../../src/security/rbac';
import { auditLogs, classSchedules } from '../../src/db/schema';
import { asc, eq } from 'drizzle-orm';
import { verifyAuditChain } from '../../src/security/audit';

let handle: TestDatabaseHandle | null = null;
afterEach(() => { handle?.cleanup(); handle = null; });

function memberFields(phone: string, fullName: string) {
  return { fullName, fullNameEn: null, phone, phoneAlt: null, email: null, birthDate: null, gender: null,
    address: null, joinDate: '2026-12-10', status: 'active' as const, emergencyContactName: null,
    emergencyContactPhone: null, emergencyContactRelation: null, notes: null };
}

describe('ClassesService', () => {
  it('schedules a class, enforces capacity with a waitlist, prevents duplicate bookings and records attendance', () => {
    handle = createTestDatabase();
    const runtime = new ServiceRuntime(handle.db, { now: () => new Date('2026-12-10T12:00:00.000Z') });
    const members = new MembersService(runtime);
    const firstMember = members.create(SYSTEM_ACTOR, memberFields('01001112223', 'عضو أول'));
    const secondMember = members.create(SYSTEM_ACTOR, memberFields('01004445556', 'عضو ثان'));
    const trainer = new TrainersService(runtime).create(SYSTEM_ACTOR, { fullName: 'مدرب حصص', fullNameEn: null, phone: '01007778889', email: null,
      hireDate: '2026-12-10', employmentType: 'full_time', specialties: [], certifications: null, notes: null, status: 'active' });
    const service = new ClassesService(runtime);
    const cls = service.createClass(SYSTEM_ACTOR, { code: 'YOGA', name: 'يوغا', durationMinutes: 60, capacity: 1, dropInPriceMinor: 10000, trainerId: trainer.id });
    const scheduled = service.schedule(SYSTEM_ACTOR, { classId: cls.id, trainerId: trainer.id, startAt: '2026-12-11T10:00:00.000Z' });
    expect(scheduled).toMatchObject({ className: 'يوغا', capacity: 1, bookedCount: 0 });
    const booking = service.book(SYSTEM_ACTOR, { scheduleId: scheduled.id, memberId: firstMember.id });
    expect(booking).toMatchObject({ status: 'booked', priceMinor: 10000 });
    const waiting = service.book(SYSTEM_ACTOR, { scheduleId: scheduled.id, memberId: secondMember.id });
    expect(waiting).toMatchObject({ status: 'waitlist', waitlistPosition: 1 });
    expect(() => service.book(SYSTEM_ACTOR, { scheduleId: scheduled.id, memberId: firstMember.id })).toThrowError(expect.objectContaining({ code: 'STATE_CONFLICT' }));
    expect(service.markAttendance(SYSTEM_ACTOR, booking.id)).toMatchObject({ status: 'attended' });
    expect(handle.db.orm.select().from(classSchedules).where(eq(classSchedules.id, scheduled.id)).get()).toMatchObject({ bookedCount: 1, attendedCount: 1 });
    expect(service.bookings(SYSTEM_ACTOR, scheduled.id)).toHaveLength(2);
    const audit = handle.db.orm.select().from(auditLogs).orderBy(asc(auditLogs.seq)).all();
    expect(verifyAuditChain(audit)).toMatchObject({ valid: true, checked: 8 });
  });
});
