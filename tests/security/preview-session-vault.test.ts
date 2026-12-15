import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createPreviewSessionVault } from '../../scripts/preview-session-vault';

const temporaryRoots: string[] = [];

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe('browser-preview remembered-session vault', () => {
  it('encrypts the token at rest and restores it after a renderer reload using the same preview process', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gymora-preview-vault-'));
    temporaryRoots.push(root);
    const filePath = path.join(root, 'remembered-session.enc');
    const token = 'preview-session-token-should-not-be-readable';
    const serverVault = createPreviewSessionVault(filePath);

    serverVault.write(token);
    expect(fs.readFileSync(filePath, 'utf8')).not.toContain(token);
    // Renderer reload calls restoreRemembered against the still-running preview API process/vault.
    expect(serverVault.read()).toBe(token);

    serverVault.clear();
    expect(fs.existsSync(filePath)).toBe(false);
    expect(serverVault.read()).toBeNull();
  });

  it('discards ciphertext from an earlier preview-server process because its key is memory-only', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gymora-preview-vault-'));
    temporaryRoots.push(root);
    const filePath = path.join(root, 'remembered-session.enc');
    const firstProcess = createPreviewSessionVault(filePath);
    firstProcess.write('preview-session-token-from-first-process');

    const restartedProcess = createPreviewSessionVault(filePath);
    expect(restartedProcess.read()).toBeNull();
    expect(fs.existsSync(filePath)).toBe(false);
  });
});
