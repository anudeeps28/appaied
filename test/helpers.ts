import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Ai } from '../src/ai/index.ts';
import { createApplications, type Applications } from '../src/applications/index.ts';
import type { Browser } from '../src/browser/index.ts';
import type { Profile } from '../src/profile/index.ts';
import type { Application, Cipher, Job, Log, SavedAnswer, Settings } from '../src/shared/index.ts';

export const plain: Cipher = { encrypt: s => Buffer.from(s), decrypt: b => b.toString() };
export const quiet: Log = { write: () => undefined, read: () => '' };
export const tempDir = (): string => mkdtempSync(join(tmpdir(), 'appaied-test-'));

type Field = { key: string; label: string; options: string[] };

/** Stands in for Claude: knows Maya's resume, and answers "unknown" to the rest. */
export const fakeAi: Ai = {
  async ask({ prompt, schema }) {
    if (prompt.includes('Write the cover letter')) return schema.parse({ letter: 'Dear team, I build reports that people use. '.repeat(4) });
    const fields = JSON.parse(/<form>(.*)<\/form>/s.exec(prompt)![1]!) as Field[];
    const saved = JSON.parse(/<saved>(.*)<\/saved>/s.exec(prompt)![1]!) as SavedAnswer[];
    const facts: [RegExp, string][] = [[/full name/i, 'Maya Rao'], [/first name/i, 'Maya'], [/last name/i, 'Rao'], [/email/i, 'maya.rao@example.com'], [/degree/i, "Master's"], [/phone/i, '3175550142'], [/country/i, 'United States'], [/location/i, 'Indianapolis, Indiana, United States']];
    return schema.parse({
      answers: fields.map(f => {
        const base = { key: f.key, sure: true, agreement: false, sensitivity: 'none', suggestions: [] };
        const known = saved.find(s => s.question.toLowerCase() === f.label.toLowerCase());
        if (known) return { ...base, value: known.value ?? '', source: 'saved', savedId: known.id };
        if (/why/i.test(f.label)) return { ...base, value: 'I want my reports to help care teams act sooner.', source: 'written' };
        const fact = facts.find(([r]) => r.test(f.label));
        // Guesses at sensitive questions, as a careless model might. The app must refuse these.
        if (/gender/i.test(f.label)) return { ...base, value: 'Female', source: 'resume' };
        return fact ? { ...base, value: fact[1], source: 'resume' } : { ...base, value: '', source: 'unknown' };
      }),
    });
  },
  status: () => ({ state: 'ready', detail: '', checkedAt: null }), check: async () => ({ state: 'ready', detail: '', checkedAt: null }), signIn: async () => undefined, install: async () => undefined, onChange: () => undefined,
};

export function fakeProfile(dir: string, work = 'Yes'): Profile {
  const path = join(dir, 'Maya-Rao-resume.pdf');
  writeFileSync(path, 'resume');
  let addedAt = 0;
  let answers: SavedAnswer[] = [{ id: 's1', group: 'work', question: 'Can you legally work in the US?', value: work, alwaysAsk: false }];
  return {
    settings: () => ({ dailyLimit: 10, coverLetterStyle: 'Plain', setupDone: true }) as Settings,
    resume: () => ({ name: 'Maya-Rao-resume.pdf', path, text: 'Maya Rao, analyst', addedAt, summary: '', facts: null }),
    reading: () => ({ startedAt: null, error: '' }), rereadResume: async () => undefined, fillInMyself: () => undefined, changeFacts: () => undefined,
    answers: () => answers,
    remember: (question, value) => { answers = [...answers, { id: question, group: 'work', question, value, alwaysAsk: false }]; },
    changeSettings: () => undefined, addResume: async () => { addedAt += 1; }, changeAnswer: () => undefined, removeAnswer: () => undefined, onChange: () => undefined,
  };
}

export const job = (url: string): Job => ({
  id: url, title: 'Data Analyst', company: 'Northlake Health', place: 'Remote', pay: '', site: 'Company site', url, foundAt: 0, postedAt: null,
  description: 'Reports', summary: '', why: '', fits: [], gaps: [], strong: false, origin: 'manual', status: 'approved',
});

export function setUp(browser: Browser, work?: string, cipher: Cipher = plain): { apps: Applications; profile: Profile; dir: string } {
  const dir = tempDir();
  const profile = fakeProfile(dir, work);
  const apps = createApplications({
    dir, cipher, ai: fakeAi, browser, profile, log: quiet, gapMs: 0,
    makeLetter: async (text, name) => { const p = join(dir, `${name}.pdf`); writeFileSync(p, text); return p; },
  });
  return { apps, profile, dir };
}

/** Waits until the application has settled in one of these states. */
export async function until(apps: Applications, id: string, ...states: Application['state'][]): Promise<Application> {
  for (let i = 0; i < 700; i += 1) {
    const app = apps.list().find(a => a.id === id)!;
    if (states.includes(app.state) && apps.live().applicationId === null) return app;
    await new Promise(r => setTimeout(r, 100));
  }
  const app = apps.list().find(a => a.id === id)!;
  throw new Error(`Still ${app.state}: ${app.error}`);
}
