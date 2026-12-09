import path from 'node:path';
import { AppError } from '../shared/errors';
import { DB_FILE_NAME } from '../shared/constants';

export interface RuntimePathInput {
  platform: NodeJS.Platform | string;
  appDataDir: string;
  userHomeDir: string;
  installDir?: string | undefined;
  programDataDir?: string | undefined;
  env?: Record<string, string | undefined>;
}

export interface RuntimePaths {
  dataDir: string;
  dbPath: string;
  walPath: string;
  shmPath: string;
  attachmentsDir: string;
  memberPhotosDir: string;
  documentsDir: string;
  progressPhotosDir: string;
  logosDir: string;
  logsDir: string;
  backupDir: string;
  tempDir: string;
  scope: 'user' | 'machine' | 'custom';
}

/** Pure check usable in unit tests for both POSIX and Windows paths. */
export function isUncOrNetworkPath(candidate: string): boolean {
  const normalized = candidate.trim();
  return normalized.startsWith('\\\\') || normalized.startsWith('//') || normalized.startsWith('\\\\?\\UNC\\');
}

function isInside(child: string, parent: string, win: boolean): boolean {
  const p = win ? path.win32 : path.posix;
  const rel = p.relative(p.resolve(parent), p.resolve(child));
  if (win ? /^[a-zA-Z]:/.test(rel) : rel.startsWith('/')) return false;
  return rel === '' || (!rel.startsWith('..') && !p.isAbsolute(rel));
}

function normalizeForPlatform(candidate: string, win: boolean): string {
  const p = win ? path.win32 : path.posix;
  return p.resolve(candidate);
}

export function assertSafeDatabaseLocation(dbPath: string, installDir: string | undefined, platform: string): void {
  const win = platform === 'win32' || /^[a-zA-Z]:[\\/]/.test(dbPath);
  if (isUncOrNetworkPath(dbPath)) {
    throw new AppError(
      'NETWORK_PATH_FORBIDDEN',
      'The live SQLite database must reside on a local disk, never on a network share. Network folders may only be used for backups.',
      { messageKey: 'errors.networkDbForbidden' },
    );
  }
  if (installDir) {
    const p = win ? path.win32 : path.posix;
    const child = normalizeForPlatform(dbPath, win);
    const parent = normalizeForPlatform(installDir, win);
    if (isInside(child.toLowerCase(), parent.toLowerCase(), win)) {
      throw new AppError(
        'CONFLICT',
        'The database cannot be stored inside the application installation directory because updates replace that folder.',
        { messageKey: 'errors.dbInsideInstallDir' },
      );
    }
    void p;
  }
}

export function resolveRuntimePaths(input: RuntimePathInput): RuntimePaths {
  const env = input.env ?? {};
  const win = input.platform === 'win32';
  const join = (...parts: string[]) => (win ? path.win32.join(...parts) : path.posix.join(...parts));
  const baseApp = join(input.appDataDir, 'GymManagementSystem');

  let dataDir: string;
  let scope: RuntimePaths['scope'];
  if (env['GYM_DATA_DIR'] && env['GYM_DATA_DIR'].trim() !== '') {
    dataDir = normalizeForPlatform(env['GYM_DATA_DIR'].trim(), win);
    scope = 'custom';
  } else if (env['GYM_DATA_SCOPE'] === 'machine' && input.programDataDir) {
    dataDir = join(input.programDataDir, 'GymManagementSystem');
    scope = 'machine';
  } else {
    dataDir = baseApp;
    scope = 'user';
  }

  const dbPath = join(dataDir, DB_FILE_NAME);
  assertSafeDatabaseLocation(dbPath, input.installDir, input.platform);

  const backupDir = env['GYM_BACKUP_DIR']?.trim()
    ? normalizeForPlatform(env['GYM_BACKUP_DIR'].trim(), win)
    : join(input.userHomeDir, 'GymManagementBackups');

  const attachmentsDir = join(dataDir, 'attachments');
  const tempDir = join(dataDir, 'tmp');
  assertSafeDatabaseLocation(join(tempDir, 'scratch.sqlite'), input.installDir, input.platform);

  return {
    dataDir,
    dbPath,
    walPath: `${dbPath}-wal`,
    shmPath: `${dbPath}-shm`,
    attachmentsDir,
    memberPhotosDir: join(attachmentsDir, 'members'),
    documentsDir: join(attachmentsDir, 'documents'),
    progressPhotosDir: join(attachmentsDir, 'progress'),
    logosDir: join(attachmentsDir, 'branding'),
    logsDir: join(dataDir, 'logs'),
    backupDir,
    tempDir,
    scope,
  };
}
