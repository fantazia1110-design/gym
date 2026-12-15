import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Session, WebContents } from 'electron';
import { buildLocalCsp } from '../shared/security/csp';

export { buildLocalCsp };

export type WebContentsLike = Pick<WebContents, 'setWindowOpenHandler' | 'on'>;
export type SessionLike = Pick<Session, 'webRequest'>;
type CameraPermissionSessionLike = Pick<Session, 'setPermissionCheckHandler' | 'setPermissionRequestHandler'>;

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

export function applyCameraPermissionPolicy(
  session: CameraPermissionSessionLike,
  rendererFilePath: string,
  devServerUrl?: string,
): void {
  const isTrustedCameraRequest = (webContents: WebContents | null, requestingUrl?: string): boolean => {
    // Require the requesting frame URL itself to be trusted. Checking only the top-level
    // WebContents URL would let an embedded frame inherit camera access from the app.
    const sourceUrl = requestingUrl || webContents?.getURL() || '';
    return isTrustedRendererUrl(sourceUrl, rendererFilePath, devServerUrl);
  };

  session.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const mediaTypes = 'mediaTypes' in details ? details.mediaTypes ?? [] : [];
    const cameraOnly = mediaTypes.includes('video') && !mediaTypes.includes('audio');
    callback(
      permission === 'media'
        && cameraOnly
        && details.isMainFrame
        && isTrustedCameraRequest(webContents, details.requestingUrl),
    );
  });

  session.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
    void requestingOrigin;
    return permission === 'media'
      && details.mediaType === 'video'
      && isTrustedCameraRequest(webContents, details.requestingUrl);
  });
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
