import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { walkForm, type WalkHost } from '../src/applications/walk.ts';
import { createBrowser, type Browser, type FormSession } from '../src/browser/index.ts';
import type { Answer, Application, Cipher, FormField } from '../src/shared/index.ts';
import { job, plain, quiet, setUp, tempDir, until } from './helpers.ts';
import { startPractice, type Practice } from './practice/server.ts';

let site: Practice;
let browser: Browser;
beforeAll(async () => {
  site = await startPractice();
  browser = createBrowser({ profileDir: join(tempDir(), 'chrome'), log: quiet, headless: true });
});
afterAll(async () => { await browser.close(); await site.close(); });

const sentTo = (path: string) => site.sent.filter(s => s.path === path).map(s => JSON.parse(s.body) as Record<string, string>);
const DONE: Application['state'][] = ['ready', 'needs_answer', 'needs_human', 'failed', 'submitted'];

async function fillIn(path: string, cipher?: Cipher) {
  const sessions: FormSession[] = [];
  const watched: Browser = { ...browser, openForm: async url => { const s = await browser.openForm(url); sessions.push(s); return s; } };
  const { apps, profile } = setUp(watched, 'Yes', cipher);
  apps.add([job(site.url + path)]);
  const id = apps.list()[0]!.id;
  return { apps, profile, sessions, id, app: await until(apps, id, ...DONE) };
}

describe.concurrent('nothing goes out by accident', () => {
  it.each(['/quick', '/oneclick'])('an Apply button that sends is not pressed while filling in: %s', async path => {
    const { apps, id, app } = await fillIn(path);
    expect(app.state, app.error).toBe('ready');
    expect(sentTo(path)).toHaveLength(0);
    apps.submit(id);
    expect((await until(apps, id, 'submitted', 'failed', 'needs_human')).state).toBe('submitted');
    expect(sentTo(path)).toHaveLength(1);
  });

  it('a line break in an answer never presses Enter', async () => {
    const session = await browser.openForm(`${site.url}/enter`);
    const [field] = (await session.read()).fields;
    await session.fill(field!, 'SAS\nR');
    expect((await session.peek())[0]!.current).toBe('SAS R');
    expect(sentTo('/enter')).toHaveLength(0);
    await session.close();
  });

  it('an old alert on the page is not taken for a refusal', async () => {
    const { apps, id } = await fillIn('/banner');
    apps.submit(id);
    const app = await until(apps, id, 'submitted', 'failed', 'needs_human');
    expect(app.state, app.error).toBe('submitted');
    expect(sentTo('/banner')).toHaveLength(1);
  });

  it('after a check before the form, it fills in and compares again before sending', async () => {
    const { apps, id } = await fillIn('/walled');
    site.wall(true);
    apps.submit(id);
    expect(await until(apps, id, 'submitted', 'failed', 'needs_human')).toMatchObject({ state: 'needs_human', humanReason: 'human_check' });
    site.wall(false);
    apps.handBack(id);
    const app = await until(apps, id, 'submitted', 'failed', 'needs_human');
    expect(app.state, app.error).toBe('submitted');
    expect(sentTo('/walled')).toEqual([{ name: 'Maya Rao', email: 'maya.rao@example.com' }]);
  });

  it('never sends again when the page was closed after submit was pressed', async () => {
    const { apps, id, sessions } = await fillIn('/latecheck');
    apps.submit(id);
    expect((await until(apps, id, 'submitted', 'failed', 'needs_human')).state).toBe('needs_human');
    const opened = sessions.length;
    await sessions.at(-1)!.close();
    apps.handBack(id);
    expect(await until(apps, id, 'submitted', 'failed', 'needs_human')).toMatchObject({ state: 'failed', maybeSent: true });
    expect(sessions).toHaveLength(opened);
  });

  it('presses submit once even when nothing can be saved to disk', async () => {
    const full: Cipher = { ...plain, encrypt: text => { if (sentTo('/combo').length > 0) throw new Error('disk full'); return plain.encrypt(text); } };
    const { apps, id } = await fillIn('/combo', full);
    apps.submit(id);
    for (let i = 0; i < 100 && sentTo('/combo').length === 0; i += 1) await new Promise(r => setTimeout(r, 100));
    for (let i = 0; i < 40; i += 1) { await apps.tick(); await new Promise(r => setTimeout(r, 100)); }
    expect(sentTo('/combo')).toHaveLength(1);
  });

  it("does not send a choice the site made on something only the person may agree to", async () => {
    const { app } = await fillIn('/preset');
    expect(app.answers.find(a => /consent/.test(a.label))).toMatchObject({ value: '', open: true, agreement: true });
  });

  it('is not fooled by thanks that were on the page before anything was sent', async () => {
    const { apps, id } = await fillIn('/thanksfirst');
    apps.submit(id);
    expect(await until(apps, id, 'submitted', 'failed', 'needs_human')).toMatchObject({ state: 'needs_human', pressed: false });
    apps.handBack(id);
    expect((await until(apps, id, 'submitted', 'failed', 'needs_human')).state).toBe('submitted');
    expect(sentTo('/thanksfirst')).toHaveLength(1);
  });

  it('says it may have been sent when the server failed after taking the form', async () => {
    const { apps, id } = await fillIn('/broken');
    apps.submit(id);
    expect(await until(apps, id, 'submitted', 'failed', 'needs_human')).toMatchObject({ state: 'failed', maybeSent: true });
  });

  it('gets past a standing notice, asks about a preset legal answer, and presses the right button', async () => {
    const { apps, id, app } = await fillIn('/notice');
    expect(app.state, app.error).toBe('needs_answer');
    const visa = app.answers.find(a => /visa/.test(a.label))!;
    expect(visa).toMatchObject({ value: '', open: true });
    apps.answer(id, `${visa.step}/${visa.key}`, 'Yes', false);
    expect((await until(apps, id, 'ready', 'failed', 'needs_human')).state).toBe('ready');
    apps.submit(id);
    expect((await until(apps, id, 'submitted', 'failed', 'needs_human')).state).toBe('submitted');
    expect(sentTo('/notice')).toEqual([{ name: 'Maya Rao', visa: 'Yes' }]);
  });

  it('asks again when the resume was replaced after the review', async () => {
    const { apps, id, app, profile } = await fillIn('/changing');
    apps.edit(id, `0/${app.answers.find(a => a.agreement)!.key}`, 'Yes');
    await profile.addResume('');
    apps.submit(id);
    expect(await until(apps, id, 'ready', 'submitted', 'failed', 'needs_human')).toMatchObject({ state: 'ready', formChanged: true });
    expect(sentTo('/changing')).toHaveLength(0);
  });

  it('forgets a follow-up answer when the question goes away', async () => {
    const { apps, id, app } = await fillIn('/multi');
    const key = (a: Application, label: RegExp): string => { const x = a.answers.find(y => label.test(y.label))!; return `${x.step}/${x.key}`; };
    apps.answer(id, key(app, /know sas/i), 'Yes', false);
    const more = await until(apps, id, 'needs_answer', 'ready');
    apps.answer(id, key(more, /years/i), '2', false);
    const ready = await until(apps, id, 'ready');
    apps.edit(id, key(ready, /know sas/i), 'No');
    apps.submit(id);
    expect(await until(apps, id, 'ready', 'submitted', 'failed', 'needs_human')).toMatchObject({ state: 'ready', formChanged: true });
    apps.submit(id);
    expect((await until(apps, id, 'ready', 'submitted', 'failed', 'needs_human')).state).toBe('submitted');
    expect(sentTo('/multi')).toEqual([expect.objectContaining({ sas: 'No' })]);
  });
});

