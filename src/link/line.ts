import { digest, type Bytes, type Keys, type Side } from './locked.ts';
import type { AppTarget } from './messages.ts';

/** `gone`: the mailbox no longer knows this pair, because the phone was disconnected. */
export type LineState = 'connecting' | 'open' | 'gone';
export interface Line {
  send(data: Bytes): boolean;
  /** Computer only: closes the room for good, for both sides. */
  forget(): boolean;
  /** Computer only: the mailbox tells a store app that something needs the person. */
  notify(target: AppTarget): Promise<'sent' | 'gone' | 'failed'>;
  state(): LineState;
  otherThere(): boolean;
  /** Connects again at once, for example after the computer slept. */
  again(): void;
  close(): void;
}

const GONE = 4404;
/** Another computer took this one's place, for example a new one that got a copy of the old one's files. */
const REPLACED = 4409;
const REPLACED_WAIT_MS = 15 * 60_000;
const STEADY_MS = 60_000;
const PING_MS = 50_000;
const ANSWER_MS = 10_000;
const FIRST_WAIT_MS = 1000;
const LONGEST_WAIT_MS = 60_000;
const NOTIFY_MS = 25_000;
type Told = 'sent' | 'gone' | 'failed';

/** One side's connection to the mailbox. It comes back by itself after a break, with longer and longer waits. */
export function createLine(options: { url: string; keys: Keys; side: Side; onData: (data: ArrayBuffer) => void; onChange: () => void; onFull?: () => void; /** The mailbox keeps this message until the computer is back. */ onKept?: (id: string) => void; /** Never opens a new room, only one that is there. */ onlyKnown?: boolean }): Line {
  const { keys, side } = options;
  let state: LineState = 'connecting';
  let there = false;
  let socket: WebSocket | null = null;
  let closed = false;
  let wait = FIRST_WAIT_MS;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let ping: ReturnType<typeof setInterval> | undefined;
  let answer: ReturnType<typeof setTimeout> | undefined;
  let steady: ReturnType<typeof setTimeout> | undefined;
  /** The mailbox answers in order. */
  let asked: ((told: Told) => void)[] = [];

  const set = (next: LineState, other: boolean): void => {
    if (state === next && there === other) return;
    state = next;
    there = other;
    options.onChange();
  };
  const quiet = (): void => { clearInterval(ping); clearTimeout(answer); clearTimeout(retry); clearTimeout(steady); };

  function lost(code: number): void {
    quiet();
    socket = null;
    asked.splice(0).forEach(done => done('failed'));
    if (closed) return;
    if (code === GONE) { set('gone', false); return; }
    set('connecting', false);
    if (code === REPLACED) wait = REPLACED_WAIT_MS; // Coming straight back would push the other one out, forever.
    retry = setTimeout(() => void start(), wait * (0.75 + Math.random() / 2));
    wait = Math.min(wait * 2, LONGEST_WAIT_MS);
  }

  let round = 0;
  async function start(): Promise<void> {
    quiet();
    const mineRound = ++round;
    // The passes travel as a header, because addresses end up in logs.
    const passes = side === 'computer' && !options.onlyKnown ? [keys.computerPass, await digest(keys.phonePass)] : [side === 'computer' ? keys.computerPass : keys.phonePass];
    if (closed || mineRound !== round) return;
    const mine = new WebSocket(`${options.url.replace(/^http/, 'ws')}/room/${keys.room}`, ['appaied', side, ...passes]);
    mine.binaryType = 'arraybuffer';
    socket = mine;
    const end = (code: number): void => { if (socket === mine) lost(code); };
    const check = (): void => {
      if (mine.readyState !== WebSocket.OPEN) return;
      mine.send('ping');
      clearTimeout(answer);
      answer = setTimeout(() => { end(0); mine.close(); }, ANSWER_MS); // A dead line can look open for minutes.
    };
    mine.onopen = () => { steady = setTimeout(() => { wait = FIRST_WAIT_MS; }, STEADY_MS); ping = setInterval(check, PING_MS); };
    mine.onclose = ({ code }) => end(code);
    mine.onerror = () => undefined; // onclose follows.
    mine.onmessage = ({ data }) => {
      if (socket !== mine) return;
      if (data instanceof ArrayBuffer) options.onData(data);
      else if (data === 'pong') clearTimeout(answer);
      else if (data === 'full') options.onFull?.();
      else if (data.startsWith('notified ')) asked.shift()?.(data === 'notified sent' ? 'sent' : data === 'notified gone' ? 'gone' : 'failed');
      else if (data === 'gone' || data === 'replaced' || data === 'quiet') { end(data === 'gone' ? GONE : data === 'replaced' ? REPLACED : 0); mine.close(); }
      else if (data.startsWith('kept ')) options.onKept?.(data.slice(5));
      else if (data === 'there' || data === 'away') set('open', data === 'there'); // Anything else is from a newer mailbox.
    };
  }
  void start();

  const say = (data: Bytes | string): boolean => {
    if (socket?.readyState !== WebSocket.OPEN) return false;
    socket.send(data);
    return true;
  };
  return {
    send: say,
    forget: () => say('forget'),
    notify: ({ service, token }) => new Promise(done => {
      if (!say(`notify ${service} ${token}`)) { done('failed'); return; }
      asked = [...asked, done];
      setTimeout(() => done('failed'), NOTIFY_MS); // Its place in the row stays, so a late answer reaches the right one.
    }),
    state: () => state,
    otherThere: () => there,
    again() {
      if (closed || state === 'gone') return;
      wait = FIRST_WAIT_MS;
      const old = socket;
      asked.splice(0).forEach(done => done('failed'));
      socket = null;
      old?.close();
      set('connecting', false);
      void start();
    },
    close() { closed = true; quiet(); socket?.close(); socket = null; },
  };
}
