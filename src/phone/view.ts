import type { AppView, Job } from '../shared/index.ts';

const light = (job: Job): Job => ({ ...job, description: '' });

/** What the phone needs to draw its screens. The resume, long job texts and setup details stay here. */
export function forPhone(view: AppView): AppView {
  return {
    ...view, update: null, canReport: false, reading: { startedAt: null, error: '' },
    settings: { ...view.settings, greenhouseBoards: [] },
    resume: view.resume && { name: view.resume.name, addedAt: view.resume.addedAt, summary: '', facts: null },
    jobs: { ...view.jobs, jobs: view.jobs.jobs.filter(j => j.status === 'found' || j.status === 'inbox').map(light) },
    applications: view.applications.filter(a => a.state !== 'skipped').map(a => ({ ...a, job: light(a.job) })),
    phones: { possible: false, connecting: null, phones: [] },
  };
}