describe('taking over', () => {
  const field = (label: string, over: Partial<FormField>): FormField => ({ key: label, handle: label, label, type: 'text', required: true, options: [], current: '', context: label, ...over });
  const toAnswer = (f: FormField): Answer => ({ key: f.key, step: 0, label: f.label, type: f.type, required: f.required, options: [], value: f.label === 'Name' ? 'Maya' : '', source: 'blank', sure: true, sensitivity: 'none', agreement: f.type === 'checkbox', text: f.context, suggestions: [], open: f.type === 'checkbox' });

  it('takes only what the person changed, also after the last field', async () => {
    let fields = [field('Name', {}), field('I agree', { type: 'checkbox', current: 'Yes' })];
    const page = () => ({ kind: 'form' as const, fields, last: true, canGoOn: false, errors: [], url: '' });
    const set = (key: string, current: string): void => { fields = fields.map(f => (f.key === key ? { ...f, current } : f)); };
    const session = {
      read: async () => page(), peek: async () => fields, isOpen: () => true, url: () => '',
      fill: async (f: FormField, v: string) => { set(f.key, v === 'No' ? '' : v); return true; },
      clear: async (f: FormField) => set(f.key, ''),
    } as unknown as FormSession;
    let calls = 0;
    const host: WalkHost = {
      prepare: async fs => fs.map(toAnswer), toType: async a => a.value, progress: () => undefined,
      async checkpoint(before) {
        calls += 1;
        if (calls === 1) { await before(); return true; } // Took over and touched nothing.
        if (calls === 3) { await before(); set('Name', 'Maya R.'); return true; } // After the last field.
        return false;
      },
    };
    const { answers } = await walkForm(session, [], 'fill', host);
    expect(answers.find(a => a.key === 'I agree')).toMatchObject({ value: '', open: true });
    expect(answers.find(a => a.key === 'Name')).toMatchObject({ value: 'Maya R.', source: 'user' });
  });
});
