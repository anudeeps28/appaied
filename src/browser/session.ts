import type { Frame, Page, Request, Response } from 'playwright-core';
import type { FormField } from '../shared/index.ts';
import { clearField, fillField, readOptions } from './fill.ts';
import { asksForHuman, confirmations, findApply, findNext, findSubmit, looksClosed, withKeys } from './rules.ts';
import { scanPage, type RawScan } from './scan.ts';

export type StepKind = 'form' | 'sign_in' | 'human_check' | 'closed' | 'no_form';
export interface FormStep { kind: StepKind; fields: FormField[]; last: boolean; canGoOn: boolean; errors: string[]; url: string }
export type SubmitResult = 'confirmed' | 'human_check' | 'rejected' | 'unknown';

export interface FormSession {
  /** Reads the page the form is on now, following "Apply" links from a job page when needed. */
  read(): Promise<FormStep>;
  /** The fields as they are now, touching nothing. */
  peek(): Promise<FormField[]>;
  fill(field: FormField, value: string): Promise<boolean>;
  clear(field: FormField): Promise<void>;
  /** Moves to the next page of the form. False when the site kept us where we were. */
  next(): Promise<boolean>;
  /** Presses the site's own submit button, calling `onPress` just before. `rejected` means it certainly did not go out. Only ever called for a click by the person on this application. */
  submit(options: { afterHuman: boolean; onPress(): void }): Promise<{ result: SubmitResult; errors: string[] }>;
  /** Whether the site now says it has the application. Waits a moment for it. */
  confirmed(): Promise<boolean>;
  /** What the first page says about the job. */
  about(): Promise<{ title: string; company: string; text: string }>;
  show(): Promise<void>;
  isOpen(): boolean;
  url(): string;
  picture(): Promise<Buffer | null>;
  close(): Promise<void>;
}

const MAX_HOPS = 4;
const EMPTY: RawScan = { fields: [], buttons: [], password: false, errors: [], text: '' };
const CAPTCHA_FRAME = /recaptcha|hcaptcha|challenges\.cloudflare|arkoselabs|funcaptcha/i;

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('domcontentloaded', { timeout: 20_000 }).catch(() => undefined);
  await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => undefined);
}

/** Only a check the person can see counts. The invisible kind sits on many forms and needs nothing. */
async function humanCheckShown(page: Page): Promise<boolean> {
  for (const frame of page.frames()) {
    if (frame === page.mainFrame() || !CAPTCHA_FRAME.test(frame.url()) || /size=invisible/.test(frame.url())) continue;
    const element = await frame.frameElement().catch(() => null);
    const box = await element?.boundingBox().catch(() => null);
    const shown = await element?.isVisible().catch(() => false);
    if (shown && box && box.width > 100 && box.height > 50 && box.y > -1000) return true;
  }
  return false;
}

const TRACKER = /google-analytics|googletagmanager|doubleclick|google\.com\/(ccm|recaptcha)|facebook|segment\.|sentry|datadog|hotjar|clarity\.ms|mixpanel|amplitude|newrelic|nr-data|bugsnag|fullstory|hcaptcha|recaptcha/i;

/** Notices whether the page sent anything anywhere but to visitor counters, which is the difference between "refused" and "not sure". */
function watchPosts(page: Page): { waiting(): boolean; taken(): boolean; stop(): void } {
  const calls = new Map<Request, number | null>();
  const sent = (r: Request): void => { if ((r.method() !== 'GET' || (r.isNavigationRequest() && r.frame() === page.mainFrame())) && !TRACKER.test(r.url())) calls.set(r, null); };
  const back = (r: Response): void => { if (calls.has(r.request())) calls.set(r.request(), r.status()); };
  const failed = (r: Request): void => { if (calls.has(r)) calls.set(r, 0); }; // It may still have arrived.
  page.on('request', sent); page.on('response', back); page.on('requestfailed', failed);
  return {
    waiting: () => [...calls.values()].includes(null),
    taken: () => [...calls.values()].some(s => s === null || s < 400 || s >= 500),
    stop: () => { page.off('request', sent); page.off('response', back); page.off('requestfailed', failed); },
  };
}

