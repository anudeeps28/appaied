import type { FormSession } from './session.ts';

/** Longer than any step takes on a slow site. After this the page has stopped answering, and waiting on would hold up everything else. */
export const STEP_MS = 180_000;
/** A whole search, which reads many pages. */
export const VISIT_MS = 600_000;
const CLOSE_MS = 5000;

export class StoppedAnswering extends Error {
  constructor() { super('The page stopped answering.'); }
}

/** Gives up on `work` after `ms`, and calls `onLate` when it does. */
export async function within<T>(ms: number, work: Promise<T>, onLate: () => void = () => undefined): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_resolve, reject) => { timer = setTimeout(() => { onLate(); reject(new StoppedAnswering()); }, ms); });
  work.catch(() => undefined); // It may still fail once nobody waits for it.
  try { return await Promise.race([work, late]); } finally { clearTimeout(timer); }
}

/** Closes without ever holding anything up. */
export const closeSoon = (target: { close(): Promise<void> }): Promise<void> => within(CLOSE_MS, target.close()).catch(() => undefined);

/** The same session, in which no step can take forever. Once one did, the page is closed and nothing more is done on it, above all no submit. */
export function limited(session: FormSession, stepMs = STEP_MS): FormSession {
  let over = false;
  const close = (): Promise<void> => closeSoon(session);
  const step = <T>(work: () => Promise<T>): Promise<T> => {
    if (over) return Promise.reject(new StoppedAnswering());
    return within(stepMs, work(), () => { over = true; void close(); });
  };
  return {
    read: () => step(session.read),
    peek: () => step(session.peek),
    fill: (field, value) => step(() => session.fill(field, value)),
    clear: field => step(() => session.clear(field)),
    next: () => step(session.next),
    submit: ({ afterHuman, onPress }) => step(() => session.submit({ afterHuman, onPress() { if (over) throw new StoppedAnswering(); onPress(); } })),
    confirmed: () => step(session.confirmed),
    about: () => step(session.about),
    show: () => step(session.show),
    isOpen: () => !over && session.isOpen(),
    url: session.url,
    picture: session.picture,
    close,
  };
}
