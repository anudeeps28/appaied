import { afterAll, beforeAll, expect, it } from 'vitest';
import { createLine, asked, fingerprint, keysFrom, newPair, seal, unseal, type FromComputer, type Line, type Welcome } from '../src/link/index.ts';
import { isPublic } from '../src/phone/check.ts';
import { createPhones, type Phones } from '../src/phone/index.ts';
import type { Answer, Application, AppView } from '../src/shared/index.ts';
import { job, plain, quiet, tempDir } from './helpers.ts';
import { startMailbox } from './mailbox.ts';

let box: Awaited<ReturnType<typeof startMailbox>>;
let ends: (() => void)[] = [];
beforeAll(async () => { box = await startMailbox(); });
afterAll(() => { ends.forEach(e => e()); box.close(); });

const answer = (value: string) => ({ key: 'a', step: 0, label: 'Why us?', value }) as Answer;
const ready = (value = 'Because') => ({ id: 'app1', state: 'ready', job: { ...job('https://x.example/1'), description: 'very long text' }, answers: [answer(value)] }) as unknown as Application;

function home(dir = tempDir()) {
  let view = { settings: { greenhouseBoards: ['figma'] }, resume: null, jobs: { jobs: [] }, applications: [ready()], phones: {} } as unknown as AppView;
  const calls: [string, unknown[]][] = [];
  const pushed: string[] = [];
  let pushResults: ('sent' | 'gone 410')[] = [];
  const make = (): Phones => {
    const phones = createPhones({
      dir, cipher: plain, log: quiet, url: box.url, look: () => view, run: async (name, args) => { calls.push([name, args]); return { ok: true, data: 'not for the phone' }; },
      push: async target => { pushed.push(target.endpoint); return pushResults.shift() ?? 'sent'; }, pushWaits: [10, 10],
    });
    ends = [...ends, () => phones.stop()];
    return phones;
  };
  return { make, calls, pushed, change: (app: Application) => { view = { ...view, applications: [app] }; }, pushGone: (times: number) => { pushResults = Array<'gone 410'>(times).fill('gone 410'); } };
}

async function device(code: string) {
  const keys = await keysFrom(code);
  const got: FromComputer[] = [];
  let n = Date.now();
  const line: Line = createLine({ url: box.url, keys, side: 'phone', onChange: () => undefined, onData: d => void unseal(keys, 'computer', d).then(m => got.push(m as FromComputer)) });
  ends = [...ends, () => line.close()];
  const raw = async (m: object) => { const data = await seal(keys, 'phone', m); await expect.poll(() => line.send(data), { timeout: 8000 }).toBe(true); return data; };
  return {
    line, got, raw, say: async (m: object) => { n += 1; await raw({ n, ...m }); return n; },
    reply: async (to: number) => { await expect.poll(() => got.some(m => m.kind === 'reply' && m.to === to), { timeout: 8000 }).toBe(true); return got.find(m => m.kind === 'reply' && m.to === to) as Extract<FromComputer, { kind: 'reply' }>; },
  };
}

async function pair(phones: Phones) {
  await phones.connect();
  await expect.poll(() => phones.view().connecting?.ready, { timeout: 10_000 }).toBe(true);
  const link = phones.view().connecting!.link;
  const guest = await device(link.split('#')[1]!);
  const own = await newPair();
  await guest.say({ kind: 'join', name: 'iPhone', key: own.publicKey });
  await expect.poll(() => guest.got[0]?.kind, { timeout: 15_000 }).toBe('welcome');
  const { key, box: locked } = guest.got[0] as Extract<FromComputer, { kind: 'welcome' }>;
  const phone = await device((await own.unseal(key, 'computer', locked) as Welcome).code);
  await expect.poll(() => phones.view().phones[0]?.here, { timeout: 8000 }).toBe(true);
  return { phone, guest, link };
}

