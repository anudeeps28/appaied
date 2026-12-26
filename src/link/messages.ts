import type { Api, AppView, Settings } from '../shared/index.ts';

export type Reply = { ok: true; data?: unknown } | { ok: false; error: string };
/** Where a phone's own notification service takes messages for it: a browser's address, or a store app's. */
export interface WebTarget { endpoint: string; keys: { p256dh: string; auth: string } }
export interface AppTarget { service: 'apple' | 'google'; token: string }
export type PushTarget = WebTarget | AppTarget;

/**
 * The page, the store apps and the computer all update on their own time, so new things in a message are optional and nothing old is
 * taken away. When that can't be done, this goes up, and the older side tells the person to update.
 */
export const VERSION = 1;
/** The oldest computer this page still understands. */
export const OLDEST = 1;

export interface Welcome { code: string; pushKey: string }

/** `n` only ever goes up, so a message can't be used twice. */
export type FromPhone = { n: number } & (
  | { kind: 'join'; name: string; key: string }
  | { kind: 'hello' }
  | { kind: 'call'; name: string; args: unknown[]; seen?: string }
  | { kind: 'push'; target: PushTarget });

export type FromComputer = { n: number } & (
  | { kind: 'welcome'; key: string; /** The phone's own `Welcome`, locked for that phone alone. */ box: string }
  | { kind: 'view'; version: number; view: AppView; notifies: boolean }
  | { kind: 'reply'; to: number; reply: Reply });

/** All a phone may ask for. Signing in, files, setup and connecting phones stay on the computer. */
export const ALLOWED: readonly string[] = [
  'checkNow', 'search', 'applyToLink', 'applyTo', 'skipJob', 'undoJob', 'answer', 'edit', 'submit', 'drop', 'undoDrop',
  'retry', 'markSent', 'setOutcome', 'pause', 'changeAnswer', 'changeSettings',
] satisfies (keyof Api)[];

export const PHONE_SETTINGS: readonly string[] = ['want', 'dailyLimit', 'checksOn', 'coverLetterStyle'] satisfies (keyof Settings)[];
