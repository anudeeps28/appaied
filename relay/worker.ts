/**
 * The mailbox between a phone and the computer at home. It passes locked messages on and can't read them.
 * A room is one phone and one computer. Taps wait here while the computer is away. Nothing else is kept.
 */
import { DurableObject } from 'cloudflare:workers';
import { notify, readAsk, type NotifyKeys } from './notify.ts';

interface Env extends NotifyKeys { ROOMS: DurableObjectNamespace<Room>; ASSETS?: Fetcher; TRIES?: Limit; NEW_ROOMS?: Limit; /** For tests. */ QUIET_MS?: string }
interface Limit { limit(o: { key: string }): Promise<{ success: boolean }> }
type Side = 'computer' | 'phone';

const MOST_BYTES = 4 * 1024 * 1024;
const MOST_WAITING = 100;
const MOST_TAP_BYTES = 32 * 1024;
const MOST_WAITING_BYTES = 1024 * 1024; // All of them together.
const MOST_A_MINUTE = 300;
const MOST_NEWS_AN_HOUR = 20;
const WAIT_MS = 24 * 60 * 60 * 1000;
const UNUSED_MS = 60 * 24 * 60 * 60 * 1000;
const GONE = 4404;
const REPLACED = 4409;
/** A computer pings every 50 seconds. One that fell asleep says no goodbye, so silence has to count as one. */
const QUIET_MS = 75_000;
const ID_BYTES = 12;
const HEX = /^[0-9a-f]{64}$/;

const hex = (bytes: Uint8Array): string => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
const digest = async (text: string): Promise<string> => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));

/** One home or phone. With the newer addresses everyone gets billions, so there only the first half counts. */
function sender(request: Request): string {
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  if (!ip.includes(':')) return ip;
  const [start = '', end = ''] = ip.split('::');
  const [a, b] = [start.split(':').filter(Boolean), end.split(':').filter(Boolean)];
  return [...a, ...Array<string>(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b].slice(0, 4).join(':');
}
const within = async (limit: Limit | undefined, request: Request): Promise<boolean> => (await limit?.limit({ key: sender(request) }))?.success ?? true;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const room = /^\/room\/([0-9a-f]{64})$/.exec(new URL(request.url).pathname)?.[1];
    if (!room) return env.ASSETS?.fetch(request) ?? new Response('Not found.', { status: 404 });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Not a page.', { status: 426 });
    if (!await within(env.TRIES, request)) return new Response('Too many tries.', { status: 429 });
    return env.ROOMS.get(env.ROOMS.idFromName(room)).fetch(request);
  },
};

export class Room extends DurableObject<Env> {
  minute = 0;
  count = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  setUp(): void {
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS room (computer TEXT NOT NULL, phone TEXT NOT NULL)');
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS waiting (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, data BLOB NOT NULL)');
  }

  /** The digests of the two passes, or null for a room no computer has opened. */
  passes(): { computer: string; phone: string } | null {
    const { sql } = this.ctx.storage;
    if (sql.exec("SELECT name FROM sqlite_master WHERE name = 'room'").toArray().length === 0) return null;
    return sql.exec<{ computer: string; phone: string }>('SELECT computer, phone FROM room').toArray()[0] ?? null;
  }

