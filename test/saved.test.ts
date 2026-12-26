import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { newApplication, upgrade } from '../src/applications/saved.ts';
import { createProfile, mayAutomate, siteOf } from '../src/profile/index.ts';
import { openDoc, type Answer, type Application } from '../src/shared/index.ts';
import { fakeAi, job, plain, quiet, setUp, tempDir } from './helpers.ts';

const DAY = 86_400_000;
const answer = (change: Partial<Answer>): Answer => ({
  key: 'k', step: 0, label: 'Q', type: 'select', required: true, options: ['A', 'B'], value: 'A', source: 'user', sure: true,
  sensitivity: 'none', agreement: false, text: 'long text', suggestions: ['A'], open: false, ...change,
});

describe('a saved file that breaks', () => {
  const open = (file: string, told: boolean[] = []) => openDoc(file, plain, { n: 1 }, { onUnreadable: (_e, restored) => told.push(restored) });

  it('goes back to the copy from the last start, and keeps the broken one', () => {
    const dir = tempDir();
    const file = join(dir, 'a.bin');
    open(file).update(() => ({ n: 5 }));
    open(file).update(() => ({ n: 6 }));
    writeFileSync(file, '');
    const told: boolean[] = [];
    expect(open(file, told).get().n).toBe(5);
    expect(told).toEqual([true]);
    expect(readdirSync(dir).some(f => f.includes('unreadable'))).toBe(true);
  });
  it('starts empty when the copy is broken too', () => {
    const file = join(tempDir(), 'a.bin');
    open(file).update(() => ({ n: 5 }));
    open(file);
    writeFileSync(file, '');
    writeFileSync(`${file}.earlier`, '');
    const told: boolean[] = [];
    expect(open(file, told).get().n).toBe(1);
    expect(told).toEqual([false]);
  });
  it('never offers to send again what may have been sent since the copy', () => {
    const first = setUp({} as never);
    const file = join(first.dir, 'applications.bin');
    const ready: Application = { ...newApplication('r', job('https://a.example/1'), 1), state: 'ready' };
    const sent: Application = { ...newApplication('s', job('https://a.example/2'), 1), state: 'submitted' };
    if (existsSync(file)) rmSync(file);
    writeFileSync(`${file}.earlier`, JSON.stringify({ applications: [ready, sent] }));
    writeFileSync(file, 'broken');
    const { apps } = setUp({} as never, undefined, plain, first.dir);
    expect(apps.list().map(a => [a.state, a.maybeSent])).toEqual([['failed', true], ['submitted', false]]);
    expect(() => apps.submit('r')).toThrow();
  });
});

describe('what an older version saved', () => {
  it('gets the settings added since, also the nested ones', () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'profile.bin'), JSON.stringify({ settings: { setupDone: true, dailyLimit: 5, sites: { linkedin: true } }, resume: null, answers: [] }));
    const { settings } = createProfile({ dir, cipher: plain, ai: fakeAi, log: quiet });
    expect(settings()).toMatchObject({ setupDone: true, dailyLimit: 5, checksOn: true, sites: { linkedin: true, indeed: false, greenhouse: true } });
  });
  it('fills in what an application did not have yet', () => {
    const old = { id: 'x', job: job('https://a.example'), state: 'ready', answers: [], queuedAt: 7, updatedAt: 7 } as unknown as Application;
    expect(upgrade({ applications: [old] }).applications[0]).toMatchObject({ state: 'ready', pressed: false, maybeSent: false, queuedAt: 7 });
  });
  it('keeps the answers of long-sent applications, not the choices or the job post', () => {
    const app: Application = { ...newApplication('x', job('https://a.example'), 0), state: 'submitted', answers: [answer({}), answer({ key: 'g', agreement: true })] };
    const [slim] = upgrade({ applications: [app] }, 31 * DAY).applications;
    expect(slim!.job.description).toBe('');
    expect(slim!.answers.map(a => [a.value, a.options.length, a.text])).toEqual([['A', 0, ''], ['A', 0, 'long text']]);
    expect(upgrade({ applications: [app] }, 29 * DAY).applications[0]).toEqual(app);
    expect(upgrade({ applications: [{ ...app, state: 'ready' }] }, 31 * DAY).applications[0]!.job.description).not.toBe('');
  });
});

describe('job sites', () => {
  it.each([
    ['https://www.linkedin.com/jobs/view/1', 'LinkedIn', false], ['https://indeed.com/x', 'Indeed', false],
    ['https://boards.greenhouse.io/x', 'Greenhouse', true], ['https://notlinkedin.com/x', 'Company site', true], ['https://linkedin.com.example.org/x', 'Company site', true],
  ])('%s', (url, site, free) => {
    expect(siteOf(url)).toBe(site);
    expect(mayAutomate(url, { riskAccepted: false })).toBe(free);
    expect(mayAutomate(url, { riskAccepted: true })).toBe(true);
  });
});
