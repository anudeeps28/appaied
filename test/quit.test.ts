import { execFileSync } from 'node:child_process';
import { readlinkSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { expect, it } from 'vitest';
import { createBrowser } from '../src/browser/index.ts';
import { quiet, tempDir } from './helpers.ts';
import { startPractice } from './practice/server.ts';

const SOON_MS = 6000;
const took = async (work: () => Promise<unknown>): Promise<number> => { const from = Date.now(); await work(); return Date.now() - from; };
const chromes = (profileDir: string): string => {
  try { return execFileSync('pgrep', ['-f', `user-data-dir=${profileDir}`], { encoding: 'utf8' }).trim(); } catch { return ''; }
};

// Quitting the app waits for this, so it must never hang on a Chrome that doesn't answer.
it.skipIf(process.platform === 'win32')('closes soon when Chrome has stopped answering', async () => {
  const site = await startPractice();
  const profileDir = join(tempDir(), 'chrome');
  const browser = createBrowser({ profileDir, log: quiet, headless: true });
  try {
    await browser.withPage(`${site.url}/simple`, async () => undefined);
    process.kill(Number(readlinkSync(join(profileDir, 'SingletonLock')).split('-').at(-1)), 'SIGSTOP');
    expect(await took(() => browser.close())).toBeLessThan(SOON_MS);
    await expect.poll(() => chromes(profileDir), { timeout: 5000 }).toBe('');
  } finally {
    execFileSync('sh', ['-c', `pkill -KILL -f "user-data-dir=${profileDir}" || true`]);
    await site.close();
  }
}, 30_000);

it.skipIf(process.platform === 'win32')('closes soon while Chrome is still starting, and leaves no Chrome behind', async () => {
  const profileDir = join(tempDir(), 'chrome');
  const browser = createBrowser({ profileDir, log: quiet, headless: true });
  const opening = browser.withPage('http://127.0.0.1:9/', async () => undefined).catch(() => undefined);
  await sleep(50);
  expect(await took(() => browser.close())).toBeLessThan(SOON_MS);
  await opening;
  await expect.poll(() => chromes(profileDir), { timeout: 5000 }).toBe('');
}, 30_000);
