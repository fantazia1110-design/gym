import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Session, WebContents } from 'electron';
import { AppError } from '../../src/shared/errors';
import {
  GYM_CMD_CHANNEL,
  IPC_PAYLOAD_MAX_CHARS,
  isAllowedCommand,
  type BootstrapInfoDto,
} from '../../src/shared/ipc/contracts';
import { buildLocalCsp } from '../../src/shared/security/csp';
import { dispatchIpcCommand, registerIpcMain, type CommandHandlers } from '../../src/main/ipc/router';
import {
  applyCameraPermissionPolicy,
  applyContentSecurityPolicy,
  hardenWebContents,
  isTrustedRendererUrl,
} from '../../src/main/window-security';
import { generateIcons } from '../../scripts/generate-icons';
import { parseDecimalToMinor } from '../../src/shared/money/decimal';

function stubHandlers(overrides: Partial<CommandHandlers> = {}): CommandHandlers {
  return {
    'app.getBootstrap': () => ({ appVersion: '1.0.0-test' }) as unknown as BootstrapInfoDto,
    'app.retryStartup': () => ({ appVersion: '1.0.0-test' }) as unknown as BootstrapInfoDto,
    'setup.validateStep': () => ({ valid: true, fields: [] }),
    'setup.preflight': () => {
      throw new Error("SQLITE_CONSTRAINT: SELECT password_hash, recovery_key FROM users WHERE token='top-secret'");
    },
    'setup.complete': () => {
      throw new AppError('BACKUP_FAILED', 'Insufficient free disk space in backup destination.');
    },
    'auth.login': () => { throw new AppError('INVALID_CREDENTIALS', 'Invalid username or password.'); },
    'auth.me': () => { throw new AppError('UNAUTHENTICATED', 'Sign in is required.'); },
    'auth.logout': () => ({ loggedOut: true as const }),
    'auth.lock': () => { throw new AppError('UNAUTHENTICATED', 'Sign in is required.'); },
    'auth.unlock': () => { throw new AppError('INVALID_CREDENTIALS', 'Incorrect password.'); },
    'auth.recoverOwner': () => { throw new AppError('RECOVERY_FAILED', 'Invalid recovery key.'); },
    'backups.list': () => [],
    'backups.create': () => { throw new AppError('UNAUTHENTICATED', 'Sign in is required.'); },
    'backups.verify': () => { throw new AppError('NOT_FOUND', 'Backup record was not found.'); },
    'backups.policy.get': () => ({ dailyEnabled: true, dailyTime: '23:30', lastScheduledBackup: null }),
    'backups.policy.update': () => ({ dailyEnabled: true, dailyTime: '23:30', lastScheduledBackup: null }),
    'club.profile.update': ({ name, phone, logoRelativePath, defaultCurrencyCode, timeFormat, dateFormat, workingHours, holidays }) => ({ name, phone, logoRelativePath, defaultCurrencyCode, timeFormat, dateFormat, workingHours, holidays }),
    ...overrides,
  };
}

