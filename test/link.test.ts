import { afterAll, beforeAll, expect, it } from 'vitest';
import { createLine, keysFrom, newCode, seal, unseal, type Keys, type Line, type Side } from '../src/link/index.ts';
import { startMailbox } from './mailbox.ts';

let box: Awaited<ReturnType<typeof startMailbox>>;
let lines: Line[] = [];
beforeAll(async () => { box = await startMailbox(); });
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
