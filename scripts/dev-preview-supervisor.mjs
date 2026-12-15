import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const previewEntry = path.join(repoRoot, 'scripts', 'dev-preview.mts');
const maxRestartDelayMs = 10_000;
let child;
let stopping = false;
let restartTimer;
let failures = 0;

function scheduleRestart(reason) {
  if (stopping || restartTimer) return;
  failures += 1;
  const delay = Math.min(1_000 * 2 ** Math.min(failures - 1, 4), maxRestartDelayMs);
  process.stderr.write(`Browser preview stopped${reason ? ` (${reason})` : ''}; restarting in ${delay}ms.\n`);
  restartTimer = setTimeout(() => {
    restartTimer = undefined;
    startPreview();
  }, delay);
}

function startPreview() {
  if (stopping) return;
  child = spawn(process.execPath, ['--import', 'tsx', previewEntry], {
    cwd: repoRoot,
    env: process.env,
    stdio: 'inherit',
  });
  child.once('error', (error) => scheduleRestart(error.message));
  child.once('exit', (code, signal) => {
    if (stopping) return;
    scheduleRestart(signal ? `signal ${signal}` : `exit ${code ?? 'unknown'}`);
  });
}

function stop(signal) {
  if (stopping) return;
  stopping = true;
  if (restartTimer) clearTimeout(restartTimer);
  if (child && child.exitCode === null) {
    child.kill(signal);
  } else {
    process.exit(0);
  }
}

process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
startPreview();
