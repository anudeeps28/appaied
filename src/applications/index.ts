import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { Ai } from '../ai/index.ts';
import type { Browser, FormSession } from '../browser/index.ts';
import { resumeText, type Profile } from '../profile/index.ts';
import { openDoc, Problem, type Answer, type Application, type Cipher, type Job, type LiveView, type Log } from '../shared/index.ts';
import { answeredByPerson, decide } from './policy.ts';
import { Dropped, FormChanged, JobClosed, NeedsPerson, requireForm, requireReviewed, walkForm, type WalkHost } from './walk.ts';
import { proposeAnswers, writeLetter } from './writer.ts';

export interface ApplicationsOptions {
  dir: string; cipher: Cipher; ai: Ai; browser: Browser; profile: Profile; log: Log;
  /** Turns letter text into a PDF and returns its path. */
  makeLetter(text: string, name: string): Promise<string>;
  onPicture?(jpeg: Buffer): void;
  gapMs?: number;
}

export interface Applications {
  list(): Application[];
  live(): LiveView;
  add(jobs: Job[]): void;
  answer(id: string, key: string, value: string, remember: boolean): void;
  edit(id: string, key: string, value: string): void;
  /** The one way anything is ever sent: the person's click on this application. */
  submit(id: string): void;
  drop(id: string): void;
  /** Drops the application for this job, whatever stage it is at. False when it is being sent or may have been. */
  dropJob(jobId: string): boolean;
  undoDrop(id: string): void;
  retry(id: string): void;
  openForPerson(id: string): Promise<void>;
  handBack(id: string): void;
  markSent(id: string): void;
  setOutcome(id: string, state: 'submitted' | 'interview' | 'closed', nextStep: string): void;
  pause(on: boolean): void;
  takeOver(on: boolean): Promise<void>;
  letterFile(id: string): Promise<string | null>;
  start(): void;
  stop(): void;
  /** Runs the next piece of work now, if there is any. Used by the timer and by tests. */
  tick(): Promise<void>;
  onChange(listener: () => void): void;
}

const DROPPABLE: Application['state'][] = ['approved', 'filling', 'needs_answer', 'ready', 'needs_human', 'failed'];
const GAP_MS = 5 * 60_000;
const TICK_MS = 4000;
const RESUME = /resume|résumé|\bcv\b|curriculum/i;
const LETTER = /cover|letter|motivation/i;
const OTHER_FILE = /transcript|sample|portfolio|certificat|licen[cs]e|reference|recommend|photo|picture|passport|\bid\b|diploma|degree|test|assignment|additional|supporting|other/i;
/** Pages kept open for the person at once. The rest open again when they get to them. */
const MOST_HELD = 3;
const TROUBLE_REST_MS = 60_000;
const LIMIT_REST_MS = 30 * 60_000;
const OFFLINE_REST_MS = 2 * 60_000;
const UNSURE = "I pressed submit, but the site didn't confirm it. Check before trying again, so it isn't sent twice.";
const dayOf = (t: number): string => new Date(t).toDateString();

