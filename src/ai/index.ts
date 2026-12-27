import { mkdirSync } from 'node:fs';
import { z } from 'zod';
import { Problem, type AiStatus, type Log } from '../shared/index.ts';
import { inspect, type Finding } from './inspect.ts';
import { installCommand } from './install.ts';
import { locateClaude } from './locate.ts';
import { run, type RunResult } from './run.ts';

const MODEL = 'sonnet';
const ASK_MS = 180_000;
const CHECK_MS = 45_000; // The first start after an install can be slow while Windows scans it.
const PERSON_MS = 600_000; // Signing in and installing wait on a person or a download.

export interface AskOptions<T> { system: string; prompt: string; schema: z.ZodType<T>; tools?: string[] }

export interface Ai {
  /** Asks Claude for data in a fixed shape. Claude gets no tools unless named here. */
  ask<T>(options: AskOptions<T>): Promise<T>;
  status(): AiStatus;
  /** Looks for Claude Code again from the start and says what it found. */
  check(): Promise<AiStatus>;
  /** Opens Claude's sign-in page in the browser and waits for the person. Calling it again starts over. */
  signIn(): Promise<void>;
  /** Installs, updates or repairs Claude Code with Anthropic's own installer. */
  install(): Promise<void>;
  onChange(listener: () => void): void;
}

const resultShape = z.object({ is_error: z.boolean().optional(), result: z.string().optional(), structured_output: z.unknown().optional() });

function problemFrom(text: string): Problem {
  if (/usage limit|limit reached|hit your .*limit|out of .*usage|rate limit/i.test(text)) {
    return new Problem('ai_limit', "Your Claude plan's limit is reached for now. I'll carry on when it resets.");
  }
  if (/log ?in|sign ?in|authenticat|invalid api key|401|oauth/i.test(text)) {
    return new Problem('ai_signed_out', 'Claude Code is signed out. Sign in to it, then I can carry on.');
  }
  if (/ENOTFOUND|ECONN|network|fetch failed|unable to connect|connection error/i.test(text)) {
    return new Problem('offline', "I can't reach Claude. Check your internet connection.");
  }
  return new Problem('ai_failed', "Claude didn't give me an answer I could use. Try again in a moment.");
}

/** Claude Code reads "@" and a path as "attach this file". Text from a job page must never do that. Email addresses stay as they are. */
export const noFiles = (text: string): string => text.replace(/(?<![\p{L}\p{N}._%+-])@(?=\S)/gu, '@ ');

