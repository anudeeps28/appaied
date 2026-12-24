import { join } from 'node:path';
import type { Ai } from '../ai/index.ts';
import type { Browser } from '../browser/index.ts';
import type { Profile } from '../profile/index.ts';
import { openDoc, Problem, type Cipher, type Job, type JobsView, type Log, type Site, type SiteNotice } from '../shared/index.ts';
import { readGreenhouse, searchGreenhouse } from './greenhouse.ts';
import { IndeedNotConnected, searchIndeed } from './indeed.ts';
import { LINKEDIN_LOGIN, searchLinkedIn, SiteNeedsPerson } from './linkedin.ts';
import { rank, readWant, sameJob, toJob, withinLimits, type Listing, type Want } from './match.ts';

export { LINKEDIN_LOGIN };

const STRONG = 70;
const KEEP = 35;
const MAX_RANKED = 20;
const INBOX_PER_DAY = 8;
const LINKEDIN_PER_DAY = 4;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const FORGET_AFTER = 30 * DAY;

interface JobsData { jobs: Job[]; seen: string[]; lastCheckAt: number | null; lastCheckFound: number; linkedInChecks: number[]; want: { text: string; value: Want } | null }

export interface Jobs {
  view(): JobsView;
  check(): Promise<void>;
  search(query: string): Promise<void>;
  addLink(url: string): Job;
  /** Marks jobs as wanted and returns them, ready to be applied to. */
  approve(ids: string[]): Job[];
  skip(id: string): void;
  undo(id: string): void;
  start(): void;
  stop(): void;
  onChange(listener: () => void): void;
}

