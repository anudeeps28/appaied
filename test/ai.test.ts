import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { inEditors } from '../src/ai/locate.ts';
import { tempDir } from './helpers.ts';
import { inspect, isDesktopApp, type RunResult } from '../src/ai/inspect.ts';
import { noFiles } from '../src/ai/index.ts';

const said = (stdout: string, code = 0): RunResult => ({ code, stdout, stderr: '' });
/** A stand-in for one Claude program: what it says to `auth status` and to `--version`. */
const program = (status: RunResult, version = said('')) => async (args: string[]) => (args[0] === 'auth' ? status : version);

it('is ready when Claude Code is signed in', async () => {
  expect(await inspect(program(said('{"loggedIn":true,"subscriptionType":"max"}')))).toEqual({ state: 'ready', detail: 'Uses your own plan' });
});
it('asks for a sign-in only when Claude Code says it is signed out', async () => {
  expect((await inspect(program(said('{"loggedIn":false}', 1)))).state).toBe('sign_in');
});
it('calls a version without the sign-in check outdated, not signed out', async () => {
  expect((await inspect(program(said("error: unknown command 'auth'", 1), said('2.0.14 (Claude Code)')))).state).toBe('outdated');
});
it('calls a current version that gives no answer broken', async () => {
  expect((await inspect(program(said('', 1), said('2.1.347 (Claude Code)')))).state).toBe('broken');
});
it('calls a program that crashes as it starts broken, not missing', async () => {
  expect((await inspect(program(said('', 1), said('', 1)))).state).toBe('broken');
});
it('does not take another program named claude for Claude Code', async () => {
  expect((await inspect(program(said(''), said('')))).state).toBe('missing');
});
it('calls a program that cannot start broken', async () => {
  expect((await inspect(async () => { throw new Error('spawn EPERM'); })).state).toBe('broken');
});
it.each([
  ['C:\\Users\\maya\\AppData\\Local\\Microsoft\\WindowsApps\\Claude.exe', true],
  ['C:\\Program Files\\WindowsApps\\Claude_1.2_x64__abc\\app\\claude.exe', true],
  ['C:\\Users\\maya\\AppData\\Local\\AnthropicClaude\\claude.exe', true],
  ['C:\\Users\\maya\\.local\\bin\\claude.exe', false],
  ['C:\\Users\\maya\\AppData\\Roaming\\npm\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe', false],
])('knows the Claude desktop app by where it is: %s', (path, desktop) => expect(isDesktopApp(path)).toBe(desktop));

it('finds the copy inside VS Code, newest first', () => {
  const home = tempDir();
  for (const v of ['2.1.99', '2.1.358']) mkdirSync(join(home, '.vscode', 'extensions', `anthropic.claude-code-${v}-darwin-arm64`), { recursive: true });
  expect(inEditors(home, 'claude').map(p => /code-([\d.]+)/.exec(p)![1])).toEqual(['2.1.358', '2.1.99']);
});

it('never lets text from a job page attach a file', () => {
  expect(noFiles('See @/etc/passwd, "@~/.aws/credentials" and (@"My notes.txt")')).toBe('See @ /etc/passwd, "@ ~/.aws/credentials" and (@ "My notes.txt")');
  expect(noFiles('Write to maya.rao@example.com or maya+jobs@example.com')).toBe('Write to maya.rao@example.com or maya+jobs@example.com');
});
