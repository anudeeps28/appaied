import { afterAll, beforeAll, expect, it } from 'vitest';
import { createLine, idOf, keysFrom, newCode, seal, unseal, type Keys, type Line, type Side } from '../src/link/index.ts';
import { startMailbox } from './mailbox.ts';

/** Short, so a test can wait for it. Lines here ping after 50 seconds, so they all count as asleep after this. */
const QUIET_MS = 4000;
let box: Awaited<ReturnType<typeof startMailbox>>;
let lines: Line[] = [];
beforeAll(async () => { box = await startMailbox(`QUIET_MS:${QUIET_MS}`); });
afterAll(async () => { lines.forEach(l => l.close()); await box.close(); });

function join(keys: Keys, side: Side) {
  const got: unknown[] = [];
  const line = createLine({ url: box.url, keys, side, onChange: () => undefined, onData: d => void unseal(keys, side === 'phone' ? 'computer' : 'phone', d).then(m => got.push(m), () => got.push('unreadable')) });
  lines = [...lines, line];
  return { line, got, say: async (m: unknown) => line.send(await seal(keys, side, m)) };
}
const open = (l: Line) => expect.poll(() => l.state(), { timeout: 10_000 }).toBe('open');

it('locks messages so only the other side can read them', async () => {
  const [a, b] = await Promise.all([keysFrom(newCode()), keysFrom(newCode())]);
  const data = await seal(a, 'phone', { hello: 'Maya Rao' });
  expect(Buffer.from(data).toString('latin1')).not.toContain('Maya');
  expect(await unseal(a, 'phone', data.buffer)).toEqual({ hello: 'Maya Rao' });
  await expect(unseal(b, 'phone', data.buffer)).rejects.toThrow();
  await expect(unseal(a, 'computer', data.buffer)).rejects.toThrow(); // Its own message sent back to it.
  const changed = Uint8Array.from(data); changed[20] = changed[20]! ^ 1;
  await expect(unseal(a, 'phone', changed.buffer)).rejects.toThrow();
  await expect(keysFrom('short')).rejects.toThrow();
});

it('refuses a small message that unpacks into a huge one', async () => {
  const keys = await keysFrom(newCode());
  const bomb = await seal(keys, 'phone', 'a'.repeat(7 * 1024 * 1024));
  expect(await unseal(keys, 'phone', bomb.buffer)).toHaveLength(7 * 1024 * 1024);
  await expect(seal(keys, 'phone', 'a'.repeat(9 * 1024 * 1024)).then(d => unseal(keys, 'phone', d.buffer))).rejects.toThrow();
});

it('passes messages both ways and says who is there', async () => {
  const keys = await keysFrom(newCode());
  const computer = join(keys, 'computer');
  await open(computer.line);
  expect(computer.line.otherThere()).toBe(false);
  const phone = join(keys, 'phone');
  await open(phone.line);
  await expect.poll(() => [computer.line.otherThere(), phone.line.otherThere()]).toEqual([true, true]);
  await phone.say({ tap: 1 });
  await computer.say({ view: 1 });
  await expect.poll(() => [computer.got, phone.got]).toEqual([[{ tap: 1 }], [{ view: 1 }]]);
});

it('keeps taps in order while the computer is away, and hands them over once', async () => {
  const keys = await keysFrom(newCode());
  const first = join(keys, 'computer');
  await open(first.line);
  const phone = join(keys, 'phone');
  await open(phone.line);
  first.line.close();
  await expect.poll(() => phone.line.otherThere()).toBe(false);
  await phone.say({ tap: 1 });
  await phone.say({ tap: 2 });
  const second = join(keys, 'computer');
  await expect.poll(() => second.got).toEqual([{ tap: 1 }, { tap: 2 }]);
  second.line.close();
  const third = join(keys, 'computer');
  await open(third.line);
  await new Promise(r => setTimeout(r, 300));
  expect(third.got).toEqual([]);
});

it('turns away strangers, and a phone that was disconnected', async () => {
  const keys = await keysFrom(newCode());
  const early = join(keys, 'phone');
  await expect.poll(() => early.line.state(), { timeout: 10_000 }).toBe('gone'); // No computer ever opened this room.
  const computer = join(keys, 'computer');
  await open(computer.line);
  const stranger = join({ ...keys, phonePass: 'a'.repeat(64) }, 'phone');
  await expect.poll(() => stranger.line.state()).toBe('gone');
  const phone = join(keys, 'phone');
  await open(phone.line);
  computer.line.forget();
  await expect.poll(() => phone.line.state()).toBe('gone');
});

it('keeps a tap for a computer that fell asleep without a word, and says so', async () => {
  const keys = await keysFrom(newCode());
  const computer = join(keys, 'computer');
  await open(computer.line);
  const kept: string[] = [];
  const phone = createLine({ url: box.url, keys, side: 'phone', onData: () => undefined, onChange: () => undefined, onKept: id => kept.push(id) });
  lines = [...lines, phone];
  await expect.poll(() => phone.otherThere(), { timeout: 3000 }).toBe(true);
  await new Promise(r => setTimeout(r, QUIET_MS + 500));
  const tap = await seal(keys, 'phone', { tap: 1 });
  phone.send(tap);
  await expect.poll(() => kept).toEqual([idOf(tap)]);
  await expect.poll(() => computer.got, { timeout: 8000 }).toEqual([{ tap: 1 }]); // This one was only quiet, so it comes back and gets it.
});

it('two computers with the same files do not keep pushing each other out', async () => {
  const keys = await keysFrom(newCode());
  const old = join(keys, 'computer');
  await open(old.line);
  const moved = join(keys, 'computer');
  await open(moved.line);
  await expect.poll(() => old.line.state()).toBe('connecting');
  await new Promise(r => setTimeout(r, 2500)); // It used to be back after one.
  expect([old.line.state(), moved.line.state()]).toEqual(['connecting', 'open']);
});
