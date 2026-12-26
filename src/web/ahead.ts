import type { AppView, Application, Job } from '../shared/index.ts';

/** How the screens will look once the computer has done this. Shown until the computer says how things really are. */
export function ahead(view: AppView, name: string, args: unknown[]): AppView {
  const id = String(args[0]);
  const app = (change: Partial<Application>): AppView => ({ ...view, applications: view.applications.map(a => (a.id === id ? { ...a, ...change } : a)) });
  const answered = (key: unknown, value: unknown) => view.applications.find(a => a.id === id)?.answers.map(a => (`${a.step}/${a.key}` === key ? { ...a, value: String(value), open: a.required && !String(value).trim() } : a)) ?? [];
  const jobs = (ids: unknown[], status: Job['status']): AppView => ({ ...view, jobs: { ...view.jobs, jobs: view.jobs.jobs.map(j => (ids.includes(j.id) ? { ...j, status } : j)) } });
  switch (name) {
    case 'submit': return app({ state: 'submitting' });
    case 'drop': return app({ state: 'skipped' });
    case 'retry': return app({ state: 'approved' });
    case 'markSent': return app({ state: 'submitted', sentAt: Date.now() });
    case 'edit': return app({ answers: answered(args[1], args[2]) });
    case 'answer': {
      const answers = answered(args[1], args[2]);
      // The same rule as in `applications`: agreements hold things up only when one was the question.
      const agreed = answers.some(a => `${a.step}/${a.key}` === args[1] && a.agreement);
      return app({ answers, ...(answers.some(a => a.open && (!a.agreement || agreed)) ? {} : { state: 'approved' }) });
    }
    case 'skipJob': return jobs([id], 'skipped');
    case 'applyTo': return jobs(args[0] as unknown[], 'approved');
    case 'changeSettings': return { ...view, settings: { ...view.settings, ...(args[0] as object) } };
    default: return view;
  }
}
