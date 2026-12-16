import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { createMainServices, createResilientCommandHandlers, type MainServices } from '../src/main/service-container';
import { dispatchIpcCommand, type CommandHandlers } from '../src/main/ipc/router';
import { resolveRuntimePaths, type RuntimePaths } from '../src/main/runtime-paths';
import { sidecarPathFor } from '../src/shared/backup/manifest';
import { createPreviewSessionVault } from './preview-session-vault';
import { toErrorPayload, type ErrorPayload } from '../src/shared/errors';
import { IPC_PAYLOAD_MAX_CHARS } from '../src/shared/ipc/contracts';

export const PREVIEW_RELATIVE_ROOT = path.join('.tmp', 'browser-preview');
const BODY_LIMIT_BYTES = IPC_PAYLOAD_MAX_CHARS + 64 * 1024;

/** Exact-match guard: reset may ONLY ever delete `<repo>/.tmp/browser-preview` (and never a symlink). */
export function assertIsolatedPreviewRoot(candidate: string, repoRoot: string): string {
  const expected = path.resolve(repoRoot, PREVIEW_RELATIVE_ROOT);
  const resolved = path.resolve(candidate);
  if (resolved !== expected || resolved === path.parse(resolved).root) {
    throw new Error('Refusing preview reset outside .tmp/browser-preview.');
  }
  if (fs.existsSync(resolved) && fs.lstatSync(resolved).isSymbolicLink()) {
    throw new Error('Refusing preview reset on a symbolic link.');
  }
  return resolved;
}

export interface DownloadRecordLike {
  id: string;
  filePath: string;
  status: string;
  existsOnDisk: boolean;
}

/** Resolves a download strictly by verified record ID inside the isolated preview backup directory. */
export function resolvePreviewDownload(options: {
  backupDir: string;
  records: readonly DownloadRecordLike[];
  id: string;
  part?: string;
}): { filePath: string; fileName: string; contentType: string } | null {
  const record = options.records.find((r) => r.id === options.id);
  if (!record || record.status !== 'verified' || !record.existsOnDisk) return null;
  if (options.part && options.part !== 'sqlite' && options.part !== 'manifest') return null;
  const backupDir = path.resolve(options.backupDir);
  const target = path.resolve(options.part === 'manifest' ? sidecarPathFor(record.filePath) : record.filePath);
  if (path.dirname(target) !== backupDir) return null;
  try {
    if (!fs.existsSync(target) || !fs.statSync(target).isFile()) return null;
    if (fs.realpathSync(path.dirname(target)) !== fs.realpathSync(backupDir)) return null;
  } catch {
    return null;
  }
  return {
    filePath: target,
    fileName: path.basename(target),
    contentType: options.part === 'manifest' ? 'application/json; charset=utf-8' : 'application/vnd.sqlite3',
  };
}

export function isSameOriginMutation(req: IncomingMessage): boolean {
  if (req.headers['x-gym-preview'] !== '1') return false;
  const fetchSite = req.headers['sec-fetch-site'];
  if (fetchSite === 'cross-site' || fetchSite === 'same-site') return false;
  const origin = req.headers.origin;
  if (!origin) return true; // CLI smoke checks; browser fetch sends Origin on POST.
  try {
    if (new URL(origin).host === req.headers.host) return true;
    // If a reverse proxy rewrites Host to loopback, rely on browser-enforced Fetch Metadata same-origin.
    return fetchSite === 'same-origin' && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(String(req.headers.host ?? ''));
  } catch {
    return false;
  }
}

export interface PreviewRuntime {
  root: string;
  paths: () => RuntimePaths | null;
  handler: (req: IncomingMessage, res: ServerResponse) => void;
  close: () => Promise<void>;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const buf = Buffer.from(JSON.stringify(body), 'utf8');
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': buf.length,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(buf);
}

