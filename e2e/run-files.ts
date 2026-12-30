/** Runtime files shared by the Playwright runner, its server and its workers, never by port. */
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export function ensureRunDirectory(): string {
  if (process.env.E2E_RUN_DIR) return process.env.E2E_RUN_DIR;
  const dir = mkdtempSync(path.join(tmpdir(), 'cc-e2e-'));
  process.env.E2E_RUN_DIR = dir;
  process.once('exit', () => {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 2 });
    } catch {
      // Best effort if the OS is still closing a handle.
    }
  });
  return dir;
}

function runPath(name: 'data' | 'mail' | 'clock'): string {
  const dir = process.env.E2E_RUN_DIR;
  if (!dir) throw new Error('Playwright did not initialise its run directory');
  return path.join(dir, name);
}

export const testMailDirectory = () => runPath('mail');
export const testClockFile = () => runPath('clock');

export function initServerFiles() {
  ensureRunDirectory();
  const data = runPath('data');
  mkdirSync(data, { mode: 0o700 });
  mkdirSync(testMailDirectory(), { mode: 0o700 });
  const fixedNow = Date.parse(process.env.E2E_FIXED_NOW ?? '');
  writeFileSync(testClockFile(), Number.isFinite(fixedNow) ? String(fixedNow - Date.now()) : '0', { flag: 'wx', mode: 0o600 });
  return data;
}

/** Publish a whole offset at once: the test server may be reading it while a worker updates it. */
export function setServerClockOffset(ms: number): void {
  const clock = testClockFile();
  const next = `${clock}-${randomUUID()}`;
  writeFileSync(next, String(ms), { flag: 'wx', mode: 0o600 });
  try {
    // Windows can deny replacement briefly while the server holds the destination open.
    const pause = new Int32Array(new SharedArrayBuffer(4));
    for (let retries = 0; ; retries++) {
      try {
        renameSync(next, clock);
        break;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (retries === 4 || (code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY')) throw error;
        Atomics.wait(pause, 0, 0, 10 * (retries + 1));
      }
    }
  } finally {
    rmSync(next, { force: true });
  }
}
