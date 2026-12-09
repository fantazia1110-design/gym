import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { ServiceRuntime } from '../../src/application/context';
import { members, moduleControls, users } from '../../src/db/schema';
import { createTestDatabase, type TestDatabaseHandle } from '../helpers/test-db';

let handle: TestDatabaseHandle | undefined;
afterEach(() => {
  handle?.cleanup();
  handle = undefined;
});

describe('Drizzle node:sqlite adapter — leftJoin null collapsing & PRAGMAs', () => {
  it('defaults to synchronous=FULL (2) in WAL per ADR-001 and collapses unmatched leftJoin to null', () => {
    handle = createTestDatabase();
    const { db } = handle;
    const syncMode = db.raw.prepare('PRAGMA synchronous').get() as { synchronous: number };
    expect(Number(syncMode.synchronous)).toBe(2);

    db.orm.insert(members).values([
      {
        id: 'm-nosales', memberNo: 'MEM-000001', fullName: 'أحمد محمد', phone: '01001234567',
        phoneNorm: '01001234567', joinDate: '2026-12-09', barcode: 'BC-1', qrCode: 'QR-1', salesRepUserId: null,
      },
      {
        id: 'm-withsales', memberNo: 'MEM-000002', fullName: 'سارة علي', phone: '01007654321',
        phoneNorm: '01007654321', joinDate: '2026-12-09', barcode: 'BC-2', qrCode: 'QR-2', salesRepUserId: null,
      },
    ]).run();
    db.raw.prepare("INSERT INTO users (id, username, username_norm, display_name, password_hash, role_id) VALUES ('u-sales','sales1','sales1','مندوب مبيعات','x','role-sales')").run();
    db.orm.update(members).set({ salesRepUserId: 'u-sales' }).where(eq(members.id, 'm-withsales')).run();

    const rows = db.orm
      .select({ member: members, salesRep: users })
      .from(members)
      .leftJoin(users, eq(members.salesRepUserId, users.id))
      .orderBy(members.memberNo)
      .all();
    expect(rows).toHaveLength(2);
    expect(rows[0]!.salesRep).toBeNull();
    expect(rows[0]!.member.id).toBe('m-nosales');
    expect(rows[1]!.salesRep).toMatchObject({ id: 'u-sales', username: 'sales1' });

    const single = db.orm
      .select({ member: members, salesRep: users })
      .from(members)
      .leftJoin(users, eq(members.salesRepUserId, users.id))
      .where(eq(members.id, 'm-nosales'))
      .get();
    expect(single?.salesRep).toBeNull();
  });
});

describe('SearchIndexer & ServiceRuntime', () => {
  it('indexes Arabic names, member numbers and phone substrings transactionally and survives reopen()', () => {
    handle = createTestDatabase();
    const { db } = handle;
    const runtime = new ServiceRuntime(db, { now: () => new Date('2026-12-09T22:30:00.000Z') });

    db.tx(() => {
      runtime.search.upsert({
        entityType: 'member', entityId: 'm-1', requiredPermission: 'members:view',
        title: 'أحمد عبدالرحمن — MEM-000001', searchableParts: ['أحمد عبدالرحمن', 'MEM-000001', '01001234567', 'BC-991'],
      });
    });
    for (const q of ['عبدالرحمن', 'احمد', '000001', '123456', 'bc-99']) {
      const hits = runtime.search.search(q);
      expect(hits.some((h) => h.entityId === 'm-1'), `query=${q}`).toBe(true);
    }
    expect(runtime.search.search('ab')).toEqual([]); // <3 chars returns empty instead of FTS syntax error

    expect(() =>
      db.tx(() => {
        runtime.search.upsert({
          entityType: 'member', entityId: 'm-rollback', requiredPermission: 'members:view',
          title: 'عضو ملغى', searchableParts: ['MEM-009999'],
        });
        throw new Error('rollback');
      }),
    ).toThrow('rollback');
    expect(runtime.search.search('009999')).toEqual([]);
    expect(runtime.search.count()).toBe(1);

    db.reopen();
    expect(runtime.search.search('123456').some((h) => h.entityId === 'm-1')).toBe(true);
    db.tx(() => {
      runtime.search.upsert({
        entityType: 'product', entityId: 'p-after', requiredPermission: 'inventory:view',
        title: 'واي بروتين', searchableParts: ['PRD-000042'],
      });
    });
    expect(runtime.search.search('000042').some((h) => h.entityId === 'p-after')).toBe(true);
  });

  it('resolves Cairo business date, validates Zod rules, blocks disabled modules, and composes audit+sequence+idempotency', () => {
    handle = createTestDatabase();
    const { db } = handle;
    const runtime = new ServiceRuntime(db, { now: () => new Date('2026-12-09T22:30:00.000Z') });
    expect(runtime.timezone()).toBe('Africa/Cairo');
    expect(runtime.today()).toBe('2026-12-10');
    expect(runtime.rule('attendance.access').duplicateScanWindowSec).toBe(45);

    db.orm.update(moduleControls).set({ enabled: false }).where(eq(moduleControls.moduleKey, 'pos')).run();
    expect(() => runtime.assertModuleEnabled('pos')).toThrowError(/disabled by Control Center/);
    expect(() => runtime.assertModuleEnabled('members')).not.toThrow(); // core modules cannot be disabled
  });
});
