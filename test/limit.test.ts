import { expect, it } from 'vitest';
import type { FormSession } from '../src/browser/index.ts';
import { limited, StoppedAnswering } from '../src/browser/limit.ts';
import { job, setUp, until } from './helpers.ts';

const never = <T>(): Promise<T> => new Promise(() => undefined);
const pause = (ms: number): Promise<void> => new Promise(r => { setTimeout(r, ms); });

function page(change: Partial<FormSession> = {}): { session: FormSession; closed(): boolean } {
  let closed = false;
  const session: FormSession = {
    read: async () => ({ kind: 'form', fields: [], last: true, canGoOn: false, errors: [], url: '' }), peek: async () => [], fill: async () => true,
    clear: async () => undefined, next: async () => true, submit: async ({ onPress }) => { onPress(); return { result: 'confirmed', errors: [] }; },
    confirmed: async () => false, about: async () => ({ title: '', company: '', text: '' }), show: async () => undefined,
    isOpen: () => !closed, url: () => '', picture: async () => null, close: async () => { closed = true; }, ...change,
  };
  return { session, closed: () => closed };
}

it('gives up on a page that stops answering, closes it, and does nothing more on it', async () => {
  const { session, closed } = page({ read: never });
  const safe = limited(session, 30);
  await expect(safe.read()).rejects.toThrow(StoppedAnswering);
  expect(closed()).toBe(true);
  expect(safe.isOpen()).toBe(false);
  await expect(safe.fill({} as never, 'x')).rejects.toThrow(StoppedAnswering);
});

it('never presses submit after it gave up', async () => {
  let pressed = false;
  const { session } = page({ submit: async ({ onPress }) => { await pause(60); onPress(); return { result: 'confirmed', errors: [] }; } });
  await expect(limited(session, 20).submit({ afterHuman: false, onPress: () => { pressed = true; } })).rejects.toThrow(StoppedAnswering);
  await pause(80);
  expect(pressed).toBe(false);
});

it('goes on with the next job, and says it is not sure when the page went quiet after submit', async () => {
  const pages = [page({ read: never }), page(), page({ submit: ({ onPress }) => { onPress(); return never(); } })];
  let n = 0;
  const { apps } = setUp({ openForm: async () => limited(pages[n++]!.session, 200) } as never);
  apps.add([job('https://a.example/1'), job('https://a.example/2')]);
  const [stuck, fine] = apps.list();
  expect(await until(apps, stuck!.id, 'failed')).toMatchObject({ maybeSent: false });
  await until(apps, fine!.id, 'ready');
  apps.submit(fine!.id);
  expect(await until(apps, fine!.id, 'failed', 'submitted')).toMatchObject({ state: 'failed', maybeSent: true, pressed: true });
});
