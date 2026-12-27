import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createPhones, type Phones } from '../src/phone/index.ts';
import type { Answer, Application, AppView } from '../src/shared/index.ts';
import { createRemote, joinWith, type Remote } from '../src/web/remote.ts';
import { plain, quiet, tempDir } from './helpers.ts';
import { startMailbox } from './mailbox.ts';

let box: Awaited<ReturnType<typeof startMailbox>>;
let store: Map<string, string>;
beforeAll(async () => { box = await startMailbox(); });
afterAll(() => box.close());
beforeEach(() => {
  store = new Map();
  vi.stubGlobal('location', { origin: box.url });
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
});

const app = (value: string, state = 'ready') => ({ id: 'app1', state, job: { url: 'https://x.example/1' }, answers: [{ key: 'why', step: 0, label: 'Why us?', value } as Answer] }) as unknown as Application;
function home(dir: string, at: { app: Application }) {
  const calls: [string, unknown[]][] = [];
  const phones: Phones = createPhones({
    dir, cipher: plain, log: quiet, url: box.url,
    look: () => ({ settings: { greenhouseBoards: [] }, resume: null, jobs: { jobs: [] }, applications: [at.app], phones: {} }) as unknown as AppView,
    run: async (name, args) => {
      calls.push([name, args]);
      if (name === 'edit') at.app = app(String(args[2]));
      if (name === 'submit') at.app = { ...at.app, state: 'submitted' };
      return { ok: true };
    },
  });
  return { phones, calls };
}
async function connect(phones: Phones): Promise<Remote> {
  await phones.connect();
  await expect.poll(() => phones.view().connecting?.ready, { timeout: 10_000 }).toBe(true);
  const remote = await createRemote(await joinWith(phones.view().connecting!.link.split('#')[1]!, 'iPhone'));
  await expect.poll(() => remote.status(), { timeout: 10_000 }).toBe('here');
  return remote;
}
const seen = async (remote: Remote): Promise<Application> => { const r = await remote.bridge.call('view', []); return (r as { data: AppView }).data.applications[0]!; };

it('sends typing as one message, and always before the submit that follows it', async () => {
  const h = home(tempDir(), { app: app('Old') });
  const remote = await connect(h.phones);
  await seen(remote);
  void remote.bridge.call('edit', ['app1', '0/why', 'N']);
  void remote.bridge.call('edit', ['app1', '0/why', 'New']);
  expect(await remote.bridge.call('submit', ['app1'])).toEqual({ ok: true });
  expect(h.calls).toEqual([['edit', ['app1', '0/why', 'New']], ['submit', ['app1']]]);
  h.phones.stop();
});

it('keeps taps for a computer that is away, and it does them in order when it is back', async () => {
  const dir = tempDir();
  const at = { app: app('Old') };
  const first = home(dir, at);
  const remote = await connect(first.phones);
  await seen(remote);
  first.phones.stop();
  await expect.poll(() => remote.status(), { timeout: 10_000 }).toBe('away');
  await remote.bridge.call('edit', ['app1', '0/why', 'From the bus']);
  expect(await remote.bridge.call('submit', ['app1'])).toEqual({ ok: true });
  expect(remote.waiting()).toBe(2);
  expect((await seen(remote)).state).toBe('submitting');
  expect(first.calls).toEqual([]);
  const again = home(dir, at);
  again.phones.start();
  await expect.poll(() => again.calls.map(c => c[0]), { timeout: 10_000 }).toEqual(['edit', 'submit']);
  await expect.poll(async () => (await seen(remote)).state, { timeout: 10_000 }).toBe('submitted');
  expect(remote.waiting()).toBe(0);
  again.phones.stop();
});

it('does not send answers that changed at home while the tap was waiting', async () => {
  const dir = tempDir();
  const at = { app: app('Old') };
  const first = home(dir, at);
  const remote = await connect(first.phones);
  await seen(remote);
  first.phones.stop();
  await expect.poll(() => remote.status(), { timeout: 10_000 }).toBe('away');
  await remote.bridge.call('submit', ['app1']);
  at.app = app('Changed at home');
  const again = home(dir, at);
  again.phones.start();
  await expect.poll(async () => (await seen(remote)).answers[0]!.value, { timeout: 10_000 }).toBe('Changed at home');
  expect((await seen(remote)).state).toBe('ready');
  expect(again.calls).toEqual([]);
  await expect.poll(() => remote.refused()).toMatch(/changed after you looked/);
  again.phones.stop();
});
