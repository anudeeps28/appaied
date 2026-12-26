import type { Api, AppView } from '../shared/index.ts';

/** What carries requests to the app: Electron's own channel in the window, the mailbox on a phone. */
export interface Bridge {
  /** True on a phone, where files, sign-ins and setup are out of reach. */
  phone?: boolean;
  call(name: string, args: unknown[]): Promise<{ ok: true; data: unknown } | { ok: false; error: string }>;
  onView(listener: (view: AppView) => void): void;
  onPicture(listener: (jpeg: string) => void): void;
  onInbox(listener: () => void): void;
}
const bridge = (): Bridge => (window as unknown as { appaiedBridge: Bridge }).appaiedBridge;
export const onPhone = (): boolean => bridge().phone === true;

let showProblem: (message: string) => void = () => undefined;
/** Every failed request ends up here, so none is lost silently. */
export const onProblem = (show: (message: string) => void): void => { showProblem = show; };

type Call = Exclude<keyof Api, 'onView' | 'onPicture' | 'onInbox'>;

/** Calls the app and says whether it worked, for screens that would otherwise say "done" too early. Failures are shown. */
export async function did<K extends Call>(name: K, ...args: Parameters<Api[K]>): Promise<boolean> {
  const reply = await bridge().call(name, args);
  if (!reply.ok) showProblem(reply.error);
  return reply.ok;
}

/** Calls the app. Failures are shown to the person and answered with `undefined`. */
export const api = new Proxy({} as Api, {
  get: (_t, name: string) => {
    if (name === 'onView' || name === 'onPicture' || name === 'onInbox') return bridge()[name];
    return async (...args: unknown[]) => {
      const reply = await bridge().call(name, args);
      if (reply.ok) return reply.data;
      showProblem(reply.error);
      return undefined;
    };
  },
});
