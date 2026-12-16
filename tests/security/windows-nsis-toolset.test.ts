import { access, mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import { withNativeNsisToolset } from '../../scripts/build-win-installer.mjs';

const exists = async (file: string) => access(file).then(() => true, () => false);

describe('Windows native NSIS toolset staging', () => {
  it('selects the native compiler without duplicating the bundled plugin search path', async () => {
    const bundle = await mkdtemp(path.join(os.tmpdir(), 'gymora-nsis-fixture-'));
    const files = [
      ['windows/Bin/makensis.exe', 'compiler'],
      ['windows/Plugins/x86-unicode/StdUtils.dll', 'plugin'],
      ['windows/Contrib/Graphics/Wizard/header.bmp', 'wizard resources'],
      ['elevate.exe', 'elevation helper'],
    ] as const;
    let stagingRoot = '';

    try {
      for (const [relativePath, contents] of files) {
        const file = path.join(bundle, relativePath);
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, contents);
      }
      await writeFile(path.join(bundle, 'makensis.cmd'), 'wrapper');

      await withNativeNsisToolset(path.join(bundle, 'makensis.cmd'), async (env) => {
        const stagedDir = env.ELECTRON_BUILDER_NSIS_DIR ?? '';
        stagingRoot = path.dirname(stagedDir);
        expect(stagedDir).not.toBe('');
        expect(env.ELECTRON_BUILDER_NSIS_RESOURCES_DIR).toBeUndefined();
        expect(await exists(path.join(stagedDir, 'makensis.cmd'))).toBe(false);
        expect(await exists(path.join(stagedDir, 'Plugins'))).toBe(false);
        for (const [relativePath, contents] of files) {
          const stagedPath = relativePath.includes('/Plugins/')
            ? path.join(bundle, relativePath)
            : path.join(stagedDir, relativePath.replace(/^windows\//, ''));
          await expect(readFile(stagedPath, 'utf8')).resolves.toBe(contents);
        }
      });

      await expect(stat(stagingRoot)).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(readFile(path.join(bundle, 'makensis.cmd'), 'utf8')).resolves.toBe('wrapper');
    } finally {
      await rm(bundle, { recursive: true, force: true });
    }
  });

  it('does not stage when electron-builder already returns a native compiler', async () => {
    let receivedEnv: NodeJS.ProcessEnv | undefined;
    await withNativeNsisToolset('/tools/makensis.exe', async (env) => {
      receivedEnv = env;
    });
    expect(receivedEnv).toBe(process.env);
  });
});
