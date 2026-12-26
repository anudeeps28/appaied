import { asked, createLine, fingerprint, keysFrom, newPair, seal, unseal, type FromComputer, type FromPhone, type Line, type PushTarget, type Reply, type Welcome } from '../link/index.ts';
import type { AppView } from '../shared/index.ts';
import type { Bridge } from '../ui/index.ts';
import { ahead } from './ahead.ts';
import { keepView, lastView, nextNumber, type Known } from './store.ts';
import { mailbox } from './store-app.ts';

export type Status = 'connecting' | 'here' | 'away' | 'gone';
export interface Remote {
  bridge: Bridge;
  status(): Status;
  /** Taps that wait for the computer to come back. */
  waiting(): number;
  /** Why the computer refused a tap that had waited for it. */
  refused(): string;
  notifies(): boolean;
  allowPush(target: PushTarget): Promise<boolean>;
  again(): void;
  openInbox(): void;
  onChange(listener: () => void): () => void;
}

const REPLY_MS = 20_000;
const TYPING_MS = 700;
const NO_SIGNAL = 'Your phone has no connection right now. Try again in a moment.';
type Without<T> = T extends unknown ? Omit<T, 'n'> : never;

/** Everything the screens ask for goes to the computer at home, locked, and its answer comes back the same way. */
export async function createRemote(phone: Known): Promise<Remote> {
  const keys = await keysFrom(phone.code);
  let view = lastView();
  let notifies = false;
  let waiting = 0;
  let refused = '';
  let newest = 0;
  let toView: (view: AppView) => void = () => undefined;
  let toInbox: () => void = () => undefined;
  let listeners: (() => void)[] = [];
  const replies = new Map<number, (reply: Reply) => void>();
  const first: ((view: AppView) => void)[] = [];
  const tell = (): void => listeners.forEach(l => l());
  /** What the computer said last. Typing it doesn't know about yet goes on top, so a field never jumps back. */
  let base = view;
  const unsaved = new Map<string, unknown[]>();
  const show = (next: AppView | null): void => {
    base = next;
    if (!next) return;
    const top = [...unsaved.values()].reduce<AppView>((v, args) => ahead(v, 'edit', args), next);
    view = top;
    keepView(top);
    first.splice(0).forEach(done => done(top));
    toView(top);
  };

  let taking = Promise.resolve();
  const line: Line = createLine({
    url: mailbox(), keys, side: 'phone', onFull: () => { waiting = Math.max(0, waiting - 1); tell(); },
    onChange: () => { if (line.state() === 'open' && line.otherThere()) void say({ kind: 'hello' }); tell(); },
    onData: data => { taking = taking.then(async () => take(await unseal(keys, 'computer', data) as FromComputer)).catch(() => undefined); }, // Not from our computer, so not for us.
  });
  function take(message: FromComputer): void {
    if (message.kind === 'reply') {
      const { to, reply } = message;
      const waits = replies.get(to);
      if (waits) waits(reply);
      else if (!reply.ok) { refused = reply.error; tell(); } // Nobody waits for it any more, but the person should know.
      return;
    }
    if (message.kind !== 'view' || message.n <= newest) return;
    newest = message.n;
    notifies = message.notifies;
    waiting = 0;
    show(message.view);
    tell();
  }

  let saying: Promise<unknown> = Promise.resolve();
  /** Locks and sends in order. Returns the message's number, or null when there is no connection. */
  function say(message: Without<FromPhone>): Promise<number | null> {
    const sent = saying.then(async () => { const n = nextNumber(); return line.send(await seal(keys, 'phone', { n, ...message })) ? n : null; });
    saying = sent.catch(() => undefined);
    return sent;
  }

  async function ask(name: string, args: unknown[]): Promise<Reply> {
    refused = '';
    const app = view?.applications.find(a => a.id === args[0]);
    const seen = !app ? '' : name === 'submit' ? await fingerprint(app) : name === 'edit' || name === 'answer' ? await asked(app.answers, String(args[1])) : '';
    const n = await say({ kind: 'call', name, args, ...(seen ? { seen } : {}) });
    if (n === null) return { ok: false, error: NO_SIGNAL };
    if (!line.otherThere()) {
      waiting += 1;
      if (base) show(ahead(base, name, args));
      tell();
      return { ok: true };
    }
    return new Promise(resolve => {
      const done = (reply: Reply): void => { clearTimeout(limit); replies.delete(n); resolve(reply); };
      const limit = setTimeout(() => done({ ok: false, error: 'Your computer hasn’t answered yet. Look again in a moment before you repeat it.' }), REPLY_MS);
      replies.set(n, done);
    });
  }

  // Answers are saved on every letter. On a phone that would be a message per letter, so the last one goes after a short pause.
  const typed = new Map<string, { args: unknown[]; timer: ReturnType<typeof setTimeout>; done: (r: Reply) => void }>();
  function flush(): Promise<unknown> {
    const all = [...typed.values()];
    typed.clear();
    return Promise.all(all.map(async t => {
      clearTimeout(t.timer);
      const reply = await ask('edit', t.args);
      const key = `${t.args[0]} ${t.args[1]}`;
      if (unsaved.get(key) === t.args) { unsaved.delete(key); show(base); }
      t.done(reply);
    }));
  }
  function type(args: unknown[]): Promise<Reply> {
    const key = `${args[0]} ${args[1]}`;
    const old = typed.get(key);
    if (old) { clearTimeout(old.timer); old.done({ ok: true }); }
    unsaved.set(key, args);
    show(base); // So the buttons follow at once.
    return new Promise(done => { typed.set(key, { args, done, timer: setTimeout(() => void flush(), TYPING_MS) }); });
  }

  return {
    bridge: {
      phone: true,
      async call(name, args) {
        if (name === 'view') return { ok: true, data: view ?? await new Promise<AppView>(done => first.push(done)) };
        if (name === 'openInBrowser') {
          const url = view?.applications.find(a => a.id === args[0])?.job.url ?? '';
          if (/^https?:\/\//.test(url)) window.open(url, '_blank', 'noopener');
          return { ok: true, data: undefined };
        }
        if (name === 'edit') return await type(args) as { ok: true; data: unknown };
        if (typed.size) await flush();
        return await ask(name, args) as { ok: true; data: unknown };
      },
      onView: listener => { toView = listener; },
      onInbox: listener => { toInbox = listener; },
      onPicture: () => undefined,
    },
    status: () => (line.state() === 'gone' ? 'gone' : line.state() === 'connecting' ? 'connecting' : line.otherThere() ? 'here' : 'away'),
    waiting: () => waiting,
    refused: () => refused,
    notifies: () => notifies,
    allowPush: async target => await say({ kind: 'push', target }) !== null,
    again: () => line.again(),
    openInbox: () => toInbox(),
    onChange(listener) { listeners = [...listeners, listener]; return () => { listeners = listeners.filter(l => l !== listener); }; },
  };
}

/** Uses the code from the computer's screen once, and gets this phone a code of its own. */
export async function joinWith(code: string, name: string): Promise<Known> {
  const [keys, pair] = await Promise.all([keysFrom(code), newPair()]);
  return new Promise((resolve, reject) => {
    const end = (work: () => void): void => { clearTimeout(limit); line.close(); work(); };
    const limit = setTimeout(() => end(() => reject(new Error('Your computer didn’t answer. Check that AppAIed is open there and the code is still on the screen.'))), 30_000);
    let sent = false;
    let reading: Promise<unknown> = Promise.resolve();
    const line = createLine({
      url: mailbox(), keys, side: 'phone',
      onChange: () => {
        if (line.state() === 'gone') void reading.then(() => end(() => reject(new Error('That code was used or has run out. Get a new one in AppAIed on your computer.')))); // The answer may have come just before.
        else if (line.otherThere() && !sent) { sent = true; void seal(keys, 'phone', { n: nextNumber(), kind: 'join', name, key: pair.publicKey }).then(data => line.send(data)); }
      },
      onData: data => {
        reading = unseal(keys, 'computer', data).then(async m => {
          const message = m as FromComputer;
          if (message.kind !== 'welcome') return;
          const { code: mine, pushKey } = await pair.unseal(message.key, 'computer', message.box) as Welcome;
          end(() => resolve({ code: mine, pushKey }));
        }).catch(() => undefined);
      },
    });
  });
}
