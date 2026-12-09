import { afterEach, describe, expect, it } from 'vitest';
import { asc } from 'drizzle-orm';
import { type Options, hash as argonHash } from '@node-rs/argon2';
import { AppError } from '../../src/shared/errors';
import { auditLogs, idempotencyKeys } from '../../src/db/schema';
import { createTestDatabase, type TestDatabaseHandle } from '../helpers/test-db';
import {
  assertStrongPassword,
  hashPassword,
  passwordNeedsRehash,
  validatePasswordStrength,
  verifyPassword,
} from '../../src/security/password';
import {
  generateRecoveryKey,
  hashRecoveryKey,
  normalizeRecoveryKey,
  verifyRecoveryKey,
} from '../../src/security/recovery';
import {
  SYSTEM_ACTOR,
  computeEffectivePermissions,
  hasPermission,
  requireAnyPermission,
  requirePermission,
  type Actor,
} from '../../src/security/rbac';
import { verifyAuditChain, writeAudit } from '../../src/security/audit';
import { runIdempotent } from '../../src/security/idempotency';
import { nextNumber } from '../../src/security/sequences';

let handle: TestDatabaseHandle | undefined;
afterEach(() => {
  handle?.cleanup();
  handle = undefined;
});

describe('Security primitives — Argon2id, password policy & owner recovery', () => {
  it('hashes with Argon2id, never stores plaintext, verifies correctly and detects legacy params', async () => {
    const password = 'V3ry!Str0ng#Gym_2026';
    const encoded = await hashPassword(password);
    expect(encoded.startsWith('$argon2id$v=19$m=19456,t=2,p=1$')).toBe(true);
    expect(encoded).not.toContain(password);
    expect(await verifyPassword(encoded, password)).toBe(true);
    expect(await verifyPassword(encoded, `${password}!`)).toBe(false);
    expect(await verifyPassword('not-a-hash', password)).toBe(false);
    expect(passwordNeedsRehash(encoded)).toBe(false);
    expect(passwordNeedsRehash('$argon2i$v=19$m=4096,t=2,p=1$abcd$abcd')).toBe(true);
    const weakParams = await argonHash(password, { algorithm: 2 as Options['algorithm'], memoryCost: 4096, timeCost: 1, parallelism: 1 });
    expect(await verifyPassword(weakParams, password)).toBe(true);
    expect(passwordNeedsRehash(weakParams)).toBe(true);
    const second = await hashPassword(password);
    expect(second).not.toBe(encoded); // random salt per hash
  });

  it('enforces length, character classes, common-password and contextual checks', () => {
    expect(validatePasswordStrength('short')).not.toHaveLength(0);
    expect(validatePasswordStrength('Password123!', { username: 'owner' })).not.toHaveLength(0);
    expect(
      validatePasswordStrength('OwnerGym#2026!', { username: 'owner', gymName: 'Owner Gym' }).some((i) => /username, name, or gym/i.test(i.message)),
    ).toBe(true);
    expect(validatePasswordStrength('Qwerty123456!')).not.toHaveLength(0);
    expect(validatePasswordStrength('Abcdef12345!')).not.toHaveLength(0);
    expect(validatePasswordStrength('N7#kQ9!vR2#mX4')).toEqual([]);
    expect(() => assertStrongPassword('weak')).toThrowError(AppError);
  });

  it('issues 128-bit formatted recovery keys, normalizes O/I/L and separators, and verifies only the right key', async () => {
    const key = generateRecoveryKey();
    expect(key).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}(?:-[0-9A-HJKMNP-TV-Z]{5}){3}-[0-9A-HJKMNP-TV-Z]{6}$/);
    const stored = await hashRecoveryKey(key);
    expect(stored).not.toContain(key.slice(0, 5));
    expect(await verifyRecoveryKey(stored, ` ${key.toLowerCase()} `)).toBe(true);
    const withAmbiguous = key.replace(/0/g, 'O').replace(/1/g, 'l').replace(/-/g, ' ');
    expect(normalizeRecoveryKey(withAmbiguous)).toBe(key);
    expect(await verifyRecoveryKey(stored, withAmbiguous)).toBe(true);
    expect(await verifyRecoveryKey(stored, generateRecoveryKey())).toBe(false);
    expect(await verifyRecoveryKey(stored, 'bad-key')).toBe(false);
    expect(await verifyRecoveryKey(null, key)).toBe(false);
  });
});

