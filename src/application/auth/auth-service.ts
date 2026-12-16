import crypto from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import type { RuleValue, ServiceRuntime } from '../context';
import {
  gymProfile,
  rolePermissions,
  roles,
  sessions,
  userPermissions,
  users,
} from '../../db/schema';
import type { DbOrTx, GymDatabase, Tx } from '../../db/client';
import { normalizeUsername } from '../../domain/text/normalize';
import { LIMITS } from '../../shared/constants';
import { AppError } from '../../shared/errors';
import { newId } from '../../shared/ids';
import { sha256Hex } from '../../security/canonical-json';
import {
  assertStrongPassword,
  hashPassword,
  passwordNeedsRehash,
  verifyPassword,
} from '../../security/password';
import { generateRecoveryKey, hashRecoveryKey, verifyRecoveryKey } from '../../security/recovery';
import { computeEffectivePermissions, type Actor } from '../../security/rbac';

export interface AuthOptions {
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  clientInfo?: string;
  /** Explicitly enabled only by the isolated browser-preview runtime; never by the desktop app. */
  allowPreviewLogin?: boolean;
}

export interface LoginResult {
  token: string;
  actor: Actor;
  session: typeof sessions.$inferSelect;
  mustChangePassword: boolean;
}

export interface OwnerRecoveryResult {
  ownerUserId: string;
  ownerUsername: string;
  recoveryKey: string;
  revokedSessions: number;
}

type UserRow = typeof users.$inferSelect;
type SecurityPolicy = RuleValue<'security.policy'>;
type SessionRow = typeof sessions.$inferSelect;

const TOUCH_INTERVAL_MS = 30_000;
const MAX_DELAY_CAP_MS = 5_000;
const PERSISTENT_SESSION_END = '9999-12-31T23:59:59.999Z';
const SESSION_DOMAIN = 'gym-session:v1:';

/** Pure fingerprint: raw 256-bit bearer tokens are never written to SQLite or logs. */
export function fingerprintSessionToken(token: string): string {
  return sha256Hex(`${SESSION_DOMAIN}${token}`);
}

export function generateSessionToken(): string {
  return crypto.randomBytes(LIMITS.sessionTokenBytes).toString('base64url');
}

function lockoutError(untilIso: string, nowMs: number): AppError {
  const retryAfterSeconds = Math.max(1, Math.ceil((Date.parse(untilIso) - nowMs) / 1000));
  return new AppError(
    'LOGIN_THROTTLED',
    `Too many failed attempts. Try again in ${retryAfterSeconds} seconds.`,
    { retryAfterSeconds },
  );
}

/**
 * P05 authentication & session core:
 * - Argon2id verification with a cached dummy hash for unknown usernames (timing equalization).
 * - Persistent failed-login counter + lockout window + bounded progressive delay from security.policy.
 * - 256-bit random bearer token; only SHA-256 domain-separated fingerprint stored in `sessions`.
 * - Absolute expiry (`sessionHours`) vs inactivity lock (`idleLockMinutes`), explicit lock/unlock, logout revocation.
 * - One-time Owner recovery key: consumes key, rotates a fresh key returned once, bumps tokenVersion, revokes all sessions.
 */
export class AuthService {
  private dummyHashPromise: Promise<string> | null = null;
  private readonly nowFn: () => Date;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly clientInfo: string | undefined;
  private readonly allowPreviewLogin: boolean;

  constructor(
    private readonly runtime: ServiceRuntime,
    options: AuthOptions = {},
  ) {
    this.nowFn = options.now ?? (() => runtime.nowDate());
    this.sleepFn = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.clientInfo = options.clientInfo?.slice(0, 200);
    this.allowPreviewLogin = options.allowPreviewLogin ?? false;
  }

  private get db(): GymDatabase {
    return this.runtime.db;
  }

  private dummyHash(): Promise<string> {
    this.dummyHashPromise ??= hashPassword('timing-equalizer-not-a-real-account');
    return this.dummyHashPromise;
  }

