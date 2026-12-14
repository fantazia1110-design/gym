import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(value: string): Buffer;
  decryptString(value: Buffer): string;
}

export interface RememberedSessionVault {
  read(): string | null;
  write(token: string): void;
  clear(): void;
}

/** Stores only the opaque session token, encrypted by the operating system's credential storage. */
export function createRememberedSessionVault(filePath: string, storage: SafeStorageLike): RememberedSessionVault {
  const clear = () => {
    try { fs.rmSync(filePath, { force: true }); } catch { /* clearing a missing vault is a no-op */ }
  };
  return {
    read() {
      try {
        if (!storage.isEncryptionAvailable() || !fs.existsSync(filePath)) return null;
        const token = storage.decryptString(fs.readFileSync(filePath));
        if (token.length < 20 || token.length > 200) {
          clear();
          return null;
        }
        return token;
      } catch {
        clear();
        return null;
      }
    },
    write(token) {
      if (token.length < 20 || token.length > 200) throw new Error('Invalid remembered session token.');
      if (!storage.isEncryptionAvailable()) throw new Error('OS credential encryption is unavailable.');
      const directory = path.dirname(filePath);
      fs.mkdirSync(directory, { recursive: true });
      const temporaryPath = `${filePath}.${crypto.randomUUID()}.tmp`;
      try {
        fs.writeFileSync(temporaryPath, storage.encryptString(token), { mode: 0o600 });
        fs.renameSync(temporaryPath, filePath);
      } finally {
        try { fs.rmSync(temporaryPath, { force: true }); } catch { /* best-effort temporary-file cleanup */ }
      }
    },
    clear,
  };
}
