import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import { createMainServices, type MainServices } from '../../src/main/service-container';
import { resolveRuntimePaths } from '../../src/main/runtime-paths';
import { AuthService, fingerprintSessionToken } from '../../src/application/auth/auth-service';
import type { RememberedSessionVault } from '../../src/main/remembered-session-vault';
import { auditLogs, sessions, userPermissions, users } from '../../src/db/schema';
import { AppError } from '../../src/shared/errors';
import { hashPassword } from '../../src/security/password';
import { verifyRecoveryKey } from '../../src/security/recovery';
import { verifyAuditChain } from '../../src/security/audit';
import { requirePermission } from '../../src/security/rbac';
import {
  TEST_NEW_OWNER_PASSWORD,
  TEST_OWNER_PASSWORD,
  testFirstRunPayload,
} from '../helpers/setup-fixture';

const T0 = Date.parse('2026-12-09T21:00:00.000Z');
const migrationsDir = path.resolve('migrations');
const roots: string[] = [];
const services: MainServices[] = [];

interface Harness {
  svc: MainServices;
  auth: AuthService;
  recoveryKey: string;
  firstBackupId: string;
  setNow: (ms: number) => void;
  nowMs: () => number;
  delays: number[];
}

async function makeHarness(): Promise<Harness> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-auth-test-'));
  roots.push(root);
  const paths = resolveRuntimePaths({
    platform: process.platform,
    appDataDir: path.join(root, 'appdata'),
    userHomeDir: path.join(root, 'home'),
    installDir: path.join(root, 'install'),
    env: { GYM_DATA_DIR: path.join(root, 'data'), GYM_BACKUP_DIR: path.join(root, 'backups') },
  });
  let clockMs = T0;
  const svc = await createMainServices(paths, {
    appVersion: '1.0.0-test',
    migrationsDir,
    now: () => new Date(clockMs),
  });
  services.push(svc);
  const setup = await svc.bootstrap.completeFirstRun(testFirstRunPayload(paths.backupDir));
  const delays: number[] = [];
  const auth = new AuthService(svc.runtime, {
    now: () => new Date(clockMs),
    sleep: (ms) => {
      delays.push(ms);
      return Promise.resolve();
    },
  });
  return {
    svc,
    auth,
    recoveryKey: setup.recoveryKey!,
    firstBackupId: setup.backup.recordId,
    setNow: (ms) => { clockMs = ms; },
    nowMs: () => clockMs,
    delays,
  };
}

function expectCode(code: AppError['code']) {
  return expect.objectContaining({ code }) as unknown;
}

function dumpSecurityTables(svc: MainServices): string {
  return JSON.stringify({
    users: svc.db.orm.select().from(users).all(),
    sessions: svc.db.orm.select().from(sessions).all(),
    audits: svc.db.orm.select().from(auditLogs).all(),
  });
}

afterEach(() => {
  while (services.length) services.pop()!.close();
  while (roots.length) fs.rmSync(roots.pop()!, { recursive: true, force: true });
});

