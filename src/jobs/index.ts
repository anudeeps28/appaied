import { join } from 'node:path';
import type { Ai } from '../ai/index.ts';
import type { Browser } from '../browser/index.ts';
import { resumeText, siteOf, type Profile } from '../profile/index.ts';
import { openDoc, Problem, unreadable, type AccountSite, type AccountView, type Cipher, type Job, type JobsView, type Log, type Site, type SiteNotice } from '../shared/index.ts';
import { readGreenhouse, searchGreenhouse } from './greenhouse.ts';
import { ACCOUNTS, waitForSignIn } from './accounts.ts';
import { searchIndeed } from './indeed.ts';
import { searchLinkedIn, SiteNeedsPerson } from './linkedin.ts';
import { nextCheck, CHECK_HOURS, retryIn, sameDay } from './schedule.ts';
import { JOBS_PER_SITE, rank, readWant, sameJob, toJob, withinLimits, type Listing, type Want } from './match.ts';

const STRONG = 70;
const KEEP = 35;
const INBOX_PER_DAY = 8;
/** For each of LinkedIn and Indeed, whose rules don't allow this. Searches the person starts count too. */
const CHECKS_PER_DAY = CHECK_HOURS.length;
const DAY = 86_400_000;
const FORGET_AFTER = 30 * DAY;

interface JobsData { jobs: Job[]; seen: string[]; lastCheckAt: number | null; lastCheckFound: number; linkedInChecks: number[]; indeedChecks: number[]; signedIn: AccountSite[]; want: { text: string; value: Want } | null }

const EMPTY: JobsData = { jobs: [], seen: [], lastCheckAt: null, lastCheckFound: 0, linkedInChecks: [], indeedChecks: [], signedIn: [], want: null };

/** A job that was decided on long ago only has to be recognised, not read again. */
const upgrade = (saved: JobsData): JobsData => ({
  ...saved,
  jobs: saved.jobs.map(j => (j.description && (j.status === 'skipped' || j.status === 'approved') && Date.now() - j.foundAt > FORGET_AFTER ? { ...j, description: '' } : j)),
});

/** No job site could be reached at all, so this check never really happened. */
class NoConnection extends Problem {
  constructor() { super('offline', "I couldn't reach any job site. Check your internet connection. I'll try again soon."); }
}
const isOffline = (error: unknown): boolean => (error instanceof Problem ? error.code === 'offline' : /ERR_(INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|NETWORK_CHANGED|ADDRESS_UNREACHABLE|PROXY_CONNECTION_FAILED)/.test(String(error)));

export interface Jobs {
  view(): JobsView;
  check(): Promise<void>;
  search(query: string): Promise<void>;
  addLink(url: string): Job;
  /** Marks jobs as wanted and returns them, ready to be applied to. */
  approve(ids: string[]): Job[];
  skip(id: string): void;
  undo(id: string): void;
  signIn(site: AccountSite): Promise<void>;
  saidSignedIn(site: AccountSite): void;
  openSite(site: AccountSite): Promise<void>;
  start(): void;
  stop(): void;
  onChange(listener: () => void): void;
}

