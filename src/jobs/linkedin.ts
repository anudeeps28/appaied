import type { Browser, Page } from '../browser/index.ts';
import { DESCRIPTION_CHARS, JOBS_PER_SITE, type Listing, type Want } from './match.ts';

/** LinkedIn wants a sign-in or a human check. The search stops there. */
export class SiteNeedsPerson extends Error {}

const DESCRIPTION = '.show-more-less-html__markup, .description__text';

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

const tidy = (text: string | null): string => (text ?? '').replace(/\s+/g, ' ').trim().slice(0, DESCRIPTION_CHARS);

/** Picks one job in the list and reads what opens beside it, or returns an empty string. The panel can lag, so it must link to this very job. */
async function openBeside(page: Page, id: string): Promise<string> {
  try {
    await page.locator(`li a[href*="/jobs/view/"][href*="${id}"]`).first().click({ timeout: 4000 });
    await page.locator(`.details-pane__content a[href*="/jobs/view/"][href*="${id}"]`).first().waitFor({ state: 'attached', timeout: 6000 });
    return tidy(await page.locator('.details-pane__content').locator(DESCRIPTION).first().textContent({ timeout: 4000 }));
  } catch { return ''; }
}

/** Searches the public job pages without signing in, so the person's account plays no part in it. */
export function searchLinkedIn(browser: Browser, want: Want, sinceHours: number, known: (id: string) => boolean): Promise<Listing[]> {
  const url = new URL('https://www.linkedin.com/jobs/search/');
  url.search = new URLSearchParams({ keywords: want.search, location: want.placeSearch, f_TPR: `r${sinceHours * 3600}` }).toString();
  return browser.withVisitorPage(url.href, async page => {
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => undefined);
    if (blocked(page)) throw new SiteNeedsPerson('LinkedIn wants a sign-in.');
    const cards = await page.evaluate(readCards);
    if (cards.length === 0 && await page.locator('input[type=password]:visible').count()) throw new SiteNeedsPerson('LinkedIn wants a sign-in.');
    const listings: Listing[] = cards.filter(c => !known(`linkedin:${c.id}`)).slice(0, JOBS_PER_SITE).map(c => ({
      id: `linkedin:${c.id}`, title: c.title, company: c.lines[0] ?? '', place: c.lines[1] ?? '',
      pay: c.lines.find(l => /[$£€]\s?\d/.test(l)) ?? '', site: 'LinkedIn', url: `https://www.linkedin.com/jobs/view/${c.id}/`, description: '', postedAt: null,
    }));
    // LinkedIn offers visitors a sign-in here, with its own button to say no.
    await page.locator('button.modal__dismiss').locator('visible=true').first().click({ timeout: 3000 }).catch(() => undefined);
    let read: Listing[] = [];
    for (const listing of listings) {
      await page.waitForTimeout(2000);
      read = [...read, { ...listing, description: await openBeside(page, listing.id.slice('linkedin:'.length)) }];
    }
    // Any that didn't open beside the list are read on their own page, unless LinkedIn asks for a sign-in.
    for (const listing of read.filter(l => !l.description)) {
      await page.waitForTimeout(3000);
      const opened = await page.goto(listing.url, { waitUntil: 'domcontentloaded', timeout: 30_000 }).catch(() => null);
      if (blocked(page)) break;
      if (!opened) continue;
      const description = tidy(await page.locator(DESCRIPTION).first().textContent({ timeout: 8000 }).catch(() => ''));
      read = read.map(l => (l.id === listing.id ? { ...l, description } : l));
    }
    return read;
  });
}
