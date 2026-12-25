import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, expect, it } from 'vitest';
import { createBrowser } from '../src/browser/index.ts';
import type { Page } from '../src/browser/index.ts';
import { quiet, tempDir } from './helpers.ts';
import { startPractice } from './practice/server.ts';

const profileDir = join(tempDir(), 'chrome');
const notes: unknown[] = [];
const make = () => createBrowser({ profileDir, log: { ...quiet, write: e => { notes.push(e); } } });
let browser = make();
afterAll(() => browser.close());
const see = (page: Page) => page.evaluate(() => document.body.innerText.length > 0);
const CHROME_FALLS_ASLEEP_MS = 14_000;

// A real, visible Chrome, because an invisible one behaves differently. Its windows stay minimized.
it('works in quiet windows, and again after the last window was closed', async () => {
  const site = await startPractice();
  const url = `${site.url}/simple`;
  try {
    expect(await browser.withPage(url, see)).toBe(true);
    expect(await browser.withVisitorPage(url, see)).toBe(true);
    await sleep(CHROME_FALLS_ASLEEP_MS);
    expect(await browser.withVisitorPage(url, see)).toBe(true);
    expect(await browser.withPage(url, see)).toBe(true);
    await sleep(CHROME_FALLS_ASLEEP_MS);
    browser = make(); // The app was closed and opened again, and Chrome stayed.
    expect(await browser.withPage(url, see)).toBe(true);
    expect(notes.filter(n => (n as { step: string }).step === 'quiet_window')).toEqual([]);
  } finally { await site.close(); }
}, 100_000);

it.skipIf(process.platform === 'win32')('replaces its own Chrome when that one can no longer be reached', async () => {
  const site = await startPractice();
  try {
    rmSync(join(profileDir, 'DevToolsActivePort'));
    browser = make();
    expect(await browser.withPage(`${site.url}/simple`, see)).toBe(true);
  } finally { await site.close(); }
}, 60_000);
