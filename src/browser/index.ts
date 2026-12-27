import { setTimeout as sleep } from 'node:timers/promises';
import type { BrowserContext, Page } from 'playwright-core';
import type { Log } from '../shared/index.ts';
import { findChrome, isAsleep, startChrome, wake, type Chrome } from './chrome.ts';
import { closeSoon, limited, STEP_MS, VISIT_MS, within } from './limit.ts';
import { quietPage, visitorContext, type Look } from './quiet.ts';
import { createSession, type FormSession } from './session.ts';

export { matchOption, samePlace } from './rules.ts';
export type { FormSession, FormStep, StepKind, SubmitResult } from './session.ts';
export type { Page } from 'playwright-core';

export interface Browser {
  chromeFound(): boolean;
  /** Opens a form behind the person's other windows. */
  openForm(url: string): Promise<FormSession>;
  /** Opens a page for the person to use themselves, and leaves it open. */
  openForPerson(url: string): Promise<void>;
  /** Runs `work` on a minimized page of its own and closes it afterwards. */
  withPage<T>(url: string, work: (page: Page) => Promise<T>): Promise<T>;
  /** The same, but as a visitor nobody knows: none of the person's sign-ins, and nothing kept afterwards. */
  withVisitorPage<T>(url: string, work: (page: Page) => Promise<T>): Promise<T>;
  /** The names of the cookies a site has set, or null when Chrome is not open. Never starts Chrome. */
  cookieNames(url: string): Promise<string[] | null>;
  /** Closes Chrome for good. Never takes long, because quitting the app waits for it. */
  close(): Promise<void>;
}

const CLOSE_MS = 3000;

const webOnly = (url: string): string => {
  const { protocol } = new URL(url);
  if (protocol !== 'https:' && protocol !== 'http:') throw new Error('Only web pages can be opened.');
  return url;
};

export function createBrowser(options: { profileDir: string; log: Log; headless?: boolean }): Browser {
  let running: Promise<Chrome> | null = null;
  const stop = new AbortController();
  let closed = false;

  async function ready(): Promise<{ chrome: Chrome; ctx: BrowserContext }> {
    if (closed) throw new Error('AppAIed is closing.');
    const alive = running && (await running.catch(() => null))?.browser.isConnected();
    if (!alive) {
      running = startChrome(options.profileDir, options.headless ?? false, stop.signal);
      running.catch(() => { running = null; });
      options.log.write({ step: 'chrome_start' });
    }
    const chrome = await running!;
    const ctx = chrome.browser.contexts()[0];
    if (!ctx) throw new Error('Chrome has no window to work in.');
    // The person may have closed its last window since.
    await ctx.cookies('https://www.google.com').catch(error => { if (isAsleep(error)) return wake(chrome.address); throw error; });
    return { chrome, ctx };
  }

  /** A quiet window that can't be opened is no reason to stop: an ordinary one does the same work. */
  const newPage = ({ browser }: Chrome, ctx: BrowserContext, look: Look, contextId?: string): Promise<Page> => (look === 'front' ? ctx.newPage()
    : quietPage(browser, ctx, contextId, look).catch(error => { options.log.write({ step: 'quiet_window', error }); return ctx.newPage(); }));

  async function open(url: string, look: Look): Promise<Page> {
    const safe = webOnly(url);
    const { chrome, ctx } = await ready();
    const page = await newPage(chrome, ctx, look);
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
    async openForm(url) {
      let late = false;
      const opening = open(url, 'behind').then(page => { if (late) void page.close().catch(() => undefined); return page; });
      return limited(createSession(await within(STEP_MS, opening, () => { late = true; })));
    },
    openForPerson: async url => { await (await open(url, 'front')).bringToFront(); },
    async withPage(url, work) {
      const page = await open(url, 'minimized');
      try { return await within(VISIT_MS, work(page)); } finally { await closeSoon(page); }
    },
    async withVisitorPage(url, work) {
      const safe = webOnly(url);
      const { chrome } = await ready();
      const { context: visitor, id } = await visitorContext(chrome.browser);
      try {
        return await within(VISIT_MS, (async () => {
          const page = await newPage(chrome, visitor, 'minimized', id);
          await page.goto(safe, { waitUntil: 'domcontentloaded', timeout: 45_000 });
          return work(page);
        })());
      } finally { await closeSoon(visitor); }
    },
    async cookieNames(url) {
      const now = await running?.catch(() => null);
      const ctx = now?.browser.isConnected() ? now.browser.contexts()[0] : undefined;
      return ctx ? ctx.cookies(url).then(all => all.map(c => c.name), () => null) : null;
    },
    async close() {
      closed = true;
      const last = running;
      running = null;
      if (!last) return;
      const asked = last.then(({ browser }) => browser.newBrowserCDPSession()).then(s => s.send('Browser.close')).then(() => true, () => false);
      if (!await Promise.race([asked, sleep(CLOSE_MS, false)])) stop.abort();
    },
  };
}