describe('Security primitives — RBAC, hash-chained audit, idempotency & sequences', () => {
  it('applies role + allow + deny with deny precedence and enforces service-level permission checks', () => {
    const perms = computeEffectivePermissions(
      ['members:view', 'finance:view'],
      [
        { permissionKey: 'finance:refund', effect: 'allow' },
        { permissionKey: 'finance:view', effect: 'deny' },
        { permissionKey: 'finance:refund', effect: 'deny' },
      ],
    );
    expect(perms.has('members:view')).toBe(true);
    expect(perms.has('finance:view')).toBe(false);
    expect(perms.has('finance:refund')).toBe(false);
    const actor: Actor = {
      userId: 'u-rec', username: 'rec', displayName: 'استقبال', roleId: 'role-receptionist', roleKey: 'receptionist',
      permissions: perms, sessionId: 's1', source: 'ui',
    };
    expect(() => requirePermission(actor, 'members:view')).not.toThrow();
    expect(() => requirePermission(actor, 'finance:refund')).toThrowError(/Permission denied/);
    expect(() => requireAnyPermission(actor, ['finance:view', 'members:view'])).not.toThrow();
    expect(() => requirePermission(null, 'members:view')).toThrowError(/Sign in is required/);
    expect(hasPermission(SYSTEM_ACTOR, 'backups:restore')).toBe(true);
  });

  it('writes hash-chained redacted audit rows inside transactions and verifies chain integrity', () => {
    handle = createTestDatabase();
    const { db } = handle;
    db.raw.prepare("INSERT INTO users (id, username, username_norm, display_name, password_hash, role_id) VALUES ('u1','owner','owner','مالك','argon2-secret','role-owner')").run();
    const actor: Actor = {
      userId: 'u1', username: 'owner', displayName: 'مالك', roleId: 'role-owner', roleKey: 'owner',
      permissions: new Set(), sessionId: 'sess-1', source: 'ui',
    };
    db.tx((tx) => {
      writeAudit(tx, {
        actor, action: 'users.update', entityType: 'user', entityId: 'u2',
        before: { displayName: 'قديم', password: 'OldSecret!123', nested: { accessToken: 'tok-1' } },
        after: { displayName: 'جديد', passwordHash: '$argon2id$v=19$xxxx', reason: 'تحديث' },
      });
      writeAudit(tx, { actor, action: 'auth.login', entityType: 'session', entityId: 'sess-1' });
    });
    const rows = db.orm.select().from(auditLogs).orderBy(asc(auditLogs.seq)).all();
    expect(rows).toHaveLength(2);
    expect(rows[0]!.prevHash).toBeNull();
    expect(rows[1]!.prevHash).toBe(rows[0]!.entryHash);
    expect(rows[0]!.beforeJson).not.toContain('OldSecret');
    expect(rows[0]!.beforeJson).not.toContain('tok-1');
    expect(rows[0]!.afterJson).not.toContain('$argon2id');
    expect(verifyAuditChain(rows)).toEqual({ valid: true, checked: 2 });
    const tampered = rows.map((r, i) => (i === 1 ? { ...r, action: 'auth.logout' } : r));
    expect(verifyAuditChain(tampered)).toMatchObject({ valid: false, brokenAtSeq: 2 });

    // Rolled-back transaction leaves no audit row behind.
    expect(() =>
      db.tx((tx) => {
        writeAudit(tx, { actor, action: 'finance.pay', entityType: 'payment', entityId: 'p-rollback' });
        throw new Error('rollback');
      }),
    ).toThrow('rollback');
    expect(db.orm.select().from(auditLogs).all()).toHaveLength(2);
  });

  it('replays identical idempotent requests once, rejects payload conflicts, and rolls back key with failed business write', () => {
    handle = createTestDatabase();
    const { db } = handle;
    let executions = 0;
    const payload = { memberId: 'm1', amountMinor: 5000, tender: { method: 'cash' } };
    const first = db.tx((tx) =>
      runIdempotent(tx, { operation: 'payments.create', key: 'key-0001', payload }, () => {
        executions += 1;
        return { value: { paymentId: 'p1', amountMinor: 5000 }, entityId: 'p1' };
      }),
    );
    const reordered = { tender: { method: 'cash' }, amountMinor: 5000, memberId: 'm1' };
    const replay = db.tx((tx) =>
      runIdempotent(tx, { operation: 'payments.create', key: 'key-0001', payload: reordered }, () => {
        executions += 1;
        return { value: { paymentId: 'p2', amountMinor: 5000 }, entityId: 'p2' };
      }),
    );
    expect(first).toEqual(replay);
    expect(executions).toBe(1);
    expect(() =>
      db.tx((tx) =>
        runIdempotent(tx, { operation: 'payments.create', key: 'key-0001', payload: { ...payload, amountMinor: 6000 } }, () => {
          executions += 1;
          return { paymentId: 'p3' };
        }),
      ),
    ).toThrowError(/different request payload/);
    expect(executions).toBe(1);

    expect(() =>
      db.tx((tx) => {
        runIdempotent(tx, { operation: 'payments.create', key: 'key-fail-01', payload }, () => {
          throw new AppError('INSUFFICIENT_FUNDS', 'Not enough cash');
        });
      }),
    ).toThrow(/Not enough cash/);
    expect(db.orm.select().from(idempotencyKeys).all()).toHaveLength(1);
    // Retrying after fixing the underlying condition is allowed because failed tx did not persist the key.
    const recovered = db.tx((tx) => runIdempotent(tx, { operation: 'payments.create', key: 'key-fail-01', payload }, () => ({ paymentId: 'p9' })));
    expect(recovered).toEqual({ paymentId: 'p9' });
  });

  it('allocates gapless committed sequence numbers and rolls back uncommitted increments', () => {
    handle = createTestDatabase();
    const { db } = handle;
    const a = db.tx((tx) => nextNumber(tx, 'member_no'));
    expect(a).toBe('MEM-000001');
    expect(() =>
      db.tx((tx) => {
        expect(nextNumber(tx, 'member_no')).toBe('MEM-000002');
        throw new Error('abort');
      }),
    ).toThrow('abort');
    const c = db.tx((tx) => nextNumber(tx, 'member_no'));
    expect(c).toBe('MEM-000002');
  });
});
