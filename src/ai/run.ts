import { spawn } from 'node:child_process';

export interface RunResult { code: number | null; stdout: string; stderr: string }
export interface RunOptions { cwd: string; input?: string; timeoutMs: number; waitForTools?: boolean; signal?: AbortSignal }

function childEnv(waitForTools: boolean): NodeJS.ProcessEnv {
  const { CLAUDECODE: _a, CLAUDE_CODE_ENTRYPOINT: _b, ELECTRON_RUN_AS_NODE: _c, PSModulePath: _d, ...env } = process.env;
  // PSModulePath: when a newer PowerShell started the app, its value stops Windows PowerShell from finding its own commands.
  // Connectors load in the background unless told otherwise, and would be missing from a one-shot question.
  return waitForTools ? { ...env, MCP_CONNECTION_NONBLOCKING: 'false' } : env;
}

export function run(path: string, args: string[], { cwd, input = '', timeoutMs, waitForTools = false, signal }: RunOptions): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(path, args, { cwd, env: childEnv(waitForTools), windowsHide: true, timeout: timeoutMs, ...(signal ? { signal } : {}) });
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