it('connects a phone, shows it the screens, and does what it asks', async () => {
  const h = home();
  const phones = h.make();
  const { phone } = await pair(phones);
  await phone.say({ kind: 'hello' });
  await expect.poll(() => phone.got.at(-1)?.kind).toBe('view');
  const shown = JSON.stringify(phone.got.at(-1));
  expect(shown).toContain('Why us?');
  expect(shown).not.toContain('very long text');
  const n = await phone.say({ kind: 'call', name: 'skipJob', args: ['j1'] });
  expect((await phone.reply(n)).reply).toEqual({ ok: true });
  expect(h.calls).toEqual([['skipJob', ['j1']]]);
});

it('sends only what was on the phone’s screen, and never twice', async () => {
  const h = home();
  const { phone } = await pair(h.make());
  const seen = await fingerprint(ready());
  h.change(ready('Something else'));
  const old = await phone.say({ kind: 'call', name: 'submit', args: ['app1'], seen });
  expect((await phone.reply(old)).reply.ok).toBe(false);
  const without = await phone.say({ kind: 'call', name: 'submit', args: ['app1'] });
  expect((await phone.reply(without)).reply.ok).toBe(false);
  expect(h.calls).toEqual([]);
  h.change(ready());
  const good = await phone.say({ kind: 'call', name: 'submit', args: ['app1'], seen });
  expect((await phone.reply(good)).reply).toEqual({ ok: true });
  await phone.raw({ n: good, kind: 'call', name: 'submit', args: ['app1'], seen }); // The same message once more.
  const after = await phone.say({ kind: 'call', name: 'checkNow', args: [] });
  await phone.reply(after);
  expect(h.calls.map(c => c[0])).toEqual(['submit', 'checkNow']);
});

it('refuses what belongs on the computer', async () => {
  const h = home();
  const { phone } = await pair(h.make());
  for (const [name, args] of [['chooseResume', []], ['openInBrowser', ['app1']], ['disconnectPhone', ['x']], ['connectPhone', []], ['constructor', []], ['changeSettings', [{ sites: { linkedin: true } }]], ['signInTo', ['linkedin']]] as const) {
    expect((await phone.reply(await phone.say({ kind: 'call', name, args }))).reply.ok).toBe(false);
  }
  await phone.reply(await phone.say({ kind: 'call', name: 'changeSettings', args: [{ checksOn: false }] }));
  expect(h.calls).toEqual([['changeSettings', [{ checksOn: false }]]]);
});

it('does the taps that waited while the computer was off', async () => {
  const h = home();
  const first = h.make();
  const { phone } = await pair(first);
  first.stop();
  await expect.poll(() => phone.line.otherThere(), { timeout: 5000 }).toBe(false);
  await phone.say({ kind: 'call', name: 'skipJob', args: ['a'] });
  await phone.say({ kind: 'call', name: 'skipJob', args: ['b'] });
  const second = h.make();
  second.start();
  await expect.poll(() => h.calls, { timeout: 10_000 }).toEqual([['skipJob', ['a']], ['skipJob', ['b']]]);
  await expect.poll(() => phone.line.otherThere()).toBe(true);
});

it('sends notifications only to real services, and stops when the phone says no', async () => {
  const h = home();
  const phones = h.make();
  const { phone } = await pair(phones);
  const keys = { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) };
  await phone.say({ kind: 'push', target: { endpoint: 'https://192.168.1.1/x', keys } });
  await phone.say({ kind: 'push', target: { endpoint: 'https://web.push.apple.com.evil.example/x', keys } });
  await phone.say({ kind: 'push', target: { endpoint: 'https://web.push.apple.com/abc', keys } });
  await expect.poll(() => phones.view().phones[0]?.notifies, { timeout: 5000 }).toBe(true);
  await phones.notify({ title: 'A new job', body: 'x' });
  expect(h.pushed).toEqual(['https://web.push.apple.com/abc']);
  h.pushGone(2); // The service can be wrong for a moment.
  await phones.notify({ title: 'A new job', body: 'x' });
  expect(phones.view().phones[0]?.notifies).toBe(true);
  expect(h.pushed).toHaveLength(4);
  h.pushGone(3);
  await phones.notify({ title: 'A new job', body: 'x' });
  expect(phones.view().phones[0]?.notifies).toBe(false);
});

