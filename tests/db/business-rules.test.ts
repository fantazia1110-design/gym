import { afterEach, describe, expect, it } from 'vitest';
import { BusinessRulesService } from '../../src/application/business-rules';
import { ServiceRuntime } from '../../src/application/context';
import { BUSINESS_RULES } from '../../src/shared/settings/policies';
import { SYSTEM_ACTOR, type Actor } from '../../src/security/rbac';
import { createTestDatabase, type TestDatabaseHandle } from '../helpers/test-db';

let handle: TestDatabaseHandle | undefined;
afterEach(() => {
  handle?.cleanup();
  handle = undefined;
});

const owner: Actor = {
  userId: 'u-owner', username: 'owner', displayName: 'مالك', roleId: 'role-owner', roleKey: 'owner',
  permissions: new Set(), sessionId: null, source: 'test',
};

function ensureActors(db: TestDatabaseHandle['db']): void {
  db.raw.prepare("INSERT INTO users (id, username, username_norm, display_name, password_hash, role_id) VALUES ('u-owner','owner','owner','مالك','x','role-owner')").run();
}
const reception: Actor = {
  userId: 'u-rec', username: 'rec', displayName: 'استقبال', roleId: 'role-receptionist', roleKey: 'receptionist',
  permissions: new Set(['control:view']), sessionId: null, source: 'test',
};

describe('BusinessRulesService — versioned, Zod-validated, mandatory-reason updates', () => {
  it('lists defaults with ar/en metadata and requires control:update plus reason', () => {
    handle = createTestDatabase();
    ensureActors(handle.db);
    const service = new BusinessRulesService(new ServiceRuntime(handle.db));
    const all = service.list(owner);
    expect(all.length).toBe(Object.keys(BUSINESS_RULES).length);
    expect(all.every((r) => r.isDefault && r.version === 1 && r.nameAr && r.nameEn)).toBe(true);

    expect(() => service.update(reception, 'attendance.access', { duplicateScanWindowSec: 60 }, { reason: 'منع التكرار عند البوابة' })).toThrow(/Permission denied/);
    expect(() => service.update(owner, 'attendance.access', { duplicateScanWindowSec: 60 }, { reason: '   ' })).toThrow(/documented reason/);
    expect(() => service.update(owner, 'attendance.access', { duplicateScanWindowSec: 60 }, { reason: 'abc' })).toThrow(/documented reason/);
    expect(() => service.update(SYSTEM_ACTOR, 'attendance.access', { duplicateScanWindowSec: 60 }, { reason: 'ضبط نافذة المسح المكرر' })).not.toThrow();
  });

  it('validates Zod ranges, unknown keys, cross-field freeze consistency, optimistic version and no-op updates', () => {
    handle = createTestDatabase();
    ensureActors(handle.db);
    const runtime = new ServiceRuntime(handle.db);
    const service = new BusinessRulesService(runtime);

    expect(() => service.update(owner, 'attendance.access', { duplicateScanWindowSec: 9999 }, { reason: 'قيمة خارج النطاق المسموح' })).toThrow(/Invalid value/);
    expect(() =>
      service.update(owner, 'attendance.access', { unknownField: true } as never, { reason: 'مفتاح غير معروف' }),
    ).toThrow(/Unknown field/);
    expect(() =>
      service.update(owner, 'membership.freeze', { minDays: 20, maxDaysPerFreeze: 10 }, { reason: 'اختبار اتساق حدود التجميد' }),
    ).toThrow(/at least the minimum/);

    const v2 = service.update(owner, 'attendance.access', { duplicateScanWindowSec: 60 }, { reason: 'تقليل التكرار عند الذروة', expectedVersion: 1, idempotencyKey: 'rule-att-01' });
    expect(v2.changed).toBe(true);
    expect(v2.view.version).toBe(2);
    expect(v2.view.isDefault).toBe(false);
    expect(runtime.rule('attendance.access').duplicateScanWindowSec).toBe(60);

    const replay = service.update(owner, 'attendance.access', { duplicateScanWindowSec: 60 }, { reason: 'تقليل التكرار عند الذروة', expectedVersion: 1, idempotencyKey: 'rule-att-01' });
    expect(replay.view.version).toBe(2);

    const noop = service.update(owner, 'attendance.access', { duplicateScanWindowSec: 60 }, { reason: 'نفس القيمة دون تغيير فعلي' });
    expect(noop.changed).toBe(false);
    expect(noop.view.version).toBe(2);

    expect(() =>
      service.update(owner, 'attendance.access', { duplicateScanWindowSec: 90 }, { reason: 'تعديل متزامن بإصدار قديم', expectedVersion: 1 }),
    ).toThrow(/expected v1, current v2/);

    const reset = service.reset(owner, 'attendance.access', { reason: 'العودة إلى الافتراضي المعتمد', expectedVersion: 2 });
    expect(reset.changed).toBe(true);
    expect(reset.view.version).toBe(3);
    expect(reset.view.isDefault).toBe(true);

    const hist = service.history(owner, 'attendance.access');
    // v1 seed + v2 update + v3 reset (no-op did not create a version).
    expect(hist.map((h) => h.version)).toEqual([3, 2, 1]);
    expect(hist[1]).toMatchObject({ reason: 'تقليل التكرار عند الذروة' });
    expect((hist[1]!.before as { duplicateScanWindowSec: number }).duplicateScanWindowSec).toBe(45);
    expect((hist[1]!.after as { duplicateScanWindowSec: number }).duplicateScanWindowSec).toBe(60);
  });
});
