import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { expect, it } from 'vitest';
import type { Ai } from '../src/ai/index.ts';
import { findChrome } from '../src/browser/chrome.ts';
import type { Browser } from '../src/browser/index.ts';
import { waitForSignIn } from '../src/jobs/accounts.ts';
import { readIndeedCards, searchIndeed } from '../src/jobs/indeed.ts';
import { searchLinkedIn } from '../src/jobs/linkedin.ts';
import { nextCheck } from '../src/jobs/schedule.ts';
import { loadSurely } from '../src/loading.ts';
import { createNews } from '../src/news.ts';
import { createProfile, resumeText } from '../src/profile/index.ts';
import { createReports, scrub, toReport } from '../src/reports.ts';
import { Problem } from '../src/shared/index.ts';
import { fakeAi, job, plain, quiet, tempDir } from './helpers.ts';

const chrome = (cookies: (string[] | null)[]): Browser => ({
  openForPerson: async () => undefined, cookieNames: async () => (cookies.length > 1 ? cookies.shift()! : cookies[0]!),
}) as unknown as Browser;

it('notices when the person has signed in', async () => {
  expect(await waitForSignIn(chrome([['CTK'], ['CTK', 'li_at']]), 'linkedin', () => false, 1)).toBe('in');
});
it('says so when Chrome is closed before the sign-in', async () => {
  expect(await waitForSignIn(chrome([['CTK'], null]), 'indeed', () => false, 1)).toBe('closed');
});
it("takes the person's word when it can't tell", async () => {
  let looks = 0;
  expect(await waitForSignIn(chrome([[]]), 'indeed', () => (looks += 1) > 2, 1)).toBe('in');
});

it('reads job cards from an Indeed search page', async () => {
  const browser = await chromium.launch({ executablePath: findChrome()! });
  try {
    const page = await browser.newPage();
    await page.setContent(`<ul><li><div class="job_seen_beacon"><a data-jk="e6d2a5d713227b3d" href="#">Junior Analyst</a><div data-testid="company-name">1A Auto Inc</div><div data-testid="text-location">Indianapolis, IN</div><div>$65,000 - $85,000 a year</div></div></li><li><a data-jk="not an id">Advert</a></li></ul>`);
    expect(await page.evaluate(readIndeedCards)).toEqual([{ id: 'e6d2a5d713227b3d', title: 'Junior Analyst', company: '1A Auto Inc', place: 'Indianapolis, IN', pay: '$65,000 - $85,000 a year' }]);
  } finally { await browser.close(); }
});

