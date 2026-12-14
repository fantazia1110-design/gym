import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const rendererUrl = process.env['GYM_DEV_SERVER_URL'] ?? 'http://localhost:7000';
const mainEntry = path.resolve('dist/main/src/main/index.js');
const timeoutMs = 120_000;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForRenderer() {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(rendererUrl, { signal: AbortSignal.timeout(1500) });
      if (response.ok) return;
    } catch { /* Vite is still starting. */ }
    await pause(400);
  }
  throw new Error(`Renderer did not become ready at ${rendererUrl} within ${timeoutMs / 1000}s.`);
}

async function waitForMain() {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (fs.existsSync(mainEntry)) return;
    await pause(250);
  }
  throw new Error(`Main entry was not emitted: ${mainEntry}`);
}

try {
  await Promise.all([waitForRenderer(), waitForMain()]);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}

const command = process.platform === 'win32' ? 'electron.cmd' : 'electron';
const child = spawn(command, [mainEntry], {
  stdio: 'inherit',
  env: { ...process.env, GYM_DEV_SERVER_URL: rendererUrl.replace('localhost', '127.0.0.1') },
  shell: process.platform === 'win32',
});

let stopping = false;
const stop = (signal = 'SIGTERM') => {
  if (stopping) return;
  stopping = true;
  if (child.exitCode === null) child.kill(signal);
};
process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
child.on('error', (error) => {
  process.stderr.write(`Could not launch Electron: ${error.message}\n`);
  process.exitCode = 1;
});
child.on('exit', (code, signal) => {
  if (!stopping) process.exitCode = code ?? (signal ? 1 : 0);
});
