import type { FormSession, FormStep } from '../browser/index.ts';
import type { Answer, FormField, HumanReason } from '../shared/index.ts';
import { answeredByPerson, changedSinceReview, holds } from './policy.ts';

const MAX_STEPS = 15;
const MAX_PASSES = 4;
const MAX_ROUNDS = 60;
const RESUME_READ_MS = 1500;

export class NeedsPerson extends Error {
  readonly reason: HumanReason;
  constructor(reason: HumanReason, message: string) { super(message); this.reason = reason; }
}
export class JobClosed extends Error {}
export class FormChanged extends Error {}
/** The person dropped the application while it was being filled in. */
export class Dropped extends Error {}

export interface WalkHost {
  /** Answers for fields not seen before. Only used while filling in, never while submitting. */
  prepare(fields: FormField[], step: number): Promise<Answer[]>;
  /** What to type for an answer: files become a path on this computer. */
  toType(answer: Answer): Promise<string>;
  /** Waits here while paused or while the person has the browser. Calls `before` when they take it. True when they had it. */
  checkpoint(before: () => Promise<void>): Promise<boolean>;
  progress(answers: Answer[], filled: number, total: number): void;
}

const REASONS: Record<Exclude<FormStep['kind'], 'form' | 'closed'>, [HumanReason, string]> = {
  sign_in: ['sign_in', 'This site wants you to sign in or create an account first.'],
  human_check: ['human_check', "The site wants to check you're human."],
  no_form: ['no_form', "I couldn't find a form I can fill in on this page."],
};

export function requireForm(step: FormStep): void {
  if (step.kind === 'closed') throw new JobClosed('This job is closed.');
  if (step.kind !== 'form') throw new NeedsPerson(...REASONS[step.kind]);
}

/** Stops unless the page shows exactly what the person reviewed, blanks included. */
export function requireReviewed(fields: FormField[], answers: Answer[], step: number): void {
  for (const field of fields) {
    const answer = answers.find(a => a.key === field.key && a.step === step);
    if (!answer && (field.required || field.current)) throw new FormChanged(field.label);
    if (answer && !holds(field, answer.value)) throw new NeedsPerson('stuck', `The site shows something other than what you checked for "${field.label}", so I didn't send it.`);
  }
}

/**
 * Goes through the form page by page, filling it in.
 * `fill` works out answers for new fields and stops at open questions.
 * `submit` types only what the person reviewed, and stops if the form is not the one they saw.
 * Neither presses the submit button. Returns the answers once the last page is filled in, and which page that was.
 */
