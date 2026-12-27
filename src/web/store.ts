import type { AppView } from '../shared/index.ts';

/** What this phone keeps: its own code, and the last screens it saw. */
export interface Known { code: string; pushKey: string }
const KNOWN = 'appaied.phone';
const VIEW = 'appaied.view';
const COUNT = 'appaied.count';
const read = <T>(key: string): T | null => { try { return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null; } catch { return null; } };

export const known = (): Known | null => read<Known>(KNOWN);
export const keepKnown = (k: Known): void => localStorage.setItem(KNOWN, JSON.stringify(k));
export const lastView = (): AppView | null => read<AppView>(VIEW);
export const keepView = (view: AppView): void => { try { localStorage.setItem(VIEW, JSON.stringify(view)); } catch { localStorage.removeItem(VIEW); } }; // Too big to keep is no problem.
export const forgetView = (): void => localStorage.removeItem(VIEW);
export const forgetAll = (): void => { [KNOWN, VIEW, COUNT].forEach(k => localStorage.removeItem(k)); };

/** The next message number. It only goes up, also after the app was closed. */
export function nextNumber(): number {
  const n = Math.max((read<number>(COUNT) ?? 0) + 1, Date.now());
  localStorage.setItem(COUNT, JSON.stringify(n));
  return n;
}
