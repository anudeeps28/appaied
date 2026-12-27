import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createBrowser, type Browser } from '../src/browser/index.ts';
import type { Application } from '../src/shared/index.ts';
import { job, quiet, setUp, tempDir, until } from './helpers.ts';
import { startPractice, type Practice } from './practice/server.ts';

let site: Practice;
let browser: Browser;
beforeAll(async () => {
  site = await startPractice();
  browser = createBrowser({ profileDir: join(tempDir(), 'chrome'), log: quiet, headless: true });
});
afterAll(async () => { await browser.close(); await site.close(); });

const answer = (app: Application, label: RegExp) => app.answers.find(a => label.test(a.label))!;
const id = (a: { step: number; key: string }): string => `${a.step}/${a.key}`;
const sentTo = (path: string) => site.sent.filter(s => s.path === path).map(s => JSON.parse(s.body) as Record<string, string>);

async function fillIn(path: string, work?: string) {
  const { apps, profile } = setUp(browser, work);
  apps.add([job(site.url + path)]);
  const first = apps.list()[0]!.id;
  return { apps, profile, id: first, app: await until(apps, first, 'ready', 'needs_answer', 'needs_human', 'failed') };
}

describe.concurrent('filling in and sending', () => {
  it('follows Apply, fills in the form, waits for the agreement and the click, then sends once', async () => {
    const { apps, id: a, app } = await fillIn('/job');
    expect(app.state, app.error).toBe('ready');
    expect(answer(app, /full name/i)).toMatchObject({ value: 'Maya Rao', source: 'resume' });
    expect(answer(app, /legally work/i)).toMatchObject({ value: 'Yes', source: 'saved' });
    expect(answer(app, /why/i)).toMatchObject({ source: 'ai_written', sure: false });
    expect(answer(app, /gender/i)).toMatchObject({ value: '', source: 'blank' });
    expect(answer(app, /arbitration/i)).toMatchObject({ agreement: true, value: '', open: true });
    expect(sentTo('/simple')).toHaveLength(0);
    expect(() => apps.submit(a)).toThrow(/still need you/);

    apps.edit(a, id(answer(app, /why/i)), 'Because it helps people.');
    apps.edit(a, id(answer(app, /arbitration/i)), 'Yes');
    apps.submit(a);
    expect(() => apps.submit(a)).toThrow(); // A second click does nothing.
    const sent = await until(apps, a, 'submitted', 'failed', 'needs_human', 'ready');
    expect(sent.state, sent.error).toBe('submitted');
    expect(sentTo('/simple')).toEqual([expect.objectContaining({ name: 'Maya Rao', work: 'y', degree: 'm', gender: '', why: 'Because it helps people.', resume: 'file:Maya-Rao-resume.pdf', agree: 'on' })]);
    expect(sentTo('/simple')[0]).not.toHaveProperty('news'); // Ticked by the site, never by Maya.
    expect(sentTo('/simple')[0]!.letter).toMatch(/^file:Cover-letter-Northlake-Health/);
  });

  it("picks the person's own place from the site's list, and names the question without the list's hidden words", async () => {
    const { apps, id: a, app } = await fillIn('/place');
    expect(app.state, app.error).toBe('ready');
    expect(app.answers.map(x => x.label)).toContain('Current location');
    apps.submit(a);
    const sent = await until(apps, a, 'submitted', 'failed', 'needs_human', 'needs_answer');
    expect(sent.state, sent.error).toBe('submitted');
    expect(sentTo('/place')).toEqual([expect.objectContaining({ selected: 'Indianapolis, IN, USA' })]);
  });

  it('answers questions whose Yes and No are buttons, and sees which ones the form requires', async () => {
    const { apps, id: a, app } = await fillIn('/yesno');
    expect(app.state, app.error).toBe('needs_answer');
    expect(answer(app, /legally work/i)).toMatchObject({ label: 'Can you legally work in the US?', type: 'radio', value: 'Yes', source: 'saved' });
    expect(answer(app, /three days/i)).toMatchObject({ type: 'radio', options: ['Yes', 'No'], value: '', open: true });
    expect(answer(app, /arbitration/i)).toMatchObject({ agreement: true, value: '', open: true });
    expect(answer(app, /contacted/i)).toMatchObject({ agreement: true, value: '', open: false });
    apps.answer(a, id(answer(app, /three days/i)), 'No', false);
    const ready = await until(apps, a, 'ready', 'failed', 'needs_human');
    expect(answer(ready, /three days/i).value).toBe('No');
    expect(() => apps.submit(a)).toThrow(/still need you/);
    apps.edit(a, id(answer(ready, /arbitration/i)), 'Yes');
    apps.submit(a);
    const sent = await until(apps, a, 'submitted', 'failed', 'needs_human', 'needs_answer');
    expect(sent.state, sent.error).toBe('submitted');
    expect(sentTo('/yesno')).toEqual([expect.objectContaining({ auth: 'Yes', office: 'No', arbitration: 'on' })]);
    expect(sentTo('/yesno')[0]).not.toHaveProperty('news');
  });

  it('asks a question by its own name, never by the name of one of its choices', async () => {
    const { app } = await fillIn('/languages');
    const asked = app.answers.find(x => x.type === 'checkboxes')!;
    expect(asked.label).toMatch(/^Language Skill/);
    expect(asked.options).toEqual(['English', 'Hindi', 'Choose not to disclose']);
  });

  it('types an answer again when the site wiped it', async () => {
    const { app } = await fillIn('/wipes');
    expect(app.state, app.error).toBe('ready');
    expect(answer(app, /full name/i).value).toBe('Maya Rao');
  });

  it('stops at a question, remembers the answer, handles a field that appears, and goes on', async () => {
    const { apps, profile, id: a, app } = await fillIn('/multi');
    expect(app.state, app.error).toBe('needs_answer');
    apps.answer(a, id(answer(app, /know sas/i)), 'Yes', true);
    const again = await until(apps, a, 'needs_answer', 'ready', 'needs_human', 'failed');
    expect(again.state, again.error).toBe('needs_answer');
    apps.answer(a, id(answer(again, /years using sas/i)), '2', false);
    expect((await until(apps, a, 'ready', 'needs_human', 'failed')).state).toBe('ready');
    expect(profile.answers().map(x => x.question)).toContain('Do you know SAS?');
    expect(sentTo('/multi')).toHaveLength(0);
    apps.submit(a);
    const done = await until(apps, a, 'submitted', 'failed', 'needs_human');
    expect(done.state, done.error).toBe('submitted');
    expect(sentTo('/multi')).toEqual([{ first: 'Maya', last: 'Rao', sas: 'Yes', years: '2' }]);
  });

  it('picks from a searchable dropdown', async () => {
    const { apps, id: a, app } = await fillIn('/combo');
    expect(app.state, app.error).toBe('ready');
    apps.submit(a);
    expect((await until(apps, a, 'submitted', 'failed', 'needs_human')).state).toBe('submitted');
    expect(sentTo('/combo')).toEqual([{ country: 'United States', phone: '3175550142' }]);
  });

  it('does not send when the form changed after the review', async () => {
    const { apps, id: a, app } = await fillIn('/changing');
    apps.edit(a, id(answer(app, /arbitration/i)), 'Yes');
    site.changeForm(true);
    apps.submit(a);
    const back = await until(apps, a, 'needs_answer', 'submitted', 'failed', 'ready');
    expect(back).toMatchObject({ state: 'needs_answer', formChanged: true });
    expect(answer(back, /arbitration/i).value).toBe('');
    expect(sentTo('/changing')).toHaveLength(0);
  });
});

describe.concurrent('stopping safely', () => {
  it.each([['/login', 'needs_human', 'sign_in'], ['/human', 'needs_human', 'human_check'], ['/closed', 'failed', null]])('%s', async (path, state, reason) => {
    const { app } = await fillIn(path);
    expect(app).toMatchObject({ state, humanReason: reason });
  });

  it('never presses submit twice when the site does not confirm', async () => {
    const { apps, id: a } = await fillIn('/silent');
    apps.submit(a);
    expect(await until(apps, a, 'failed', 'submitted')).toMatchObject({ state: 'failed', maybeSent: true });
    await apps.tick();
    expect(sentTo('/silent')).toHaveLength(1);
  }, 60_000);

  it('keeps the draft and says why when the site refuses the form', async () => {
    const { apps, id: a } = await fillIn('/reject');
    apps.submit(a);
    const app = await until(apps, a, 'failed', 'submitted');
    expect(app.error).toContain('Email is not valid');
    expect(app.answers).toHaveLength(2);
  });
});
