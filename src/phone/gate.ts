import { ALLOWED, asked, fingerprint, PHONE_SETTINGS, type Reply } from '../link/index.ts';
import type { AppView } from '../shared/index.ts';
import { isPublic, type Message } from './check.ts';

/** These take minutes, and other taps must not wait for them. */
const LONG = ['checkNow', 'search'];
const no = (error: string): Reply => ({ ok: false, error });

/** Decides whether a phone may have what it asks for, then has it done. Everything a phone asks comes through here. */
export const createGate = ({ look, run }: { look(): AppView; run(name: string, args: unknown[]): Promise<Reply> }) =>
  async ({ name, args, seen }: Extract<Message, { kind: 'call' }>): Promise<Reply> => {
    if (!ALLOWED.includes(name)) return no('That can only be done on your computer.');
    if (name === 'changeSettings' && Object.keys(args[0] ?? {}).some(k => !PHONE_SETTINGS.includes(k))) return no('That can only be changed on your computer.');
    const app = look().applications.find(a => a.id === args[0]);
    // Only what was on the phone's screen may go out, even if the tap waited for hours.
    if (name === 'submit' && (!app || seen !== await fingerprint(app))) return no('This application changed after you looked at it, so I didn’t send it. Please check it again.');
    if ((name === 'edit' || name === 'answer') && (!app || !seen || seen !== await asked(app.answers, String(args[1])))) return no('That question changed after you looked at it, so I left your answer out. Please check it again.');
    if (name === 'applyToLink' && !await isPublic(args[0])) return no('I can’t open that link. Check it, or try it on your computer.');
    if (LONG.includes(name)) { void run(name, args); return { ok: true }; } // The screens show how it goes.
    const reply = await run(name, args);
    return reply.ok ? { ok: true } : reply;
  };