  private loadActor(db: DbOrTx, user: UserRow, sessionId: string | null, source: Actor['source'] = 'ui'): Actor {
    const role = db.select().from(roles).where(eq(roles.id, user.roleId)).get();
    const grants = db
      .select({ key: rolePermissions.permissionKey })
      .from(rolePermissions)
      .where(eq(rolePermissions.roleId, user.roleId))
      .all();
    const overrides = db
      .select({ permissionKey: userPermissions.permissionKey, effect: userPermissions.effect })
      .from(userPermissions)
      .where(eq(userPermissions.userId, user.id))
      .all();
    const effective = computeEffectivePermissions(grants.map((g) => g.key), overrides);
    return {
      userId: user.id,
      username: user.username,
      displayName: user.displayName,
      roleId: user.roleId,
      roleKey: role?.key ?? null,
      permissions: effective,
      sessionId,
      source,
    };
  }

  roleLabels(roleKey: string | null): { nameAr: string; nameEn: string } {
    if (!roleKey) return { nameAr: 'بدون دور', nameEn: 'No role' };
    const role = this.db.orm.select().from(roles).where(eq(roles.key, roleKey)).get();
    return { nameAr: role?.nameAr ?? roleKey, nameEn: role?.nameEn ?? roleKey };
  }

  private applyFailure(user: UserRow | null, normUsername: string, policy: SecurityPolicy, nowIso: string): { lockedUntil: string | null; failedCount: number } {
    const failedCount = (user?.failedLoginCount ?? 0) + 1;
    let lockedUntil: string | null = null;
    if (failedCount >= policy.maxFailedLogins) {
      lockedUntil = new Date(Date.parse(nowIso) + policy.lockoutMinutes * 60_000).toISOString();
    }
    this.db.tx((tx) => {
      if (user) {
        tx.update(users)
          .set({ failedLoginCount: failedCount, ...(lockedUntil ? { lockedUntil } : {}), updatedAt: nowIso })
          .where(eq(users.id, user.id))
          .run();
      }
      this.runtime.audit(
        tx,
        {
          userId: user?.id ?? null,
          username: user?.username ?? (normUsername || 'unknown'),
          displayName: user?.displayName ?? normUsername ?? 'Unknown',
          roleId: user?.roleId ?? null,
          roleKey: null,
          permissions: new Set<string>(),
          sessionId: null,
          source: 'ui',
        },
        {
          action: lockedUntil ? 'auth.lockout' : 'auth.login_failed',
          entityType: 'user',
          entityId: user?.id ?? null,
          summaryAr: lockedUntil ? 'قفل مؤقت لحساب بعد محاولات دخول فاشلة متكررة' : 'محاولة دخول فاشلة',
          summaryEn: lockedUntil ? 'Temporary account lockout after repeated failed sign-ins' : 'Failed sign-in attempt',
          after: { failedCount, lockedUntil },
          nowIso,
        },
      );
    });
    return { lockedUntil, failedCount };
  }

  private async delayAfterFailure(failedCount: number, policy: SecurityPolicy): Promise<void> {
    const ms = Math.min(MAX_DELAY_CAP_MS, Math.max(0, policy.progressiveDelayMs) * Math.max(0, failedCount - 1));
    if (ms > 0) await this.sleepFn(ms);
  }

  private assertPasswordForUser(password: string, user: Pick<UserRow, 'username' | 'displayName'>): void {
    const policy = this.runtime.rule('security.policy');
    const profile = this.db.orm.select({ name: gymProfile.name }).from(gymProfile).where(eq(gymProfile.id, 'main')).get();
    assertStrongPassword(password, {
      minLength: policy.minPasswordLength,
      username: user.username,
      displayName: user.displayName,
      ...(profile?.name ? { gymName: profile.name } : {}),
    });
  }

