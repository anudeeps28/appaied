import type { Answer, Application } from '../shared/index.ts';

/** Who wrote a message. It is part of the lock, so nobody can send one side its own messages back. */
export type Side = 'computer' | 'phone';
export type Bytes = Uint8Array<ArrayBuffer>;

/** Everything both sides work out from the one code they share. The mailbox only ever sees the room and the passes. */
export interface Keys { room: string; computerPass: string; phonePass: string; lock: CryptoKey }

const CODE_BYTES = 32;
const IV_BYTES = 12;
const MOST_BYTES = 8 * 1024 * 1024;
const utf8 = (text: string): Bytes => new TextEncoder().encode(text) as Bytes;
export const hex = (bytes: Bytes): string => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
export const digest = async (text: string): Promise<string> => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(text))));
const toText = (bytes: Bytes): string => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromText = (text: string): Bytes => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

export const newCode = (): string => toText(crypto.getRandomValues(new Uint8Array(CODE_BYTES)));
export const isCode = (text: string): boolean => /^[\w-]{43}$/.test(text);

export async function keysFrom(code: string): Promise<Keys> {
  if (!isCode(code)) throw new Error('That is not a code from AppAIed.');
  const base = await crypto.subtle.importKey('raw', fromText(code), 'HKDF', false, ['deriveBits', 'deriveKey']);
  const from = (info: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: utf8(`appaied phone v1 ${info}`) });
  const part = async (info: string): Promise<string> => hex(new Uint8Array(await crypto.subtle.deriveBits(from(info), base, 256)));
  const [room, computerPass, phonePass, lock] = await Promise.all([
    part('room'), part('computer pass'), part('phone pass'),
    crypto.subtle.deriveKey(from('lock'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
  ]);
  return { room, computerPass, phonePass, lock };
}

/** Stops at a limit, because a tiny message can unpack into one that fills the memory. */
async function through(bytes: Bytes, step: CompressionStream | DecompressionStream): Promise<Bytes> {
  let size = 0;
  const count = new TransformStream<Uint8Array, Uint8Array>({
    transform(part, out) {
      size += part.length;
      if (size > MOST_BYTES) throw new Error('That message is too big.');
      out.enqueue(part);
    },
  });
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(step).pipeThrough(count)).arrayBuffer());
}

/** Squeezes and locks one message. */
export async function seal(keys: Pick<Keys, 'lock'>, from: Side, message: unknown): Promise<Bytes> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const small = await through(utf8(JSON.stringify(message)), new CompressionStream('deflate-raw'));
  const locked = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8(from) }, keys.lock, small));
  const all = new Uint8Array(iv.length + locked.length);
  all.set(iv);
  all.set(locked, iv.length);
  return all;
}

/** Names a locked message, so the mailbox can say which one it kept. */
export const idOf = (data: Bytes): string => hex(data.slice(0, IV_BYTES));

/** Unlocks one message. Fails when it was changed, or was not written by `from`. */
export async function unseal(keys: Pick<Keys, 'lock'>, from: Side, data: ArrayBuffer): Promise<unknown> {
  const all = new Uint8Array(data);
  const small = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, IV_BYTES), additionalData: utf8(from) }, keys.lock, all.slice(IV_BYTES));
  return JSON.parse(new TextDecoder().decode(await through(new Uint8Array(small), new DecompressionStream('deflate-raw'))));
}

/** A lock only two devices know, even when someone else has the code from the screen and listens in. Used once. */
export interface Pair { publicKey: string; seal(theirKey: string, from: Side, message: unknown): Promise<string>; unseal(theirKey: string, from: Side, box: string): Promise<unknown> }
const CURVE = { name: 'ECDH', namedCurve: 'P-256' };
export async function newPair(): Promise<Pair> {
  const mine = await crypto.subtle.generateKey(CURVE, false, ['deriveBits']);
  const lockWith = async (theirKey: string): Promise<Pick<Keys, 'lock'>> => {
    const theirs = await crypto.subtle.importKey('raw', fromText(theirKey), CURVE, false, []);
    const base = await crypto.subtle.importKey('raw', await crypto.subtle.deriveBits({ name: 'ECDH', public: theirs }, mine.privateKey, 256), 'HKDF', false, ['deriveKey']);
    return { lock: await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: utf8('appaied phone v1 welcome') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']) };
  };
  return {
    publicKey: toText(new Uint8Array(await crypto.subtle.exportKey('raw', mine.publicKey))),
    seal: async (theirKey, from, message) => toText(await seal(await lockWith(theirKey), from, message)),
    unseal: async (theirKey, from, box) => unseal(await lockWith(theirKey), from, fromText(box).buffer),
  };
}

/** Stands for exactly what someone looked at before they pressed Submit: every question, answer and agreement, and the resume. */
export const fingerprint = (app: Pick<Application, 'answers' | 'resumeAt'>): Promise<string> =>
  digest(JSON.stringify([app.resumeAt, app.answers.map(a => [a.step, a.key, a.label, a.text, a.value])]));
/** Stands for one question as it was worded when someone answered it. Empty when it isn't on the form. */
export async function asked(answers: Answer[], key: string): Promise<string> {
  const answer = answers.find(a => `${a.step}/${a.key}` === key);
  return answer ? digest(JSON.stringify([key, answer.label, answer.text])) : '';
}
