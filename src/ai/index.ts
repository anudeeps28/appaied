import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { z } from 'zod';
import { Problem, type AiStatus, type Log } from '../shared/index.ts';
import { locateClaude } from './locate.ts';

const MODEL = 'sonnet';
const TIMEOUT_MS = 180_000;

export interface AskOptions<T> { system: string; prompt: string; schema: z.ZodType<T>; tools?: string[] }

export interface Ai {
  /** Asks Claude for data in a fixed shape. Claude gets no tools unless named here. */
  ask<T>(options: AskOptions<T>): Promise<T>;
  status(): AiStatus;
  check(): Promise<AiStatus>;
  onChange(listener: () => void): void;
}

interface RunResult { code: number | null; stdout: string; stderr: string }

function childEnv(waitForTools: boolean): NodeJS.ProcessEnv {
  const { CLAUDECODE: _a, CLAUDE_CODE_ENTRYPOINT: _b, ELECTRON_RUN_AS_NODE: _c, ...env } = process.env;
  // Connectors load in the background unless told otherwise, and would be missing from a one-shot question.
  return waitForTools ? { ...env, MCP_CONNECTION_NONBLOCKING: 'false' } : env;
}

function runClaude(path: string, args: string[], input: string, cwd: string, waitForTools = false): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(path, args, { cwd, env: childEnv(waitForTools), windowsHide: true, timeout: TIMEOUT_MS });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (d: Buffer) => out.push(d));
    child.stderr.on('data', (d: Buffer) => err.push(d));
    child.stdin.on('error', () => undefined); // The exit code reports a child that closed early.
    child.on('error', reject);
    child.on('close', code => resolve({ code, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') }));
    child.stdin.end(input);
  });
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

export function createAi(options: { workDir: string; log: Log; claudePath?: string }): Ai {
  mkdirSync(options.workDir, { recursive: true });
  let path: string | null = options.claudePath ?? null;
  let status: AiStatus = { state: 'checking', detail: '' };
  let listeners: (() => void)[] = [];
  const setStatus = (next: AiStatus): AiStatus => {
    status = next;
    listeners.forEach(l => l());
    return next;
  };

  async function requirePath(): Promise<string> {
    path ??= await locateClaude();
    if (path) return path;
    setStatus({ state: 'missing', detail: 'Not on this computer yet' });
    throw new Problem('ai_missing', "I can't find Claude Code on this computer. Install it, then try again.");
  }

  async function check(): Promise<AiStatus> {
    try {
      const { stdout } = await runClaude(await requirePath(), ['auth', 'status'], '', options.workDir);
      const info = z.object({ loggedIn: z.boolean(), subscriptionType: z.string().nullish() }).parse(JSON.parse(stdout));
      return setStatus(info.loggedIn
        ? { state: 'ready', detail: info.subscriptionType ? 'Uses your own plan' : 'Uses your own API key' }
        : { state: 'sign_in', detail: 'Sign in needed' });
    } catch (error) {
      if (error instanceof Problem) return status;
      options.log.write({ step: 'ai_check', error });
      return setStatus({ state: 'sign_in', detail: 'Sign in needed' });
    }
  }

  async function ask<T>({ system, prompt, schema, tools = [] }: AskOptions<T>): Promise<T> {
    const { $schema: _drop, ...jsonSchema } = z.toJSONSchema(schema) as Record<string, unknown>;
    const args = [
      '-p', '--output-format', 'json', '--model', MODEL, '--no-session-persistence',
      '--setting-sources', '', '--tools', '', '--system-prompt', system, '--json-schema', JSON.stringify(jsonSchema),
      ...(tools.length ? ['--allowedTools', tools.join(',')] : ['--strict-mcp-config']),
    ];
    const { code, stdout, stderr } = await runClaude(await requirePath(), args, prompt, options.workDir, tools.length > 0);
    try {
      const reply = resultShape.parse(JSON.parse(stdout));
      if (code === 0 && !reply.is_error) {
        const data = schema.parse(reply.structured_output ?? JSON.parse(reply.result ?? ''));
        if (status.state !== 'ready') void check();
        return data;
      }
    } catch (error) {
      options.log.write({ step: 'ai_reply', error });
    }
    const problem = problemFrom(`${stderr}\n${stdout.slice(0, 4000)}`);
    options.log.write({ step: 'ai_ask', note: `exit ${code}, ${problem.code}` });
    if (problem.code === 'ai_limit') setStatus({ state: 'limit', detail: 'Plan limit reached' });
    if (problem.code === 'ai_signed_out') setStatus({ state: 'sign_in', detail: 'Sign in needed' });
    throw problem;
  }

  return { ask, check, status: () => status, onChange: l => { listeners = [...listeners, l]; } };
}