export function createJobs(options: { dir: string; cipher: Cipher; ai: Ai; browser: Browser; profile: Profile; log: Log }): Jobs {
  const { ai, browser, profile, log } = options;
  const doc = openDoc<JobsData>(join(options.dir, 'jobs.bin'), options.cipher,
    { jobs: [], seen: [], lastCheckAt: null, lastCheckFound: 0, linkedInChecks: [], want: null }, error => log.write({ step: 'jobs_unreadable', error }));
  let listeners: (() => void)[] = [];
  let state = { checking: false, searching: false, searched: false, lastQuery: '', notices: [] as SiteNotice[], error: '' };
  let timer: NodeJS.Timeout | null = null;
  const changed = (): void => listeners.forEach(l => l());
  const set = (change: Partial<typeof state>): void => { state = { ...state, ...change }; changed(); };
  const setStatus = (ids: string[], status: Job['status']): void => {
    doc.update(d => ({ ...d, jobs: d.jobs.map(j => (ids.includes(j.id) ? { ...j, status } : j)) }));
  };

  async function wantFor(text: string, keep: boolean): Promise<Want> {
    const cached = doc.get().want;
    if (keep && cached?.text === text) return cached.value;
    const { place, lowestPay } = profile.settings();
    const value = await readWant(ai, text, { place, lowestPay });
    if (keep) doc.update(d => ({ ...d, want: { text, value } }));
    return value;
  }

  /** Asks every site that is turned on. One site failing never stops the others. */
  async function gather(want: Want, automatic: boolean): Promise<Listing[]> {
    const { sites, greenhouseBoards, riskAccepted } = profile.settings();
    const notices: SiteNotice[] = [];
    const attempt = async (site: Site, on: boolean, work: () => Promise<Listing[]>): Promise<Listing[]> => {
      if (!on) return [];
      try {
        const found = await work();
        log.write({ step: 'search', site, note: `${found.length} found` });
        return found;
      } catch (error) {
        log.write({ step: 'search_failed', site, error });
        if (error instanceof SiteNeedsPerson) notices.push({ site, text: 'LinkedIn stopped letting me look without signing in, so I left it for now.', action: null });
        else if (error instanceof IndeedNotConnected) notices.push({ site, text: "Indeed isn't connected to Claude yet, so I skipped it.", action: 'connect' });
        else notices.push({ site, text: `I couldn't search ${site} this time.`, action: null });
        return [];
      }
    };
    const recent = doc.get().linkedInChecks.filter(t => Date.now() - t < DAY);
    const linkedInOn = sites.linkedin && riskAccepted && recent.length < LINKEDIN_PER_DAY;
    if (sites.linkedin && riskAccepted && !linkedInOn && !automatic) notices.push({ site: 'LinkedIn', text: "I've searched LinkedIn 4 times in the last day, so I'm leaving it for now.", action: null });
    if (linkedInOn) doc.update(d => ({ ...d, linkedInChecks: [...recent, Date.now()] }));
    const lists = await Promise.all([
      attempt('Greenhouse', sites.greenhouse, async () => {
        const { found, failed } = await searchGreenhouse(greenhouseBoards, want);
        if (failed.length && failed.length === greenhouseBoards.length) throw new Problem('offline', 'Greenhouse could not be reached.');
        if (failed.length) log.write({ step: 'boards_failed', site: 'Greenhouse', note: failed.join(', ') });
        return found;
      }),
      attempt('LinkedIn', linkedInOn, () => searchLinkedIn(browser, want, automatic ? 24 : 168)),
      attempt('Indeed', sites.indeed, () => searchIndeed(ai, want)),
    ]);
    set({ notices });
    return lists.flat();
  }

  async function run(text: string, origin: 'auto' | 'manual'): Promise<number> {
    const resume = profile.resume();
    if (!resume) throw new Error('Add your resume first, so I can tell which jobs fit.');
    const want = await wantFor(text, origin === 'auto');
    const found = await gather(want, origin === 'auto');
    const { jobs, seen } = doc.get();
    const fresh = found
      .filter((l, i) => found.findIndex(o => o.id === l.id || sameJob(o, l)) === i)
      .filter(l => !(origin === 'auto' ? seen.includes(l.id) || jobs.some(j => sameJob(j, l)) : jobs.some(j => (j.id === l.id || sameJob(j, l)) && j.status !== 'found')))
      .filter(l => withinLimits(l, want))
      .sort((a, b) => (b.postedAt ?? Date.now()) - (a.postedAt ?? Date.now()))
      .slice(0, MAX_RANKED);
    const read = await Promise.all(fresh.map(l => (l.site === 'Greenhouse' ? readGreenhouse(l).catch(() => l) : l)));
    const usable = read.filter(l => withinLimits(l, want));
    const ranked = usable.length ? await rank(ai, { want: text, resume: resume.text, skipped: jobs.filter(j => j.status === 'skipped').slice(-25).map(j => `${j.title}, ${j.company}`), listings: usable }) : [];
    const scoreOf = (l: Listing): number => ranked.find(r => r.id === l.id)?.score ?? 0;
    const today = jobs.filter(j => j.strong && j.origin === 'auto' && Date.now() - j.foundAt < DAY).length;
    let room = Math.max(0, INBOX_PER_DAY - today);
    const added = usable.filter(l => scoreOf(l) >= (origin === 'auto' ? KEEP : 0)).sort((a, b) => scoreOf(b) - scoreOf(a)).map(l => {
      const strong = origin === 'auto' && scoreOf(l) >= STRONG && room > 0;
      if (strong) room -= 1;
      return toJob(l, ranked.find(r => r.id === l.id), { origin, strong, status: strong ? 'inbox' : 'found' });
    });
    doc.update(d => ({
      ...d,
      // A new one-time search replaces the last one's untouched results.
      jobs: [...added, ...d.jobs.filter(j => !added.some(a => a.id === j.id) && !(origin === 'manual' && j.origin === 'manual' && j.status === 'found') && (j.status !== 'found' || Date.now() - j.foundAt < FORGET_AFTER))],
      seen: origin === 'auto' ? [...new Set([...d.seen, ...usable.map(l => l.id)])].slice(-5000) : d.seen,
    }));
    return added.filter(j => j.strong).length;
  }

  const nextCheckAt = (): number | null => {
    const { checksOn, everyHours, setupDone } = profile.settings();
    if (!checksOn || !setupDone) return null;
    const last = doc.get().lastCheckAt;
    return last === null ? Date.now() : last + everyHours * HOUR;
  };

  async function check(): Promise<void> {
    if (state.checking || state.searching) return;
    set({ checking: true, error: '' });
    let good = 0;
    try {
      good = await run(profile.settings().want, 'auto');
    } catch (error) {
      log.write({ step: 'check_failed', error });
      set({ error: error instanceof Error ? error.message : 'The check failed.' });
    } finally {
      doc.update(d => ({ ...d, lastCheckAt: Date.now(), lastCheckFound: good }));
      set({ checking: false });
    }
  }

  return {
    view: () => ({ ...state, jobs: doc.get().jobs, lastCheckAt: doc.get().lastCheckAt, lastCheckFound: doc.get().lastCheckFound, nextCheckAt: nextCheckAt() }),
    check,
    async search(query) {
      if (state.checking || state.searching) return;
      set({ searching: true, error: '', lastQuery: query });
      try {
        await run(query, 'manual');
        set({ searched: true });
      } catch (error) {
        log.write({ step: 'search_failed', error });
        set({ error: error instanceof Error ? error.message : 'The search failed.' });
      } finally {
        set({ searching: false });
      }
    },
    addLink(url) {
      const { host, protocol } = new URL(url);
      if (protocol !== 'https:' && protocol !== 'http:') throw new Error('Paste a link that starts with https.');
      const id = `link:${url}`;
      const known = doc.get().jobs.find(j => j.id === id);
      if (known) return known;
      const site: Site = /linkedin\.com$/.test(host) ? 'LinkedIn' : /indeed\.com$/.test(host) ? 'Indeed' : /greenhouse\.io$/.test(host) ? 'Greenhouse' : 'Company site';
      const job = toJob({ id, title: 'Job from your link', company: host.replace(/^www\./, ''), place: '', pay: '', site, url, description: '', postedAt: null }, undefined, { origin: 'link', status: 'found', strong: false });
      doc.update(d => ({ ...d, jobs: [job, ...d.jobs] }));
      return job;
    },
    approve(ids) {
      setStatus(ids, 'approved');
      return doc.get().jobs.filter(j => ids.includes(j.id));
    },
    skip: id => setStatus([id], 'skipped'),
    undo: id => { setStatus([id], doc.get().jobs.find(j => j.id === id)?.strong ? 'inbox' : 'found'); },
    start() {
      timer ??= setInterval(() => { const at = nextCheckAt(); if (at !== null && at <= Date.now()) void check(); }, 60_000);
    },
    stop() { if (timer) clearInterval(timer); timer = null; },
    onChange(listener) { listeners = [...listeners, listener]; if (listeners.length === 1) doc.onChange(changed); },
  };
}