describe('P05 core — AuthService sessions, throttling, lock/unlock, one-time recovery & RBAC', () => {
  it('signs in Owner with normalized username, stores only SHA-256 token fingerprint, and keeps audit chain valid', async () => {
    const h = await makeHarness();
    const res = await h.auth.login({ username: '  GYM.Owner ', password: TEST_OWNER_PASSWORD });

    expect(res.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(res.actor.roleKey).toBe('owner');
    expect(res.session.idleExpiresAt).toBe('2026-12-09T21:20:00.000Z');
    expect(res.session.expiresAt).toBe('2026-12-10T09:00:00.000Z');

    const row = h.svc.db.orm.select().from(sessions).where(eq(sessions.id, res.session.id)).get()!;
    expect(row.tokenHash).toBe(fingerprintSessionToken(res.token));
    expect(row.tokenHash).not.toContain(res.token);
    const dump = dumpSecurityTables(h.svc);
    expect(dump).not.toContain(res.token);
    expect(dump).not.toContain(TEST_OWNER_PASSWORD);

    // Via IPC handlers: unauthenticated & non-setup replay blocked; authenticated list works.
    expect(() => h.svc.handlers['backups.list']({})).toThrowError(expectCode('UNAUTHENTICATED'));
    await expect(h.svc.handlers['setup.complete'](testFirstRunPayload())).rejects.toMatchObject({ code: 'SETUP_ALREADY_COMPLETED' });
    const ipcLogin = await h.svc.handlers['auth.login']({ username: 'gym.owner', password: TEST_OWNER_PASSWORD });
    expect(ipcLogin.user.roleKey).toBe('owner');
    expect(ipcLogin.user.roleNameAr).toBe('المالك');
    const list = h.svc.handlers['backups.list']({ sessionToken: ipcLogin.token });
    expect(list.some((b) => b.id === h.firstBackupId && b.status === 'verified')).toBe(true);
    h.svc.handlers['auth.logout']({ sessionToken: ipcLogin.token });
    expect(() => h.svc.handlers['auth.me']({ sessionToken: ipcLogin.token })).toThrowError(expectCode('SESSION_EXPIRED'));

    const chain = verifyAuditChain(h.svc.db.orm.select().from(auditLogs).orderBy(asc(auditLogs.seq)).all());
    expect(chain.valid).toBe(true);
    expect(chain.checked).toBeGreaterThanOrEqual(5);
  });

  it('manages user accounts with permission checks, Argon2id passwords, forced password rotation, and session invalidation', async () => {
    const h = await makeHarness();
    const ownerLogin = await h.svc.handlers['auth.login']({ username: 'gym.owner', password: TEST_OWNER_PASSWORD });
    const catalog = h.svc.handlers['users.list']({ sessionToken: ownerLogin.token });
    const receptionist = catalog.roles.find((role) => role.key === 'receptionist')!;
    const created = await h.svc.handlers['users.create']({
      sessionToken: ownerLogin.token, username: 'front.desk', displayName: 'Front Desk',
      password: 'Temp#FrontDesk987', roleId: receptionist.id, phone: '01000000000',
    });
    expect(created.username).toBe('front.desk');
    const stored = h.svc.db.orm.select().from(users).where(eq(users.id, created.userId)).get()!;
    expect(stored.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(stored.passwordHash).not.toContain('Temp#FrontDesk987');
    expect(stored.mustChangePassword).toBe(true);
    expect(catalog.users.some((user) => user.id === created.userId)).toBe(false);
    const updatedList = h.svc.handlers['users.list']({ sessionToken: ownerLogin.token });
    expect(updatedList.users.find((user) => user.id === created.userId)?.roleNameEn).toBe('Receptionist');

    const staffLogin = await h.svc.handlers['auth.login']({ username: 'front.desk', password: 'Temp#FrontDesk987' });
    expect(staffLogin.user.mustChangePassword).toBe(true);
    expect(() => h.svc.handlers['users.list']({ sessionToken: staffLogin.token })).toThrowError(expectCode('FORBIDDEN'));
    await h.svc.handlers['auth.changePassword']({ sessionToken: staffLogin.token, currentPassword: 'Temp#FrontDesk987', newPassword: 'New#FrontDeskPass987' });
    await expect(h.auth.login({ username: 'front.desk', password: 'Temp#FrontDesk987' })).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    const rotated = await h.auth.login({ username: 'front.desk', password: 'New#FrontDeskPass987' });
    expect(rotated.mustChangePassword).toBe(false);
    expect(() => h.svc.handlers['auth.me']({ sessionToken: staffLogin.token })).toThrowError(expectCode('SESSION_EXPIRED'));

    await h.svc.handlers['users.resetPassword']({ sessionToken: ownerLogin.token, userId: created.userId, newPassword: 'Reset#FrontDesk987' });
    expect(() => h.svc.handlers['auth.me']({ sessionToken: rotated.token })).toThrowError(expectCode('SESSION_EXPIRED'));
    const resetLogin = await h.auth.login({ username: 'front.desk', password: 'Reset#FrontDesk987' });
    expect(resetLogin.mustChangePassword).toBe(true);
    await h.svc.handlers['auth.changePassword']({ sessionToken: resetLogin.token, currentPassword: 'Reset#FrontDesk987', newPassword: 'Final#FrontDesk987' });

    h.svc.handlers['users.update']({
      sessionToken: ownerLogin.token, userId: created.userId, displayName: 'Front Desk 2', roleId: receptionist.id,
      status: 'disabled', phone: '01000000000',
    });
    await expect(h.auth.login({ username: 'front.desk', password: 'Final#FrontDesk987' })).rejects.toMatchObject({ code: 'ACCOUNT_DISABLED' });
    await expect(h.svc.handlers['users.resetPassword']({ sessionToken: ownerLogin.token, userId: ownerLogin.user.id, newPassword: 'New#OwnerPass987' })).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const chain = verifyAuditChain(h.svc.db.orm.select().from(auditLogs).orderBy(asc(auditLogs.seq)).all());
    expect(chain.valid).toBe(true);
  });

  it('restores an opted-in remembered session and clears it on logout', async () => {
    let savedToken: string | null = null;
    const vault: RememberedSessionVault = {
      read: () => savedToken,
      write: (token) => { savedToken = token; },
      clear: () => { savedToken = null; },
    };
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-auth-remembered-test-'));
    roots.push(root);
    const paths = resolveRuntimePaths({
      platform: process.platform,
      appDataDir: path.join(root, 'appdata'),
      userHomeDir: path.join(root, 'home'),
      installDir: path.join(root, 'install'),
      env: { GYM_DATA_DIR: path.join(root, 'data'), GYM_BACKUP_DIR: path.join(root, 'backups') },
    });
    let nowMs = T0;
    const options = {
      appVersion: '1.0.0-test', migrationsDir, now: () => new Date(nowMs), rememberedSessionVault: vault,
    };
    let svc = await createMainServices(paths, options);
    services.push(svc);
    await svc.bootstrap.completeFirstRun(testFirstRunPayload(paths.backupDir));

    const login = await svc.handlers['auth.login']({ username: 'gym.owner', password: TEST_OWNER_PASSWORD, remember: true });
    expect(savedToken).toBe(login.token);
    expect(login.session.expiresAt).toBe('9999-12-31T23:59:59.999Z');
    expect(svc.db.orm.select().from(sessions).where(eq(sessions.id, login.session.id)).get()?.persistent).toBe(true);
    svc.close();
    services.splice(services.indexOf(svc), 1);
    nowMs += 100 * 24 * 60 * 60 * 1000;
    svc = await createMainServices(paths, options);
    services.push(svc);

    const restored = svc.handlers['auth.restoreRemembered']({});
    expect(restored?.token).toBe(login.token);
    expect(restored?.user.username).toBe('gym.owner');
    expect(restored?.session.locked).toBe(false);
    expect(svc.db.orm.select().from(sessions).where(eq(sessions.id, login.session.id)).get()?.persistent).toBe(true);

    svc.handlers['auth.lock']({ sessionToken: login.token });
    const lockedRestore = svc.handlers['auth.restoreRemembered']({});
    expect(lockedRestore?.session.locked).toBe(true);

    svc.handlers['auth.logout']({ sessionToken: login.token });
    expect(savedToken).toBeNull();
    expect(svc.handlers['auth.restoreRemembered']({})).toBeNull();
  });

  it('allows passwordless preview sessions only when the isolated preview runtime explicitly enables them', async () => {
    const h = await makeHarness();
    expect(() => h.auth.previewLogin()).toThrowError(expectCode('FORBIDDEN'));
    expect(() => h.svc.previewLogin()).toThrowError(expectCode('FORBIDDEN'));

    const previewAuth = new AuthService(h.svc.runtime, {
      allowPreviewLogin: true,
      clientInfo: 'browser-preview',
      now: () => new Date(h.nowMs()),
    });
    const session = previewAuth.previewLogin();
    expect(session.actor.roleKey).toBe('owner');
    expect(session.session.clientInfo).toBe('browser-preview');
    expect(previewAuth.resolveSession(session.token).actor.userId).toBe(session.actor.userId);
    expect(dumpSecurityTables(h.svc)).not.toContain(session.token);
    expect(verifyAuditChain(h.svc.db.orm.select().from(auditLogs).orderBy(asc(auditLogs.seq)).all()).valid).toBe(true);
  });

  it('throttles repeated failures with progressive delay and temporary lockout, then resets on valid sign-in', async () => {
    const h = await makeHarness();
    const policy = h.svc.runtime.rule('security.policy');

    await expect(h.auth.login({ username: 'no.such.user', password: 'Wrong#Pass123' })).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });

    for (let i = 1; i < policy.maxFailedLogins; i += 1) {
      await expect(h.auth.login({ username: 'gym.owner', password: 'Wrong#Pass123' })).rejects.toMatchObject({
        code: 'INVALID_CREDENTIALS',
      });
      const u = h.svc.db.orm.select().from(users).where(eq(users.usernameNorm, 'gym.owner')).get()!;
      expect(u.failedLoginCount).toBe(i);
      expect(u.lockedUntil).toBeNull();
    }
    await expect(h.auth.login({ username: 'gym.owner', password: 'Wrong#Pass123' })).rejects.toMatchObject({
      code: 'LOGIN_THROTTLED',
      retryAfterSeconds: policy.lockoutMinutes * 60,
    });
    expect(h.delays.some((d) => d > 0)).toBe(true);
    // Even the correct password is refused while locked out (after verifying).
    await expect(h.auth.login({ username: 'gym.owner', password: TEST_OWNER_PASSWORD })).rejects.toMatchObject({
      code: 'LOGIN_THROTTLED',
    });

    h.setNow(h.nowMs() + policy.lockoutMinutes * 60_000 + 1_000);
    const ok = await h.auth.login({ username: 'gym.owner', password: TEST_OWNER_PASSWORD });
    expect(ok.actor.username).toBe('gym.owner');
    const cleared = h.svc.db.orm.select().from(users).where(eq(users.usernameNorm, 'gym.owner')).get()!;
    expect(cleared.failedLoginCount).toBe(0);
    expect(cleared.lockedUntil).toBeNull();
    expect(dumpSecurityTables(h.svc)).not.toContain('Wrong#Pass123');
  });

  it('distinguishes inactivity lock (unlockable) from absolute expiry (terminal), and throttles touch writes', async () => {
    const h = await makeHarness();
    const { token, session } = await h.auth.login({ username: 'gym.owner', password: TEST_OWNER_PASSWORD });

    // Within 30s touch window: no write needed; after 31s: activity extends idle deadline.
    h.setNow(T0 + 10_000);
    const early = h.auth.resolveSession(token);
    expect(early.session.lastActivityAt).toBe(session.lastActivityAt);
    h.setNow(T0 + 31_000);
    const touched = h.auth.resolveSession(token);
    expect(touched.session.lastActivityAt).toBe('2026-12-09T21:00:31.000Z');
    expect(touched.session.idleExpiresAt).toBe('2026-12-09T21:20:31.000Z');

    // Pass idle deadline without activity -> locked (not revoked).
    h.setNow(T0 + 21 * 60_000);
    expect(() => h.auth.resolveSession(token)).toThrowError(expectCode('SESSION_LOCKED'));
    const lockedRow = h.svc.db.orm.select().from(sessions).where(eq(sessions.id, session.id)).get()!;
    expect(lockedRow.lockedAt).not.toBeNull();
    expect(lockedRow.revokedAt).toBeNull();

    await expect(h.auth.unlock(token, 'Wrong#Pass123')).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    const unlocked = await h.auth.unlock(token, TEST_OWNER_PASSWORD);
    expect(unlocked.session.lockedAt).toBeNull();
    expect(h.auth.resolveSession(token).actor.userId).toBe(unlocked.actor.userId);

    // Manual lock -> unlock.
    h.auth.lock(token);
    expect(() => h.auth.resolveSession(token)).toThrowError(expectCode('SESSION_LOCKED'));
    await h.auth.unlock(token, TEST_OWNER_PASSWORD);

    // Absolute expiry revokes permanently; unlock cannot resurrect it.
    h.setNow(T0 + 12 * 3_600_000 + 1_000);
    expect(() => h.auth.resolveSession(token)).toThrowError(expectCode('SESSION_EXPIRED'));
    await expect(h.auth.unlock(token, TEST_OWNER_PASSWORD)).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
  });

  it('consumes Owner recovery key once, rotates a new key, revokes all sessions, and invalidates old password', async () => {
    const h = await makeHarness();
    const s1 = await h.auth.login({ username: 'gym.owner', password: TEST_OWNER_PASSWORD });
    const s2 = await h.auth.login({ username: 'gym.owner', password: TEST_OWNER_PASSWORD });
    const before = h.svc.db.orm.select().from(users).where(eq(users.usernameNorm, 'gym.owner')).get()!;

    await expect(
      h.auth.recoverOwner({
        username: 'gym.owner', recoveryKey: h.recoveryKey,
        newPassword: TEST_NEW_OWNER_PASSWORD, confirmPassword: 'Different#12345',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    await expect(
      h.auth.recoverOwner({
        username: 'gym.owner', recoveryKey: h.recoveryKey,
        newPassword: 'weak', confirmPassword: 'weak',
      }),
    ).rejects.toMatchObject({ code: 'WEAK_PASSWORD' });

    const recovered = await h.auth.recoverOwner({
      username: 'gym.owner',
      recoveryKey: h.recoveryKey.toLowerCase().replace(/-/g, ' '),
      newPassword: TEST_NEW_OWNER_PASSWORD,
      confirmPassword: TEST_NEW_OWNER_PASSWORD,
    });
    expect(recovered.revokedSessions).toBe(2);
    expect(recovered.recoveryKey).not.toBe(h.recoveryKey);
    expect(recovered.recoveryKey).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}(?:-[0-9A-HJKMNP-TV-Z]{5}){3}-[0-9A-HJKMNP-TV-Z]{6}$/);

    const after = h.svc.db.orm.select().from(users).where(eq(users.usernameNorm, 'gym.owner')).get()!;
    expect(after.tokenVersion).toBe(before.tokenVersion + 1);
    expect(after.recoveryUsedAt).not.toBeNull();
    expect(await verifyRecoveryKey(after.recoveryKeyHash, recovered.recoveryKey)).toBe(true);
    expect(await verifyRecoveryKey(after.recoveryKeyHash, h.recoveryKey)).toBe(false);

    expect(() => h.auth.resolveSession(s1.token)).toThrowError(expectCode('SESSION_EXPIRED'));
    expect(() => h.auth.resolveSession(s2.token)).toThrowError(expectCode('SESSION_EXPIRED'));
    await expect(h.auth.login({ username: 'gym.owner', password: TEST_OWNER_PASSWORD })).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    await expect(
      h.auth.recoverOwner({
        username: 'gym.owner', recoveryKey: h.recoveryKey,
        newPassword: TEST_NEW_OWNER_PASSWORD, confirmPassword: TEST_NEW_OWNER_PASSWORD,
      }),
    ).rejects.toMatchObject({ code: 'RECOVERY_FAILED' });

    const relogin = await h.auth.login({ username: 'gym.owner', password: TEST_NEW_OWNER_PASSWORD });
    expect(relogin.actor.roleKey).toBe('owner');
    const dump = dumpSecurityTables(h.svc);
    expect(dump).not.toContain(h.recoveryKey);
    expect(dump).not.toContain(recovered.recoveryKey);
    expect(dump).not.toContain(TEST_NEW_OWNER_PASSWORD);
    expect(verifyAuditChain(h.svc.db.orm.select().from(auditLogs).orderBy(asc(auditLogs.seq)).all()).valid).toBe(true);
  });

  it('enforces RBAC on backups (deny overrides role grant), refuses non-Owner recovery, and detects tampered/missing backups', async () => {
    const h = await makeHarness();
    const nowIso = new Date(h.nowMs()).toISOString();
    const pwHash = await hashPassword('Staff#Pass9876');
    h.svc.db.tx((tx) => {
      tx.insert(users).values({
        id: 'u-staff-1', username: 'reception.1', usernameNorm: 'reception.1', displayName: 'موظف الاستقبال',
        passwordHash: pwHash, passwordChangedAt: nowIso, roleId: 'role-receptionist', createdAt: nowIso, updatedAt: nowIso,
      }).run();
      tx.insert(users).values({
        id: 'u-acct-1', username: 'accountant.1', usernameNorm: 'accountant.1', displayName: 'المحاسب',
        passwordHash: pwHash, passwordChangedAt: nowIso, roleId: 'role-accountant', createdAt: nowIso, updatedAt: nowIso,
      }).run();
    });

    const staff = await h.auth.login({ username: 'reception.1', password: 'Staff#Pass9876' });
    expect(() => requirePermission(staff.actor, 'backups:view')).toThrowError(expectCode('FORBIDDEN'));
    expect(() => h.svc.handlers['backups.list']({ sessionToken: staff.token })).toThrowError(expectCode('FORBIDDEN'));
    await expect(
      h.svc.handlers['backups.create']({ sessionToken: staff.token }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      h.auth.recoverOwner({
        username: 'reception.1', recoveryKey: h.recoveryKey,
        newPassword: TEST_NEW_OWNER_PASSWORD, confirmPassword: TEST_NEW_OWNER_PASSWORD,
      }),
    ).rejects.toMatchObject({ code: 'RECOVERY_FAILED' });

    // Accountant role grants backups:create, but an explicit user DENY wins over role grant.
    const acct = await h.auth.login({ username: 'accountant.1', password: 'Staff#Pass9876' });
    expect(h.svc.handlers['backups.list']({ sessionToken: acct.token }).length).toBeGreaterThan(0);
    h.svc.db.tx((tx) => {
      tx.insert(userPermissions).values({
        userId: 'u-acct-1', permissionKey: 'backups:create', effect: 'deny',
        reason: 'Test explicit deny', createdAt: nowIso,
      }).run();
    });
    await expect(h.svc.handlers['backups.create']({ sessionToken: acct.token })).rejects.toMatchObject({ code: 'FORBIDDEN' });

    // Owner creates a pinned manual backup via IPC, then reverifies good / tampered / missing states.
    const owner = await h.auth.login({ username: 'gym.owner', password: TEST_OWNER_PASSWORD });
    const manual = await h.svc.handlers['backups.create']({ sessionToken: owner.token, pin: true, note: 'Manual test' });
    const pinned = h.svc.handlers['backups.list']({ sessionToken: owner.token }).find((r) => r.id === manual.recordId)!;
    expect(pinned.isPinned).toBe(true);
    expect(h.svc.handlers['backups.verify']({ sessionToken: owner.token, id: manual.recordId }).verified).toBe(true);

    fs.appendFileSync(manual.filePath, Buffer.from('tamper-bytes'));
    const tampered = h.svc.handlers['backups.verify']({ sessionToken: owner.token, id: manual.recordId });
    expect(tampered.verified).toBe(false);
    expect(tampered.record.status).toBe('corrupted');
    expect(tampered.record.sha256).toBe(manual.sha256); // original digest preserved for forensics

    fs.rmSync(manual.filePath);
    const missing = h.svc.handlers['backups.verify']({ sessionToken: owner.token, id: manual.recordId });
    expect(missing.record.status).toBe('missing');
    expect(missing.record.existsOnDisk).toBe(false);
  });
});
