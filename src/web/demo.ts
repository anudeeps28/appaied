import type { Answer, AnswerSource, Application, AppView, Job } from '../shared/index.ts';
import { ahead } from './ahead.ts';
import type { Remote } from './remote.ts';

const HOUR = 60 * 60 * 1000;
const STEP_MS = 1500;
const NOT_HERE = 'This is only an example. Connect your computer to do this.';

const job = (id: string, title: string, company: string, place: string, pay: string, more: Partial<Job> = {}): Job => ({
  id, title, company, place, pay, site: 'Company site', url: '', foundAt: Date.now() - 2 * HOUR, postedAt: Date.now() - 20 * HOUR, description: '', summary: '', why: '', fits: [], gaps: [],
  strong: true, origin: 'auto', status: 'inbox', ...more,
});
const answer = (key: string, label: string, value: string, source: AnswerSource, more: Partial<Answer> = {}): Answer => ({
  key, step: 0, label, type: 'text', required: true, options: [], value, source, sure: true, sensitivity: 'none', agreement: false, text: '', suggestions: [], open: false, ...more,
});
const answers = (company: string): Answer[] => [
  answer('name', 'Full name', 'Maya Rao', 'resume'),
  answer('email', 'Email', 'maya.rao@example.com', 'resume'),
  answer('work', 'Can you legally work in the US?', 'Yes', 'saved', { type: 'radio', options: ['Yes', 'No'], sensitivity: 'legal' }),
  answer('why', `Why ${company}?`, 'I like turning messy numbers into reports people use every week.', 'ai_written', { type: 'textarea', sure: false }),
];
const consent = answer('agree', 'I certify that my answers are true', '', 'blank', { type: 'checkbox', agreement: true, open: true, text: 'I certify that the answers I gave are true and complete.' });
const application = (id: string, of: Job, state: Application['state'], list: Answer[], more: Partial<Application> = {}): Application => ({
  id, job: { ...of, status: 'approved' }, state, answers: list, resumeName: 'Maya-Rao-resume.pdf', progress: { filled: list.length, total: list.length }, queuedAt: Date.now() - HOUR, updatedAt: Date.now() - HOUR,
  startedAt: Date.now() - HOUR, sentAt: null, nextStep: '', error: '', humanReason: null, duringSubmit: false, pressed: false, resumeAt: 0, maybeSent: false, formChanged: false, resumed: false, ...more,
});

/** Made-up jobs and a made-up person, so anyone can see the screens without a computer. */
function example(): AppView {
  const out = { state: 'out', error: '' } as const;
  return {
    settings: {
      setupDone: true, kind: 'Data analyst', place: 'Indianapolis', lowestPay: '', want: 'Data analyst or reporting analyst, Indianapolis or remote', dailyLimit: 10, checksOn: true,
      sites: { indeed: false, linkedin: false, greenhouse: true }, riskAccepted: false, sendReports: false, greenhouseBoards: [], coverLetterStyle: 'Short and plain',
    },
    ai: { state: 'ready', detail: '', checkedAt: Date.now() }, chromeFound: true, update: null, canReport: false,
    resume: { name: 'Maya-Rao-resume.pdf', addedAt: Date.now() - 48 * HOUR, summary: '', facts: null }, reading: { startedAt: null, error: '' },
    savedAnswers: [
      { id: 'name', group: 'basics', question: 'Full name', value: 'Maya Rao', alwaysAsk: false },
      { id: 'email', group: 'basics', question: 'Email', value: 'maya.rao@example.com', alwaysAsk: false },
      { id: 'work', group: 'work', question: 'Can you legally work in the US?', value: 'Yes', alwaysAsk: false },
    ],
    jobs: {
      jobs: [
        job('j1', 'Data Analyst', 'Northlake Health', 'Indianapolis, Indiana', '$72,000 to $84,000', { why: 'You have two years of SQL and weekly reports, which is most of this job.', fits: ['SQL', 'Power BI', 'Weekly reports'], gaps: ['Tableau'], summary: 'Build and explain reports for clinic managers.' }),
        job('j2', 'Reporting Analyst', 'Maple Street Credit Union', 'Remote', '$70,000 to $82,000', { why: 'The reports they describe are close to the ones you make now.', fits: ['SQL', 'Python'], gaps: [], summary: 'Own the monthly reports for branch managers.' }),
      ],
      checking: false, searching: false, searched: false, lastQuery: '', lastCheckAt: Date.now() - HOUR, lastCheckFound: 2, nextCheckAt: Date.now() + 2 * HOUR, checkHours: [8, 11, 14, 17, 20], notices: [], accounts: { linkedin: out, indeed: out }, error: '',
    },
    applications: [
      application('a1', job('j3', 'Operations Analyst', 'Brindle Freight', 'Remote', '$71,000 to $80,000'), 'needs_answer', [...answers('Brindle Freight'), answer('start', 'When can you start?', '', 'blank', { open: true, suggestions: ['In two weeks', 'In a month'] })]),
      application('a2', job('j4', 'Business Analyst', 'Fernwell Clinics', 'Indianapolis, Indiana', '$74,000 to $90,000'), 'ready', [...answers('Fernwell Clinics'), consent]),
      application('a3', job('j5', 'Data Analyst', 'Brightwater Foods', 'Indianapolis, Indiana', '$73,000 to $86,000'), 'submitted', answers('Brightwater Foods'), { sentAt: Date.now() - 26 * HOUR }),
    ],
    live: { applicationId: null, url: '', mode: 'idle', opened: false, resumeAdded: false, startedToday: 2, nextStartAt: null },
    phones: { possible: false, connecting: null, phones: [] },
  };
}

