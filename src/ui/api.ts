import type { Api, AppView } from '../shared/index.ts';

interface Bridge {
  call(name: string, args: unknown[]): Promise<{ ok: true; data: unknown } | { ok: false; error: string }>;
  onView(listener: (view: AppView) => void): void;
  onPicture(listener: (jpeg: string) => void): void;
  onInbox(listener: () => void): void;
}
const bridge = (window as unknown as { appaiedBridge: Bridge }).appaiedBridge;

let showProblem: (message: string) => void = () => undefined;
/** Every failed request ends up here, so none is lost silently. */
export const onProblem = (show: (message: string) => void): void => { showProblem = show; };

/** Calls the app. Failures are shown to the person and answered with `undefined`. */
export const api = new Proxy({} as Api, {
  get: (_t, name: string) => {
    if (name === 'onView' || name === 'onPicture' || name === 'onInbox') return bridge[name];
    return async (...args: unknown[]) => {
      const reply = await bridge.call(name, args);
      if (reply.ok) return reply.data;
      showProblem(reply.error);
      return undefined;
    };
  },
});
