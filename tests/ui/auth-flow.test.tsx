import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { BUILT_IN_THEMES } from '@shared/design-tokens';
import { RESTORE_DATABASE_CONFIRMATIONS } from '@shared/backup/restore';
import { fail, ok } from '@shared/errors';
import type { AuthResultDto, BackupRecordDto, BootstrapInfoDto, GymBridge } from '@shared/ipc/contracts';
import App from '@renderer/App';

const FIRST_BACKUP: BackupRecordDto = {
  id: 'b-first', fileName: 'gym-backup-first.sqlite', filePath: '/backups/gym-backup-first.sqlite',
  directory: '/backups', triggerType: 'first_run', status: 'verified', sizeBytes: 1_200_128,
  sha256: 'c'.repeat(64), dbSchemaVersion: 3, integrityOk: true, foreignKeysOk: true,
  isPinned: false, verifiedAt: '2026-12-09T20:00:00.000Z', completedAt: '2026-12-09T20:00:00.000Z',
  errorSafe: null, existsOnDisk: true,
};

const MANUAL_BACKUP: BackupRecordDto = {
  ...FIRST_BACKUP,
  id: 'b-manual', fileName: 'gym-backup-manual.sqlite', filePath: '/backups/gym-backup-manual.sqlite',
  triggerType: 'manual', isPinned: true, sha256: 'd'.repeat(64), sizeBytes: 1_204_224,
  verifiedAt: '2026-12-09T21:00:00.000Z', completedAt: '2026-12-09T21:00:00.000Z',
};

function makeAuth(token: string, locked = false): AuthResultDto {
  return {
    token,
    session: {
      id: 'sess-12345678',
      createdAt: '2026-12-09T20:30:00.000Z',
      lastActivityAt: '2026-12-09T20:30:00.000Z',
      idleExpiresAt: '2026-12-09T20:50:00.000Z',
      expiresAt: '2026-12-10T08:30:00.000Z',
      persistent: false,
      locked,
    },
    user: {
      id: 'u-owner', username: 'gym.owner', displayName: 'مالك النادي',
      roleKey: 'owner', roleNameAr: 'المالك', roleNameEn: 'Owner',
      permissions: [], mustChangePassword: false,
    },
  };
}

function readyInfo(): BootstrapInfoDto {
  return {
    appVersion: '1.0.0-test', platform: 'browser-preview',
    gymName: 'نادي القوة', gymNameEn: 'Strength Club',
    setup: {
      setupCompleted: true, setupCompletedAt: '2026-12-09T20:00:00.000Z', hasOwner: true, pendingFirstBackup: false, nextStep: 5,
      database: { currentVersion: 9, latestVersion: 9, upToDate: true, integrityOk: true, foreignKeysOk: true },
      firstVerifiedBackupId: 'b-first',
    },
    defaultBackupDir: '/backups',
    defaults: { currencyCode: 'EGP', timezone: 'Africa/Cairo', dateFormat: 'yyyy-MM-dd', locale: 'ar', themeKey: 'dark-professional', density: 'comfortable' },
    catalogs: {
      currencies: [], paymentMethods: [], incomeCategories: [], expenseCategories: [],
      themes: BUILT_IN_THEMES.map((t) => ({ key: t.key, name: t.name, nameAr: t.nameAr, mode: t.mode, isDefault: t.key === 'dark-professional' })),
    },
  };
}

