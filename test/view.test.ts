import { expect, it } from 'vitest';
import { seal, unseal, keysFrom, newCode } from '../src/link/index.ts';
import { forPhone } from '../src/phone/view.ts';
import type { Answer, Application, AppView } from '../src/shared/index.ts';
import { ahead } from '../src/web/ahead.ts';
import { job } from './helpers.ts';

const answer = (over: Partial<Answer>): Answer => ({ key: 'k', step: 0, label: 'Where do you live?', type: 'select', required: true, options: [], sensitivity: 'none', agreement: false, text: '', suggestions: [], value: 'Indiana', source: 'resume', sure: true, open: false, ...over }) as Answer;
const app = (id: string, state: Application['state'], sentAt: number | null, answers: Answer[]): Application => ({ id, job: { ...job(`https://x.example/${id}`), description: 'long '.repeat(2000) }, state, sentAt, answers }) as unknown as Application;
const view = (applications: Application[]): AppView => ({ settings: {}, resume: null, jobs: { jobs: [] }, applications }) as unknown as AppView;
const countries = Array.from({ length: 200 }, (_, i) => `Country number ${i}`);

it('stays small enough for a phone after years of applications', async () => {
  const sent = Array.from({ length: 5000 }, (_, i) => app(`s${i}`, 'submitted', i, Array.from({ length: 25 }, (_, k) => answer({ key: `${k}`, options: countries, value: 'An answer of some length, as people write them. '.repeat(4) }))));
  const shown = forPhone(view([...sent, app('now', 'ready', null, [answer({ options: countries })])]));
  expect(shown.applications.filter(a => a.state === 'submitted').map(a => a.id)).toEqual(sent.slice(-100).map(a => a.id));
  expect(shown.applications.find(a => a.id === 's4999')!.answers[0]).toMatchObject({ value: expect.stringContaining('An answer') as string, options: [] });
  expect(shown.applications.find(a => a.id === 'now')!.answers[0]!.options).toHaveLength(200); // Still to be picked from.
  const keys = await keysFrom(newCode());
  expect(await unseal(keys, 'computer', (await seal(keys, 'computer', shown)).buffer)).toEqual(JSON.parse(JSON.stringify(shown)));
});

it('guesses the next screen by the same rule as the computer', () => {
  const agree = (key: string, open = true) => answer({ key, agreement: true, open, value: '' });
  const after = (answers: Answer[], key: string) => ahead(view([app('a', 'needs_answer', null, answers)]), 'answer', ['a', `0/${key}`, 'Yes']).applications[0]!.state;
  expect(after([agree('one'), agree('two')], 'one')).toBe('needs_answer'); // The second one is still to be asked.
  expect(after([answer({ key: 'q', open: true }), agree('two')], 'q')).toBe('approved'); // It waits for the review.
  expect(after([answer({ key: 'q', open: true }), answer({ key: 'r', open: true })], 'q')).toBe('needs_answer');
});
