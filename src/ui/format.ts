import type { Answer, Application, AppView, Job } from '../shared/index.ts';

const MIN = 60_000;
const DAY = 86_400_000;
const NO_REPLY_AFTER = 14 * DAY;

export const ago = (t: number): string => {
  const min = Math.floor((Date.now() - t) / MIN);
  if (min < 1) return 'now';
  if (min < 60) return `${min} min`;
  return min < 1440 ? `${Math.floor(min / 60)} hr` : `${Math.floor(min / 1440)} d`;
};
export const day = (t: number): string => {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / DAY);
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : days < 30 ? `${days} days ago` : date(t);
};
export const date = (t: number): string => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
export const clock = (t: number): string => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).toLowerCase();
/** "8 am, 11 am and 2 pm" */
export const hours = (list: number[]): string => {
  const names = list.map(h => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names.join('');
};
export const when = (t: number): string => {
  if (t <= Date.now()) return 'in a moment';
  return new Date(t).toDateString() === new Date().toDateString() ? `at ${clock(t)}` : `tomorrow at ${clock(t)}`;
};
export const where = (j: Job): string => [j.company, j.place].filter(Boolean).join(', ');
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

export const SOURCES: Record<Answer['source'], string> = {
  resume: 'From your resume', saved: 'You answered this before', ai_written: 'I wrote this, please check', user: 'Your answer', site: 'Already on the form', blank: 'Left blank',
};

export type Outcome = 'interview' | 'submitted' | 'no_reply' | 'closed';
export const OUTCOMES: Record<Outcome, string> = { interview: 'Interview', submitted: 'Submitted', no_reply: 'No reply yet', closed: 'Closed' };
export const outcomeOf = (a: Application): Outcome | null => {
  if (a.state === 'interview' || a.state === 'closed') return a.state;
  if (a.state !== 'submitted') return null;
  return a.sentAt !== null && Date.now() - a.sentAt > NO_REPLY_AFTER ? 'no_reply' : 'submitted';
};

export type ItemKind = 'ready' | 'question' | 'job' | 'help';
export interface Item { id: string; kind: ItemKind; job: Job; app: Application | null; at: number; ask: string }

export const questionsOf = (a: Application): Answer[] => {
  const open = a.answers.filter(x => x.open);
  const plain = open.filter(x => !x.agreement);
  return plain.length ? plain : open;
};

const appItem = (app: Application): Item | null => {
  const base = { id: app.id, job: app.job, app, at: app.updatedAt };
  switch (app.state) {
    case 'ready': return { ...base, kind: 'ready', ask: app.formChanged ? 'The form changed' : 'Ready to submit' };
    case 'submitting': return { ...base, kind: 'ready', ask: 'Submitting' };
    case 'needs_answer': { const n = questionsOf(app).length; return { ...base, kind: 'question', ask: n === 1 ? 'One question' : `${n} questions` }; }
    case 'needs_human': return { ...base, kind: 'help', ask: { sign_in: 'Sign in needed', human_check: 'Checking you’re human', stuck: 'I got stuck', no_form: 'No form found' }[app.humanReason ?? 'stuck'] };
    case 'failed': return { ...base, kind: 'help', ask: app.maybeSent ? 'Check if it was sent' : 'Not sent' };
    default: return null;
  }
};

export function inboxItems(view: AppView): Item[] {
  const apps = view.applications.map(appItem).filter(i => i !== null).sort((a, b) => b.at - a.at);
  const jobs = view.jobs.jobs.filter(j => j.status === 'inbox').map((job): Item => ({ id: job.id, kind: 'job', job, app: null, at: job.foundAt, ask: 'New job' }));
  return [...apps, ...jobs];
}