  async login(input: { username: string; password: string; persistent?: boolean }): Promise<LoginResult> {
    const nowIso = this.nowFn().toISOString();
    const nowMs = Date.parse(nowIso);
    const policy = this.runtime.rule('security.policy');
    const norm = normalizeUsername(input.username);
    const user = norm ? this.db.orm.select().from(users).where(eq(users.usernameNorm, norm)).get() ?? null : null;

    // Always pay one Argon2id verification so unknown usernames do not short-circuit.
    const valid = user
      ? await verifyPassword(user.passwordHash, input.password)
      : (await verifyPassword(await this.dummyHash(), input.password), false);

    if (user?.lockedUntil && Date.parse(user.lockedUntil) > nowMs) {
      if (!valid) await this.delayAfterFailure(user.failedLoginCount + 1, policy);
      throw lockoutError(user.lockedUntil, nowMs);
    }
    if (!user || !valid) {
      const { lockedUntil, failedCount } = this.applyFailure(user, norm, policy, nowIso);
      await this.delayAfterFailure(failedCount, policy);
      if (lockedUntil) throw lockoutError(lockedUntil, nowMs);
      throw new AppError('INVALID_CREDENTIALS', 'Invalid username or password.');
    }
    if (user.archivedAt || user.status === 'disabled') {
      throw new AppError('ACCOUNT_DISABLED', 'This user account is disabled. Contact the gym Owner.');
    }

    const rehashed = passwordNeedsRehash(user.passwordHash) ? await hashPassword(input.password) : null;
    const token = generateSessionToken();
    const tokenHash = fingerprintSessionToken(token);
    const sessionId = newId();
    const persistent = input.persistent === true;
    const expiresAt = persistent ? PERSISTENT_SESSION_END : new Date(nowMs + policy.sessionHours * 3_600_000).toISOString();
    const idleExpiresAt = persistent
      ? PERSISTENT_SESSION_END
      : new Date(Math.min(Date.parse(expiresAt), nowMs + policy.idleLockMinutes * 60_000)).toISOString();

    let actor!: Actor;
    const created = this.db.tx((tx) => {
      tx.update(users)
        .set({
          failedLoginCount: 0,
          lockedUntil: null,
          lastLoginAt: nowIso,
          updatedAt: nowIso,
          ...(rehashed ? { passwordHash: rehashed, passwordChangedAt: nowIso } : {}),
        })
        .where(eq(users.id, user.id))
        .run();
      tx.insert(sessions)
        .values({
          id: sessionId,
          tokenHash,
          userId: user.id,
          tokenVersion: user.tokenVersion,
          createdAt: nowIso,
          lastActivityAt: nowIso,
          expiresAt,
          idleExpiresAt,
          persistent,
          ...(this.clientInfo ? { clientInfo: this.clientInfo } : {}),
        })
        .run();
      actor = this.loadActor(tx, user, sessionId);
      this.runtime.audit(tx, actor, {
        action: 'auth.login',
        entityType: 'session',
        entityId: sessionId,
        summaryAr: `تسجيل دخول: ${user.username}`,
        summaryEn: `Sign-in: ${user.username}`,
        after: { userId: user.id, expiresAt, idleExpiresAt, persistent, rehashed: Boolean(rehashed) },
        nowIso,
      });
      return tx.select().from(sessions).where(eq(sessions.id, sessionId)).get()!;
    });
    return { token, actor, session: created, mustChangePassword: user.mustChangePassword };
  }

