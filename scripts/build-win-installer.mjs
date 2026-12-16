import { spawn } from 'node:child_process';
import { access, cp, copyFile, mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);

/**
 * Electron-builder 26 uses makensis.cmd for its unified Windows NSIS bundle.
 * The batch wrapper loses quoted -X arguments with recent cross-spawn versions,
 * so stage the same bundle's Windows subtree and select Bin/makensis.exe directly.
 */
export async function withNativeNsisToolset(compilerPath, run) {
  if (path.basename(compilerPath).toLowerCase() !== 'makensis.cmd') {
    return run(process.env);
  }

  const bundleDir = path.dirname(compilerPath);
  const windowsDir = path.join(bundleDir, 'windows');
  await access(path.join(windowsDir, 'Bin', 'makensis.exe'));
  await access(path.join(bundleDir, 'elevate.exe'));

  const stagingRoot = await mkdtemp(path.join(os.tmpdir(), 'gymora-nsis-'));
  const stagedDir = path.join(stagingRoot, 'compiler');
  try {
    await cp(windowsDir, stagedDir, { recursive: true });
    await copyFile(path.join(bundleDir, 'elevate.exe'), path.join(stagedDir, 'elevate.exe'));

    // The unified bundle also supplies its own plugin path to electron-builder.
    // Do not duplicate it under NSISDIR, where makensis would scan both copies.
    await rm(path.join(stagedDir, 'Plugins'), { recursive: true, force: true });

    return await run({ ...process.env, ELECTRON_BUILDER_NSIS_DIR: stagedDir });
  } finally {
    await rm(stagingRoot, { recursive: true, force: true });
  }
}

function runElectronBuilder(env) {
  const cli = require.resolve('electron-builder/cli.js');
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [cli, '--win', 'nsis', '--x64', '--publish', 'never'],
      { stdio: 'inherit', env },
    );
    child.once('error', reject);
    child.once('close', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`electron-builder failed (exit=${code}, signal=${signal ?? 'none'})`));
    });
  });
}

async function main() {
  const config = require('../package.json').build;
  const nsis = require('app-builder-lib/out/toolsets/windows.js');
  const compiler = await nsis.getMakeNsisPath(config.toolsets?.nsis);
  await withNativeNsisToolset(compiler.path, runElectronBuilder);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
