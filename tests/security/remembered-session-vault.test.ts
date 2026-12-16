import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createRememberedSessionVault, type SafeStorageLike } from '../../src/main/remembered-session-vault';

const roots: string[] = [];

function makeStorage(available = true): SafeStorageLike {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (value) => Buffer.from(`encrypted:${Buffer.from(value, 'utf8').toString('base64')}`, 'utf8'),
    decryptString: (value) => {
      const serialized = value.toString('utf8');
      if (!serialized.startsWith('encrypted:')) throw new Error('Invalid encrypted data.');
      return Buffer.from(serialized.slice('encrypted:'.length), 'base64').toString('utf8');
    },
  };
}

afterEach(() => {
  while (roots.length) fs.rmSync(roots.pop()!, { recursive: true, force: true });
});

describe('encrypted remembered-session vault', () => {
  it('stores the token encrypted, reads it back, and removes it on clear', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-session-vault-'));
    roots.push(root);
    const file = path.join(root, 'nested', 'remembered-session.bin');
    const vault = createRememberedSessionVault(file, makeStorage());
    const token = 'session-token-value-long-enough-to-be-valid';

    vault.write(token);
    expect(vault.read()).toBe(token);
    expect(fs.readFileSync(file, 'utf8')).not.toContain(token);
    vault.clear();
    expect(vault.read()).toBeNull();
  });

  it('does not persist tokens when OS encryption is unavailable', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-session-vault-no-crypto-'));
    roots.push(root);
    const file = path.join(root, 'remembered-session.bin');
    const vault = createRememberedSessionVault(file, makeStorage(false));

    expect(() => vault.write('session-token-value-long-enough-to-be-valid')).toThrow(/encryption is unavailable/u);
    expect(vault.read()).toBeNull();
    expect(fs.existsSync(file)).toBe(false);
  });
});
