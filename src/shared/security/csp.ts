import policy from './csp.json';

export interface CspDirective {
  name: string;
  sources: string[];
  devLoopback?: boolean;
  devWebSocket?: boolean;
}

export const LOCAL_CSP_DIRECTIVES: readonly CspDirective[] = policy.directives;

function loopbackDevOrigins(devServerUrl?: string): { http: string; ws: string } | null {
  if (!devServerUrl) return null;
  try {
    const url = new URL(devServerUrl);
    if (url.protocol !== 'http:') return null;
    if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost' && url.hostname !== '[::1]') return null;
    return { http: ` ${url.origin}`, ws: ` ws://${url.host}` };
  } catch {
    return null;
  }
}

export function formatLocalCsp(directives: readonly CspDirective[], devServerUrl?: string): string {
  const dev = loopbackDevOrigins(devServerUrl);
  return directives
    .map((d) => {
      const extra = dev && d.devLoopback ? `${dev.http}${d.devWebSocket ? dev.ws : ''}` : '';
      return `${d.name} ${d.sources.join(' ')}${extra}`;
    })
    .join('; ');
}

/**
 * Single CSP policy source (csp.json) for both Main response headers (dev/http) and the production
 * index.html `<meta http-equiv="Content-Security-Policy">` (file:// loads).
 * `style-src 'unsafe-inline'` is required solely for ThemeProvider setting `--gym-*` custom properties
 * via element.style; scripts remain strictly `'self'` with no eval and no remote origins.
 */
export function buildLocalCsp(devServerUrl?: string): string {
  return formatLocalCsp(LOCAL_CSP_DIRECTIVES, devServerUrl);
}