  /**
   * Creates a real, audited owner session only for the isolated browser preview. This is not
   * reachable through the production IPC surface and is disabled unless its runtime opts in.
   */
  previewLogin(): LoginResult {
    if (!this.allowPreviewLogin) {
      throw new AppError('FORBIDDEN', 'Preview sign-in is disabled in this runtime.');
    }

    const candidates = this.db.orm.select().from(users)
      .where(and(eq(users.status, 'active'), isNull(users.archivedAt)))
      .all();
    const user = candidates.find((candidate) =>
      this.db.orm.select().from(roles).where(eq(roles.id, candidate.roleId)).get()?.key === 'owner',
    );
    if (!user) throw new AppError('UNAUTHENTICATED', 'Complete first-run setup before opening the preview.');

    const nowIso = this.nowFn().toISOString();
    const nowMs = Date.parse(nowIso);
    const policy = this.runtime.rule('security.policy');
    const token = generateSessionToken();
    const sessionId = newId();
    const expiresAt = new Date(nowMs + policy.sessionHours * 3_600_000).toISOString();
    const idleExpiresAt = new Date(Math.min(Date.parse(expiresAt), nowMs + policy.idleLockMinutes * 60_000)).toISOString();
    let actor!: Actor;
    const created = this.db.tx((tx) => {
      tx.insert(sessions).values({
        id: sessionId,
        tokenHash: fingerprintSessionToken(token),
        userId: user.id,
        tokenVersion: user.tokenVersion,
        createdAt: nowIso,
        lastActivityAt: nowIso,
        expiresAt,
        idleExpiresAt,
        ...(this.clientInfo ? { clientInfo: this.clientInfo } : {}),
      }).run();
      actor = this.loadActor(tx, user, sessionId);
      this.runtime.audit(tx, actor, {
        action: 'auth.preview_login',
        entityType: 'session',
        entityId: sessionId,
        summaryAr: 'فتح جلسة معاينة محلية مؤقتة',
        summaryEn: 'Opened a temporary local preview session',
        after: { expiresAt, idleExpiresAt },
        nowIso,
      });
      return tx.select().from(sessions).where(eq(sessions.id, sessionId)).get()!;
    });
    return { token, actor, session: created, mustChangePassword: user.mustChangePassword };
  }

  /**
   * Resolves a bearer token to a live Actor. Idle timeout locks (unlockable with password);
   * absolute expiry / tokenVersion change / explicit revocation invalidates the session.
   */
  resolveSession(token: string, options: { touch?: boolean; allowLocked?: boolean } = {}): { actor: Actor; session: SessionRow; user: UserRow } {
    if (!token || token.length < 20 || token.length > 200) {
      throw new AppError('UNAUTHENTICATED', 'Sign in is required to perform this action.');
    }
    const hash = fingerprintSessionToken(token);
    const session = this.db.orm.select().from(sessions).where(eq(sessions.tokenHash, hash)).get();
    if (!session) throw new AppError('UNAUTHENTICATED', 'Session is not valid. Sign in again.');
    if (session.revokedAt) throw new AppError('SESSION_EXPIRED', 'This session has ended. Sign in again.');

    const user = this.db.orm.select().from(users).where(eq(users.id, session.userId)).get();
    if (!user || user.archivedAt || user.status === 'disabled') {
      this.revokeById(session.id, 'user_unavailable');
      throw new AppError('ACCOUNT_DISABLED', 'This user account is no longer active.');
    }
    if (session.tokenVersion !== user.tokenVersion) {
      this.revokeById(session.id, 'token_version_changed');
      throw new AppError('SESSION_EXPIRED', 'Credentials changed; sign in again.');
    }

    const nowIso = this.nowFn().toISOString();
    const nowMs = Date.parse(nowIso);
    if (nowMs >= Date.parse(session.expiresAt)) {
      this.revokeById(session.id, 'absolute_expired');
      throw new AppError('SESSION_EXPIRED', 'Session expired. Sign in again.');
    }
    if (session.lockedAt && !options.allowLocked) {
      throw new AppError('SESSION_LOCKED', 'Session is locked. Enter your password to unlock.');
    }
    if (!session.persistent && !session.lockedAt && nowMs >= Date.parse(session.idleExpiresAt)) {
      this.db.tx((tx) => {
        tx.update(sessions).set({ lockedAt: nowIso }).where(and(eq(sessions.id, session.id), isNull(sessions.lockedAt))).run();
        const actor = this.loadActor(tx, user, session.id);
        this.runtime.audit(tx, actor, {
          action: 'auth.idle_lock',
          entityType: 'session',
          entityId: session.id,
          summaryAr: 'قفل الجلسة تلقائيًا بسبب الخمول',
          summaryEn: 'Session locked automatically after inactivity',
          nowIso,
        });
      });
      throw new AppError('SESSION_LOCKED', 'Session locked after inactivity. Enter your password to continue.');
    }

    let effective = session;
    const shouldTouch = !session.persistent && options.touch !== false && nowMs - Date.parse(session.lastActivityAt) >= TOUCH_INTERVAL_MS;
    if (shouldTouch && !session.lockedAt) {
      const policy = this.runtime.rule('security.policy');
      const idleExpiresAt = new Date(
        Math.min(Date.parse(session.expiresAt), nowMs + policy.idleLockMinutes * 60_000),
      ).toISOString();
      this.db.orm
        .update(sessions)
        .set({ lastActivityAt: nowIso, idleExpiresAt })
        .where(eq(sessions.id, session.id))
        .run();
      effective = { ...session, lastActivityAt: nowIso, idleExpiresAt };
    }
    const actor = this.loadActor(this.db.orm, user, session.id);
    return { actor, session: effective, user };
  }