const want = { titles: ['analyst'], avoid: [], search: 'analyst', places: [], placeSearch: 'Indianapolis', remoteOk: true, lowestYearlyPay: null };
/** Runs the Indeed search against a page made here, in place of the real site. */
async function searchPage(html: string, known: (id: string) => boolean = () => false, search: typeof searchIndeed = searchIndeed) {
  const browser = await chromium.launch({ executablePath: findChrome()! });
  let pages = 0;
  try {
    const page = await browser.newPage();
    const visit = async (_url: string, work: (p: typeof page) => Promise<unknown>) => { pages += 1; await page.setContent(html); return work(page); };
    return { found: await search({ withPage: visit, withVisitorPage: visit } as unknown as Browser, want, 24, known), pages };
  } finally { await browser.close(); }
}
it('reads each Indeed description beside the list, without mixing them up', async () => {
  const card = (id: string, n: number) => `<li><div class="job_seen_beacon"><a data-jk="${id}" href="#" onclick="setTimeout(() => { document.querySelector('#jobDescriptionText').textContent = 'About job ${n}'; }, 500); return false">Analyst ${n}</a></div></li>`;
  const { found, pages } = await searchPage(`<ul>${card('aaaaaaaa1', 1)}${card('aaaaaaaa2', 2)}</ul><div id="jobDescriptionText"></div>`);
  expect(found.map(j => j.description)).toEqual(['About job 1', 'About job 2']);
  expect(pages).toBe(1);
}, 30_000);
it("waits until Indeed's newer panel shows the job that was clicked", async () => {
  const card = (id: string, n: number) => `<li><div class="job_seen_beacon"><a data-jk="${id}" href="#" onclick="show(${n}); return false">Analyst ${n}</a></div></li>`;
  const { found } = await searchPage(`<ul>${card('aaaaaaaa1', 1)}${card('aaaaaaaa2', 2)}</ul><div id="panel"></div><script>let clicks = 0; function show(n) { clicks += 1; if (clicks === 2) return; setTimeout(() => { document.querySelector('#panel').innerHTML = '<h2 data-testid="vj-job-title">Analyst ' + n + '</h2><div><h2 data-testid="vj-job-description-heading">Full job description</h2><div>About job ' + n + '</div></div>'; }, 700); }</script>`);
  expect(found.map(j => j.description)).toEqual(['About job 1', 'About job 2']);
}, 30_000);
it('skips Indeed jobs it knows, and never gives the next one their text', async () => {
  const { found } = await searchPage(`<ul><li><div class="job_seen_beacon"><a data-jk="aaaaaaaa1" href="#">Known</a></div></li><li><div class="job_seen_beacon"><a data-jk="aaaaaaaa2" href="#" onclick="setTimeout(() => { document.querySelector('#jobDescriptionText').textContent = 'About job 2'; }, 700); return false">New</a></div></li></ul><div id="jobDescriptionText">About job 1</div>`, id => id === 'indeed:aaaaaaaa1');
  expect(found.map(j => [j.title, j.description])).toEqual([['New', 'About job 2']]);
}, 30_000);
it('reads LinkedIn jobs beside the list once the panel shows that very job', async () => {
  const card = (id: string) => `<li><a href="https://www.linkedin.com/jobs/view/analyst-${id}?x=1" aria-label="Analyst ${id}" onclick="event.preventDefault(); setTimeout(() => { document.querySelector('.details-pane__content').innerHTML = '<a href=&quot;https://www.linkedin.com/jobs/view/analyst-${id}&quot;>Open</a><div class=description__text>About ${id}</div>'; }, 900)">Analyst ${id}</a></li>`;
  const { found } = await searchPage(`<div role="dialog" style="position:fixed;inset:0;background:#fff"><button class="modal__dismiss" onclick="this.parentElement.remove()">x</button></div><ul>${card('4000000001')}${card('4000000002')}</ul><div class="details-pane__content"><a href="https://www.linkedin.com/jobs/view/analyst-4000000001">Open</a><div class="description__text">About 4000000001</div></div>`, () => false, searchLinkedIn);
  expect(found.map(j => j.description)).toEqual(['About 4000000001', 'About 4000000002']);
}, 40_000);
it("stops at Indeed's human check", async () => {
  await expect(searchPage('<title>Just a moment...</title><h1>Additional Verification Required</h1>')).rejects.toThrow(/check that a person/);
}, 30_000);

