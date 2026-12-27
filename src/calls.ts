import { z } from 'zod';
import type { Api } from './shared/index.ts';

const id = z.string().min(1).max(300);
const text = z.string().max(20_000);
const settings = z.object({
  setupDone: z.boolean(), kind: text, place: text, lowestPay: text, want: text,
  dailyLimit: z.number().int().min(1).max(20), checksOn: z.boolean(),
  sites: z.object({ indeed: z.boolean(), linkedin: z.boolean(), greenhouse: z.boolean() }), riskAccepted: z.boolean(), sendReports: z.boolean(),
  greenhouseBoards: z.array(z.string().regex(/^[\w-]{1,60}$/)).max(300), coverLetterStyle: text,
}).partial().strict();

const lines = z.array(z.string().max(300)).max(100);
const facts = z.object({ jobs: lines, schools: lines, skills: lines, kind: text, place: text }).partial().strict();
const account = z.enum(['linkedin', 'indeed']);

export type Calls = Omit<Api, 'onView' | 'onPicture' | 'onInbox'>;

/** The shape of every call the screens may make. Anything else is refused. */
const inputs: { [K in keyof Calls]: z.ZodType<Parameters<Calls[K]>> } = {
  view: z.tuple([]), checkAi: z.tuple([]), signInToAi: z.tuple([]), installAi: z.tuple([]), restartToUpdate: z.tuple([]), openHelp: z.tuple([z.enum(['claude', 'chrome'])]),
  chooseResume: z.tuple([]), rereadResume: z.tuple([]), fillInMyself: z.tuple([]), changeFacts: z.tuple([facts]), openResume: z.tuple([]), changeSettings: z.tuple([settings]), signInTo: z.tuple([account]), saidSignedIn: z.tuple([account]), openSite: z.tuple([account]),
  changeAnswer: z.tuple([id, z.object({ value: text.optional(), alwaysAsk: z.boolean().optional() }).strict()]), removeAnswer: z.tuple([id]),
  checkNow: z.tuple([]), search: z.tuple([z.string().trim().min(1).max(500)]), applyToLink: z.tuple([z.url({ protocol: /^https?$/ })]),
  applyTo: z.tuple([z.array(id).min(1).max(100)]), skipJob: z.tuple([id]), undoJob: z.tuple([id]),
  answer: z.tuple([id, id, text, z.boolean()]), edit: z.tuple([id, id, text]), submit: z.tuple([id]), drop: z.tuple([id]), undoDrop: z.tuple([id]),
  retry: z.tuple([id]), openInBrowser: z.tuple([id]), handBack: z.tuple([id]), markSent: z.tuple([id]), openLetter: z.tuple([id]),
  setOutcome: z.tuple([id, z.enum(['submitted', 'interview', 'closed']), z.string().max(300)]),
  pause: z.tuple([z.boolean()]), takeOver: z.tuple([z.boolean()]), report: z.tuple([]), saveReport: z.tuple([]),
  connectPhone: z.tuple([]), stopConnecting: z.tuple([]), disconnectPhone: z.tuple([id]),
};

export type Reply = { ok: true; data: unknown } | { ok: false; error: string };
export type Run = (name: unknown, args: unknown) => Promise<Reply>;

/** Checks a request and does it. Every request comes through here, from the window or from a phone. */
export const createRun = (calls: Calls, onError: (name: string, error: unknown) => void): Run => async (name, args) => {
  try {
    if (typeof name !== 'string' || !Object.hasOwn(inputs, name)) throw new Error('Unknown request.');
    const key = name as keyof Calls;
    const parsed = inputs[key].safeParse(args);
    if (!parsed.success) return { ok: false, error: key === 'applyToLink' ? 'That does not look like a web link.' : 'Something in that request was not right.' };
    return { ok: true, data: await (calls[key] as (...a: unknown[]) => unknown)(...(parsed.data as unknown[])) };
  } catch (error) {
    onError(String(name), error);
    return { ok: false, error: error instanceof Error ? error.message : 'Something went wrong.' };
  }
};