  async fetch(request: Request): Promise<Response> {
    const [name, side, pass, phoneDigest] = (request.headers.get('Sec-WebSocket-Protocol') ?? '').split(',').map(s => s.trim());
    if (name !== 'appaied' || (side !== 'computer' && side !== 'phone') || !pass || !HEX.test(pass)) return new Response('Not allowed.', { status: 403 });
    const mine = await digest(pass);
    const known = this.passes();
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    const answer = new Response(null, { status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': 'appaied' } });

    if (known ? known[side] !== mine : side === 'phone' || !phoneDigest) {
      server.accept();
      server.close(GONE, 'gone');
      return answer;
    }
    if (side === 'computer') {
      if (!known) {
        if (!phoneDigest || !HEX.test(phoneDigest)) return new Response('Not allowed.', { status: 403 });
        if (!await within(this.env.NEW_ROOMS, request)) return new Response('Too many tries.', { status: 429 });
        this.setUp();
        this.ctx.storage.sql.exec('INSERT INTO room VALUES (?, ?)', mine, phoneDigest);
      }
      await this.ctx.storage.put('usedAt', Date.now());
      this.ctx.getWebSockets('computer').forEach(old => this.end(old, REPLACED, 'replaced'));
    }
    this.ctx.acceptWebSocket(server, [side]);
    server.serializeAttachment(Date.now());
    const other = side === 'computer' ? 'phone' : 'computer';
    if (side === 'phone') this.dropQuiet();
    const others = this.live(other);
    server.send(others.length > 0 ? 'there' : 'away');
    others.forEach(s => s.send('there'));
    if (side === 'computer') { this.handOver(server); await this.ctx.storage.setAlarm(Date.now() + UNUSED_MS); }
    return answer;
  }

  live(side: Side, but?: WebSocket): WebSocket[] {
    return this.ctx.getWebSockets(side).filter(s => s !== but && s.readyState === WebSocket.OPEN);
  }

  /** Said in words too: a close can take a while to arrive. */
  end(ws: WebSocket, code: number, word: string): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    ws.send(word);
    ws.close(code, word);
  }

  /** Lets go of computers that stopped answering, and tells the phone. */
  dropQuiet(): void {
    const since = Date.now() - Number(this.env.QUIET_MS ?? QUIET_MS);
    const quiet = this.live('computer').filter(s => Math.max(this.ctx.getWebSocketAutoResponseTimestamp(s)?.getTime() ?? 0, Number(s.deserializeAttachment())) < since);
    quiet.forEach(s => this.end(s, 1001, 'quiet'));
    if (quiet.length > 0 && this.live('computer').length === 0) this.live('phone').forEach(s => s.send('away'));
  }

  /** The taps that are still young enough to count. */
  fresh(): { at: number; data: ArrayBuffer }[] {
    return this.ctx.storage.sql.exec<{ at: number; data: ArrayBuffer }>('SELECT at, data FROM waiting WHERE at > ? ORDER BY id', Date.now() - WAIT_MS).toArray();
  }
  keep(at: number, data: ArrayBuffer): void { this.ctx.storage.sql.exec('INSERT INTO waiting (at, data) VALUES (?, ?)', at, data); }

  /** Gives the computer the taps that waited for it. */
  handOver(computer?: WebSocket): void {
    const { sql } = this.ctx.storage;
    if (computer) for (const { data } of this.fresh()) computer.send(data);
    sql.exec('DELETE FROM waiting');
  }

  tooMany(): boolean {
    const now = Math.floor(Date.now() / 60_000);
    if (now !== this.minute) { this.minute = now; this.count = 0; }
    this.count += 1;
    return this.count > MOST_A_MINUTE;
  }

  /** Written down, because everything in memory goes when the room falls asleep. */
  async mayTell(): Promise<boolean> {
    const news = (await this.ctx.storage.get<number[]>('news') ?? []).filter(at => at > Date.now() - 60 * 60 * 1000);
    if (news.length >= MOST_NEWS_AN_HOUR) return false;
    await this.ctx.storage.put('news', [...news, Date.now()]);
    return true;
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const side = this.ctx.getTags(ws)[0];
    if (this.tooMany()) { ws.close(1008, 'too many'); return; }
    if (typeof message === 'string') {
      if (side !== 'computer') return;
      if (message === 'forget') { await this.forget(); return; }
      const ask = readAsk(message);
      if (!ask) return;
      if (!await this.mayTell()) { ws.send('notified failed'); return; }
      const told = await notify(ask, this.env);
      if (ws.readyState === WebSocket.OPEN) ws.send(`notified ${told}`);
      return;
    }
    if (message.byteLength > MOST_BYTES) { ws.close(1009, 'too big'); return; }
    if (side === 'phone') this.dropQuiet();
    const to = this.live(side === 'computer' ? 'phone' : 'computer');
    to.forEach(s => s.send(message));
    if (to.length > 0 || side === 'computer') return;
    const { sql } = this.ctx.storage;
    sql.exec('DELETE FROM waiting WHERE at <= ?', Date.now() - WAIT_MS);
    const { n, size } = sql.exec<{ n: number; size: number }>('SELECT COUNT(*) AS n, COALESCE(SUM(LENGTH(data)), 0) AS size FROM waiting').one();
    if (n >= MOST_WAITING || message.byteLength > MOST_TAP_BYTES || size + message.byteLength > MOST_WAITING_BYTES) { ws.send('full'); return; }
    this.keep(Date.now(), message);
    ws.send(`kept ${hex(new Uint8Array(message.slice(0, ID_BYTES)))}`);
    if (n === 0) await this.ctx.storage.setAlarm(Date.now() + WAIT_MS);
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const side = this.ctx.getTags(ws)[0] as Side;
    if (this.live(side, ws).length === 0) this.live(side === 'computer' ? 'phone' : 'computer').forEach(s => s.send('away'));
  }
  async webSocketError(ws: WebSocket): Promise<void> { await this.webSocketClose(ws); }

  /** Taps nobody fetched go after a day, and rooms nobody uses after two months. */
  async alarm(): Promise<void> {
    if (!this.passes()) return;
    const young = this.fresh();
    this.handOver();
    young.forEach(({ at, data }) => this.keep(at, data));
    if (this.live('computer').length > 0) await this.ctx.storage.put('usedAt', Date.now());
    const until = (await this.ctx.storage.get<number>('usedAt') ?? Date.now()) + UNUSED_MS;
    if (until <= Date.now()) await this.forget();
    else await this.ctx.storage.setAlarm(Math.min(until, young[0] ? young[0].at + WAIT_MS : until));
  }

  async forget(): Promise<void> {
    const all = this.ctx.getWebSockets();
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    all.forEach(s => this.end(s, GONE, 'gone'));
  }
}
