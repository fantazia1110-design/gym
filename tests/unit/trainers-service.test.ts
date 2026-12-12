import { afterEach, describe, expect, it } from 'vitest';
import { TrainersService } from '../../src/application/trainers/trainers-service';
import { MembersService } from '../../src/application/members/members-service';
import { ServiceRuntime } from '../../src/application/context';
import { createTestDatabase, type TestDatabaseHandle } from '../helpers/test-db';
import { SYSTEM_ACTOR } from '../../src/security/rbac';
import { trainerMembers } from '../../src/db/schema';
import { eq } from 'drizzle-orm';

let handle: TestDatabaseHandle | null = null;
afterEach(() => { handle?.cleanup(); handle = null; });

describe('TrainersService', () => {
  it('creates, updates, assigns members, and archives a trainer while ending active assignments', () => {
    handle = createTestDatabase();
    const runtime = new ServiceRuntime(handle.db);
    const trainers = new TrainersService(runtime);
    const created = trainers.create(SYSTEM_ACTOR, {
      fullName: 'أحمد مدرب', fullNameEn: 'Ahmed Trainer', phone: '01007776655', email: null,
      hireDate: '2026-12-10', employmentType: 'full_time', specialties: ['قوة', 'لياقة'],
      certifications: null, notes: null, status: 'active',
    });
    expect(created).toMatchObject({ trainerNo: 'TRN-000001', fullName: 'أحمد مدرب', specialties: ['قوة', 'لياقة'], status: 'active' });
    const member = new MembersService(runtime).create(SYSTEM_ACTOR, {
      fullName: 'عضو اختبار', fullNameEn: null, phone: '01001234567', phoneAlt: null, email: null,
      birthDate: null, gender: null, address: null, joinDate: '2026-12-10', status: 'active',
      emergencyContactName: null, emergencyContactPhone: null, emergencyContactRelation: null, notes: null,
    });
    expect(trainers.assignMember(SYSTEM_ACTOR, { trainerId: created.id, memberId: member.id, assignmentType: 'pt' })).toEqual({ assigned: true });
    expect(trainers.list(SYSTEM_ACTOR, { query: 'TRN-000001' }).total).toBe(1);
    const updated = trainers.update(SYSTEM_ACTOR, created.id, {
      fullName: 'أحمد إبراهيم', fullNameEn: 'Ahmed Ibrahim', phone: '01007776655', email: null,
      hireDate: '2026-12-10', employmentType: 'part_time', specialties: ['تأهيل'],
      certifications: null, notes: null, status: 'on_leave',
    });
    expect(updated).toMatchObject({ fullName: 'أحمد إبراهيم', status: 'on_leave', employmentType: 'part_time' });
    const archived = trainers.archive(SYSTEM_ACTOR, created.id, 'انتهاء التعاقد');
    expect(archived.archivedAt).toBeTruthy();
    expect(trainers.list(SYSTEM_ACTOR, {}).total).toBe(0);
    expect(trainers.list(SYSTEM_ACTOR, { includeArchived: true }).total).toBe(1);
    const assignment = handle.db.orm.select().from(trainerMembers).where(eq(trainerMembers.trainerId, created.id)).get();
    expect(assignment?.endedAt).toBeTruthy();
    const restored = trainers.restore(SYSTEM_ACTOR, created.id);
    expect(restored).toMatchObject({ archivedAt: null, status: 'active' });
  });
});