describe('IPC allowlist, Zod validation, size guard & secret-safe errors', () => {
  it('rejects unknown/prototype commands and malformed envelopes', async () => {
    const h = stubHandlers();
    for (const command of ['db.query', 'shell.exec', '__proto__', 'constructor', 'toString']) {
      const res = await dispatchIpcCommand(h, { command, payload: {} });
      expect(res.ok, command).toBe(false);
      if (!res.ok) expect(res.error.code).toBe('UNKNOWN_COMMAND');
    }
    const diagnostic = await dispatchIpcCommand(h, { command: 'members.search\n<script>', payload: {} });
    expect(diagnostic).toMatchObject({ ok: false, error: { code: 'UNKNOWN_COMMAND', message: 'IPC command "members.searchscript" is not in the application allowlist.' } });
    for (const bad of [null, [], 'app.getBootstrap', 42]) {
      const res = await dispatchIpcCommand(h, bad);
      expect(res.ok).toBe(false);
    }
  });

  it('keeps member profile and code settings available through the shared IPC allowlist', () => {
    expect(isAllowedCommand('members.profile')).toBe(true);
    expect(isAllowedCommand('members.codeSettings.get')).toBe(true);
    expect(isAllowedCommand('members.codeSettings.update')).toBe(true);
  });

  it('dispatches global member code updates through the allowlist and accepts only one selected code', async () => {
    const sessionToken = 'tok-member-code-settings-abcdefghijklmnopqrstuvwxyz';
    const handlers = stubHandlers({
      'members.codeSettings.get': () => ({ mode: 'qr' }),
      'members.codeSettings.update': ({ mode }) => ({ mode }),
    });
    const get = await dispatchIpcCommand(handlers, {
      command: 'members.codeSettings.get', payload: { sessionToken },
    });
    expect(get).toMatchObject({ ok: true, data: { mode: 'qr' } });
    const update = await dispatchIpcCommand(handlers, {
      command: 'members.codeSettings.update', payload: { sessionToken, mode: 'barcode' },
    });
    expect(update).toMatchObject({ ok: true, data: { mode: 'barcode' } });
    const rejectBoth = await dispatchIpcCommand(handlers, {
      command: 'members.codeSettings.update', payload: { sessionToken, mode: 'both' },
    });
    expect(rejectBoth).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });
  });

  it('includes backup policy read and update commands in the shared application allowlist', async () => {
    const h = stubHandlers();
    const sessionToken = 'tok-ipc-backup-policy-abcdefghijklmnopqrstuvwxyz';
    const read = await dispatchIpcCommand(h, { command: 'backups.policy.get', payload: { sessionToken } });
    expect(read).toMatchObject({ ok: true, data: { dailyEnabled: true, dailyTime: '23:30' } });
    const update = await dispatchIpcCommand(h, {
      command: 'backups.policy.update',
      payload: { sessionToken, dailyEnabled: false, dailyTime: '22:15' },
    });
    expect(update).toMatchObject({ ok: true, data: { dailyEnabled: true, dailyTime: '23:30' } });
    const profile = await dispatchIpcCommand(h, {
      command: 'club.profile.update',
      payload: {
        sessionToken, name: 'نادي القوة', phone: '+201000000000', logoRelativePath: '', logoImageDataUrl: '',
        defaultCurrencyCode: 'EGP', timeFormat: '12h', dateFormat: 'yyyy-MM-dd',
        workingHours: Object.fromEntries(Array.from({ length: 7 }, (_, day) => [String(day), { closed: false, open: '08:00', close: '23:00' }])),
        holidays: [],
      },
    });
    expect(profile).toMatchObject({ ok: true, data: { name: 'نادي القوة', phone: '+201000000000', logoRelativePath: '', defaultCurrencyCode: 'EGP', timeFormat: '12h', dateFormat: 'yyyy-MM-dd', holidays: [] } });
  });

  it('validates per-command Zod payloads and enforces payload size cap', async () => {
    const h = stubHandlers();
    const badStep = await dispatchIpcCommand(h, { command: 'setup.validateStep', payload: { step: 9, data: {} } });
    expect(badStep).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });

    const extraKey = await dispatchIpcCommand(h, { command: 'app.getBootstrap', payload: { admin: true } });
    expect(extraKey).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });

    const big = await dispatchIpcCommand(h, {
      command: 'setup.validateStep',
      payload: { step: 1, data: { blob: 'x'.repeat(IPC_PAYLOAD_MAX_CHARS + 10) } },
    });
    expect(big).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
  });

  it('sanitizes raw SQL/secrets/stacks from unexpected errors while preserving safe AppError payloads', async () => {
    const h = stubHandlers();
    const crashed = await dispatchIpcCommand(h, { command: 'setup.preflight', payload: {} });
    expect(crashed.ok).toBe(false);
    if (!crashed.ok) {
      expect(crashed.error.code).toBe('INTERNAL_ERROR');
      const serialized = JSON.stringify(crashed.error);
      expect(serialized).not.toContain('SELECT');
      expect(serialized).not.toContain('password_hash');
      expect(serialized).not.toContain('top-secret');
      expect(serialized).not.toContain('stack');
    }
    const safe = await dispatchIpcCommand(h, {
      command: 'setup.complete',
      payload: {
        profile: {}, owner: {}, finance: {}, database: {}, appearance: {},
      },
    });
    expect(safe).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });
    const good = await dispatchIpcCommand(h, { command: 'app.getBootstrap', payload: {} });
    expect(good).toEqual({ ok: true, data: { appVersion: '1.0.0-test' } });
  });

  it('enforces the license gate at the main-process IPC boundary while permitting setup recovery', async () => {
    let listener: ((event: { senderFrame: { url: string } }, env: unknown) => Promise<unknown>) | undefined;
    registerIpcMain(
      { handle: (_channel, fn) => { listener = fn; } },
      stubHandlers(),
      () => true,
      undefined,
      (envelope) => Boolean(envelope && typeof envelope === 'object' && ['app.getBootstrap', 'setup.validateStep'].includes(String((envelope as { command?: unknown }).command))),
    );
    const denied = await listener!({ senderFrame: { url: 'file:///app/index.html' } }, { command: 'auth.login', payload: {} });
    expect(denied).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
    const allowed = await listener!({ senderFrame: { url: 'file:///app/index.html' } }, { command: 'setup.validateStep', payload: { step: 1, data: {} } });
    expect(allowed).toMatchObject({ ok: true });
  });

  it('rejects untrusted renderer origins at the ipcMain boundary before dispatch', async () => {
    let listener: ((event: { senderFrame: { url: string } }, env: unknown) => Promise<unknown>) | undefined;
    const rejected: string[] = [];
    registerIpcMain(
      {
        handle(channel, fn) {
          expect(channel).toBe(GYM_CMD_CHANNEL);
          listener = fn;
        },
      },
      stubHandlers(),
      (url) => isTrustedRendererUrl(url, '/opt/app/dist/renderer/index.html'),
      (url) => rejected.push(url),
    );
    const evil = await listener!(
      { senderFrame: { url: 'https://attacker.example/index.html' } },
      { command: 'app.getBootstrap', payload: {} },
    );
    expect(evil).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
    expect(rejected).toHaveLength(1);

    const trusted = await listener!(
      { senderFrame: { url: 'file:///opt/app/dist/renderer/index.html#/setup' } },
      { command: 'app.getBootstrap', payload: {} },
    );
    expect(trusted).toMatchObject({ ok: true });
  });
});

