import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium, type Browser } from 'playwright-core';
import { Problem } from '../shared/index.ts';

// A busy or slow computer can need well over ten seconds to open Chrome, and seconds more to answer.
const START_TIMEOUT_MS = 90_000;
const CONNECT_TIMEOUT_MS = 30_000;

export function findChrome(): string | null {
  const env = process.env;
  const places = process.platform === 'darwin'
    ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', join(env.HOME ?? '', 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome')]
    : process.platform === 'win32'
      ? [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(p => p !== undefined).map(p => join(p, 'Google', 'Chrome', 'Application', 'chrome.exe'))
      : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'];
  return places.find(existsSync) ?? null;
}

async function connect(profileDir: string): Promise<Browser | null> {
  const portFile = join(profileDir, 'DevToolsActivePort');
  if (!existsSync(portFile)) return null;
  const [port, path] = readFileSync(portFile, 'utf8').split('\n');
  if (!port || !path) return null;
  try {
    return await chromium.connectOverCDP(`ws://127.0.0.1:${port}${path}`, { timeout: CONNECT_TIMEOUT_MS });
  } catch {
    return null;
  }
}

/**
 * Opens the person's installed Chrome with a profile that belongs to AppAIed.
 * Chrome is started plainly, so its own password manager and keychain work as usual.
 */
export async function startChrome(profileDir: string, headless: boolean): Promise<{ browser: Browser; child: ChildProcess | null }> {
  mkdirSync(profileDir, { recursive: true });
  const running = await connect(profileDir); // Left open by an earlier run.
  if (running) return { browser: running, child: null };
  const path = findChrome();
  if (!path) throw new Problem('chrome_missing', 'I need Google Chrome on this computer to fill in forms. Install it, then try again.');
  rmSync(join(profileDir, 'DevToolsActivePort'), { force: true });
  const child = spawn(path, [
    `--user-data-dir=${profileDir}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
    '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling',
    '--window-size=1180,900', ...(headless ? ['--headless=new'] : []), 'about:blank',
  ], { stdio: 'ignore' });
  child.on('error', () => undefined); // Reported below as a start failure.
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline && child.exitCode === null) {
    const browser = await connect(profileDir);
    if (browser) return { browser, child };
    await sleep(150);
  }
  child.kill();
  throw new Problem('chrome_failed', "Chrome didn't start. Close any window AppAIed opened, then try again.");
}
