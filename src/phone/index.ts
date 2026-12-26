import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { encode } from 'uqr';
import { ALLOWED, asked, createLine, fingerprint, keysFrom, newCode, newPair, PHONE_SETTINGS, seal, unseal, VERSION, type FromComputer, type Line, type PushTarget, type Reply, type Welcome } from '../link/index.ts';
import { openDoc, type AppView, type Cipher, type Log, type PhonesView } from '../shared/index.ts';
import { fromPhone, isPublic, type Message } from './check.ts';
import { newPushKeys, sendPush, type PushKeys } from './push.ts';
import { forPhone } from './view.ts';

const CONNECT_MS = 10 * 60 * 1000;
const MOST_PHONES = 5;
const OLDEST_MS = 25 * 60 * 60 * 1000;
const VIEW_EVERY_MS = 1000;
/** Google's service sometimes says it doesn't know a phone, and takes the same message seconds later. Only a phone that stays unknown is dropped. */
const PUSH_WAITS_MS = [5000, 20_000, 60_000];
/** These take minutes, and other taps must not wait for them. */
const LONG = ['checkNow', 'search'];

interface Phone { id: string; name: string; code: string; addedAt: number; seenAt: number | null; last: number; target: PushTarget | null }
interface PhoneData { phones: Phone[]; pushKeys: PushKeys | null; /** Disconnected while offline, so the mailbox still has to be told. */ leaving: string[] }
interface Joined { line: Line; send(message: Omit<FromComputer, 'n'>): Promise<void>; viewed: string }

export interface Phones {
  view(): PhonesView;
  /** Shows a code to scan, for ten minutes. */
  connect(): Promise<void>;
  stopConnecting(): void;
  disconnect(id: string): void;
  /** Something on the screens changed. */
  changed(): void;
  notify(news: { title: string; body: string }): Promise<void>;
  /** The computer woke up, so old connections are dead. */
  again(): void;
  start(): void;
  stop(): void;
  onChange(listener: () => void): void;
}

