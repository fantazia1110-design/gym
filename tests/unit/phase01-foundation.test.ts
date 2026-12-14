import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AppError, toErrorPayload } from '../../src/shared/errors';
import {
  BUILT_IN_ROLES,
  PERMISSIONS,
  PERMISSION_SET,
  resolveRolePatterns,
  rolePermissionKeys,
} from '../../src/shared/permissions';
import { MODULES } from '../../src/shared/modules';
import {
  assertSafeDatabaseLocation,
  isUncOrNetworkPath,
  resolveRuntimePaths,
} from '../../src/main/runtime-paths';

describe('PHASE 01 — foundation contracts', () => {
  it('keeps error payloads free of stack traces and raw SQLite messages', () => {
    const sqliteErr = Object.assign(new Error('UNIQUE constraint failed: users.username; SELECT * FROM users WHERE password=secret'), {
      code: 'ERR_SQLITE_ERROR',
    });
    const payload = toErrorPayload(sqliteErr);
    expect(payload.code).toBe('CONFLICT');
    expect(JSON.stringify(payload)).not.toContain('users.username');
    expect(JSON.stringify(payload)).not.toContain('secret');

    const zodPayload = toErrorPayload(z.object({ amount: z.number().int().positive() }).safeParse({ amount: -1 }).error);
    expect(zodPayload.code).toBe('VALIDATION_ERROR');
    expect(zodPayload.fields?.[0]?.path).toBe('amount');

    const internal = toErrorPayload(new Error('token=abc at stack'));
    expect(internal.code).toBe('INTERNAL_ERROR');
    expect(internal.message).not.toContain('abc');
    expect(new AppError('FORBIDDEN', 'Denied').toPayload().code).toBe('FORBIDDEN');
  });

  it('defines unique permissions and resolves all 8 built-in roles without unknown keys', () => {
    const keys = PERMISSIONS.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.length).toBeGreaterThan(130);
    expect(BUILT_IN_ROLES).toHaveLength(8);

    const owner = rolePermissionKeys(BUILT_IN_ROLES[0]!);
    expect(owner).toHaveLength(keys.length);

    const byKey = new Map(BUILT_IN_ROLES.map((r) => [r.key, new Set(rolePermissionKeys(r))]));
    expect(byKey.get('receptionist')?.has('members:create')).toBe(true);
    expect(byKey.get('receptionist')?.has('finance:refund')).toBe(false);
    expect(byKey.get('receptionist')?.has('users:manage')).toBe(false);
    expect(byKey.get('accountant')?.has('finance:refund')).toBe(true);
    expect(byKey.get('accountant')?.has('users:create')).toBe(false);
    expect(byKey.get('trainer')?.has('fitness:viewSensitive')).toBe(true);
    expect(byKey.get('trainer')?.has('hr:viewSalary')).toBe(false);
    expect(byKey.get('manager')?.has('finance:closeDay')).toBe(true);
    expect(byKey.get('manager')?.has('backups:restore')).toBe(false);
    expect(resolveRolePatterns(['members:view'])).toEqual(['members:view']);
    expect(resolveRolePatterns(['finance:*'], ['finance:refund'])).not.toContain('finance:refund');
    expect(() => resolveRolePatterns(['unknown:view'])).toThrow(/Unknown permission/);
    for (const r of BUILT_IN_ROLES) {
      for (const k of rolePermissionKeys(r)) expect(PERMISSION_SET.has(k)).toBe(true);
    }
  });

  it('every module references an existing view permission', () => {
    for (const m of MODULES) {
      expect(PERMISSION_SET.has(m.viewPermission), m.key).toBe(true);
    }
  });

  it('separates app install files, user DB, attachments and backups on Windows', () => {
    const paths = resolveRuntimePaths({
      platform: 'win32',
      appDataDir: 'C:\\Users\\sara\\AppData\\Roaming',
      userHomeDir: 'C:\\Users\\sara',
      programDataDir: 'C:\\ProgramData',
      installDir: 'C:\\Program Files\\Gym Management System',
    });
    expect(paths.dbPath).toBe('C:\\Users\\sara\\AppData\\Roaming\\GymManagementSystem\\gym.sqlite');
    expect(paths.backupDir).toBe('C:\\Users\\sara\\GymManagementBackups');
    expect(paths.progressPhotosDir).toContain('attachments\\progress');
    expect(paths.scope).toBe('user');

    const machine = resolveRuntimePaths({
      platform: 'win32',
      appDataDir: 'C:\\Users\\sara\\AppData\\Roaming',
      userHomeDir: 'C:\\Users\\sara',
      programDataDir: 'C:\\ProgramData',
      env: { GYM_DATA_SCOPE: 'machine' },
    });
    expect(machine.dbPath).toBe('C:\\ProgramData\\GymManagementSystem\\gym.sqlite');
  });

  it('rejects UNC network SQLite paths and install-directory databases', () => {
    expect(isUncOrNetworkPath('\\\\server\\gym\\gym.sqlite')).toBe(true);
    expect(isUncOrNetworkPath('//nas/gym/gym.sqlite')).toBe(true);
    expect(isUncOrNetworkPath('C:\\Data\\gym.sqlite')).toBe(false);
    expect(() =>
      resolveRuntimePaths({
        platform: 'win32',
        appDataDir: 'C:\\Users\\u\\AppData\\Roaming',
        userHomeDir: 'C:\\Users\\u',
        env: { GYM_DATA_DIR: '\\\\NAS\\GymData' },
      }),
    ).toThrowError(/network share/i);

    expect(() =>
      assertSafeDatabaseLocation(
        'C:\\Program Files\\Gym Management System\\resources\\gym.sqlite',
        'C:\\Program Files\\Gym Management System',
        'win32',
      ),
    ).toThrowError(/installation directory/i);
  });
});