  private revokeById(sessionId: string, reason: string): void {
    const nowIso = this.nowFn().toISOString();
    this.db.orm
      .update(sessions)
      .set({ revokedAt: nowIso, revokeReason: reason })
      .where(and(eq(sessions.id, sessionId), isNull(sessions.revokedAt)))
      .run();
  }

  logout(token: string): void {
    if (!token) return;
    const hash = fingerprintSessionToken(token);
    const session = this.db.orm.select().from(sessions).where(eq(sessions.tokenHash, hash)).get();
    if (!session || session.revokedAt) return;
    const nowIso = this.nowFn().toISOString();
    this.db.tx((tx) => {
      tx.update(sessions)
        .set({ revokedAt: nowIso, revokeReason: 'logout' })
        .where(and(eq(sessions.id, session.id), isNull(sessions.revokedAt)))
        .run();
      const user = tx.select().from(users).where(eq(users.id, session.userId)).get();
      if (user) {
        tx.update(users).set({ lastLogoutAt: nowIso, updatedAt: nowIso }).where(eq(users.id, user.id)).run();
        const actor = this.loadActor(tx, user, session.id);
        this.runtime.audit(tx, actor, {
          action: 'auth.logout',
          entityType: 'session',
          entityId: session.id,
          summaryAr: `تسجيل خروج: ${user.username}`,
          summaryEn: `Sign-out: ${user.username}`,
          nowIso,
        });
      }
    });
  }

  lock(token: string): SessionRow {
    const { actor, session } = this.resolveSession(token, { touch: false });
    const nowIso = this.nowFn().toISOString();
    this.db.tx((tx) => {
      tx.update(sessions).set({ lockedAt: nowIso }).where(eq(sessions.id, session.id)).run();
      this.runtime.audit(tx, actor, {
        action: 'auth.lock',
        entityType: 'session',
        entityId: session.id,
        summaryAr: 'قفل الجلسة يدويًا',
        summaryEn: 'Session locked manually',
        nowIso,
      });
    });
    return { ...session, lockedAt: nowIso };
  }