describe('Window hardening, local CSP, Arabic decimal input & local icons', () => {
  const renderer = path.resolve('dist/renderer/index.html');

  it('trusts only the exact packaged renderer file or loopback dev origin', () => {
    const fileUrl = pathToFileURL(renderer).toString();
    expect(isTrustedRendererUrl(fileUrl, renderer)).toBe(true);
    expect(isTrustedRendererUrl(`${fileUrl}#/members`, renderer)).toBe(true);
    expect(isTrustedRendererUrl('https://example.com', renderer)).toBe(false);
    expect(isTrustedRendererUrl('file:///etc/passwd', renderer)).toBe(false);
    expect(
      isTrustedRendererUrl(pathToFileURL(path.resolve('dist/renderer/evil.html')).toString(), renderer),
    ).toBe(false);
    expect(isTrustedRendererUrl('http://127.0.0.1:5173/', renderer)).toBe(false);
    expect(isTrustedRendererUrl('http://127.0.0.1:5173/', renderer, 'http://127.0.0.1:5173')).toBe(true);
    expect(isTrustedRendererUrl('http://evil.example:5173/', renderer, 'http://evil.example:5173')).toBe(false);
  });

  it('grants camera-only media access to the trusted app renderer and denies other origins or media', () => {
    type RequestHandler = NonNullable<Parameters<Session['setPermissionRequestHandler']>[0]>;
    type CheckHandler = NonNullable<Parameters<Session['setPermissionCheckHandler']>[0]>;
    let requestHandler: RequestHandler | undefined;
    let checkHandler: CheckHandler | undefined;
    const permissionSession = {
      setPermissionRequestHandler(handler: RequestHandler | null) { requestHandler = handler ?? undefined; },
      setPermissionCheckHandler(handler: CheckHandler | null) { checkHandler = handler ?? undefined; },
    } as unknown as Session;
    applyCameraPermissionPolicy(permissionSession, renderer);

    const trustedUrl = pathToFileURL(renderer).toString();
    const contents = { getURL: () => trustedUrl } as WebContents;
    const request = (permission: Parameters<RequestHandler>[1], requestingUrl: string, mediaTypes: Array<'video' | 'audio'>, isMainFrame = true) => {
      let granted: boolean | undefined;
      requestHandler!(contents, permission, (value) => { granted = value; }, { requestingUrl, isMainFrame, mediaTypes });
      return granted;
    };

    expect(request('media', trustedUrl, ['video'])).toBe(true);
    expect(request('media', trustedUrl, ['audio'])).toBe(false);
    expect(request('media', trustedUrl, ['video', 'audio'])).toBe(false);
    expect(request('display-capture', trustedUrl, ['video'])).toBe(false);
    expect(request('media', 'https://attacker.example/frame.html', ['video'], false)).toBe(false);

    expect(checkHandler!(contents, 'media', 'file://', { requestingUrl: trustedUrl, mediaType: 'video' })).toBe(true);
    expect(checkHandler!(contents, 'media', 'file://', { requestingUrl: trustedUrl, mediaType: 'audio' })).toBe(false);
    expect(checkHandler!(contents, 'media', 'https://attacker.example', { requestingUrl: 'https://attacker.example/frame.html', mediaType: 'video' })).toBe(false);
  });

  it('denies window.open and cancels external navigation, and enforces CSP headers', () => {
    let openHandler: ((d: { url: string }) => { action: string }) | undefined;
    let navHandler: ((e: { preventDefault(): void }, url: string) => void) | undefined;
    const contents = {
      setWindowOpenHandler(fn: (d: { url: string }) => { action: 'deny' }) {
        openHandler = fn;
      },
      on(event: string, fn: (e: { preventDefault(): void }, url: string) => void) {
        if (event === 'will-navigate') navHandler = fn;
      },
    } as unknown as WebContents;
    hardenWebContents(contents, renderer);
    expect(openHandler!({ url: 'https://example.com' })).toEqual({ action: 'deny' });
    let prevented = 0;
    navHandler!({ preventDefault: () => { prevented += 1; } }, 'https://example.com');
    expect(prevented).toBe(1);
    navHandler!({ preventDefault: () => { prevented += 1; } }, `${pathToFileURL(renderer).toString()}#/dashboard`);
    expect(prevented).toBe(1);

    const prodCsp = buildLocalCsp();
    expect(prodCsp).toContain("script-src 'self'");
    expect(prodCsp).not.toContain('unsafe-eval');
    expect(prodCsp).not.toMatch(/https?:\/\//);
    expect(prodCsp).toContain("object-src 'none'");

    let headerListener:
      | ((d: { responseHeaders?: Record<string, string | string[]>; url: string }, cb: (r: { responseHeaders?: Record<string, string | string[]> }) => void) => void)
      | undefined;
    const ses = {
      webRequest: {
        onHeadersReceived(fn: NonNullable<typeof headerListener>) {
          headerListener = fn;
        },
      },
    } as unknown as Session;
    applyContentSecurityPolicy(ses, 'http://127.0.0.1:5173');
    let headers: Record<string, string | string[]> | undefined;
    headerListener!({ url: 'http://127.0.0.1:5173/', responseHeaders: {} }, (r) => {
      headers = r.responseHeaders;
    });
    expect(String(headers?.['Content-Security-Policy'])).toContain('ws://127.0.0.1:5173');
    expect(headers?.['X-Content-Type-Options']).toEqual(['nosniff']);
    expect(buildLocalCsp('http://127.0.0.1:5180')).toContain('connect-src \'self\' http://127.0.0.1:5180 ws://127.0.0.1:5180');
    expect(buildLocalCsp('http://evil.example:5173')).toBe(prodCsp);
  });

  it('parses Arabic-Indic digits and separators without float drift', () => {
    expect(parseDecimalToMinor('٢٬٥٠٠٫٧٥', 2)).toEqual({ ok: true, minor: 250075 });
    expect(parseDecimalToMinor('١٢٫٣٤٥', 3)).toEqual({ ok: true, minor: 12345 });
    expect(parseDecimalToMinor('١٠٫٠٠١', 2)).toEqual({ ok: false, reason: 'precision' });
  });

  it('generates valid local PNG sizes and a multi-image Windows ICO without network access', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-icons-test-'));
    try {
      const res = generateIcons(path.join(dir, 'icons'), path.join(dir, 'public'));
      expect(res.sizes).toEqual([16, 24, 32, 48, 64, 128, 256, 512]);
      for (const s of res.sizes) {
        const png = fs.readFileSync(path.join(res.outDir, `icon-${s}.png`));
        expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
        expect(png.readUInt32BE(16)).toBe(s);
        expect(png.readUInt32BE(20)).toBe(s);
      }
      const ico = fs.readFileSync(res.icoPath);
      expect(ico.readUInt16LE(0)).toBe(0);
      expect(ico.readUInt16LE(2)).toBe(1);
      expect(ico.readUInt16LE(4)).toBe(7);
      expect(ico.readUInt8(6)).toBe(16);
      expect(ico.readUInt8(6 + 6 * 16)).toBe(0); // 256 encoded as 0 per ICO spec
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
