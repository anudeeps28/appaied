import type { Application, Job } from '../shared/index.ts';

const DAY = 86_400_000;
const SLIM_AFTER = 30 * DAY;
const SENT: Application['state'][] = ['submitted', 'interview', 'closed'];

export const newApplication = (id: string, job: Job, now: number): Application => ({
  id, job, state: 'approved', answers: [], resumeName: '', progress: { filled: 0, total: 0 }, queuedAt: now, updatedAt: now,
  startedAt: null, sentAt: null, nextStep: '', error: '', humanReason: null, duringSubmit: false, pressed: false, resumeAt: 0,
  maybeSent: false, formChanged: false, resumed: false,
});

/** What was answered stays. The job post and the choices not taken go, so years of applications stay quick to save. */
const slim = (app: Application): Application => ({
  ...app, job: { ...app.job, description: '' },
  answers: app.answers.map(a => ({ ...a, options: [], suggestions: [], text: a.agreement ? a.text : '' })),
});

/** Applications as an older version saved them, in today's shape. */
export const upgrade = (saved: { applications: Application[] }, now = Date.now()): { applications: Application[] } => ({
  applications: saved.applications
    .map(app => ({ ...newApplication(app.id, app.job, app.queuedAt), ...app }))
    .map(app => (SENT.includes(app.state) && now - app.updatedAt > SLIM_AFTER ? slim(app) : app)),
});

/** After going back to an earlier copy: anything not sent in it may have been sent since, and only the person can tell. */
export const unsure = (app: Application): Application => (SENT.includes(app.state) || app.state === 'skipped' ? app : {
  ...app, state: 'failed', maybeSent: true, duringSubmit: false, humanReason: null,
  error: "I had to go back to an earlier copy of your applications, so I'm not sure whether this one was sent since.",
});
