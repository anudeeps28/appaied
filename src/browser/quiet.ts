import { randomUUID } from 'node:crypto';
import type { Browser, BrowserContext, Page } from 'playwright-core';

/** front: for the person to use. behind: opens without taking over the screen. minimized: out of the way altogether. */
export type Look = 'front' | 'behind' | 'minimized';

/** Opens a window that never comes in front of what the person is doing. */
export async function quietPage(browser: Browser, context: BrowserContext, contextId: string | undefined, look: Exclude<Look, 'front'>): Promise<Page> {
  const tag = `about:blank#${randomUUID()}`; // Tells this page apart from any other opening at the same time.
  const chrome = await browser.newBrowserCDPSession();
  try {
    const coming = context.waitForEvent('page', { predicate: p => p.url() === tag, timeout: 10_000 });
    coming.catch(() => undefined); // Reported by the await below.
    await chrome.send('Target.createTarget', { url: tag, background: true, newWindow: true, ...(look === 'minimized' ? { windowState: 'minimized' as const } : {}), ...(contextId ? { browserContextId: contextId } : {}) });
    const page = await coming;
    if (look === 'minimized') await minimize(context, page);
    return page;
  } finally { await chrome.detach().catch(() => undefined); }
}

/** Chrome ignores the first request to start minimized for visitor windows. */
async function minimize(context: BrowserContext, page: Page): Promise<void> {
  const session = await context.newCDPSession(page);
  try {
    const { windowId, bounds } = await session.send('Browser.getWindowForTarget');
    if (bounds.windowState !== 'minimized') await session.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'minimized' } });
  } catch { /* It stays behind the other windows instead. */ } finally { await session.detach().catch(() => undefined); }
}

/** A visitor's own space in Chrome, with the id needed to open quiet windows in it. */
export async function visitorContext(browser: Browser): Promise<{ context: BrowserContext; id: string | undefined }> {
  const chrome = await browser.newBrowserCDPSession();
  const ids = async (): Promise<string[]> => (await chrome.send('Target.getBrowserContexts')).browserContextIds;
  try {
    const before = await ids();
    const context = await browser.newContext();
    return { context, id: (await ids()).find(i => !before.includes(i)) };
  } finally { await chrome.detach().catch(() => undefined); }
}
