import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { IncomingMessage } from 'node:http';
import { describe, expect, it } from 'vitest';
import {
  assertIsolatedPreviewRoot,
  isSameOriginMutation,
  resolvePreviewDownload,
} from '../../scripts/dev-preview-api';

const repoRoot = path.resolve('.');

function reqLike(headers: Record<string, string | undefined>): IncomingMessage {
  return { headers } as unknown as IncomingMessage;
}

describe('Browser-trial isolation guards & production exclusion', () => {
  it('allows reset ONLY on exact <repo>/.tmp/browser-preview and refuses symlinks or arbitrary directories', () => {
    const expected = path.join(repoRoot, '.tmp', 'browser-preview');
    expect(assertIsolatedPreviewRoot(expected, repoRoot)).toBe(expected);
    for (const bad of [
      repoRoot,
      path.join(repoRoot, '.tmp'),
      path.join(repoRoot, '.tmp', 'other'),
      path.join(repoRoot, 'data'),
      path.join(os.tmpdir(), 'browser-preview'),
      path.join(repoRoot, '.tmp', 'browser-preview', '..', 'other'),
      '/',
    ]) {
      expect(() => assertIsolatedPreviewRoot(bad, repoRoot), bad).toThrow(/Refusing preview reset/);
    }

    const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-preview-guard-'));
    try {
      const tmpDir = path.join(sandbox, '.tmp');
      fs.mkdirSync(tmpDir);
      const target = path.join(sandbox, 'real-user-data');
      fs.mkdirSync(target);
      fs.symlinkSync(target, path.join(tmpDir, 'browser-preview'));
      expect(() => assertIsolatedPreviewRoot(path.join(tmpDir, 'browser-preview'), sandbox)).toThrow(/symbolic link/);
    } finally {
      fs.rmSync(sandbox, { recursive: true, force: true });
    }
  });

  it('serves downloads only for verified records directly inside the isolated backup directory', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-preview-dl-'));
    try {
      const backups = path.join(dir, 'backups');
      const live = path.join(dir, 'data');
      fs.mkdirSync(backups);
      fs.mkdirSync(live);
      const good = path.join(backups, 'gym-backup-test.sqlite');
      fs.writeFileSync(good, 'sqlite-bytes');
      fs.writeFileSync(`${good}.manifest.json`, '{}');
      const liveDb = path.join(live, 'gym.sqlite');
      fs.writeFileSync(liveDb, 'live-secret');
      const records = [
        { id: 'b-verified', filePath: good, status: 'verified', existsOnDisk: true },
        { id: 'b-failed', filePath: good, status: 'failed', existsOnDisk: true },
        { id: 'b-live', filePath: liveDb, status: 'verified', existsOnDisk: true },
      ];
      expect(resolvePreviewDownload({ backupDir: backups, records, id: 'b-verified' })?.filePath).toBe(good);
      expect(
        resolvePreviewDownload({ backupDir: backups, records, id: 'b-verified', part: 'manifest' })?.filePath,
      ).toBe(`${good}.manifest.json`);
      expect(resolvePreviewDownload({ backupDir: backups, records, id: 'b-failed' })).toBeNull();
      expect(resolvePreviewDownload({ backupDir: backups, records, id: 'b-live' })).toBeNull();
      expect(resolvePreviewDownload({ backupDir: backups, records, id: '../../data/gym.sqlite' })).toBeNull();
      expect(resolvePreviewDownload({ backupDir: backups, records, id: 'b-verified', part: '../data' })).toBeNull();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('requires the preview header and same-origin Host on mutating endpoints', () => {
    expect(isSameOriginMutation(reqLike({ 'x-gym-preview': '1', host: '5173-abc.e2b.app', origin: 'https://5173-abc.e2b.app' }))).toBe(true);
    expect(isSameOriginMutation(reqLike({ host: '5173-abc.e2b.app', origin: 'https://5173-abc.e2b.app' }))).toBe(false);
    expect(isSameOriginMutation(reqLike({ 'x-gym-preview': '1', host: '5173-abc.e2b.app', origin: 'https://evil.example' }))).toBe(false);
    expect(isSameOriginMutation(reqLike({ 'x-gym-preview': '1', host: 'localhost:5173', 'sec-fetch-site': 'cross-site' }))).toBe(false);
    expect(isSameOriginMutation(reqLike({ 'x-gym-preview': '1', host: 'localhost:5173', origin: 'https://app.e2b.app', 'sec-fetch-site': 'same-site' }))).toBe(false);
    expect(isSameOriginMutation(reqLike({ 'x-gym-preview': '1', host: '127.0.0.1:5173', origin: 'https://5173-abc.e2b.app', 'sec-fetch-site': 'same-origin' }))).toBe(true);
    expect(isSameOriginMutation(reqLike({ 'x-gym-preview': '1', host: '5173-abc.e2b.app', origin: 'https://evil.example', 'sec-fetch-site': 'same-origin' }))).toBe(false);
    expect(isSameOriginMutation(reqLike({ 'x-gym-preview': '1', host: 'localhost:5173' }))).toBe(true);
  });

  it('pre-bundles icon & React entry deps up front so hmr:false tabs never hit late re-optimization', () => {
    const viteConfig = fs.readFileSync(path.join(repoRoot, 'vite.config.mts'), 'utf8');
    const optimizeBlock = viteConfig.match(/optimizeDeps:\s*\{[\s\S]*?include:\s*\[([^\]]*)\]/);
    expect(optimizeBlock).not.toBeNull();
    for (const dep of ["'react'", "'react-dom/client'", "'lucide-react'"]) {
      expect(optimizeBlock![1]).toContain(dep);
    }
  });

  it('keeps the browser-trial adapter strictly behind import.meta.env.DEV and out of production assets when built', () => {
    const entry = fs.readFileSync(path.join(repoRoot, 'src/renderer/src/main.tsx'), 'utf8');
    expect(entry).toContain("import.meta.env.DEV && import.meta.env.VITE_BROWSER_PREVIEW === 'true' && !window.gym");
    const assetsDir = path.join(repoRoot, 'dist/renderer/assets');
    if (fs.existsSync(assetsDir)) {
      const jsFiles = fs.readdirSync(assetsDir).filter((f) => f.endsWith('.js'));
      expect(jsFiles.length).toBeGreaterThan(0);
      for (const f of jsFiles) {
        const code = fs.readFileSync(path.join(assetsDir, f), 'utf8');
        expect(code, f).not.toContain('/__preview');
        expect(code, f).not.toContain('x-gym-preview');
        expect(code, f).not.toContain('VITE_BROWSER_PREVIEW');
      }
    }
  });
});
