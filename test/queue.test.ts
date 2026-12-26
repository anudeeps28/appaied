import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createApplications } from '../src/applications/index.ts';
import type { Browser, FormSession, FormStep } from '../src/browser/index.ts';
import type { Application } from '../src/shared/index.ts';
import { fakeAi, fakeProfile, job, plain, quiet, setUp, tempDir, until } from './helpers.ts';

/** A browser with no Chrome behind it, whose every form shows this page. */
function pretend(kind: FormStep['kind'] = 'form', opening: Promise<void> = Promise.resolve()) {
  const opened: { url: string; closed: boolean; sent: boolean }[] = [];
  const browser = {
    async openForm(url: string) {
      const page = { url, closed: false, sent: false };
      opened.push(page);
      await opening;
      const step: FormStep = { kind, fields: [], last: true, canGoOn: false, errors: [], url };
      return {
        read: async () => step, peek: async () => [], fill: async () => true, clear: async () => undefined, next: async () => false,
        submit: async ({ onPress }) => { onPress(); page.sent = true; return { result: 'confirmed', errors: [] }; },
        confirmed: async () => false, about: async () => ({ title: '', company: '', text: '' }), show: async () => undefined,
        isOpen: () => !page.closed, url: () => url, picture: async () => null, close: async () => { page.closed = true; },
      } satisfies FormSession;
    },
  } as unknown as Browser;
  return { browser, opened };
}
const jobs = (n: number) => Array.from({ length: n }, (_, i) => job(`https://jobs.example.com/${i}`));

describe('the queue', () => {
  it('stops a form that is being filled in when the job is undone', async () => {
    let open = (): void => undefined;
    const { browser, opened } = pretend('form', new Promise(r => { open = r; }));
    const { apps } = setUp(browser);
    apps.add(jobs(1));
    await expect.poll(() => opened.length).toBe(1);
    expect(apps.list()[0]!.state).toBe('filling');
    expect(apps.dropJob(jobs(1)[0]!.id)).toBe(true);
    open();
    await expect.poll(() => opened[0]!.closed).toBe(true);
    expect(apps.list()[0]!.state).toBe('skipped');
  });

  it('does not undo a job that is being sent or was sent', async () => {
    const { apps } = setUp(pretend().browser);
    apps.add(jobs(1));
    const { id } = apps.list()[0]!;
    await until(apps, id, 'ready');
    apps.submit(id);
    expect(apps.dropJob(jobs(1)[0]!.id)).toBe(false);
    expect((await until(apps, id, 'submitted')).state).toBe('submitted');
    expect(apps.dropJob(jobs(1)[0]!.id)).toBe(false);
  });

  it('closes the page it kept open before trying again', async () => {
    const { browser, opened } = pretend('human_check');
    const { apps } = setUp(browser);
    apps.add(jobs(1));
    const { id } = apps.list()[0]!;
    await until(apps, id, 'needs_human');
    expect(opened[0]!.closed).toBe(false);
    apps.retry(id);
    await expect.poll(() => opened.length).toBe(2);
    expect(opened[0]!.closed).toBe(true);
  });

  it('keeps only a few pages open for the person', async () => {
    const { browser, opened } = pretend('sign_in');
    const { apps } = setUp(browser);
    apps.add(jobs(6));
    await expect.poll(() => apps.list().filter(a => a.state === 'needs_human').length).toBe(6);
    expect(opened.map(o => o.closed)).toEqual([true, true, true, false, false, false]);
  });

  it('rests when nothing can be saved, instead of trying again at once', async () => {
    const { browser } = pretend();
    let full = false;
    let tries = 0;
    const { apps } = setUp(browser, 'Yes', { ...plain, encrypt: text => { if (full) { tries += 1; throw new Error('disk full'); } return plain.encrypt(text); } });
    apps.pause(true);
    apps.add(jobs(1));
    full = true;
    apps.pause(false);
    await new Promise(r => setTimeout(r, 300));
    expect(tries).toBe(1);
  });

  it('starts no more forms in a day than the person allowed', async () => {
    const { browser, opened } = pretend();
    const { apps } = setUp(browser); // The limit is 10.
    apps.add(jobs(12));
    await expect.poll(() => apps.list().filter(a => a.state === 'ready').length).toBe(10);
    await apps.tick();
    expect(opened).toHaveLength(10);
    expect(apps.list().filter(a => a.state === 'approved')).toHaveLength(2);
  });

  it('sends nothing by itself after a restart, and asks about a send that was cut off', async () => {
    const dir = tempDir();
    const app = (id: string, state: Application['state']): Application => ({
      id, job: job(`https://jobs.example.com/${id}`), state, answers: [], resumeName: '', progress: { filled: 0, total: 0 }, queuedAt: 0, updatedAt: 0,
      startedAt: Date.now(), sentAt: null, nextStep: '', error: '', humanReason: null, duringSubmit: false, pressed: false, resumeAt: 0, maybeSent: false, formChanged: false, resumed: false,
    });
    writeFileSync(join(dir, 'applications.bin'), JSON.stringify({ applications: [app('sending', 'submitting'), app('filling', 'filling'), app('ready', 'ready')] }));
    const { browser, opened } = pretend();
    const apps = createApplications({ dir, cipher: plain, ai: fakeAi, browser, profile: fakeProfile(dir), log: quiet, gapMs: 0, makeLetter: async () => '' });
    expect(apps.list().find(a => a.id === 'sending')).toMatchObject({ state: 'failed', maybeSent: true });
    await apps.tick();
    expect(apps.list().find(a => a.id === 'filling')!.state).toBe('ready');
    await apps.tick();
    expect(opened.map(o => o.url)).toEqual(['https://jobs.example.com/filling']);
    expect(opened.some(o => o.sent)).toBe(false);
  });
});