export function createAi(options: { workDir: string; log: Log; claudePath?: string }): Ai {
  mkdirSync(options.workDir, { recursive: true });
  let path: string | null = null;
  let status: AiStatus = { state: 'checking', detail: '', checkedAt: null };
  let listeners: (() => void)[] = [];
  let looking: Promise<AiStatus> | null = null;
  let signingIn: AbortController | null = null;
  const setStatus = (next: Finding, checkedAt = status.checkedAt): AiStatus => {
    status = { ...next, checkedAt };
    listeners.forEach(l => l());
    return status;
  };
  const busy = (): boolean => status.state === 'signing_in' || status.state === 'installing';

  /** Keeps the first one that is signed in, else the first that is really Claude Code. */
  async function look(): Promise<Finding> {
    const places = options.claudePath ? [options.claudePath] : await locateClaude();
    let best: { place: string; finding: Finding } | null = null;
    for (const place of places) {
      const finding = await inspect(args => run(place, args, { cwd: options.workDir, timeoutMs: CHECK_MS }));
      if (finding.state === 'ready') { best = { place, finding }; break; }
      if (finding.state !== 'missing' && (!best || (finding.state === 'sign_in' && best.finding.state !== 'sign_in'))) best = { place, finding };
    }
    path = best && (best.finding.state === 'ready' || best.finding.state === 'sign_in') ? best.place : null;
    const finding: Finding = best?.finding ?? { state: 'missing', detail: 'Not on this computer yet' };
    if (finding.state !== 'ready') options.log.write({ step: 'ai_check', note: `${finding.state}: ${finding.detail}, ${places.length} found` });
    return finding;
  }

  function check(): Promise<AiStatus> {
    if (busy()) return Promise.resolve(status);
    // Someone already working should not see the connection flicker.
    if (status.state !== 'ready' && status.state !== 'limit') setStatus({ state: 'checking', detail: '' });
    looking ??= look()
      .then(finding => (busy() ? status : setStatus(finding, Date.now())))
      .finally(() => { looking = null; });
    return looking;
  }

  async function requirePath(): Promise<string> {
    if (!path) await check();
    if (path) return path;
    const update = status.state === 'outdated' || status.state === 'broken';
    throw new Problem('ai_missing', update ? 'Claude Code needs an update before I can use it. Open Change setup.' : "I can't find Claude Code on this computer. Open Change setup to install it.");
  }

  /** Ends a sign-in or an install by looking at what is really there now. */
  const settle = (): Promise<AiStatus> => { setStatus({ state: 'checking', detail: '' }); return check(); };

  async function signIn(): Promise<void> {
    if (status.state === 'installing') return;
    signingIn?.abort();
    const place = await requirePath();
    const mine = new AbortController();
    signingIn = mine;
    setStatus({ state: 'signing_in', detail: 'Waiting for you' });
    const result = await run(place, ['auth', 'login'], { cwd: options.workDir, timeoutMs: PERSON_MS, signal: mine.signal })
      .catch((error: unknown) => { if (!mine.signal.aborted) options.log.write({ step: 'ai_sign_in', error }); return null; });
    if (signingIn !== mine) return; // Started over: the newer one reports.
    signingIn = null;
    options.log.write({ step: 'ai_sign_in', note: `exit ${result?.code ?? 'none'}` });
    if ((await settle()).state === 'sign_in') throw new Problem('ai_signed_out', "The sign-in didn't finish. Try again.");
  }

  async function install(): Promise<void> {
    if (busy()) return;
    setStatus({ state: 'installing', detail: 'Installing' });
    const [program, args] = installCommand();
    const result = await run(program, args, { cwd: options.workDir, timeoutMs: PERSON_MS })
      .catch((error: unknown) => { options.log.write({ step: 'ai_install', error }); return null; });
    const worked = result?.code === 0;
    options.log.write({ step: 'ai_install', note: `exit ${result?.code ?? 'none'}`, ...(worked ? {} : { error: result?.stderr.trim() }) });
    await settle();
    if (!worked) throw new Problem('ai_failed', "Claude Code didn't install. Check your internet connection, then try again.");
  }

  async function start(place: string, args: string[], input: string, waitForTools: boolean): Promise<RunResult> {
    try {
      return await run(place, args, { cwd: options.workDir, input, timeoutMs: ASK_MS, waitForTools });
    } catch (error) {
      options.log.write({ step: 'ai_ask', error });
      void check(); // It was moved or removed since the last look.
      throw new Problem('ai_failed', "Claude Code didn't start. Try again in a moment.");
    }
  }

  async function ask<T>({ system, prompt, schema, tools = [] }: AskOptions<T>): Promise<T> {
    const { $schema: _drop, ...jsonSchema } = z.toJSONSchema(schema) as Record<string, unknown>;
    const args = [
      '-p', '--output-format', 'json', '--model', MODEL, '--no-session-persistence',
      '--setting-sources', '', '--tools', '', '--system-prompt', system, '--json-schema', JSON.stringify(jsonSchema),
      ...(tools.length ? ['--allowedTools', tools.join(',')] : ['--strict-mcp-config']),
    ];
    const { code, stdout, stderr } = await start(await requirePath(), args, noFiles(prompt), tools.length > 0);
    let answered = false;
    try {
      const reply = resultShape.parse(JSON.parse(stdout));
      if (code === 0 && !reply.is_error) {
        answered = true;
        const data = schema.parse(reply.structured_output ?? JSON.parse(reply.result ?? ''));
        if (status.state !== 'ready') void check();
        return data;
      }
    } catch (error) {
      options.log.write({ step: 'ai_reply', error });
    }
    // An answer that can't be used says nothing about the sign-in, even when it has "sign in" in it.
    const problem = problemFrom(answered ? '' : `${stderr}\n${stdout.slice(0, 4000)}`);
    options.log.write({ step: 'ai_ask', note: `exit ${code}, ${problem.code}` });
    if (problem.code === 'ai_limit') setStatus({ state: 'limit', detail: 'Plan limit reached' });
    if (problem.code === 'ai_signed_out') setStatus({ state: 'sign_in', detail: 'Sign in needed' });
    throw problem;
  }

  return { ask, check, signIn, install, status: () => status, onChange: l => { listeners = [...listeners, l]; } };
}