export function createJobs(options: { dir: string; cipher: Cipher; ai: Ai; browser: Browser; profile: Profile; log: Log }): Jobs {
  const { ai, browser, profile, log } = options;
  const doc = openDoc<JobsData>(join(options.dir, 'jobs.bin'), options.cipher, EMPTY, { onUnreadable: unreadable(log, 'jobs'), upgrade });
  let listeners: (() => void)[] = [];
  let state = { checking: false, searching: false, searched: false, lastQuery: '', notices: [] as SiteNotice[], error: '' };
  let signingIn: Partial<Record<AccountSite, { said: boolean }>> = {};
  let signInErrors: Partial<Record<AccountSite, string>> = {};
  let timer: NodeJS.Timeout | null = null;
  /** Checks in a row that had no connection, and when to try the next one. */
  let offline = { times: 0, retryAt: 0 };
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
    if (keep) doc.update(d => ({ ...d, want: { text, value }, seen: [] })); // Looking for something else: every job deserves a fresh look.
    return value;
  }

  /** Asks every site that is turned on. One site failing never stops the others. */
  async function gather(want: Want, automatic: boolean, known: (id: string) => boolean): Promise<Listing[]> {
    const { sites, greenhouseBoards, riskAccepted } = profile.settings();
    const notices: SiteNotice[] = [];
    let tried = 0;
    let unreachable = 0;
    const attempt = async (site: Site, on: boolean, work: () => Promise<Listing[]>): Promise<Listing[]> => {
      if (!on) return [];
      tried += 1;
      try {
        const found = await work();
        log.write({ step: 'search', site, note: `${found.length} found${site === 'Greenhouse' ? '' : `, ${found.filter(l => l.description).length} read`}` });
        return found;
      } catch (error) {
        log.write({ step: 'search_failed', site, error });
        if (isOffline(error)) unreachable += 1;
        if (error instanceof SiteNeedsPerson) notices.push({ site, text: `${site} wants to check that you're a person. Open it, do the check, then press Check now.`, open: site === 'Indeed' ? 'indeed' : 'linkedin' });
        else notices.push({ site, text: `I couldn't search ${site} this time. I'll try again at the next check.`, open: null });
        return [];
      }
    };
    /** Counts this search against the site's daily limit, or says why it is left out. */
    const mayAsk = (site: AccountSite, key: 'linkedInChecks' | 'indeedChecks'): boolean => {
      if (!sites[site] || !riskAccepted) return false;
      const recent = doc.get()[key].filter(t => sameDay(t, Date.now()));
      if (recent.length < CHECKS_PER_DAY) { doc.update(d => ({ ...d, [key]: [...recent, Date.now()] })); return true; }
      notices.push({ site: ACCOUNTS[site].name, text: `I've searched ${ACCOUNTS[site].name} ${CHECKS_PER_DAY} times today, so I'm leaving it until tomorrow.`, open: null });
      return false;
    };
    const before = doc.get();
    const hours = automatic ? 24 : 168;
    const lists = await Promise.all([
      attempt('Greenhouse', sites.greenhouse, async () => {
        const { found, failed } = await searchGreenhouse(greenhouseBoards, want);
        if (failed.length && failed.length === greenhouseBoards.length) throw new Problem('offline', 'Greenhouse could not be reached.');
        if (failed.length) log.write({ step: 'boards_failed', site: 'Greenhouse', note: failed.join(', ') });
        return found;
      }),
      attempt('LinkedIn', mayAsk('linkedin', 'linkedInChecks'), () => searchLinkedIn(browser, want, hours, known)),
      attempt('Indeed', mayAsk('indeed', 'indeedChecks'), () => searchIndeed(browser, want, hours, known)),
    ]);
    if (tried > 0 && unreachable === tried) {
      doc.update(d => ({ ...d, linkedInChecks: before.linkedInChecks, indeedChecks: before.indeedChecks })); // Those searches never reached the site.
      throw new NoConnection();
    }
    set({ notices });
    return lists.flat();
  }

  async function run(text: string, origin: 'auto' | 'manual'): Promise<number> {
    const resume = profile.resume();
    if (!resume) throw new Error('Add your resume first, so I can tell which jobs fit.');
    const want = await wantFor(text, origin === 'auto').catch((error: unknown) => { throw isOffline(error) ? new NoConnection() : error; });
    const { jobs, seen } = doc.get();
    const found = await gather(want, origin === 'auto', id => origin === 'auto' && seen.includes(id));
    const fitting = found
      .filter((l, i) => found.findIndex(o => o.id === l.id || sameJob(o, l)) === i)
      .filter(l => !(origin === 'auto' ? seen.includes(l.id) || jobs.some(j => sameJob(j, l)) : jobs.some(j => (j.id === l.id || sameJob(j, l)) && j.status !== 'found')))
      .filter(l => withinLimits(l, want))
      .sort((a, b) => (b.postedAt ?? Date.now()) - (a.postedAt ?? Date.now()));
    const fresh = fitting
      .filter((l, i, all) => all.slice(0, i).filter(o => o.site === l.site).length < JOBS_PER_SITE);
    const read = await Promise.all(fresh.map(l => (l.site === 'Greenhouse' ? readGreenhouse(l).catch(() => l) : l)));
    const usable = read.filter(l => withinLimits(l, want));
    const ranked = usable.length ? await rank(ai, { want: text, resume: resumeText(resume), skipped: jobs.filter(j => j.status === 'skipped').slice(-25).map(j => `${j.title}, ${j.company}`), listings: usable }) : [];
    // These get another turn at the next check: there was no room for them, or Claude gave no answer about them.
    const later = [...fitting.filter(l => !fresh.includes(l)), ...usable.filter(l => !ranked.some(r => r.id === l.id))].map(l => l.id);
    const scoreOf = (l: Listing): number => ranked.find(r => r.id === l.id)?.score ?? 0;
    const today = jobs.filter(j => j.strong && j.origin === 'auto' && Date.now() - j.foundAt < DAY).length;
    let room = Math.max(0, INBOX_PER_DAY - today);
    const scored = usable.filter(l => scoreOf(l) >= (origin === 'auto' ? KEEP : 0)).sort((a, b) => scoreOf(b) - scoreOf(a)).map(l => {
      const strong = origin === 'auto' && scoreOf(l) >= STRONG && l.description !== '' && room > 0;
      if (strong) room -= 1;
      return toJob(l, ranked.find(r => r.id === l.id), { origin, strong, status: strong ? 'inbox' : 'found' });
    });
    // Searching takes a while. What the person decided about a job in the meantime stands.
    const decided = (id: string): boolean => doc.get().jobs.some(j => j.id === id && j.status !== 'found');
    const added = scored.filter(j => !decided(j.id));
    doc.update(d => ({
      ...d,
      // A new one-time search replaces the last one's untouched results.
      jobs: [...added, ...d.jobs.filter(j => !added.some(a => a.id === j.id) && !(origin === 'manual' && j.origin === 'manual' && j.status === 'found') && (j.status !== 'found' || Date.now() - j.foundAt < FORGET_AFTER))],
      seen: origin === 'auto' ? [...new Set([...d.seen, ...found.map(l => l.id).filter(id => !later.includes(id))])].slice(-5000) : d.seen,
    }));
    return added.filter(j => j.strong).length;
  }

  const nextCheckAt = (): number | null => {
    const { checksOn, setupDone } = profile.settings();
    if (!checksOn || !setupDone) return null;
    return offline.times > 0 ? offline.retryAt : nextCheck(doc.get().lastCheckAt);
  };

  async function check(): Promise<void> {
    if (state.checking || state.searching) return;
    set({ checking: true, error: '' });
    let found = 0;
    let missed = false;
    try {
      found = await run(profile.settings().want, 'auto');
    } catch (error) {
      log.write({ step: 'check_failed', error });
      missed = error instanceof NoConnection;
      set({ error: error instanceof Error ? error.message : 'The check failed.' });
    } finally {
      offline = missed ? { times: offline.times + 1, retryAt: Date.now() + retryIn(offline.times) } : { times: 0, retryAt: 0 };
      if (!missed) doc.update(d => ({ ...d, lastCheckAt: Date.now(), lastCheckFound: found }));
      set({ checking: false });
    }
  }

  const account = (site: AccountSite): AccountView =>
    ({ state: signingIn[site] ? 'waiting' : doc.get().signedIn.includes(site) ? 'in' : 'out', error: signInErrors[site] ?? '' });

  async function signIn(site: AccountSite): Promise<void> {
    if (signingIn[site]) return browser.openForPerson(ACCOUNTS[site].login); // They closed the page, or lost it.
    const mine = { said: false };
    const { name } = ACCOUNTS[site];
    signingIn = { ...signingIn, [site]: mine };
    signInErrors = { ...signInErrors, [site]: '' };
    changed();
    let error = '';
    try {
      const result = await waitForSignIn(browser, site, () => mine.said);
      log.write({ step: `sign_in_${site}`, note: result });
      if (result === 'in') {
        doc.update(d => ({ ...d, signedIn: [...new Set([...d.signedIn, site])] }));
        // The person pressed Sign in under the sentence that says what the risk is.
        profile.changeSettings({ riskAccepted: true, sites: { ...profile.settings().sites, [site]: true } });
      } else error = result === 'closed' ? `The Chrome window closed before you were signed in to ${name}.` : `I didn't see a sign-in to ${name}. Try again when you're ready.`;
    } catch (cause) {
      log.write({ step: `sign_in_${site}`, error: cause });
      error = cause instanceof Problem ? cause.message : `I couldn't open ${name}. Check your internet connection, then try again.`;
    } finally {
      const { [site]: _done, ...others } = signingIn;
      signingIn = others;
      signInErrors = { ...signInErrors, [site]: error };
      changed();
    }
  }

  return {
    signIn,
    saidSignedIn: site => { const waiting = signingIn[site]; if (waiting) waiting.said = true; },
    openSite: site => browser.openForPerson(ACCOUNTS[site].home),
    view: () => ({ ...state, accounts: { linkedin: account('linkedin'), indeed: account('indeed') }, jobs: doc.get().jobs, lastCheckAt: doc.get().lastCheckAt, lastCheckFound: doc.get().lastCheckFound, nextCheckAt: nextCheckAt(), checkHours: CHECK_HOURS }),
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
      const job = toJob({ id, title: 'Job from your link', company: host.replace(/^www\./, ''), place: '', pay: '', site: siteOf(url), url, description: '', postedAt: null }, undefined, { origin: 'link', status: 'found', strong: false });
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
