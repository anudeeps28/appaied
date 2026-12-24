import type { Browser, Page } from '../browser/index.ts';
import type { Listing, Want } from './match.ts';

/** LinkedIn wants a sign-in or a human check. The search stops there. */
export class SiteNeedsPerson extends Error {}

const MAX_JOBS = 15;
const MAX_READ = 5;
export const LINKEDIN_LOGIN = 'https://www.linkedin.com/login';

const blocked = (page: Page): boolean => /\/(login|authwall|checkpoint|uas)\b/.test(page.url());

interface Card { id: string; title: string; lines: string[] }

function readCards(): Card[] {
  const cards = new Map<string, Card>();
  for (const link of document.querySelectorAll<HTMLAnchorElement>('a[href*="/jobs/view/"]')) {
    const id = /\/jobs\/view\/(?:[^/?]*-)?(\d+)/.exec(link.href)?.[1];
    if (!id || cards.has(id)) continue;
    const box = link.closest('li') ?? link.closest('[data-job-id]') ?? link.parentElement;
    const lines = [...new Set((box as HTMLElement | null)?.innerText.split('\n').map(l => l.trim()).filter(Boolean) ?? [])];
    const title = (link.getAttribute('aria-label') ?? link.innerText).split('\n')[0]!.replace(/ with verification$/, '').trim();
    if (title) cards.set(id, { id, title, lines: lines.filter(l => l !== title && !l.startsWith(title)) });
  }
  return [...cards.values()];
}

/** Searches the public job pages without signing in, so the person's account plays no part in it. */
export function searchLinkedIn(browser: Browser, want: Want, sinceHours: number): Promise<Listing[]> {
  const url = new URL('https://www.linkedin.com/jobs/search/');
  url.search = new URLSearchParams({ keywords: want.search, location: want.placeSearch, f_TPR: `r${sinceHours * 3600}` }).toString();
  return browser.withVisitorPage(url.href, async page => {
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => undefined);
    if (blocked(page)) throw new SiteNeedsPerson('LinkedIn wants a sign-in.');
    const cards = (await page.evaluate(readCards)).slice(0, MAX_JOBS);
    if (cards.length === 0 && await page.locator('input[type=password]:visible').count()) throw new SiteNeedsPerson('LinkedIn wants a sign-in.');
    const listings: Listing[] = cards.map(c => ({
      id: `linkedin:${c.id}`, title: c.title, company: c.lines[0] ?? '', place: c.lines[1] ?? '',
      pay: c.lines.find(l => /[$£€]\s?\d/.test(l)) ?? '', site: 'LinkedIn', url: `https://www.linkedin.com/jobs/view/${c.id}/`, description: '', postedAt: null,
    }));
    // Read a few descriptions, one after another, at an unhurried pace.
    const read: Listing[] = [];
    for (const [i, listing] of listings.entries()) {
      if (i >= MAX_READ) { read.push(listing); continue; }
      await page.waitForTimeout(3000);
      await page.goto(listing.url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      if (blocked(page)) { read.push(...listings.slice(i)); break; } // Keep what was found, and leave it there.
      const text = await page.locator('.show-more-less-html__markup, .description__text').first().textContent({ timeout: 8000 }).catch(() => '') ?? '';
      read.push({ ...listing, description: text.replace(/\s+/g, ' ').slice(0, 6000) });
    }
    return read;
  });
}