/** The screens with example jobs. It behaves like a computer at home, but nothing leaves the phone. */
export async function createDemo(): Promise<Remote> {
  let view = example();
  let toView: (v: AppView) => void = () => undefined;
  let toInbox: () => void = () => undefined;
  const show = (next: AppView): void => { view = next; toView(next); };
  const change = (id: string, part: (a: Application) => Partial<Application>): void => show({ ...view, applications: view.applications.map(a => (a.id === id ? { ...a, ...part(a), updatedAt: Date.now() } : a)) });
  const later = (work: () => void): void => { setTimeout(work, STEP_MS); };
  const isIn = (id: string, state: Application['state']): boolean => view.applications.some(a => a.id === id && a.state === state);
  const fill = (id: string): void => {
    later(() => {
      if (!isIn(id, 'approved')) return;
      change(id, () => ({ state: 'filling' }));
      later(() => { if (isIn(id, 'filling')) change(id, () => ({ state: 'ready' })); });
    });
  };
  const start = (ids: unknown[]): void => {
    const jobs = view.jobs.jobs.filter(j => ids.includes(j.id) && j.status === 'inbox');
    show({ ...ahead(view, 'applyTo', [ids]), applications: [...view.applications, ...jobs.map(j => application(`of-${j.id}`, j, 'approved', answers(j.company)))] });
    jobs.forEach(j => fill(`of-${j.id}`));
  };

  return {
    bridge: {
      phone: true,
      async call(name, args) {
        const id = String(args[0]);
        if (name === 'view') return { ok: true, data: view };
        if (name === 'applyTo') { start(args[0] as unknown[]); return { ok: true, data: undefined }; }
        if (name === 'submit' && view.applications.find(a => a.id === id)?.answers.some(a => a.open)) return { ok: false, error: 'Some answers still need you before this can be sent.' };
        if (['answer', 'edit', 'submit', 'drop', 'skipJob', 'changeSettings'].includes(name)) {
          show(ahead(view, name, args));
          if (name === 'submit') later(() => { if (isIn(id, 'submitting')) change(id, () => ({ state: 'submitted', sentAt: Date.now() })); });
          if (name === 'answer' && isIn(id, 'approved')) fill(id);
          return { ok: true, data: undefined };
        }
        return { ok: false, error: NOT_HERE };
      },
      onView: listener => { toView = listener; },
      onInbox: listener => { toInbox = listener; },
      onPicture: () => undefined,
    },
    status: () => 'here', waiting: () => 0, refused: () => '', notifies: () => false, tooOld: () => null, allowPush: async () => false, again: () => undefined, openInbox: () => toInbox(), onChange: () => () => undefined,
  };
}