it('asks the mailbox to tell a store app, and never says what about', async () => {
  const h = home();
  const phones = h.make();
  const { phone } = await pair(phones);
  await phone.say({ kind: 'push', target: { service: 'apple', token: 'not a token' } });
  await phone.say({ kind: 'push', target: { service: 'apple', token: 'ab'.repeat(32) } });
  await expect.poll(() => phones.view().phones[0]?.notifies, { timeout: 5000 }).toBe(true);
  await phones.notify({ title: 'A new job', body: 'x' }); // This mailbox has no keys, so it says it failed.
  expect(h.pushed).toEqual([]);
  expect(phones.view().phones[0]?.notifies).toBe(true);
});

it('locks a disconnected phone out at once, and the old code opens nothing', async () => {
  const h = home();
  const phones = h.make();
  const { phone, guest } = await pair(phones);
  await expect.poll(() => guest.line.state(), { timeout: 5000 }).toBe('gone');
  phones.disconnect(phones.view().phones[0]!.id);
  await expect.poll(() => phone.line.state(), { timeout: 5000 }).toBe('gone');
  expect(phones.view().phones).toEqual([]);
});

it('takes one phone per code, and someone who has the code can’t read what that phone was given', async () => {
  const h = home();
  const phones = h.make();
  await phones.connect();
  await expect.poll(() => phones.view().connecting?.ready, { timeout: 10_000 }).toBe(true);
  const code = phones.view().connecting!.link.split('#')[1]!;
  const [thief, mine, own, theirs] = await Promise.all([device(code), device(code), newPair(), newPair()]);
  await expect.poll(() => thief.line.state()).toBe('open');
  await mine.say({ kind: 'join', name: 'iPhone', key: own.publicKey });
  await expect.poll(() => thief.got[0]?.kind, { timeout: 15_000 }).toBe('welcome');
  const heard = thief.got[0] as Extract<FromComputer, { kind: 'welcome' }>;
  await expect(theirs.unseal(heard.key, 'computer', heard.box)).rejects.toThrow();
  await expect.poll(() => [thief.line.state(), phones.view().connecting], { timeout: 5000 }).toEqual(['gone', null]);
  const late = await device(code);
  await expect.poll(() => late.line.state(), { timeout: 10_000 }).toBe('gone');
  expect(phones.view().phones).toHaveLength(1);
});

it('leaves out an answer when its question changed in the meantime', async () => {
  const h = home();
  const { phone } = await pair(h.make());
  const seen = await asked(ready().answers, '0/a');
  await phone.reply(await phone.say({ kind: 'call', name: 'edit', args: ['app1', '0/a', 'Yes'], seen }));
  h.change({ ...ready(), answers: [{ ...answer(''), text: 'I now agree to much more' } as Answer] });
  expect((await phone.reply(await phone.say({ kind: 'call', name: 'edit', args: ['app1', '0/a', 'Yes'], seen }))).reply.ok).toBe(false);
  expect(h.calls).toHaveLength(1);
});

it('opens only links that lead to the internet', async () => {
  for (const link of ['http://127.0.0.1/', 'http://localhost:3000/', 'http://192.168.1.1/', 'http://2130706433/', 'http://[::1]/', 'http://[::ffff:10.0.0.1]/', 'http://router.local/', 'nonsense']) expect(await isPublic(link), link).toBe(false);
  expect(await isPublic('https://1.1.1.1/jobs')).toBe(true);
  expect(await isPublic('https://[2606:4700::1111]/')).toBe(true);
});