  async unlock(token: string, password: string): Promise<LoginResult> {
    const hash = fingerprintSessionToken(token || 'x');
    const found = this.db.orm.select().from(sessions).where(eq(sessions.tokenHash, hash)).get();
    if (!found || found.revokedAt) throw new AppError('SESSION_EXPIRED', 'This session has ended. Sign in again.');
    const user = this.db.orm.select().from(users).where(eq(users.id, found.userId)).get();
    if (!user) throw new AppError('SESSION_EXPIRED', 'This session has ended. Sign in again.');

    const nowIso = this.nowFn().toISOString();
    const nowMs = Date.parse(nowIso);
    const policy = this.runtime.rule('security.policy');
    if (nowMs >= Date.parse(found.expiresAt) || found.tokenVersion !== user.tokenVersion) {
      this.revokeById(found.id, 'unlock_expired');
      throw new AppError('SESSION_EXPIRED', 'Session expired. Sign in again.');
    }
    const valid = await verifyPassword(user.passwordHash, password);
    if (user.lockedUntil && Date.parse(user.lockedUntil) > nowMs) throw lockoutError(user.lockedUntil, nowMs);
    if (!valid) {
      const { lockedUntil, failedCount } = this.applyFailure(user, user.usernameNorm, policy, nowIso);
      await this.delayAfterFailure(failedCount, policy);
      if (lockedUntil) throw lockoutError(lockedUntil, nowMs);
      throw new AppError('INVALID_CREDENTIALS', 'Incorrect password.');
    }
    if (user.status === 'disabled' || user.archivedAt) throw new AppError('ACCOUNT_DISABLED', 'This user account is disabled.');

    const idleExpiresAt = new Date(
      Math.min(Date.parse(found.expiresAt), nowMs + policy.idleLockMinutes * 60_000),
    ).toISOString();
    let actor!: Actor;
    const updated = this.db.tx((tx) => {
      tx.update(users).set({ failedLoginCount: 0, lockedUntil: null, updatedAt: nowIso }).where(eq(users.id, user.id)).run();
      tx.update(sessions)
        .set({ lockedAt: null, lastActivityAt: nowIso, idleExpiresAt })
        .where(eq(sessions.id, found.id))
        .run();
      actor = this.loadActor(tx, user, found.id);
      this.runtime.audit(tx, actor, {
        action: 'auth.unlock',
        entityType: 'session',
        entityId: found.id,
        summaryAr: 'فتح قفل الجلسة',
        summaryEn: 'Session unlocked',
        nowIso,
      });
      return { ...found, lockedAt: null, lastActivityAt: nowIso, idleExpiresAt };
    });
    return { token, actor, session: updated, mustChangePassword: user.mustChangePassword };
  }