export function createApplications(options: ApplicationsOptions): Applications {
  const { ai, browser, profile, log } = options;
  const doc = openDoc<{ applications: Application[] }>(join(options.dir, 'applications.bin'), options.cipher, { applications: [] }, error => log.write({ step: 'applications_unreadable', error }));
  let listeners: (() => void)[] = [];
  let live: LiveView = { applicationId: null, url: '', mode: 'idle', opened: false, resumeAdded: false, startedToday: 0, nextStartAt: null };
  let paused = false;
  let lastFinishedAt = 0;
  let busy = false;
  let current: FormSession | null = null;
  let timer: NodeJS.Timeout | null = null;
  let restUntil = 0;
  const held = new Map<string, FormSession>();
  /** The page of the form each held session had filled in when it got to the submit button. */
  const atSubmit = new Map<string, number>();
  /** Sends that could not even be written down. Never tried again until AppAIed restarts and asks the person. */
  const unwritten = new Set<string>();

  const changed = (): void => listeners.forEach(l => l());
  const setLive = (change: Partial<LiveView>): void => { live = { ...live, ...change }; changed(); };
  const list = (): Application[] => doc.get().applications;
  const get = (id: string): Application => {
    const found = list().find(a => a.id === id);
    if (!found) throw new Error('That application is not here any more.');
    return found;
  };
  const patch = (id: string, change: Partial<Application>): void => {
    doc.update(d => ({ applications: d.applications.map(a => (a.id === id ? { ...a, ...change, updatedAt: Date.now() } : a)) }));
  };
  const release = (id: string): void => { void held.get(id)?.close(); held.delete(id); atSubmit.delete(id); };
  const kick = (): void => { setTimeout(() => void tick(), 0); };

  // A crash or quit mid-way: filling starts again; a submit may or may not have gone out, so the person decides.
  for (const app of list()) {
    if (app.state === 'filling') patch(app.id, { state: 'approved', resumed: true });
    if (app.state === 'submitting') patch(app.id, { state: 'failed', maybeSent: true, error: 'AppAIed closed while this was being sent, so I am not sure it went out.' });
  }

  async function prepare(app: Application, fields: Parameters<WalkHost['prepare']>[0], step: number): Promise<Answer[]> {
    const resume = profile.resume();
    if (!resume) throw new Error('Add your resume first.');
    const files = fields.filter(f => f.type === 'file');
    const rest = fields.filter(f => f.type !== 'file');
    const fileAnswers: Answer[] = [];
    for (const field of files) {
      const base = decide(field, step, undefined, []);
      const isLetter = LETTER.test(field.label) && !RESUME.test(field.label);
      const isResume = RESUME.test(field.label) || (!isLetter && files.length === 1 && !OTHER_FILE.test(field.label));
      if (isResume) fileAnswers.push({ ...base, value: resume.name, source: 'resume', open: false });
      else if (isLetter) {
        const text = await writeLetter(ai, { job: app.job, resume: resumeText(resume), style: profile.settings().coverLetterStyle });
        fileAnswers.push({ ...base, value: text, source: 'ai_written', sure: false, open: false });
      } else if (field.required) throw new NeedsPerson('stuck', `The form needs a file I don't have: "${field.label}".`);
      else fileAnswers.push(base);
    }
    if (rest.length === 0) return fileAnswers;
    const proposals = await proposeAnswers(ai, { job: app.job, resume: resumeText(resume), saved: profile.answers(), fields: rest });
    return [...fileAnswers, ...rest.map(f => decide(f, step, proposals.get(f.key), profile.answers()))];
  }

  const isLetterAnswer = (a: Answer): boolean => a.type === 'file' && LETTER.test(a.label) && !RESUME.test(a.label);
  const letterName = (app: Application): string => `Cover-letter-${app.job.company.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 40)}-${app.id.slice(0, 6)}`;

  function hostFor(id: string, session: FormSession, sending = false): WalkHost {
    let lastPicture = 0;
    return {
      prepare: (fields, step) => prepare(get(id), fields, step),
      async toType(answer) {
        if (answer.type !== 'file') return answer.value;
        if (isLetterAnswer(answer)) return options.makeLetter(answer.value, letterName(get(id)));
        const resume = profile.resume();
        if (!resume) throw new Error('Add your resume first.');
        if (resume.addedAt !== get(id).resumeAt) throw new FormChanged('The resume was replaced.');
        setLive({ resumeAdded: true });
        return resume.path;
      },
      async checkpoint(before) {
        let hadBrowser = false;
        while ((paused && !sending) || live.mode === 'you') {
          if (!session.isOpen() || get(id).state === 'skipped') break;
          if (live.mode === 'you' && !hadBrowser) { hadBrowser = true; await before(); }
          await new Promise(r => setTimeout(r, 200));
        }
        if (get(id).state === 'skipped') throw new Dropped();
        return hadBrowser;
      },
      progress(answers, filled, total) {
        patch(id, { answers, progress: { filled, total } });
        setLive({ url: session.url(), opened: true });
        if (options.onPicture && Date.now() - lastPicture > 700) {
          lastPicture = Date.now();
          void session.picture().then(p => { if (p) options.onPicture?.(p); });
        }
      },
    };
  }

  async function finish(id: string, session: FormSession, keep: boolean): Promise<void> {
    if (keep && session.isOpen()) {
      held.set(id, session);
      // Never one where submit was pressed: that page is the only one that knows whether it went out.
      const spare = [...held.keys()].filter(k => k !== id && !atSubmit.has(k) && !list().find(a => a.id === k)?.pressed);
      spare.slice(0, Math.max(0, held.size - MOST_HELD)).forEach(release);
    }
    else { held.delete(id); atSubmit.delete(id); await session.close(); }
  }

  /** Turns whatever stopped a run into something the person can act on. The draft is always kept. */
  function stopped(id: string, error: unknown, duringSubmit: boolean): boolean {
    const app = get(id);
    log.write({ step: duringSubmit ? 'submit_stopped' : 'fill_stopped', site: app.job.url, error: error instanceof NeedsPerson ? `needs person: ${error.reason}` : error });
    if (error instanceof Dropped || app.state === 'skipped') return false;
    if (error instanceof NeedsPerson) { patch(id, { state: 'needs_human', humanReason: error.reason, error: error.message, duringSubmit }); return true; }
    if (error instanceof JobClosed) { patch(id, { state: 'failed', error: 'This job closed before it could be sent. Your answers are saved.' }); return false; }
    if (error instanceof FormChanged) { patch(id, { state: 'approved', resumed: true, formChanged: true, answers: app.answers.filter(a => a.source === 'user' && !a.agreement) }); return false; }
    if (error instanceof Problem && !duringSubmit) {
      patch(id, { state: 'approved', resumed: true, error: error.message });
      if (error.code === 'ai_limit' || error.code === 'offline') restUntil = Date.now() + (error.code === 'ai_limit' ? LIMIT_REST_MS : OFFLINE_REST_MS);
      else { paused = true; setLive({ mode: 'paused' }); }
      return false;
    }
    const message = error instanceof Problem ? error.message : 'Something went wrong on this site. Your answers are saved.';
    patch(id, { state: 'failed', error: message });
    return false;
  }

  async function fill(id: string): Promise<void> {
    const app = get(id);
    patch(id, { state: 'filling', error: '', humanReason: null, startedAt: app.startedAt ?? Date.now(), resumeName: profile.resume()?.name ?? '', resumeAt: profile.resume()?.addedAt ?? 0 });
    let session: FormSession | null = null;
    let keep = false;
    try {
      if (/(^|\.)(linkedin|indeed)\.com$/.test(new URL(app.job.url).hostname) && !profile.settings().riskAccepted) {
        throw new NeedsPerson('stuck', "LinkedIn and Indeed don't allow automated tools. Do this one yourself, or accept the risk in setup.");
      }
      session = await browser.openForm(app.job.url);
      current = session;
      setLive({ opened: true, url: session.url() });
      if (!app.job.description) {
        const { title, company, text } = await session.about();
        patch(id, { job: { ...app.job, description: text, ...(app.job.origin === 'link' ? { title: title || app.job.title, company: company || app.job.company } : {}) } });
      }
      const { answers, finished } = await walkForm(session, app.answers, 'fill', hostFor(id, session));
      if (get(id).state === 'skipped') return;
      patch(id, { answers, state: finished ? 'ready' : 'needs_answer', resumed: true });
      log.write({ step: finished ? 'fill_ready' : 'fill_question', site: app.job.url, fields: answers.filter(a => a.open).map(a => a.label) });
    } catch (error) {
      keep = stopped(id, error, false);
    } finally {
      if (session) await finish(id, session, keep);
    }
  }

  /**
   * Sends one application, for one click by the person. Submit is pressed only on a page that was just
   * compared with what they reviewed, and never a second time unless that same page is still waiting for it.
   */
  async function send(id: string): Promise<void> {
    const app = get(id);
    const last = atSubmit.get(id);
    const waiting = held.get(id);
    const back = last !== undefined && waiting?.isOpen() ? waiting : null;
    const sent = (): void => patch(id, { state: 'submitted', sentAt: Date.now(), error: '', duringSubmit: false, humanReason: null, nextStep: '' });
    const unsure = (error: string): void => patch(id, { state: 'failed', maybeSent: true, duringSubmit: false, humanReason: null, error });
    let session = back;
    let keep = false;
    let pressed = false;
    try {
      let step = last ?? 0;
      let answers = app.answers;
      if (back) {
        current = back;
        setLive({ opened: true, url: back.url() });
        if (await back.confirmed()) { sent(); return; } // Passing the check sent it.
        const page = await back.read();
        if (app.pressed && page.kind !== 'form' && page.kind !== 'human_check') { unsure(UNSURE); return; }
        requireForm(page);
        requireReviewed(page.fields, answers, step);
      } else {
        if (app.pressed) { unsure('The page was closed after I pressed submit, so I am not sure it was sent. Check before trying again.'); return; }
        await waiting?.close();
        session = await browser.openForm(app.job.url);
        current = session;
        setLive({ opened: true, url: session.url() });
        const walked = await walkForm(session, answers, 'submit', { ...hostFor(id, session, true), progress: () => undefined });
        if (!walked.finished) throw new FormChanged('not finished');
        ({ step, answers } = walked);
        patch(id, { answers });
        atSubmit.set(id, step);
      }
      const { result, errors } = await session!.submit({
        afterHuman: back !== null,
        onPress: () => { patch(id, { pressed: true }); pressed = true; }, // If this can't be saved, nothing is pressed.
      });
      log.write({ step: `submit_${result}`, site: app.job.url });
      if (result === 'confirmed') sent();
      else if (result === 'human_check') throw new NeedsPerson('human_check', "The site wants to check you're human before it takes your application.");
      else if (result === 'rejected') patch(id, { state: 'failed', error: `The site didn't accept the form. ${errors[0] ? `It says: ${errors[0]}` : ''}`.trim() });
      else unsure(UNSURE);
    } catch (error) {
      if (pressed && !(error instanceof NeedsPerson)) {
        log.write({ step: 'submit_unsure', site: app.job.url, error });
        unsure("Something went wrong right after I pressed submit, so I'm not sure it was sent.");
      } else keep = stopped(id, error, true);
    } finally {
      if (session) await finish(id, session, keep);
    }
  }

  const startedToday = (): number => list().filter(a => a.startedAt !== null && dayOf(a.startedAt) === dayOf(Date.now())).length;

  function nextJob(): { id: string; send: boolean } | null {
    const submitting = list().find(a => a.state === 'submitting' && !unwritten.has(a.id));
    if (submitting) return { id: submitting.id, send: true };
    if (paused || Date.now() < restUntil) return null;
    const waiting = list().filter(a => a.state === 'approved').sort((a, b) => a.queuedAt - b.queuedAt);
    const resumed = waiting.find(a => a.resumed);
    if (resumed) return { id: resumed.id, send: false };
    const fresh = waiting[0];
    const gapOver = Date.now() - lastFinishedAt >= (options.gapMs ?? GAP_MS);
    return fresh && gapOver && startedToday() < profile.settings().dailyLimit ? { id: fresh.id, send: false } : null;
  }

  async function tick(): Promise<void> {
    if (busy) return;
    const next = nextJob();
    if (!next) return;
    busy = true;
    const wasFresh = !next.send && !get(next.id).resumed;
    setLive({ applicationId: next.id, mode: 'run', opened: false, resumeAdded: false, url: get(next.id).job.url });
    try {
      await (next.send ? send(next.id) : fill(next.id));
    } catch (error) {
      if (next.send) unwritten.add(next.id);
      restUntil = Date.now() + TROUBLE_REST_MS; // Most likely a full disk. Trying again at once would only fill the log.
      log.write({ step: 'run_failed', error });
    } finally {
      busy = false;
      current = null;
      if (wasFresh) lastFinishedAt = Date.now();
      setLive({ applicationId: null, mode: paused ? 'paused' : 'idle' });
      kick();
    }
  }

  const expect = (id: string, ...states: Application['state'][]): Application => {
    const app = get(id);
    if (!states.includes(app.state)) throw new Error('This application has moved on. Look at it again in your inbox.');
    return app;
  };
  const change = (id: string, key: string, value: string): Answer[] =>
    get(id).answers.map(a => (`${a.step}/${a.key}` === key ? answeredByPerson(a, value) : a));

  return {
    list,
    live: () => ({
      ...live, startedToday: startedToday(),
      nextStartAt: list().some(a => a.state === 'approved') ? Math.max(Date.now(), lastFinishedAt + (options.gapMs ?? GAP_MS)) : null,
    }),
    add(jobs) {
      const known = new Set(list().filter(a => a.state !== 'skipped').map(a => a.job.id));
      const now = Date.now();
      const fresh = jobs.filter(j => !known.has(j.id)).map((job, i): Application => ({
        id: randomUUID(), job, state: 'approved', answers: [], resumeName: '', progress: { filled: 0, total: 0 }, queuedAt: now + i, updatedAt: now,
        startedAt: null, sentAt: null, nextStep: '', error: '', humanReason: null, duringSubmit: false, pressed: false, resumeAt: 0, maybeSent: false, formChanged: false, resumed: false,
      }));
      if (fresh.length) doc.update(d => ({ applications: [...d.applications, ...fresh] }));
      kick();
    },
    answer(id, key, value, remember) {
      const app = expect(id, 'needs_answer');
      const target = app.answers.find(a => `${a.step}/${a.key}` === key);
      if (!target || !value.trim()) throw new Error('Pick an answer or type your own.');
      const answers = change(id, key, value.trim());
      if (remember && !target.agreement) profile.remember(target.label, value.trim());
      // Agreements on the last page wait for the review, so they only hold things up here when one was the question.
      const more = answers.some(a => a.open && (!a.agreement || target.agreement));
      patch(id, { answers, ...(more ? {} : { state: 'approved', resumed: true }) });
      kick();
    },
    edit(id, key, value) { expect(id, 'ready', 'failed'); patch(id, { answers: change(id, key, value) }); },
    submit(id) {
      const app = expect(id, 'ready');
      if (app.answers.some(a => a.open)) throw new Error('Some answers still need you before this can be sent.');
      patch(id, { state: 'submitting', formChanged: false, duringSubmit: false, pressed: false, error: '' });
      kick();
    },
    drop(id) { expect(id, ...DROPPABLE); patch(id, { state: 'skipped' }); release(id); },
    dropJob(jobId) {
      const app = list().find(a => a.job.id === jobId && a.state !== 'skipped');
      if (!app) return true;
      if (app.maybeSent || !DROPPABLE.includes(app.state)) return false;
      this.drop(app.id);
      return true;
    },
    undoDrop(id) { expect(id, 'skipped'); patch(id, { state: 'approved', resumed: get(id).startedAt !== null }); kick(); },
    retry(id) {
      expect(id, 'failed', 'needs_human');
      release(id);
      patch(id, { state: 'approved', resumed: true, error: '', maybeSent: false, humanReason: null, duringSubmit: false, pressed: false });
      kick();
    },
    async openForPerson(id) {
      const session = held.get(id);
      if (session?.isOpen()) await session.show();
      else await browser.openForPerson(get(id).job.url);
    },
    handBack(id) {
      const app = expect(id, 'needs_human');
      // The click on Submit still stands for this application; only the site's check was in the way.
      if (app.duringSubmit) patch(id, { state: 'submitting', error: '' });
      else { release(id); patch(id, { state: 'approved', resumed: true, humanReason: null, error: '' }); }
      kick();
    },
    markSent(id) {
      expect(id, 'needs_human', 'failed', 'ready');
      patch(id, { state: 'submitted', sentAt: Date.now(), maybeSent: false, error: '', humanReason: null });
      release(id);
    },
    setOutcome(id, state, nextStep) { expect(id, 'submitted', 'interview', 'closed'); patch(id, { state, nextStep }); },
    pause(on) { paused = on; restUntil = 0; setLive({ mode: on ? 'paused' : busy ? 'run' : 'idle' }); if (!on) kick(); },
    async takeOver(on) {
      if (!busy || !current) return;
      paused = false;
      setLive({ mode: on ? 'you' : 'run' });
      if (on) await current.show();
    },
    async letterFile(id) {
      const app = get(id);
      const letter = app.answers.find(isLetterAnswer);
      return letter?.value ? options.makeLetter(letter.value, letterName(app)) : null;
    },
    start() { timer ??= setInterval(() => void tick(), TICK_MS); },
    stop() { if (timer) clearInterval(timer); timer = null; },
    tick,
    onChange(listener) { listeners = [...listeners, listener]; if (listeners.length === 1) doc.onChange(changed); },
  };
}