export function createSession(first: Page): FormSession {
  let page = first;
  let frame: Frame = first.mainFrame();
  let scan: RawScan = EMPTY;
  let thanksBefore: Set<string> | null = null; // Thanks that were on the page before submit prove nothing.
  let inForm = false; // Once on the form, "Apply" is never followed again.

  async function look(): Promise<void> {
    let best = { frame: page.mainFrame(), scan: await page.mainFrame().evaluate(scanPage).catch(() => EMPTY) };
    for (const candidate of page.frames()) {
      if (candidate === page.mainFrame() || CAPTCHA_FRAME.test(candidate.url()) || !/^https?:/.test(candidate.url())) continue;
      const found = await candidate.evaluate(scanPage).catch(() => EMPTY);
      if (found.fields.length > best.scan.fields.length && (findSubmit(found.buttons) || findNext(found.buttons))) best = { frame: candidate, scan: found };
    }
    ({ frame, scan } = best);
  }

  async function press(handle: string): Promise<void> {
    const target = frame.locator(`[data-appaied="${handle}"]`).first();
    // Keep links in this tab, so there is no new tab to lose track of.
    await target.evaluate(el => { el.closest('a')?.removeAttribute('target'); });
    let opened: Page | null = null;
    page.once('popup', p => { opened = p; }); // Pages can still open a tab by script.
    const before = page.url();
    await target.click({ timeout: 20_000 });
    for (let i = 0; i < 8 && !opened && page.url() === before; i += 1) await page.waitForTimeout(150);
    if (opened) {
      const old = page;
      page = opened;
      await old.close().catch(() => undefined);
    }
    await settle(page);
  }

  const isForm = (s: RawScan): boolean => s.fields.length > 0 && (findNext(s.buttons) !== undefined || findSubmit(s.buttons) !== undefined)
    && (s.fields.length > 1 || s.fields[0]?.type === 'file' || findNext(s.buttons) !== undefined || /submit/i.test(findSubmit(s.buttons)?.text ?? ''));
  const result = (kind: StepKind, fields: FormField[] = []): FormStep => ({
    kind, fields, errors: scan.errors, url: page.url(),
    last: findSubmit(scan.buttons) !== undefined && findNext(scan.buttons) === undefined,
    canGoOn: findNext(scan.buttons) !== undefined,
  });

  async function read(): Promise<FormStep> {
    for (let hop = 0; hop <= MAX_HOPS; hop += 1) {
      await settle(page);
      await look();
      if (scan.fields.length === 0) { await page.waitForTimeout(1200); await look(); } // Late-drawn forms.
      if (asksForHuman(scan.text)) return result('human_check');
      if (scan.password) return result('sign_in');
      const apply = inForm ? undefined : findApply(scan.buttons);
      // A newsletter or search box is not the application when there is still an Apply button to follow.
      const isApplication = scan.fields.some(f => f.type === 'file' || /name|resume|phone/i.test(f.label));
      if (isForm(scan) && (isApplication || !apply || hop > 0)) {
        inForm = true;
        const fields = withKeys(scan.fields);
        const full: FormField[] = [];
        for (const f of fields) full.push(f.type === 'combobox' && !f.current ? { ...f, options: await readOptions(frame, f) } : f);
        return result('form', full);
      }
      // A review page has a submit button and nothing to fill in.
      if (findSubmit(scan.buttons) && !apply) { inForm = true; return result('form'); }
      if (looksClosed(scan.text)) return result('closed');
      if (!apply || hop === MAX_HOPS) return result('no_form');
      await press(apply.handle);
    }
    return result('no_form');
  }

  const shape = (s: RawScan): string => s.fields.map(f => f.type + f.label).join('|') + s.buttons.map(b => b.text).join('|');

  const allText = async (): Promise<string> => `${scan.text} ${await page.mainFrame().evaluate(() => document.body.innerText).catch(() => '')}`;

  const newThanks = async (): Promise<boolean> => confirmations(await allText()).some(t => !thanksBefore?.has(t));

  return {
    read,
    async peek() { await look(); return withKeys(scan.fields); },
    clear: field => clearField(frame, field).catch(() => undefined), // The caller checks what the page shows.
    async confirmed() {
      for (let i = 0; i < 6; i += 1) {
        await look();
        if (await newThanks()) return true;
        await page.waitForTimeout(500);
      }
      return false;
    },
    fill: (field, value) => fillField(frame, field, value),
    async next() {
      await look();
      const button = findNext(scan.buttons);
      if (!button) return false;
      const before = shape(scan) + page.url();
      const oldErrors = new Set(scan.errors);
      await press(button.handle);
      for (let i = 0; i < 16; i += 1) {
        await look();
        if (shape(scan) + page.url() !== before && scan.errors.every(e => oldErrors.has(e))) return true;
        await page.waitForTimeout(300);
      }
      return false;
    },
    async submit({ afterHuman, onPress }) {
      await look();
      thanksBefore ??= new Set(confirmations(await allText()));
      if (!afterHuman && await humanCheckShown(page)) return { result: 'human_check', errors: [] };
      const button = findSubmit(scan.buttons);
      if (!button) return { result: 'rejected', errors: ["I couldn't find the submit button."] };
      const oldErrors = new Set(scan.errors);
      const asked = page; // A tab the site opened itself is not watched, so then it can't be certain.
      const calls = watchPosts(page);
      try {
        onPress();
        await press(button.handle);
        let last = '';
        for (let i = 0; i < 40; i += 1) {
          await look();
          if (await newThanks()) return { result: 'confirmed', errors: [] };
          const errors = scan.errors.filter(e => !oldErrors.has(e));
          const steady = errors.length > 0 && errors.join() === last;
          last = errors.join();
          if (steady && findSubmit(scan.buttons) && !calls.waiting()) return { result: calls.taken() || page !== asked ? 'unknown' : 'rejected', errors };
          if (!afterHuman && await humanCheckShown(page)) return { result: 'human_check', errors: [] };
          await page.waitForTimeout(500);
        }
        const refused = scan.errors.some(e => !oldErrors.has(e)) && page === asked && !calls.taken() && !calls.waiting() && findSubmit(scan.buttons) !== undefined;
        return { result: refused ? 'rejected' : 'unknown', errors: scan.errors };
      } finally { calls.stop(); }
    },
    about: () => page.evaluate(() => {
      const meta = (name: string): string => document.querySelector<HTMLMetaElement>(`meta[property="${name}"]`)?.content.trim() ?? '';
      return {
        title: (document.querySelector('h1')?.textContent ?? (meta('og:title') || document.title)).replace(/\s+/g, ' ').trim().slice(0, 140),
        company: meta('og:site_name').slice(0, 80),
        text: document.body.innerText.replace(/\s+/g, ' ').trim().slice(0, 8000),
      };
    }),
    show: () => page.bringToFront(),
    isOpen: () => !page.isClosed(),
    url: () => (page.isClosed() ? '' : page.url()),
    picture: () => page.screenshot({ type: 'jpeg', quality: 55, timeout: 4000 }).catch(() => null),
    close: () => page.close().catch(() => undefined),
  };
}
