import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { RememberedSessionVault } from '../src/main/remembered-session-vault';

/**
 * DEV-only browser-preview session vault. The session token is AES-GCM encrypted on disk;
 * the per-process key never reaches the renderer or disk. A browser reload reuses this server
 * process and can restore the token; restarting the preview server intentionally invalidates it.
 */
export function createPreviewSessionVault(filePath: string): RememberedSessionVault {
  const key = randomBytes(32);
  const directory = path.dirname(filePath);
  fs.mkdirSync(directory, { recursive: true });
  // The encryption key is intentionally process-only, so discard any stale ciphertext on startup.
  try { fs.rmSync(filePath, { force: true }); } catch { /* Best effort cleanup. */ }

  return {
    write(token) {
      if (typeof token !== 'string' || token.length < 20 || token.length > 200) {
        throw new Error('Invalid remembered session token.');
      }
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const ciphertext = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
      const packed = Buffer.concat([Buffer.from('GYPV1'), iv, cipher.getAuthTag(), ciphertext]);
      const tempPath = `${filePath}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
      try {
        fs.writeFileSync(tempPath, packed, { mode: 0o600, flag: 'wx' });
        fs.renameSync(tempPath, filePath);
        try { fs.chmodSync(filePath, 0o600); } catch { /* Best effort on platforms without POSIX modes. */ }
      } finally {
        try { fs.rmSync(tempPath, { force: true }); } catch { /* Best effort cleanup. */ }
      }
    },
    read() {
      try {
        const packed = fs.readFileSync(filePath);
        if (packed.length < 33 || packed.subarray(0, 5).toString('ascii') !== 'GYPV1') return null;
        const iv = packed.subarray(5, 17);
        const tag = packed.subarray(17, 33);
        const ciphertext = packed.subarray(33);
        const decipher = createDecipheriv('aes-256-gcm', key, iv);
        decipher.setAuthTag(tag);
        const token = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
        return token.length >= 20 && token.length <= 200 ? token : null;
      } catch {
        return null;
      }
    },
    clear() {
      try { fs.rmSync(filePath, { force: true }); } catch { /* Best effort cleanup. */ }
    },
  };
}
