import type { AppView, Application, Job } from '../shared/index.ts';

const light = (job: Job): Job => ({ ...job, description: '' });
/** Sent long ago is history. The phone shows the newest; the computer has them all. */
const MOST_SENT = 100;
const SENT: Application['state'][] = ['submitted', 'interview', 'closed'];
/** A copy of what was sent needs the questions and answers, not what else could have been picked. */
const copy = (app: Application): Application => ({ ...app, answers: app.answers.map(a => ({ ...a, options: [], suggestions: [], text: '' })) });
function applications(all: Application[]): Application[] {
  const newest = new Set(all.filter(a => SENT.includes(a.state)).sort((a, b) => (b.sentAt ?? 0) - (a.sentAt ?? 0)).slice(0, MOST_SENT).map(a => a.id));
  return all.filter(a => a.state !== 'skipped' && (!SENT.includes(a.state) || newest.has(a.id))).map(a => ({ ...(SENT.includes(a.state) ? copy(a) : a), job: light(a.job) }));
}

/** What the phone needs to draw its screens. The resume, long job texts and setup details stay here. */
export function forPhone(view: AppView): AppView {
  return {
    ...view, update: null, canReport: false, reading: { startedAt: null, error: '' },
    settings: { ...view.settings, greenhouseBoards: [] },
    resume: view.resume && { name: view.resume.name, addedAt: view.resume.addedAt, summary: '', facts: null },
    jobs: { ...view.jobs, jobs: view.jobs.jobs.filter(j => j.status === 'found' || j.status === 'inbox').map(light) },
    applications: applications(view.applications),
    phones: { possible: false, connecting: null, phones: [] },
  };
}