/** Lets the person's own phones use the app from anywhere. The phone asks; this computer decides and does the work. */
export function createPhones(options: {
  dir: string; cipher: Cipher; log: Log;
  /** The mailbox's address, or empty in a build without one. */
  url: string;
  look(): AppView;
  run(name: string, args: unknown[]): Promise<Reply>;
  push?: typeof sendPush;
  pushWaits?: number[];
}): Phones {
  const { url, log } = options;
  const doc = openDoc<PhoneData>(join(options.dir, 'phones.bin'), options.cipher, { phones: [], pushKeys: null, leaving: [] }, error => log.write({ step: 'phones_unreadable', error }));
  let listeners: (() => void)[] = [];
  let joined: ReadonlyMap<string, Joined> = new Map();
  let connecting: (NonNullable<PhonesView['connecting']> & { taken: boolean; end(): void }) | null = null;
  let timer: NodeJS.Timeout | null = null;
  let sentAt = 0;
  let count = 0;
  let stopped = false;
  const leavers = new Set<Joined>();
  const tell = (): void => listeners.forEach(l => l());
  const phoneOf = (id: string): Phone | undefined => doc.get().phones.find(p => p.id === id);
  const patch = (id: string, change: Partial<Phone>): void => { doc.update(d => ({ ...d, phones: d.phones.map(p => (p.id === id ? { ...p, ...change } : p)) })); };
  const next = (): number => { count = Math.max(count + 1, Date.now()); return count; };

  /** One connection. Messages are handled one at a time, in the order they came. */
  async function open(code: string, take: (message: Message, line: Joined) => Promise<void>, onChange: () => void, onlyKnown = false): Promise<Joined> {
    const keys = await keysFrom(code);
    let queue = Promise.resolve();
    const inOrder = (work: () => Promise<void>): Promise<void> => {
      queue = queue.then(work).catch(error => log.write({ step: 'phone_message', error }));
      return queue;
    };
    let sending = Promise.resolve();
    const me: Joined = {
      viewed: '',
      line: createLine({ url, keys, side: 'computer', onlyKnown, onChange, onData: data => void inOrder(async () => take(fromPhone(await unseal(keys, 'phone', data)), me)) }),
      send: message => {
        sending = sending.then(async () => { me.line.send(await seal(keys, 'computer', { n: next(), ...message })); }).catch(error => log.write({ step: 'phone_send', error }));
        return sending;
      },
    };
    return me;
  }

  async function show(id: string, me: Joined, always = false): Promise<void> {
    const phone = phoneOf(id);
    if (!phone || !me.line.otherThere()) return;
    const view = forPhone(options.look());
    const text = JSON.stringify([view, phone.target !== null]);
    if (!always && text === me.viewed) return;
    me.viewed = text;
    await me.send({ kind: 'view', version: VERSION, view, notifies: phone.target !== null } as Omit<FromComputer, 'n'>);
  }

  async function answer(message: Extract<Message, { kind: 'call' }>): Promise<Reply> {
    const { name, args, seen } = message;
    if (!ALLOWED.includes(name)) return { ok: false, error: 'That can only be done on your computer.' };
    if (name === 'changeSettings' && Object.keys(args[0] ?? {}).some(k => !PHONE_SETTINGS.includes(k))) return { ok: false, error: 'That can only be changed on your computer.' };
    if (name === 'submit') {
      const app = options.look().applications.find(a => a.id === args[0]);
      // Only what was on the phone's screen may go out, even if the tap waited for hours.
      if (!app || seen !== await fingerprint(app)) return { ok: false, error: 'This application changed after you looked at it, so I didn’t send it. Please check it again.' };
    }
    if (name === 'edit' || name === 'answer') {
      const app = options.look().applications.find(a => a.id === args[0]);
      if (!app || !seen || seen !== await asked(app.answers, String(args[1]))) return { ok: false, error: 'That question changed after you looked at it, so I left your answer out. Please check it again.' };
    }
    if (name === 'applyToLink' && !await isPublic(args[0])) return { ok: false, error: 'I can’t open that link. Check it, or try it on your computer.' };
    if (LONG.includes(name)) { void options.run(name, args); return { ok: true }; } // The screens show how it goes.
    const reply = await options.run(name, args);
    return reply.ok ? { ok: true } : reply;
  }

  async function take(id: string, message: Message, me: Joined): Promise<void> {
    const phone = phoneOf(id);
    if (!phone || message.n <= phone.last) return;
    // Written down before anything is done, so a message can never count twice.
    patch(id, { last: message.n, seenAt: Date.now() });
    if (message.kind === 'hello') { await show(id, me, true); return; }
    if (message.kind === 'push') { patch(id, { target: message.target }); await show(id, me); tell(); return; }
    if (message.kind !== 'call') return;
    const reply: Reply = message.n < Date.now() - OLDEST_MS ? { ok: false, error: 'That tap was more than a day old, so I left it.' } : await answer(message);
    log.write({ step: 'phone_call', note: `${message.name} ${reply.ok ? 'done' : 'refused'}` });
    await show(id, me);
    await me.send({ kind: 'reply', to: message.n, reply } as Omit<FromComputer, 'n'>);
  }

  async function join1(phone: Phone): Promise<void> {
    const me = await open(phone.code, (message, line) => take(phone.id, message, line), () => {
      if (joined.get(phone.id)?.line.otherThere() === false) patch(phone.id, { seenAt: Date.now() });
      tell();
    });
    if (stopped || !phoneOf(phone.id)) { me.line.close(); return; }
    joined = new Map([...joined, [phone.id, me]]);
  }

  /** Tells the mailbox to close a room for good, now or as soon as it can be reached. */
  async function leave(code: string, known?: Joined): Promise<void> {
    doc.update(d => ({ ...d, leaving: [...new Set([...d.leaving, code])] }));
    known?.line.forget();
    known?.line.close(); // From here on nothing that comes in through this code is listened to.
    if (stopped) return;
    const me: Joined = await open(code, async () => undefined, () => {
      if (me.line.state() === 'open') me.line.forget();
      // Only the mailbox's own word counts. What was sent over a dead connection never arrived.
      if (me.line.state() === 'gone') { me.line.close(); leavers.delete(me); doc.update(d => ({ ...d, leaving: d.leaving.filter(c => c !== code) })); }
    }, true);
    if (stopped) me.line.close();
    else leavers.add(me);
  }

  function pushKeys(): PushKeys {
    const known = doc.get().pushKeys;
    if (known) return known;
    const fresh = newPushKeys();
    doc.update(d => ({ ...d, pushKeys: fresh }));
    return fresh;
  }

  /** A phone that read the code gets a code of its own, so the one on the screen soon opens nothing. */
  async function welcome(message: Message, me: Joined, code: string): Promise<void> {
    // One phone per code, and only while the code is on the screen.
    if (message.kind !== 'join' || !connecting?.link.endsWith(code) || connecting.taken || doc.get().phones.length >= MOST_PHONES) return;
    connecting = { ...connecting, taken: true };
    const pair = await newPair();
    const phone: Phone = { id: randomUUID(), name: message.name, code: newCode(), addedAt: Date.now(), seenAt: null, last: 0, target: null };
    doc.update(d => ({ ...d, phones: [...d.phones, phone] }));
    await join1(phone);
    for (let i = 0; i < 100 && joined.get(phone.id)?.line.state() !== 'open'; i += 1) await new Promise(r => setTimeout(r, 100));
    const mine: Welcome = { code: phone.code, pushKey: pushKeys().publicKey };
    await me.send({ kind: 'welcome', key: pair.publicKey, box: await pair.seal(message.key, 'computer', mine) } as Omit<FromComputer, 'n'>);
    if (connecting?.link.endsWith(code)) connecting.end();
    log.write({ step: 'phone_added' });
    tell();
  }

  /** A browser gets the news itself, locked for it. A store app gets one fixed sentence through the mailbox. */
  async function tellPhone(id: string, target: PushTarget, news: { title: string; body: string }, keys: PushKeys): Promise<string> {
    return 'token' in target ? await joined.get(id)?.line.notify(target) ?? 'failed' : (options.push ?? sendPush)(target, news, keys);
  }

  const showAll = (): void => { timer = null; sentAt = Date.now(); for (const [id, me] of joined) void show(id, me); };

  return {
    view: () => ({
      possible: url !== '',
      connecting: connecting && { link: connecting.link, picture: connecting.picture, size: connecting.size, until: connecting.until, ready: connecting.ready },
      phones: doc.get().phones.map(p => ({ id: p.id, name: p.name, addedAt: p.addedAt, seenAt: p.seenAt, here: joined.get(p.id)?.line.otherThere() ?? false, notifies: p.target !== null })),
    }),
    async connect() {
      if (!url) throw new Error('This version can’t connect to a phone.');
      if (doc.get().phones.length >= MOST_PHONES) throw new Error(`You can connect ${MOST_PHONES} phones. Disconnect one first.`);
      connecting?.end();
      const code = newCode();
      const me = await open(code, (message, line) => welcome(message, line, code), () => {
        if (connecting?.link.endsWith(code)) connecting = { ...connecting, ready: me.line.state() === 'open' };
        tell();
      });
      const link = `${url}/#${code}`;
      const { data, size } = encode(link, { ecc: 'M', border: 2 });
      const picture = data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : []))).join('');
      const limit = setTimeout(() => { connecting?.end(); }, CONNECT_MS);
      const end = (): void => { clearTimeout(limit); if (connecting?.link === link) connecting = null; void leave(code, me); tell(); };
      connecting = { link, picture, size, until: Date.now() + CONNECT_MS, ready: me.line.state() === 'open', taken: false, end };
      tell();
    },
    stopConnecting: () => connecting?.end(),
    disconnect(id) {
      const phone = phoneOf(id);
      if (!phone) return;
      const me = joined.get(id);
      doc.update(d => ({ ...d, phones: d.phones.filter(p => p.id !== id) }));
      joined = new Map([...joined].filter(([k]) => k !== id));
      void leave(phone.code, me);
      log.write({ step: 'phone_removed' });
      tell();
    },
    changed() {
      if (timer || ![...joined.values()].some(me => me.line.otherThere())) return;
      timer = setTimeout(showAll, Math.max(0, sentAt + VIEW_EVERY_MS - Date.now()));
    },
    async notify(news) {
      const keys = doc.get().pushKeys;
      if (!keys) return;
      await Promise.all(doc.get().phones.map(async ({ id, target }) => {
        if (!target) return;
        for (const wait of [0, ...(options.pushWaits ?? PUSH_WAITS_MS)]) {
          if (wait) await new Promise(r => setTimeout(r, wait));
          const now = phoneOf(id)?.target; // The phone may have made a new address by now.
          if (stopped || !now) return;
          const result = await tellPhone(id, now, news, keys).catch(error => { log.write({ step: 'phone_push', error }); return 'failed' as const; });
          log.write({ step: 'phone_push', note: result });
          if (!result.startsWith('gone')) return;
        }
        patch(id, { target: null });
        tell();
      }));
    },
    again: () => [...joined.values(), ...leavers].forEach(me => me.line.again()),
    start() {
      if (!url) return;
      doc.get().phones.forEach(p => void join1(p));
      doc.get().leaving.forEach(code => void leave(code));
    },
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      connecting?.end();
      [...joined.values(), ...leavers].forEach(me => me.line.close());
    },
    onChange(listener) { listeners = [...listeners, listener]; },
  };
}
