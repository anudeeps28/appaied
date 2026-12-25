import { z } from 'zod';
import type { AiStatus } from '../shared/index.ts';
import type { RunResult } from './run.ts';

export type { RunResult };
export type Finding = Pick<AiStatus, 'state' | 'detail'>;

const statusShape = z.object({ loggedIn: z.boolean(), subscriptionType: z.string().nullish() });

/** On Windows the Claude desktop app is also called claude.exe. Running it opens a window instead of answering. */
export const isDesktopApp = (path: string): boolean => /\\(WindowsApps|AnthropicClaude)\\/i.test(path);

function readStatus(stdout: string): z.infer<typeof statusShape> | null {
  try { return statusShape.parse(JSON.parse(stdout)); } catch { return null; }
}

/** The sign-in check came with 2.1.41. */
function isOld(version: string): boolean {
  const [major = 0, minor = 0, patch = 0] = version.split('.').map(Number);
  return major * 1e8 + minor * 1e4 + patch < 2 * 1e8 + 1e4 + 41;
}

/** Works out what one program found under the name "claude" is, and whether it can be used. */
export async function inspect(run: (args: string[]) => Promise<RunResult>): Promise<Finding> {
  try {
    const info = readStatus((await run(['auth', 'status'])).stdout);
    if (info?.loggedIn) return { state: 'ready', detail: info.subscriptionType ? 'Uses your own plan' : 'Uses your own API key' };
    if (info) return { state: 'sign_in', detail: 'Sign in needed' };
    const asked = await run(['--version']);
    const version = /^(\d+\.\d+\.\d+)\S* \(Claude Code\)/m.exec(asked.stdout)?.[1];
    if (!version && asked.code !== 0) return { state: 'broken', detail: 'It stops as soon as it starts' };
    if (!version) return { state: 'missing', detail: 'Not on this computer yet' };
    return isOld(version) ? { state: 'outdated', detail: `Version ${version} is too old` } : { state: 'broken', detail: `Version ${version} gave no answer` };
  } catch {
    return { state: 'broken', detail: 'It did not start' };
  }
}
