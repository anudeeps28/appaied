import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { _electron, chromium, type ElectronApplication, type Page } from 'playwright-core';
import { findChrome } from '../../src/browser/chrome.ts';
import { tempDir } from '../helpers.ts';

async function makeResume(path: string): Promise<void> {
  const chrome = await chromium.launch({ executablePath: findChrome()! });
  const p = await chrome.newPage();
  await p.setContent('<h1>Maya Rao</h1><p>maya.rao@example.com, (317) 555-0142</p><p>Master of Science in data science. Data analyst at Riverbend Clinic for two years: SQL, Python and Power BI reports.</p>');
  await p.pdf({ path });
  await chrome.close();
}
/** Windows only starts real programs, so there the stand-in gets a small one that hands everything on to it. */
function standIn(dir: string): string {
  const script = resolve('test/app/fake-claude.mjs');
  if (process.platform !== 'win32') return script;
  const exe = join(dir, 'claude.exe');
  writeFileSync(join(dir, 'claude.cs'), `using System; using System.Diagnostics;
class P { static int Main() {
  string line = Environment.CommandLine; int end = line[0] == '"' ? line.IndexOf('"', 1) + 1 : line.IndexOf(' ');
  var p = Process.Start(new ProcessStartInfo(@"${process.execPath}", '"' + @"${script}" + '"' + (end > 0 ? line.Substring(end) : "")) { UseShellExecute = false });
  p.WaitForExit(); return p.ExitCode; } }`);
  execFileSync(join(process.env.WINDIR!, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'), ['/nologo', `/out:${exe}`, join(dir, 'claude.cs')], { stdio: 'inherit' });
  return exe;
}

/** A Chrome whose app was stopped the hard way goes on by itself, and a few of those make a small computer slow. */
function stopChrome(profileDir: string): void {
  if (process.platform === 'win32') return; // There Chrome ends with its last window.
  try { execFileSync('pkill', ['-KILL', '-f', `user-data-dir=${profileDir} `]); } catch { /* None was running. */ }
}

/** The real app with a folder of its own, a practice resume and a stand-in for Claude. */
export async function startApp(env: Record<string, string> = {}): Promise<{ app: ElectronApplication; page: Page; dir: string; stop(): void }> {
  const dir = tempDir();
  const resume = join(dir, 'Maya-Rao-resume.pdf');
  await makeResume(resume);
  const app = await _electron.launch({ args: ['.'], env: { ...process.env as Record<string, string>, APPAIED_DATA_DIR: join(dir, 'data'), APPAIED_CLAUDE_PATH: standIn(dir), APPAIED_RESUME: resume, APPAIED_FAKE_SIGNED_IN: join(dir, 'signed-in'), ...env } });
  const child = app.process(); // Asked for now: once the app has quit, it can't be.
  return { app, page: await app.firstWindow(), dir, stop: () => { child.kill('SIGKILL'); stopChrome(join(dir, 'data', 'chrome')); } };
}
