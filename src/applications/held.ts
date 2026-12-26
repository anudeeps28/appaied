import type { FormSession } from '../browser/index.ts';

/** Pages kept open for the person at once. The rest open again when they get to them. */
const MOST_HELD = 3;

/** `atSubmit`: the form's page the session had got to when everything was filled in, or null when it never got that far. */
export interface Kept { session: FormSession; atSubmit: number | null }

/** The pages that wait for the person, one for each application at most. */
export interface Held {
  get(id: string): Kept | undefined;
  /** Keeps this page. When there are too many, closes the oldest that `mayClose` allows. */
  keep(id: string, kept: Kept): void;
  forget(id: string): void;
  /** Closes the page and forgets it. */
  release(id: string): void;
}

export function createHeld(mayClose: (id: string) => boolean): Held {
  const all = new Map<string, Kept>();
  const release = (id: string): void => { void all.get(id)?.session.close(); all.delete(id); };
  return {
    get: id => all.get(id),
    keep(id, kept) {
      all.set(id, kept);
      // Never one that got to submit: that page is the only one that knows whether it went out.
      const spare = [...all].filter(([k, { atSubmit }]) => k !== id && atSubmit === null && mayClose(k)).map(([k]) => k);
      spare.slice(0, Math.max(0, all.size - MOST_HELD)).forEach(release);
    },
    forget: id => { all.delete(id); },
    release,
  };
}