async function resumePdf(path: string, words: string): Promise<void> {
  const browser = await chromium.launch({ executablePath: findChrome()! });
  try { const page = await browser.newPage(); await page.setContent(`<p>${words}</p>`); await page.pdf({ path }); } finally { await browser.close(); }
}
it('keeps the resume and says why when Claude cannot read it, then lets the person type the basics', async () => {
  const dir = tempDir();
  const file = join(dir, 'resume.pdf');
  await resumePdf(file, 'Maya Rao. Data analyst at Riverbend Clinic for two years, with SQL and Python.');
  const ai: Ai = { ...fakeAi, ask: async () => { throw new Problem('offline', "I can't reach Claude."); } };
  const profile = createProfile({ dir: join(dir, 'data'), cipher: plain, ai, log: quiet });
  await profile.addResume(file);
  expect(profile.reading()).toEqual({ startedAt: null, error: "I can't reach Claude." });
  expect(profile.resume()?.facts).toBeNull();
  profile.fillInMyself();
  expect(profile.reading().error).toBe('');
  expect(profile.resume()?.facts).not.toBeNull();
  expect(profile.answers().filter(a => a.group === 'basics').map(a => a.question)).toContain('Full name');
});
it("puts the person's corrections before the resume text", async () => {
  const dir = tempDir();
  const file = join(dir, 'resume.pdf');
  await resumePdf(file, 'Maya Rao. Data analyst at Riverbend Clinic for two years, with SQL and Python.');
  const ai: Ai = { ...fakeAi, ask: async ({ schema }) => schema.parse({ basics: [], jobs: [], schools: [], skills: ['SQL', 'Python'], kind: 'Data analyst', place: '' }) };
  const profile = createProfile({ dir: join(dir, 'data'), cipher: plain, ai, log: quiet });
  await profile.addResume(file);
  expect(resumeText(profile.resume()!)).not.toMatch(/corrected/);
  profile.changeFacts({ skills: ['SQL', 'Tableau'] });
  expect(resumeText(profile.resume()!)).toMatch(/Also true: Tableau\nNot right, never use: Python/);
  profile.changeFacts({ skills: ['SQL', 'Python'] });
  expect(resumeText(profile.resume()!)).not.toMatch(/corrected/);
});
it('says what is wrong with a file it cannot open', async () => {
  const dir = tempDir();
  writeFileSync(join(dir, 'resume.pdf'), 'not a pdf');
  const profile = createProfile({ dir: join(dir, 'data'), cipher: plain, ai: fakeAi, log: quiet });
  await profile.addResume(join(dir, 'resume.pdf'));
  expect(profile.reading().error).toMatch(/couldn't open that file/);
  expect(profile.resume()).toBeNull();
});

it.each([
  ['page.goto: Timeout at https://boards.greenhouse.io/stripe/jobs/1', 'greenhouse'],
  ['ENOENT: open /Users/maya rao/Library/resume.pdf', 'maya'],
  ['EPERM: C:\\Users\\maya\\AppData\\x.bin', 'maya'],
  ['Error for maya.rao@example.com', 'maya'],
  ['getaddrinfo ENOTFOUND careers.northlake.com', 'northlake'],
])('leaves out who and where from a report: %s', (text, secret) => {
  expect(toReport({ step: 'x', error: new Error(text) })!.text.toLowerCase()).not.toContain(secret);
  expect(scrub(text)).not.toBe('');
});
it('sends reports only after a yes, and each problem once', () => {
  const calls: string[] = [];
  let yes = false;
  const reports = createReports({ version: '1', system: 'win32', dsn: 'https://key@errors.example/7', allowed: () => yes, send: (async (url: string) => { calls.push(url); return new Response(); }) as unknown as typeof fetch });
  const problem = { step: 'ai_check', note: 'sign_in: Sign in needed, 1 found', site: 'https://northlake.com', fields: ['Gender'] };
  reports.note(problem);
  expect(calls).toHaveLength(0);
  yes = true;
  reports.note(problem);
  reports.note(problem);
  reports.note({ step: 'search', note: '4 found' });
  expect(calls).toEqual(['https://errors.example/api/7/envelope/']);
  expect(toReport(problem)).toEqual({ step: 'ai_check', text: 'sign_in: Sign in needed, 1 found' });
});

it('loads the window again when the page hangs or fails, and stops once it is there', async () => {
  const answers = [() => new Promise<void>(() => undefined), () => Promise.reject(new Error('ERR_FAILED')), () => Promise.resolve()];
  const tries: number[] = [];
  expect(await loadSurely(() => answers.shift()!(), { gone: () => false, onRetry: n => { tries.push(n); }, waitMs: 400 })).toBe(true);
  expect(tries).toEqual([1, 2]);
  expect(answers).toHaveLength(0);
});

it('checks at five set times a day, and catches up once on one it missed', () => {
  const at = (hour: number, minute = 0, day = 10) => new Date(2027, 0, day, hour, minute).getTime();
  expect(nextCheck(null, at(9))).toBe(at(9)); // Straight after setup.
  expect(nextCheck(at(8, 1), at(8, 5))).toBe(at(11));
  expect(nextCheck(at(8, 1), at(15))).toBe(at(14)); // Asleep at 11 and 2: one check, now.
  expect(nextCheck(at(15), at(15, 1))).toBe(at(17));
  expect(nextCheck(at(10, 30), at(11))).toBe(at(14)); // The person just checked.
  expect(nextCheck(at(20, 1), at(23))).toBe(at(8, 0, 11));
  expect(nextCheck(at(14), at(6, 0, 11))).toBe(at(8, 0, 11));
});
it('tells the person once about what is new in the inbox', () => {
  const news = createNews();
  const inbox = (id: string) => ({ ...job(id), status: 'inbox' as const });
  expect(news([inbox('a')], [])).toBeNull();
  expect(news([inbox('a')], [])).toBeNull();
  expect(news([inbox('a'), inbox('b')], [])).toEqual({ title: 'A new job that fits you', body: 'Data Analyst, Northlake Health' });
  expect(news([inbox('a'), inbox('b'), inbox('c'), inbox('d')], [])?.title).toBe('2 new jobs that fit you');
  expect(news([], [])).toBeNull();
});
