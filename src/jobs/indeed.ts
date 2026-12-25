import type { Browser, Page } from '../browser/index.ts';
import { SiteNeedsPerson } from './linkedin.ts';
import { DESCRIPTION_CHARS, JOBS_PER_SITE, type Listing, type Want } from './match.ts';

const LOOKS = 10;
const LOOK_MS = 500;
const DAYS = [1, 3, 7, 14]; // The only ages Indeed's own filter offers.

export interface IndeedCard { id: string; title: string; company: string; place: string; pay: string }

/** Runs on the page. */
export function readIndeedCards(): IndeedCard[] {
  const cards = new Map<string, IndeedCard>();
  for (const link of document.querySelectorAll<HTMLAnchorElement>('a[data-jk]')) {
    const id = link.dataset.jk ?? '';
    const box = link.closest<HTMLElement>('.job_seen_beacon') ?? link.closest<HTMLElement>('li');
    const title = link.innerText.trim();
    if (!/^[\da-f]{8,}$/i.test(id) || !box || !title || cards.has(id)) continue;
    const text = (testId: string): string => box.querySelector<HTMLElement>(`[data-testid="${testId}"]`)?.innerText.replace(/\s+/g, ' ').trim() ?? '';
    const pay = box.innerText.split('\n').find(l => /[$£€]\s?\d/.test(l))?.trim() ?? '';
    cards.set(id, { id, title, company: text('company-name'), place: text('text-location'), pay });
  }
  return [...cards.values()];
}

async function stopIfChecked(page: Page): Promise<void> {
  const body = (await page.locator('body').innerText().catch(() => '')).slice(0, 1500);
  if (/^just a moment|security check/i.test(await page.title()) || /verify (that )?you('re| are) (a )?human|additional verification required/i.test(body)) {
    throw new SiteNeedsPerson('Indeed wants to check that a person is there.');
  }
}

/** What the panel beside the list shows. Runs on the page. Indeed has two designs, and only the newer one marks the title. */
export function readIndeedPanel(): { title: string | null; text: string } {
  const heading = document.querySelector('[data-testid="vj-job-description-heading"]');
  const text = heading?.parentElement?.innerText.slice((heading as HTMLElement).innerText.length) ?? document.querySelector('#jobDescriptionText')?.textContent ?? '';
  return { title: document.querySelector<HTMLElement>('[data-testid="vj-job-title"]')?.innerText ?? null, text };
}
const tidy = (text: string): string => text.replace(/\s+/g, ' ').trim();
const panel = async (page: Page): Promise<{ title: string | null; text: string }> => {
  const { title, text } = await page.evaluate(readIndeedPanel);
  return { title: title === null ? null : tidy(title), text: tidy(text).slice(0, DESCRIPTION_CHARS) };
};

/**
 * Picks one job in the list and reads what opens beside it, or returns an empty string.
 * The panel can go on showing the job before, so its text must have changed from `before` and its title must be this job's.
 */
async function openBeside(page: Page, card: IndeedCard, before: string): Promise<string> {
  try {
    for (let look = 0; look < LOOKS; look += 1) {
      if (look % (LOOKS / 2) === 0) await page.locator(`a[data-jk="${card.id}"]`).first().click({ timeout: 5000 }); // An early click can get lost.
      await page.waitForTimeout(LOOK_MS);
      const { title, text } = await panel(page);
      if (text && text !== before && (title === null || title === tidy(card.title))) return text;
    }
  } catch { /* The job is still listed, only without its description. */ }
  return '';
}

/** The text Indeed opened by itself, for the first job in the list. */
async function openedAlready(page: Page): Promise<string> {
  for (let look = 0; look < LOOKS; look += 1) {
    const { text } = await panel(page);
    if (text) return text;
    await page.waitForTimeout(LOOK_MS);
  }
  return '';
}

/** Reads Indeed's own search page in the Chrome window where the person signs in. */
export function searchIndeed(browser: Browser, want: Want, sinceHours: number, known: (id: string) => boolean): Promise<Listing[]> {
  const url = new URL('https://www.indeed.com/jobs');
  const days = DAYS.find(d => d * 24 >= sinceHours) ?? 14;
  url.search = new URLSearchParams({ q: want.search, l: want.placeSearch, fromage: String(days) }).toString();
  return browser.withPage(url.href, async page => {
    await page.locator('a[data-jk]').first().waitFor({ timeout: 12_000 }).catch(() => undefined);
    const all = await page.evaluate(readIndeedCards);
    if (all.length === 0) await stopIfChecked(page);
    const cards = all.filter(c => !known(`indeed:${c.id}`)).slice(0, JOBS_PER_SITE);
    const listings: Listing[] = cards.map(c => ({ ...c, id: `indeed:${c.id}`, site: 'Indeed', url: `https://www.indeed.com/viewjob?jk=${c.id}`, description: '', postedAt: null }));
    // Descriptions open beside the list, so the whole search loads one page. More pages bring up Indeed's human check.
    const read: Listing[] = [];
    // Indeed opens the first job by itself. When that one is known already, its text must not be taken for the next one's.
    let last = cards.length > 0 && cards[0] !== all[0] ? await openedAlready(page) : '';
    for (const [i, listing] of listings.entries()) {
      await page.waitForTimeout(2000);
      const text = await openBeside(page, cards[i]!, last);
      if (text) last = text;
      read.push({ ...listing, description: text });
    }
    return read;
  });
}