describe('Sign-in, lock/unlock, live backups & Owner recovery UI', () => {
  it('localizes auth errors, signs in, creates & reverifies a pinned backup, locks/unlocks, and signs out', async () => {
    const user = userEvent.setup();
    let wrongAttempts = 0;
    let locked = false;
    let loggedOut = false;
    const backups = [FIRST_BACKUP];

    const invoke = vi.fn(async (command: string, payload: Record<string, unknown>) => {
      if (command === 'app.getBootstrap') return ok(readyInfo());
      if (command === 'dashboard.summary') return ok({
        range: { fromDate: '2026-12-01', toDate: '2026-12-10', today: '2026-12-10' },
        trends: [],
        members: { total: 0, active: 0, inactive: 0, newInRange: 0 },
        memberRoster: [],
        attendance: { today: 0, insideNow: 0 },
        memberships: { active: 0, expiringIn7Days: 0, expired: 0 },
        finance: { cashInMinor: 0, cashOutMinor: 0, netCashMovementMinor: 0, outstandingReceivablesMinor: 0 },
      });
      if (command === 'auth.login') {
        if (payload['password'] !== 'N7!kQ9-vR2-mX4') {
          wrongAttempts += 1;
          return wrongAttempts >= 2
            ? fail({ code: 'LOGIN_THROTTLED', message: 'Too many failed attempts.', retryAfterSeconds: 900 })
            : fail({ code: 'INVALID_CREDENTIALS', message: 'Invalid username or password.' });
        }
        return ok(makeAuth('tok-login-abcdefghijklmnopqrstuvwxyz'));
      }
      if (command === 'backups.list') return loggedOut ? fail({ code: 'SESSION_EXPIRED', message: 'Ended.' }) : ok(backups);
      if (command === 'backups.create') {
        backups.unshift(MANUAL_BACKUP);
        return ok({
          recordId: MANUAL_BACKUP.id, fileName: MANUAL_BACKUP.fileName, filePath: MANUAL_BACKUP.filePath,
          manifestPath: `${MANUAL_BACKUP.filePath}.manifest.json`, sizeBytes: MANUAL_BACKUP.sizeBytes,
          sha256: MANUAL_BACKUP.sha256!, dbSchemaVersion: 3, integrityOk: true, foreignKeysOk: true, durationMs: 38.4,
        });
      }
      if (command === 'backups.verify') {
        return ok({ record: MANUAL_BACKUP, verified: true, errors: [] });
      }
      if (command === 'backups.restore') {
        return ok({ restored: true, restartRequired: true, backupFileName: MANUAL_BACKUP.fileName, preRestoreBackupFileName: 'gym-backup-pre-restore.sqlite' });
      }
      if (command === 'auth.lock') {
        locked = true;
        return ok(makeAuth(String(payload['sessionToken']), true).session);
      }
      if (command === 'auth.unlock') {
        if (payload['password'] !== 'N7!kQ9-vR2-mX4') {
          return fail({ code: 'INVALID_CREDENTIALS', message: 'Incorrect password.' });
        }
        locked = false;
        return ok(makeAuth(String(payload['sessionToken']), false));
      }
      if (command === 'auth.logout') {
        loggedOut = true;
        return ok({ loggedOut: true as const });
      }
      return fail({ code: 'UNKNOWN_COMMAND', message: command });
    });
    window.gym = { platform: 'browser-preview', invoke, onEvent: () => () => undefined } as unknown as GymBridge;

    render(<App />);
    expect(await screen.findByRole('heading', { name: 'تسجيل الدخول' })).toBeInTheDocument();

    await user.type(screen.getByLabelText('اسم المستخدم'), 'gym.owner');
    expect(screen.getByText('بيانات ناديك محفوظة على هذا الجهاز')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /تذكّرني على هذا الجهاز/u })).toBeChecked();
    await user.type(screen.getByLabelText('كلمة المرور'), 'wrong-pass');
    await user.click(screen.getByRole('button', { name: 'دخول' }));
    expect((await screen.findByRole('alert')).textContent).toContain('اسم المستخدم أو كلمة المرور غير صحيحة.');
    await user.click(screen.getByRole('button', { name: 'دخول' }));
    expect((await screen.findByRole('alert')).textContent).toContain('أعد المحاولة بعد 900 ثانية.');

    await user.clear(screen.getByLabelText('كلمة المرور'));
    await user.type(screen.getByLabelText('كلمة المرور'), 'N7!kQ9-vR2-mX4');
    await user.click(screen.getByRole('button', { name: 'دخول' }));

    expect(invoke).toHaveBeenCalledWith('auth.login', {
      username: 'gym.owner', password: 'N7!kQ9-vR2-mX4', remember: true,
    });
    expect(await screen.findByRole('heading', { name: 'لوحة التحكم' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'الإعدادات' }));
    await user.click(within(screen.getByRole('navigation', { name: 'أقسام الإعدادات' })).getByRole('button', { name: 'النسخ الاحتياطي' }));
    await user.click(screen.getByRole('button', { name: 'النسخ الاحتياطية الموثّقة' }));
    expect(await screen.findByRole('heading', { name: 'النسخ الاحتياطية الموثّقة' })).toBeInTheDocument();
    expect(await screen.findByText('gym-backup-first.sqlite')).toBeInTheDocument();
    expect(screen.getByText('صلاحيات المالك الكاملة')).toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: 'تثبيت النسخة ضد التهذيب' }));
    await user.click(screen.getByRole('button', { name: 'إنشاء نسخة موثّقة الآن' }));
    expect(await screen.findByTestId('manual-backup-sha256')).toHaveTextContent('d'.repeat(64));
    await waitFor(() => expect(screen.getByText('gym-backup-manual.sqlite')).toBeInTheDocument());
    expect(invoke).toHaveBeenCalledWith('backups.create', expect.objectContaining({ pin: true }));

    const manualRow = screen.getByText('gym-backup-manual.sqlite').closest('li')!;
    await user.click(within(manualRow).getByRole('button', { name: 'إعادة فحص' }));
    expect(await screen.findByText('اجتازت النسخة الفحص الكامل والبصمة وملف التوثيق.')).toBeInTheDocument();
    await user.click(within(manualRow).getByRole('button', { name: 'استعادة' }));
    expect(await screen.findByRole('heading', { name: 'استعادة قاعدة البيانات' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('كلمة مرور المالك الحالية'), 'N7!kQ9-vR2-mX4');
    await user.type(screen.getByLabelText('اكتب عبارة التأكيد حرفيًا'), RESTORE_DATABASE_CONFIRMATIONS.ar);
    await user.click(screen.getByRole('button', { name: 'استعادة وإعادة التشغيل' }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('backups.restore', {
      sessionToken: 'tok-login-abcdefghijklmnopqrstuvwxyz', id: MANUAL_BACKUP.id,
      password: 'N7!kQ9-vR2-mX4', confirmation: RESTORE_DATABASE_CONFIRMATIONS.ar,
    }));
    expect(await screen.findByText(/سيعاد تشغيل التطبيق الآن/u)).toBeInTheDocument();

    // Lock -> wrong unlock -> correct unlock.
    await user.click(screen.getByRole('button', { name: 'قفل الجلسة' }));
    expect(locked).toBe(true);
    expect(await screen.findByRole('heading', { name: 'الجلسة مقفلة' })).toBeInTheDocument();
    expect(screen.queryByLabelText('اسم المستخدم')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('كلمة المرور'), 'bad');
    await user.click(screen.getByRole('button', { name: 'فتح الجلسة' }));
    expect((await screen.findByRole('alert')).textContent).toContain('اسم المستخدم أو كلمة المرور غير صحيحة.');
    await user.clear(screen.getByLabelText('كلمة المرور'));
    await user.type(screen.getByLabelText('كلمة المرور'), 'N7!kQ9-vR2-mX4');
    await user.click(screen.getByRole('button', { name: 'فتح الجلسة' }));
    expect(await screen.findByRole('heading', { name: 'لوحة التحكم' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'الإعدادات' }));
    await user.click(within(screen.getByRole('navigation', { name: 'أقسام الإعدادات' })).getByRole('button', { name: 'النسخ الاحتياطي' }));
    await user.click(screen.getByRole('button', { name: 'النسخ الاحتياطية الموثّقة' }));
    expect(await screen.findByRole('heading', { name: 'النسخ الاحتياطية الموثّقة' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'تسجيل الخروج' }));
    expect(await screen.findByRole('heading', { name: 'تسجيل الدخول' })).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith('auth.logout', { sessionToken: 'tok-login-abcdefghijklmnopqrstuvwxyz' });
  });

  it('restores an opted-in desktop session automatically after app startup', async () => {
    const info = { ...readyInfo(), platform: 'win32' };
    const restored = makeAuth('tok-remembered-session-abcdefghijklmnopqrstuvwxyz');
    const invoke = vi.fn(async (command: string) => {
      if (command === 'app.getBootstrap') return ok(info);
      if (command === 'auth.restoreRemembered') return ok(restored);
      if (command === 'dashboard.summary') return ok({
        range: { fromDate: '2026-12-01', toDate: '2026-12-10', today: '2026-12-10' },
        trends: [],
        members: { total: 0, active: 0, inactive: 0, newInRange: 0 },
        memberRoster: [],
        attendance: { today: 0, insideNow: 0 },
        memberships: { active: 0, expiringIn7Days: 0, expired: 0 },
        finance: { cashInMinor: 0, cashOutMinor: 0, netCashMovementMinor: 0, outstandingReceivablesMinor: 0 },
      });
      return fail({ code: 'UNKNOWN_COMMAND', message: command });
    });
    window.gym = { platform: 'win32', invoke, onEvent: () => () => undefined } as unknown as GymBridge;

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'لوحة التحكم' })).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith('auth.restoreRemembered', {});
    expect(screen.queryByRole('heading', { name: 'تسجيل الدخول' })).not.toBeInTheDocument();
  });

  it('recovers Owner with one-time key, shows rotated key once, and switches UI to English LTR', async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
    const invoke = vi.fn(async (command: string, payload: Record<string, unknown>) => {
      if (command === 'app.getBootstrap') return ok(readyInfo());
      if (command === 'auth.recoverOwner') {
        if (payload['recoveryKey'] !== 'OLDKEY-00000-00000-00000-000000') {
          return fail({ code: 'RECOVERY_FAILED', message: 'Invalid key.' });
        }
        return ok({
          ownerUserId: 'u-owner', ownerUsername: 'gym.owner',
          recoveryKey: 'NEW00-KEY11-ROT22-ATED3-KEY456', revokedSessions: 3,
        });
      }
      return fail({ code: 'UNKNOWN_COMMAND', message: command });
    });
    window.gym = { platform: 'browser-preview', invoke, onEvent: () => () => undefined } as unknown as GymBridge;

    render(<App />);
    await screen.findByRole('heading', { name: 'تسجيل الدخول' });
    await user.click(screen.getByRole('button', { name: 'English' }));
    expect(document.documentElement.dir).toBe('ltr');
    await user.click(await screen.findByRole('button', { name: 'Recover Owner account with recovery key' }));

    await user.type(screen.getByLabelText('Username'), 'gym.owner');
    await user.type(screen.getByLabelText('Current recovery key'), 'OLDKEY-00000-00000-00000-000000');
    await user.type(screen.getByLabelText('New password'), 'Z4!pL8#wT6@qY9');
    await user.type(screen.getByLabelText('Confirm new password'), 'Z4!pL8#wT6@qY0');
    await user.click(screen.getByRole('button', { name: 'Recover & rotate key' }));
    expect(await screen.findByText('Password confirmation does not match.')).toBeInTheDocument();
    expect(invoke).not.toHaveBeenCalledWith('auth.recoverOwner', expect.anything());

    await user.clear(screen.getByLabelText('Confirm new password'));
    await user.type(screen.getByLabelText('Confirm new password'), 'Z4!pL8#wT6@qY9');
    await user.click(screen.getByRole('button', { name: 'Recover & rotate key' }));

    expect(await screen.findByLabelText('Owner recovery key')).toHaveTextContent('NEW00-KEY11-ROT22-ATED3-KEY456');
    expect(screen.getByText(/3 active session\(s\) were revoked/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith('NEW00-KEY11-ROT22-ATED3-KEY456'));
    await user.click(screen.getByRole('button', { name: 'Back to sign in' }));
    expect(screen.getByLabelText('Username')).toHaveValue('gym.owner');
    expect(screen.queryByText('NEW00-KEY11-ROT22-ATED3-KEY456')).not.toBeInTheDocument();
  });
});
