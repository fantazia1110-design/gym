import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Session, WebContents } from 'electron';
import { buildLocalCsp } from '../shared/security/csp';

export { buildLocalCsp };

export type WebContentsLike = Pick<WebContents, 'setWindowOpenHandler' | 'on'>;
export type SessionLike = Pick<Session, 'webRequest'>;

function normalizeFile(candidate: string): string {
  return path.resolve(candidate).replace(/\\/g, '/').replace(/^[A-Z]:/, (d) => d.toLowerCase()).toLowerCase();
}

export function isTrustedRendererUrl(url: string, rendererFilePath: string, devServerUrl?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    if (devServerUrl) {
      const dev = new URL(devServerUrl);
      if (dev.hostname === '127.0.0.1' && parsed.origin === dev.origin) return true;
    }
    if (parsed.protocol !== 'file:') return false;
    return normalizeFile(fileURLToPath(parsed)) === normalizeFile(rendererFilePath);
  } catch {
    return false;
  }
}

export function applyContentSecurityPolicy(session: SessionLike, devServerUrl?: string): void {
  const csp = buildLocalCsp(devServerUrl);
  session.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [csp],
        'X-Content-Type-Options': ['nosniff'],
      },
    });
  });
}

export function hardenWebContents(
  contents: WebContentsLike,
  rendererFilePath: string,
  devServerUrl?: string,
): void {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (event, targetUrl) => {
    if (!isTrustedRendererUrl(targetUrl, rendererFilePath, devServerUrl)) event.preventDefault();
  });
}
