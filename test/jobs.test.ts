import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Ai } from '../src/ai/index.ts';
import type { Browser } from '../src/browser/index.ts';
import { createJobs, type Jobs } from '../src/jobs/index.ts';
import type { Profile } from '../src/profile/index.ts';
import { Problem, type Settings } from '../src/shared/index.ts';
import { fakeAi, fakeProfile, plain, quiet, tempDir } from './helpers.ts';

const MINUTE = 60_000;
const NO_NETWORK = new Error('page.goto: net::ERR_INTERNET_DISCONNECTED at https://www.linkedin.com');
const want = { titles: ['data analyst'], avoid: [], search: 'data analyst', places: [], placeSearch: 'United States', remoteOk: true, lowestYearlyPay: null };
const board = { jobs: [{ id: 1, title: 'Data Analyst', absolute_url: 'https://boards.greenhouse.io/acme/jobs/1', company_name: 'Acme', location: { name: 'Remote' }, first_published: new Date().toISOString() }] };

function setUp(options: { linkedin?: boolean; page?: () => Promise<never[]>; score?: number; onRank?: () => void } = {}): Jobs {
  const dir = tempDir();
  const settings = {
    setupDone: true, checksOn: true, want: 'Data analyst, remote', place: 'Remote', lowestPay: '', riskAccepted: true, greenhouseBoards: ['acme'],
    sites: { greenhouse: true, linkedin: options.linkedin ?? false, indeed: false },
  } as unknown as Settings;
  const profile: Profile = { ...fakeProfile(dir), settings: () => settings };
  const ai: Ai = {
    ...fakeAi,
    async ask({ prompt, schema }) {
      if (!prompt.includes('greenhouse:acme:1')) return schema.parse(want);
      options.onRank?.();
      return schema.parse({ jobs: [{ id: 'greenhouse:acme:1', score: options.score ?? 90, summary: 's', why: 'w', pay: '', fits: [], gaps: [] }] });
    },
  };
  const browser = { withVisitorPage: options.page ?? (async () => []) } as unknown as Browser;
  return createJobs({ dir, cipher: plain, ai, browser, profile, log: quiet });
}
const greenhouse = (up: boolean) => vi.stubGlobal('fetch', async (url: string) => {
  if (!up) throw new TypeError('fetch failed');
  return Response.json(url.endsWith('/jobs') ? board : { content: 'Build reports for care teams.' });
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('the job checks', () => {
  it('puts a job that fits in the inbox once', async () => {
    greenhouse(true);
    const jobs = setUp();
    await jobs.check();
    expect(jobs.view()).toMatchObject({ error: '', lastCheckFound: 1 });
    expect(jobs.view().jobs.map(j => j.status)).toEqual(['inbox']);
    await jobs.check();
    expect(jobs.view().jobs).toHaveLength(1);
  });

  it('does not count a check without a connection, and tries again soon, then less often', async () => {
    greenhouse(false);
    const jobs = setUp({ linkedin: true, page: () => Promise.reject(NO_NETWORK) });
    for (const minutes of [5, 10, 20]) {
      await jobs.check();
      const { lastCheckAt, nextCheckAt, error } = jobs.view();
      expect(lastCheckAt).toBeNull();
      expect(error).toContain('internet connection');
      expect(nextCheckAt! - Date.now()).toBeGreaterThan((minutes - 1) * MINUTE);
      expect(nextCheckAt! - Date.now()).toBeLessThanOrEqual(minutes * MINUTE);
    }
    for (let i = 0; i < 4; i += 1) await jobs.check();
    greenhouse(true);
    await jobs.check();
    // LinkedIn was never reached, so none of its five searches a day is used up.
    expect(jobs.view().notices.map(n => n.text).join()).not.toContain('times today');
    expect(jobs.view()).toMatchObject({ error: '', lastCheckFound: 1 });
    expect(jobs.view().lastCheckAt).not.toBeNull();
  });

  it('counts a check when one site answered, and says which one did not', async () => {
    greenhouse(true);
    const jobs = setUp({ linkedin: true, page: () => Promise.reject(NO_NETWORK) });
    await jobs.check();
    expect(jobs.view().lastCheckAt).not.toBeNull();
    expect(jobs.view().notices.map(n => n.site)).toEqual(['LinkedIn']);
  });

  it('stops asking LinkedIn after five searches in a day', async () => {
    greenhouse(true);
    let asked = 0;
    const jobs = setUp({ linkedin: true, page: async () => { asked += 1; return []; } });
    for (let i = 0; i < 7; i += 1) await jobs.check();
    expect(asked).toBe(5);
  });

  it('leaves a job skipped when the person skips it during a search', async () => {
    greenhouse(true);
    let jobs: Jobs | null = null;
    let second = false;
    jobs = setUp({ score: 50, onRank: () => { if (second) jobs!.skip('greenhouse:acme:1'); } });
    await jobs.check();
    expect(jobs.view().jobs[0]!.status).toBe('found');
    second = true;
    await jobs.search('data analyst');
    expect(jobs.view().jobs.map(j => j.status)).toEqual(['skipped']);
  });

  it('says so when Claude is out of reach', async () => {
    greenhouse(true);
    const jobs = setUp({ onRank: () => { throw new Problem('ai_limit', 'Your Claude plan is used up for now.'); } });
    await jobs.check();
    expect(jobs.view().error).toBe('Your Claude plan is used up for now.');
  });
});