async function readBody(req: IncomingMessage, limit: number): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > limit) throw new Error('BODY_TOO_LARGE');
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function createPreviewRuntime(options: {
  repoRoot: string;
  migrationsDir: string;
  appVersion?: string;
}): Promise<PreviewRuntime> {
  const root = assertIsolatedPreviewRoot(path.join(options.repoRoot, PREVIEW_RELATIVE_ROOT), options.repoRoot);
  let services: MainServices | null = null;
  const rememberedSessionVault = createPreviewSessionVault(path.join(root, 'remembered-session.enc'));
  let startupError: ErrorPayload | null = null;
  let activePaths: RuntimePaths | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  const boot = async (): Promise<MainServices> => {
    try {
      const paths = resolveRuntimePaths({
        platform: process.platform,
        appDataDir: path.join(root, 'appdata'),
        userHomeDir: path.join(root, 'home'),
        installDir: path.join(options.repoRoot, 'dist'),
        env: {
          GYM_DATA_DIR: path.join(root, 'data'),
          GYM_BACKUP_DIR: path.join(root, 'backups'),
        },
      });
      activePaths = paths;
      const svc = await createMainServices(paths, {
        appVersion: options.appVersion ?? '1.0.0-browser-trial',
        migrationsDir: options.migrationsDir,
        platform: 'browser-preview',
        allowPreviewLogin: true,
        rememberedSessionVault,
      });
      services = svc;
      startupError = null;
      return svc;
    } catch (error) {
      startupError = toErrorPayload(error);
      throw error;
    }
  };

  const handlers: CommandHandlers = createResilientCommandHandlers({
    getServices: () => services,
    getStartupError: () => startupError,
    retryStartup: boot,
    onRecovered: (svc) => {
      services = svc;
      startupError = null;
    },
  });

  const serialize = <T>(job: () => Promise<T> | T): Promise<T> => {
    const run = queue.then(job, job);
    queue = run.catch(() => undefined);
    return run;
  };

  try {
    await boot();
  } catch {
    // Renderer receives safe startupError via app.getBootstrap; Reset can recreate the isolated folder.
  }

  const handler = (req: IncomingMessage, res: ServerResponse): void => {
    void serialize(async () => {
      const rawUrl = req.url ?? '/';
      const stripped = rawUrl.startsWith('/__preview') ? rawUrl.slice('/__preview'.length) || '/' : rawUrl;
      const url = new URL(stripped, 'http://preview.local');
      const method = req.method ?? 'GET';

      if (method === 'GET' && url.pathname === '/info') {
        const status = services ? services.bootstrap.getStatus() : null;
        const rows = services ? services.backups.list(500) : [];
        const latest = services ? services.backups.latestVerified() : null;
        sendJson(res, 200, {
          isolated: true,
          engine: 'main-services+sqlite',
          setupCompleted: Boolean(status?.setupCompleted),
          backupCount: rows.filter((r) => r.status === 'verified' && r.existsOnDisk).length,
          latestVerified: latest && fs.existsSync(latest.filePath)
            ? { id: latest.id, fileName: latest.fileName, sizeBytes: latest.sizeBytes, sha256: latest.sha256 }
            : null,
          ...(startupError ? { startupError } : {}),
        });
        return;
      }

      if (method === 'POST' && url.pathname === '/session') {
        if (!isSameOriginMutation(req)) {
          sendJson(res, 403, { error: 'Cross-origin preview session request rejected.' });
          return;
        }
        if (!services) {
          sendJson(res, 503, { error: 'Preview services are unavailable.' });
          return;
        }
        sendJson(res, 200, services.previewLogin());
        return;
      }

      if (method === 'POST' && url.pathname === '/ipc') {
        if (!isSameOriginMutation(req)) {
          sendJson(res, 403, { ok: false, error: { code: 'FORBIDDEN', message: 'Cross-origin or unmarked preview request rejected.' } });
          return;
        }
        let envelope: unknown;
        try {
          const text = await readBody(req, BODY_LIMIT_BYTES);
          envelope = JSON.parse(text) as unknown;
        } catch (error) {
          const tooLarge = error instanceof Error && error.message === 'BODY_TOO_LARGE';
          sendJson(res, tooLarge ? 413 : 400, {
            ok: false,
            error: {
              code: tooLarge ? 'RATE_LIMITED' : 'VALIDATION_ERROR',
              message: tooLarge ? 'Preview request body too large.' : 'Malformed JSON body.',
            },
          });
          return;
        }
        sendJson(res, 200, await dispatchIpcCommand(handlers, envelope));
        return;
      }

      if (method === 'POST' && url.pathname === '/reset') {
        if (!isSameOriginMutation(req)) {
          sendJson(res, 403, { ok: false, error: { code: 'FORBIDDEN', message: 'Cross-origin or unmarked reset rejected.' } });
          return;
        }
        services?.close();
        services = null;
        startupError = null;
        assertIsolatedPreviewRoot(root, options.repoRoot);
        fs.rmSync(root, { recursive: true, force: true });
        await boot();
        sendJson(res, 200, { ok: true, reset: true });
        return;
      }

      if (method === 'GET' && url.pathname === '/download') {
        if (req.headers['sec-fetch-site'] === 'cross-site' || !services || !activePaths) {
          sendJson(res, 404, { error: 'Not available' });
          return;
        }
        const target = resolvePreviewDownload({
          backupDir: activePaths.backupDir,
          records: services.backups.list(500),
          id: url.searchParams.get('id') ?? '',
          ...(url.searchParams.get('part') ? { part: url.searchParams.get('part')! } : {}),
        });
        if (!target) {
          sendJson(res, 404, { error: 'Verified preview backup not found.' });
          return;
        }
        const stat = fs.statSync(target.filePath);
        res.writeHead(200, {
          'content-type': target.contentType,
          'content-length': stat.size,
          'content-disposition': `attachment; filename="${target.fileName.replace(/"/g, '')}"`,
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
        });
        fs.createReadStream(target.filePath).pipe(res);
        return;
      }

      sendJson(res, 404, { error: 'Unknown preview endpoint.' });
    }).catch((error: unknown) => {
      if (!res.headersSent) sendJson(res, 500, { ok: false, error: toErrorPayload(error) });
      else res.end();
    });
  };

  return {
    root,
    paths: () => activePaths,
    handler,
    close: async () => {
      await queue;
      services?.close();
      services = null;
    },
  };
}
