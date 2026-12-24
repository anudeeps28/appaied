import type { ChildProcess } from 'node:child_process';
import type { Browser as PwBrowser, Page } from 'playwright-core';
import type { Log } from '../shared/index.ts';
import { findChrome, startChrome } from './chrome.ts';
import { createSession, type FormSession } from './session.ts';

export { matchOption, samePlace } from './rules.ts';
export type { FormSession, FormStep, StepKind, SubmitResult } from './session.ts';
export type { Page } from 'playwright-core';

export interface Browser {
  chromeFound(): boolean;
  openForm(url: string): Promise<FormSession>;
  /** Opens a page for the person to use themselves, and leaves it open. */
  openForPerson(url: string): Promise<void>;
  /** Runs `work` on a page of its own and closes it afterwards. */
  withPage<T>(url: string, work: (page: Page) => Promise<T>): Promise<T>;
  /** The same, but as a visitor nobody knows: none of the person's sign-ins, and nothing kept afterwards. */
  withVisitorPage<T>(url: string, work: (page: Page) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const webOnly = (url: string): string => {
  const { protocol } = new URL(url);
  if (protocol !== 'https:' && protocol !== 'http:') throw new Error('Only web pages can be opened.');
  return url;
};

export function createBrowser(options: { profileDir: string; log: Log; headless?: boolean }): Browser {
  let running: Promise<{ browser: PwBrowser; child: ChildProcess | null }> | null = null;

  async function context() {
    const alive = running && (await running.catch(() => null))?.browser.isConnected();
    if (!alive) {
      running = startChrome(options.profileDir, options.headless ?? false);
      running.catch(() => { running = null; });
      options.log.write({ step: 'chrome_start' });
    }
    const { browser } = await running!;
    const ctx = browser.contexts()[0];
    if (!ctx) throw new Error('Chrome has no window to work in.');
    return ctx;
  }

  async function open(url: string): Promise<Page> {
    const safe = webOnly(url);
    const page = await (await context()).newPage();
    try {
      await page.goto(safe, { waitUntil: 'domcontentloaded', timeout: 45_000 });
      return page;
    } catch (error) {
      await page.close().catch(() => undefined);
      throw error;
    }
  }

  return {
    chromeFound: () => findChrome() !== null,
    openForm: async url => createSession(await open(url)),
    openForPerson: async url => { await (await open(url)).bringToFront(); },
    async withPage(url, work) {
      const page = await open(url);
      try { return await work(page); } finally { await page.close().catch(() => undefined); }
    },
    async withVisitorPage(url, work) {
      const safe = webOnly(url);
      await context();
      const visitor = await (await running!).browser.newContext();
      try {
        const page = await visitor.newPage();
        await page.goto(safe, { waitUntil: 'domcontentloaded', timeout: 45_000 });
        return await work(page);
      } finally { await visitor.close().catch(() => undefined); }
    },
    async close() {
      const now = await running?.catch(() => null);
      running = null;
      if (!now) return;
      await now.browser.newBrowserCDPSession().then(s => s.send('Browser.close')).catch(() => now.child?.kill());
    },
  };
}
