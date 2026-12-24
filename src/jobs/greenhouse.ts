import { z } from 'zod';
import type { Listing, Want } from './match.ts';
import { HOURLY_BELOW, titleFits } from './match.ts';

const API = 'https://boards-api.greenhouse.io/v1/boards';
const AT_ONCE = 6;

const listSchema = z.object({
  jobs: z.array(z.object({
    id: z.number(), title: z.string(), absolute_url: z.string(), company_name: z.string().optional(),
    location: z.object({ name: z.string().nullable() }).nullish(), first_published: z.string().nullish(), updated_at: z.string().nullish(),
  })),
});
const oneSchema = z.object({
  content: z.string().default(''),
  pay_input_ranges: z.array(z.object({ min_cents: z.number(), max_cents: z.number(), currency_type: z.string() })).optional(),
});

const decode = (html: string): string => html
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
  .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

async function getJson(url: string): Promise<unknown> {
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`Greenhouse answered ${response.status}`);
  return response.json();
}

/** Greenhouse's own page for one application form. Company pages often bury it behind their own design. */
export const formUrl = (board: string, id: number): string => `https://boards.greenhouse.io/embed/job_app?for=${encodeURIComponent(board)}&token=${id}`;

/** Lists openings from the public feed of each company, keeping only titles that fit. Uses no AI. */
export async function searchGreenhouse(boards: string[], want: Want): Promise<{ found: Listing[]; failed: string[] }> {
  const failed: string[] = [];
  let found: Listing[] = [];
  for (let i = 0; i < boards.length; i += AT_ONCE) {
    const batch = await Promise.all(boards.slice(i, i + AT_ONCE).map(async (board): Promise<Listing[]> => {
      try {
        const { jobs } = listSchema.parse(await getJson(`${API}/${encodeURIComponent(board)}/jobs`));
        return jobs.filter(j => titleFits(j.title, want)).map(j => ({
          id: `greenhouse:${board}:${j.id}`, title: j.title, company: j.company_name ?? board, place: j.location?.name ?? '',
          pay: '', site: 'Greenhouse' as const, url: formUrl(board, j.id), description: '',
          postedAt: Date.parse(j.first_published ?? j.updated_at ?? '') || null,
        }));
      } catch {
        failed.push(board);
        return [];
      }
    }));
    found = [...found, ...batch.flat()];
  }
  return { found, failed };
}

/** Adds the description and pay to one listing. */
export async function readGreenhouse(listing: Listing): Promise<Listing> {
  const [, board, id] = listing.id.split(':');
  const job = oneSchema.parse(await getJson(`${API}/${encodeURIComponent(board!)}/jobs/${id}?pay_transparency=true`));
  const range = job.pay_input_ranges?.[0];
  const money = (cents: number): string => Math.round(cents / 100).toLocaleString('en-US');
  const sign = range?.currency_type === 'USD' ? '$' : `${range?.currency_type ?? ''} `;
  return { ...listing, description: decode(job.content), pay: range ? `${sign}${money(range.min_cents)} to ${sign}${money(range.max_cents)}${range.max_cents < HOURLY_BELOW * 100 ? ' an hour' : ''}` : '' };
}