export async function walkForm(session: FormSession, known: Answer[], mode: 'fill' | 'submit', host: WalkHost): Promise<{ answers: Answer[]; finished: boolean; step: number }> {
  let answers = known;
  const uploaded = new Set<string>();
  const put = (answer: Answer): void => {
    const same = (a: Answer): boolean => a.key === answer.key && a.step === answer.step;
    answers = answers.some(same) ? answers.map(a => (same(a) ? answer : a)) : [...answers, answer];
  };

  let step = 0;
  for (let round = 0; step < MAX_STEPS && round < MAX_ROUNDS; round += 1) {
    const find = (key: string): Answer | undefined => answers.find(a => a.key === key && a.step === step);
    /** After "Take over", only what the person changed is taken in. What the site had set is not theirs. */
    const gate = async (): Promise<boolean> => {
      let before: FormField[] = [];
      const had = await host.checkpoint(async () => { before = await session.peek(); });
      if (!had) return false;
      for (const field of await session.peek()) {
        const answer = find(field.key);
        const was = before.find(f => f.key === field.key);
        if (answer && was && field.type !== 'file' && field.current !== was.current) put(answeredByPerson(answer, field.current));
      }
      return true;
    };
    const done = new Set<string>();
    let page = await session.read();
    requireForm(page);

    for (let pass = 0; pass < MAX_PASSES; pass += 1) { // Answers can reveal more fields.
      const fresh = page.fields.filter(f => !done.has(f.key));
      if (fresh.length === 0) break;
      if (mode === 'submit') {
        const changed = fresh.find(f => changedSinceReview(f, find(f.key)));
        if (changed) throw new FormChanged(changed.label);
      } else {
        const unseen = fresh.filter(f => !find(f.key));
        if (unseen.length > 0) (await host.prepare(unseen, step)).forEach(put);
      }
      const total = answers.length;
      const type = async (field: FormField): Promise<void> => {
        await gate();
        const answer = find(field.key);
        done.add(field.key);
        if (!answer || (field.type === 'file' && uploaded.has(`${step}/${field.key}`))) return;
        if (answer.value) await typeAnswer(session, field, answer, host);
        else if (field.current && field.type !== 'file') await session.clear(field); // Set by the site; the review shows it blank.
        if (field.type === 'file') uploaded.add(`${step}/${field.key}`);
        host.progress(answers, answers.filter(a => a.value || !a.open).length, total);
      };
      const files = fresh.filter(f => f.type === 'file');
      for (const file of files) await type(file);
      if (files.some(f => find(f.key)?.value)) {
        // Many sites read the resume and fill in fields themselves, so look again before typing over them.
        await new Promise(r => setTimeout(r, RESUME_READ_MS));
        page = await session.read();
        requireForm(page);
      }
      for (const field of page.fields.filter(f => f.type !== 'file' && !done.has(f.key) && fresh.some(x => x.key === f.key))) await type(field);
      page = await session.read();
      requireForm(page);
    }

    if (await gate()) continue; // They had the browser after the last field: go over this page again.

    if (mode === 'submit') {
      const gone = answers.find(a => a.step === step && a.value && !done.has(a.key));
      if (gone) throw new FormChanged(gone.label);
      requireReviewed(page.fields, answers, step);
    } else {
      // A follow-up question that went away takes its answer with it.
      const here = new Set([...done, ...page.fields.map(f => f.key)]);
      answers = answers.filter(a => (a.step === step ? here.has(a.key) : a.step < step || !page.last));
      for (const field of page.fields) {
        const answer = find(field.key);
        if (!answer || answer.open || holds(field, answer.value)) continue;
        // The site kept its own version. Show that in the review, unless only the person may answer it.
        if (answer.agreement || answer.sensitivity !== 'none' || !field.current) throw new NeedsPerson('stuck', `The site didn't keep my answer for "${field.label}".`);
        put({ ...answer, value: field.current, source: answer.value ? answer.source : 'site', sure: false });
      }
    }
    if (answers.some(a => a.step === step && a.open && !(page.last && a.agreement))) return { answers, finished: false, step };
    if (page.last) {
      if (mode === 'submit' && answers.some(a => a.step > step)) throw new FormChanged('The form is shorter than before.');
      return { answers, finished: true, step };
    }
    if (!page.canGoOn) throw new NeedsPerson('stuck', "I couldn't find the button that moves this form on.");
    if (!(await session.next())) {
      const { errors } = await session.read();
      throw new NeedsPerson('stuck', errors[0] ? `The form wouldn't move on. It says: ${errors[0]}` : "The form wouldn't move on to the next page.");
    }
    step += 1;
  }
  throw new NeedsPerson('stuck', 'This form has more pages than I can handle.');
}

async function typeAnswer(session: FormSession, field: FormField, answer: Answer, host: WalkHost): Promise<void> {
  const value = await host.toType(answer);
  const attempt = (): Promise<boolean> => session.fill(field, value).catch((error: unknown) => {
    if (!session.isOpen()) throw error;
    return false;
  });
  let took = await attempt();
  // Sites clear or lock boxes for a moment while they read the resume, so typed answers get two more tries.
  for (let again = 0; !took && again < 2 && ['text', 'textarea', 'number', 'date'].includes(field.type); again += 1) {
    await new Promise(r => setTimeout(r, RESUME_READ_MS));
    took = await attempt();
  }
  if (!took) throw new NeedsPerson('stuck', `The site didn't accept my answer for "${field.label}".`);
}
