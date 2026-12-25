import type { Application, Job } from './shared/index.ts';

export interface News { title: string; body: string }

const ASKS: Partial<Record<Application['state'], string>> = {
  ready: 'Ready for you to check and submit', needs_answer: 'A form has a question for you', needs_human: 'I need your help with a form', failed: 'An application was not sent',
};
const name = (job: Job): string => [job.title, job.company].filter(Boolean).join(', ');

/** Notices what reached the inbox since it was last asked. The first time, everything there is old news. */
export function createNews(): (jobs: Job[], applications: Application[]) => News | null {
  let known: Set<string> | null = null;
  return (jobs, applications) => {
    const waiting = jobs.filter(j => j.status === 'inbox');
    const asking = applications.filter(a => ASKS[a.state]);
    const jobKey = (j: Job): string => `job:${j.id}`;
    const appKey = (a: Application): string => `${a.id}:${a.state}`;
    const before = known;
    known = new Set([...waiting.map(jobKey), ...asking.map(appKey)]);
    if (!before) return null;
    const newJobs = waiting.filter(j => !before.has(jobKey(j)));
    const newAsks = asking.filter(a => !before.has(appKey(a)));
    if (newAsks.length + newJobs.length === 0) return null;
    if (newJobs.length === 0 && newAsks.length === 1) return { title: ASKS[newAsks[0]!.state]!, body: name(newAsks[0]!.job) };
    if (newAsks.length === 0) return { title: newJobs.length === 1 ? 'A new job that fits you' : `${newJobs.length} new jobs that fit you`, body: newJobs.slice(0, 3).map(name).join('\n') };
    return { title: `${newAsks.length + newJobs.length} new things in your inbox`, body: [...newAsks.map(a => a.job), ...newJobs].slice(0, 3).map(name).join('\n') };
  };
}
