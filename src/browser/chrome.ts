import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { chromium, type Browser } from 'playwright-core';
import { Problem } from '../shared/index.ts';

// A busy or slow computer can need well over ten seconds to open Chrome, and seconds more to answer.
const START_TIMEOUT_MS = 90_000;
const CONNECT_TIMEOUT_MS = 30_000;
const HAND_OVER_MS = 5000;
/** How long the blank window that wakes Chrome stays: enough for the page that is really wanted to open. */
const AWAKE_MS = 15_000;

export interface Chrome { browser: Browser; child: ChildProcess | null; address: string }

export function findChrome(): string | null {
  const env = process.env;
  const places = process.platform === 'darwin'
    ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', join(env.HOME ?? '', 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome')]
    : process.platform === 'win32'
      ? [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(p => p !== undefined).map(p => join(p, 'Google', 'Chrome', 'Application', 'chrome.exe'))
      : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'];
  return places.find(existsSync) ?? null;
}

/**
 * On a Mac, Chrome stays open after its last window closes but puts the profile away, and then refuses to be worked with.
 * Any new window brings the profile back.
 */
export function wake(address: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const line = new WebSocket(address);
    const fail = (): void => { line.close(); reject(new Error('Chrome did not wake up.')); };
    const limit = setTimeout(fail, 10_000);
    line.onerror = () => { clearTimeout(limit); fail(); };
    line.onopen = () => line.send(JSON.stringify({ id: 1, method: 'Target.createTarget', params: { url: 'about:blank', background: true, newWindow: true, windowState: 'minimized' } }));
    line.onmessage = ({ data }) => {
      const reply = JSON.parse(String(data)) as { id?: number; result?: { targetId: string } };
      if (reply.id !== 1) return;
      clearTimeout(limit);
      const targetId = reply.result?.targetId;
      if (!targetId) { fail(); return; }
      setTimeout(() => { if (line.readyState === WebSocket.OPEN) line.send(JSON.stringify({ id: 2, method: 'Target.closeTarget', params: { targetId } })); line.close(); }, AWAKE_MS).unref();
      resolve();
    };
  });
}

/** Chrome's own words when it runs without a profile. */
export const isAsleep = (error: unknown): boolean => /context management is not supported/i.test(String(error));

async function connect(profileDir: string): Promise<{ browser: Browser; address: string } | null> {
  const portFile = join(profileDir, 'DevToolsActivePort');
  if (!existsSync(portFile)) return null;
  const [port, path] = readFileSync(portFile, 'utf8').split('\n');
  if (!port || !path) return null;
  const address = `ws://127.0.0.1:${port}${path}`;
  const reach = async () => ({ browser: await chromium.connectOverCDP(address, { timeout: CONNECT_TIMEOUT_MS }), address });
  try {
    return await reach().catch(async error => {
      if (!isAsleep(error)) throw error;
      await wake(address);
      return reach();
    });
  } catch {
    return null;
  }
}

/** Stops a Chrome that holds AppAIed's own profile but can't be reached. Never touches the person's Chrome. */
async function stopUnreachable(profileDir: string): Promise<boolean> {
  if (process.platform === 'win32') return false;
  try {
    const pid = Number(readlinkSync(join(profileDir, 'SingletonLock')).split('-').at(-1));
    if (!Number.isInteger(pid) || pid < 2) return false;
    const { stdout } = await promisify(execFile)('ps', ['-ww', '-o', 'command=', '-p', String(pid)]);
    if (!stdout.includes(`--user-data-dir=${profileDir} `)) return false;
    process.kill(pid);
    for (let i = 0; i < 50; i += 1) { await sleep(100); process.kill(pid, 0); }
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ESRCH'; // It is gone.
  }
}

/** Starts Chrome with no window in the person's way. Windows closes Chrome when it has no window, so there one stays minimized. */
const startArgs = (headless: boolean): string[] =>
  headless ? ['--headless=new', 'about:blank'] : process.platform === 'win32' ? ['--start-minimized', 'about:blank'] : ['--no-startup-window'];

/** `handedOver` means another Chrome already had this profile, so the new one left at once. */
async function launch(path: string, profileDir: string, headless: boolean, stop: AbortSignal): Promise<Chrome | 'handedOver' | null> {
  const child = spawn(path, [
    `--user-data-dir=${profileDir}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
    '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling',
    '--window-size=1180,900', ...startArgs(headless),
  ], { stdio: 'ignore' });
  child.on('error', () => undefined); // Reported as a start failure.
  stop.addEventListener('abort', () => child.kill('SIGKILL'), { once: true }); // It may be too stuck to be asked nicely.
  let deadline = Date.now() + START_TIMEOUT_MS;
  let left = false;
  while (Date.now() < deadline && !stop.aborted) {
    const reached = await connect(profileDir);
    if (reached) return { ...reached, child: left ? null : child };
    if (!left && child.exitCode !== null) { left = true; deadline = Date.now() + HAND_OVER_MS; }
    await sleep(150);
  }
  if (left) return 'handedOver';
  child.kill();
  return null;
}

/**
 * Opens the person's installed Chrome with a profile that belongs to AppAIed.
 * Chrome is started plainly, so its own password manager and keychain work as usual. `stop` ends it at once, started or not.
 */
export async function startChrome(profileDir: string, headless: boolean, stop: AbortSignal): Promise<Chrome> {
  mkdirSync(profileDir, { recursive: true });
  const running = await connect(profileDir); // Left open by an earlier run.
  if (running) return { ...running, child: null };
  const path = findChrome();
  if (!path) throw new Problem('chrome_missing', 'I need Google Chrome on this computer to fill in forms. Install it, then try again.');
  stop.throwIfAborted();
  let started = await launch(path, profileDir, headless, stop);
  if (started === 'handedOver' && await stopUnreachable(profileDir) && !stop.aborted) started = await launch(path, profileDir, headless, stop);
  if (started && started !== 'handedOver') return started;
  throw new Problem('chrome_failed', "Chrome didn't start. Close any window AppAIed opened, then try again.");
}