  /**
   * One-time Owner recovery: verifies current key, sets new password, rotates a NEW one-time key
   * (returned once), consumes the old key, bumps tokenVersion, and revokes every active session.
   * All KDF work happens before the synchronous write transaction.
   */
  async recoverOwner(input: {
    username: string;
    recoveryKey: string;
    newPassword: string;
    confirmPassword: string;
  }): Promise<OwnerRecoveryResult> {
    if (input.newPassword !== input.confirmPassword) {
      throw new AppError('VALIDATION_ERROR', 'Password confirmation does not match.', {
        fields: [{ path: 'confirmPassword', message: 'PASSWORD_MISMATCH' }],
      });
    }
    const nowIso = this.nowFn().toISOString();
    const nowMs = Date.parse(nowIso);
    const policy = this.runtime.rule('security.policy');
    const norm = normalizeUsername(input.username);
    const candidate = norm ? this.db.orm.select().from(users).where(eq(users.usernameNorm, norm)).get() ?? null : null;
    const role = candidate ? this.db.orm.select().from(roles).where(eq(roles.id, candidate.roleId)).get() : null;
    const isOwner = Boolean(candidate && role?.key === 'owner' && !candidate.archivedAt);

    const keyValid = isOwner && candidate?.recoveryKeyHash
      ? await verifyRecoveryKey(candidate.recoveryKeyHash, input.recoveryKey)
      : (await verifyPassword(await this.dummyHash(), `gym-owner-recovery:v1:${input.recoveryKey}`), false);
    const storedRecoveryHash = candidate?.recoveryKeyHash ?? null;

    const maxAttempts = Math.max(1, policy.recoveryMaxAttempts);
    if (candidate?.lockedUntil && Date.parse(candidate.lockedUntil) > nowMs) {
      throw lockoutError(candidate.lockedUntil, nowMs);
    }
    if (!candidate || !isOwner || !keyValid || !storedRecoveryHash) {
      if (candidate) {
        const failedCount = candidate.failedLoginCount + 1;
        const lockedUntil = failedCount >= maxAttempts
          ? new Date(nowMs + policy.lockoutMinutes * 60_000).toISOString()
          : null;
        this.db.tx((tx) => {
          tx.update(users)
            .set({ failedLoginCount: failedCount, ...(lockedUntil ? { lockedUntil } : {}), updatedAt: nowIso })
            .where(eq(users.id, candidate.id))
            .run();
          this.runtime.audit(
            tx,
            {
              userId: candidate.id,
              username: candidate.username,
              displayName: candidate.displayName,
              roleId: candidate.roleId,
              roleKey: role?.key ?? null,
              permissions: new Set<string>(),
              sessionId: null,
              source: 'recovery',
            },
            {
              action: 'auth.recovery_failed',
              entityType: 'user',
              entityId: candidate.id,
              summaryAr: 'محاولة استرداد حساب مالك فاشلة',
              summaryEn: 'Failed Owner account recovery attempt',
              after: { failedCount, lockedUntil },
              nowIso,
            },
          );
        });
        if (lockedUntil) throw lockoutError(lockedUntil, nowMs);
      } else {
        this.db.tx((tx) => {
          this.runtime.audit(
            tx,
            {
              userId: null, username: norm || 'unknown', displayName: norm || 'Unknown',
              roleId: null, roleKey: null, permissions: new Set<string>(), sessionId: null, source: 'recovery',
            },
            {
              action: 'auth.recovery_failed', entityType: 'user', entityId: null,
              summaryAr: 'محاولة استرداد فاشلة لحساب غير مؤهل', summaryEn: 'Failed recovery attempt for non-Owner account',
              nowIso,
            },
          );
        });
      }
      throw new AppError('RECOVERY_FAILED', 'Recovery key is invalid, already used, or the account is not an active Owner.');
    }

    this.assertPasswordForUser(input.newPassword, candidate);
    const newKey = generateRecoveryKey();
    const [newPasswordHash, newRecoveryHash] = await Promise.all([
      hashPassword(input.newPassword),
      hashRecoveryKey(newKey),
    ]);

    let revokedSessions = 0;
    this.db.tx((tx: Tx) => {
      const active = tx
        .select({ id: sessions.id })
        .from(sessions)
        .where(and(eq(sessions.userId, candidate.id), isNull(sessions.revokedAt)))
        .all();
      revokedSessions = active.length;
      const nextTokenVersion = candidate.tokenVersion + 1;
      tx.update(users)
        .set({
          passwordHash: newPasswordHash,
          passwordAlgo: 'argon2id',
          passwordChangedAt: nowIso,
          recoveryKeyHash: newRecoveryHash,
          recoveryKeyIssuedAt: nowIso,
          recoveryUsedAt: nowIso,
          mustChangePassword: false,
          failedLoginCount: 0,
          lockedUntil: null,
          tokenVersion: nextTokenVersion,
          updatedAt: nowIso,
        })
        .where(eq(users.id, candidate.id))
        .run();
      if (revokedSessions > 0) {
        tx.update(sessions)
          .set({ revokedAt: nowIso, revokeReason: 'owner_recovery' })
          .where(and(eq(sessions.userId, candidate.id), isNull(sessions.revokedAt)))
          .run();
      }
      this.runtime.audit(
        tx,
        {
          userId: candidate.id, username: candidate.username, displayName: candidate.displayName,
          roleId: candidate.roleId, roleKey: 'owner', permissions: new Set<string>(), sessionId: null, source: 'recovery',
        },
        {
          action: 'auth.owner_recovered',
          entityType: 'user',
          entityId: candidate.id,
          summaryAr: 'استرداد حساب المالك بمفتاح لمرة واحدة وتدوير المفتاح وإبطال الجلسات',
          summaryEn: 'Owner recovered with one-time key; key rotated and all sessions revoked',
          after: { tokenVersion: nextTokenVersion, revokedSessions, recoveryKeyRotated: true },
          nowIso,
        },
      );
    });

    return {
      ownerUserId: candidate.id,
      ownerUsername: candidate.username,
      recoveryKey: newKey,
      revokedSessions,
    };
  }
}
