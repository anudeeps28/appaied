import { describe, expect, it } from 'vitest';
import { createActions } from '../src/actions.ts';
import { createRun, type Run } from '../src/calls.ts';
import { ALLOWED, asked, fingerprint } from '../src/link/index.ts';
import { createGate } from '../src/phone/gate.ts';
import type { AppView, Application } from '../src/shared/index.ts';
import { newApplication } from '../src/applications/saved.ts';
import { job } from './helpers.ts';

type Did = [string, ...unknown[]][];
/** A part that writes down what it was asked, and answers with `answers[name]`. */
const spy = (did: Did, part: string, answers: Record<string, unknown> = {}) =>
  new Proxy({}, { get: (_t, name: string) => (...args: unknown[]) => { did.push([`${part}.${name}`, ...args]); return answers[name]; } }) as never;

function setUp(answers: Record<string, unknown> = {}): { run: Run; did: Did; failed: string[] } {
  const did: Did = [];
  const failed: string[] = [];
  const part = (name: string) => spy(did, name, answers);
  const actions = createActions({
    parts: { ai: part('ai'), jobs: part('jobs'), applications: part('applications'), profile: part('profile'), phones: part('phones'), updates: part('updates') },
    desk: part('desk'), view: () => ({}) as AppView, report: async () => 'the report',
  });
  return { run: createRun(actions, name => failed.push(name)), did, failed };
}

describe('a request from a screen', () => {
  it.each([['nothingLikeThis', []], ['constructor', []], ['submit', []], ['submit', ['a', 'b']], ['changeSettings', [{ dailyLimit: 500 }]], ['changeSettings', [{ other: 1 }]], ['applyToLink', ['file:///etc/passwd']], ['applyTo', [[]]]])('is refused when it is not right: %s %j', async (name, args) => {
    const { run, did } = setUp();
    expect((await run(name, args)).ok).toBe(false);
    expect(did).toEqual([]);
  });
  it('sends one application for one click, and touches nothing else', async () => {
    const { run, did } = setUp();
    expect((await run('submit', ['a'])).ok).toBe(true);
    expect(did).toEqual([['applications.submit', 'a']]);
  });
  it('approves a job before queueing it', async () => {
    const { run, did } = setUp({ approve: ['the job'] });
    await run('applyTo', [['j']]);
    expect(did).toEqual([['jobs.approve', ['j']], ['applications.add', ['the job']]]);
  });
  it('only puts a job back when its application could be dropped', async () => {
    const late = setUp({ dropJob: false });
    expect(await late.run('undoJob', ['j'])).toMatchObject({ ok: false });
    expect(late.did.map(d => d[0])).toEqual(['applications.dropJob']);
    expect(late.failed).toEqual(['undoJob']);
    const early = setUp({ dropJob: true });
    await early.run('undoJob', ['j']);
    expect(early.did.map(d => d[0])).toEqual(['applications.dropJob', 'jobs.undo']);
  });
  it('leaves the resume alone when the person picks no file', async () => {
    const { run, did } = setUp({ pickResume: null });
    await run('chooseResume', []);
    expect(did.map(d => d[0])).toEqual(['desk.pickResume']);
  });
});

describe('a request from a phone', () => {
  const app: Application = {
    ...newApplication('a', job('https://a.example'), 1), state: 'ready',
    answers: [{ key: 'q', step: 0, label: 'Q', type: 'text', required: true, options: [], value: 'x', source: 'user', sure: true, sensitivity: 'none', agreement: false, text: '', suggestions: [], open: false }],
  };
  function gate() {
    const did: string[] = [];
    const ask = createGate({ look: () => ({ applications: [app] }) as unknown as AppView, run: async name => { did.push(name); return { ok: true, data: 'private' } as never; } });
    return { did, ask: (name: string, args: unknown[], seen?: string) => ask({ kind: 'call', n: 1, name, args, ...(seen ? { seen } : {}) } as never) };
  }
  it('can never reach files, sign-ins, setup or other phones', async () => {
    const { ask, did } = gate();
    for (const name of ['chooseResume', 'openResume', 'signInTo', 'signInToAi', 'installAi', 'openLetter', 'report', 'saveReport', 'connectPhone', 'disconnectPhone', 'takeOver', 'view']) {
      expect(ALLOWED).not.toContain(name);
      expect((await ask(name, [])).ok).toBe(false);
    }
    expect((await ask('changeSettings', [{ riskAccepted: true }])).ok).toBe(false);
    expect((await ask('applyToLink', ['http://127.0.0.1/x'])).ok).toBe(false);
    expect(did).toEqual([]);
  });
  it('sends only what was on its screen', async () => {
    const { ask, did } = gate();
    expect((await ask('submit', ['a'])).ok).toBe(false);
    expect((await ask('submit', ['a'], 'old')).ok).toBe(false);
    expect((await ask('submit', ['other'], await fingerprint(app))).ok).toBe(false);
    expect(did).toEqual([]);
    expect(await ask('submit', ['a'], await fingerprint(app))).toEqual({ ok: true }); // Nothing the app answers goes along.
    expect(did).toEqual(['submit']);
  });
  it('answers only the question it showed', async () => {
    const { ask, did } = gate();
    expect((await ask('edit', ['a', '0/q', 'y'], 'old')).ok).toBe(false);
    expect((await ask('edit', ['a', '0/q', 'y'], await asked(app.answers, '0/q'))).ok).toBe(true);
    expect(did).toEqual(['edit']);
  });
});
