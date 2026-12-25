import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { _electron, chromium, type ElectronApplication, type Page } from 'playwright-core';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { findChrome } from '../../src/browser/chrome.ts';
import { tempDir } from '../helpers.ts';
import { startPractice, type Practice } from '../practice/server.ts';

const shots = resolve('test/app/pictures');
let site: Practice;
let app: ElectronApplication;
let page: Page;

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
const shot = (name: string) => page.screenshot({ path: join(shots, `${name}.png`) });
const button = (name: string | RegExp) => page.getByRole('button', { name });

beforeAll(async () => {
  mkdirSync(shots, { recursive: true });
  const dir = tempDir();
  const resume = join(dir, 'Maya-Rao-resume.pdf');
  [site] = await Promise.all([startPractice(), makeResume(resume)]);
  app = await _electron.launch({ args: ['.'], env: { ...process.env as Record<string, string>, APPAIED_DATA_DIR: join(dir, 'data'), APPAIED_CLAUDE_PATH: standIn(dir), APPAIED_RESUME: resume, APPAIED_FAKE_SIGNED_IN: join(dir, 'signed-in') } });
  page = await app.firstWindow();
  page.setDefaultTimeout(15_000);
});
afterEach(async ctx => {
  if (ctx.task.result?.state !== 'fail') return;
  await shot('failed');
  console.log(await page.evaluate(() => document.body.innerText), await page.evaluate(() => (window as unknown as { appaiedBridge: { call(n: string, a: unknown[]): Promise<{ data: string }> } }).appaiedBridge.call('report', []).then(r => r.data)));
});
afterAll(async () => { app?.process().kill('SIGKILL'); await site?.close(); });

it('says what it found on every check, and signs in to Claude from the app', async () => {
  await page.getByText('Sign in needed').waitFor();
  expect(await button('Continue').isDisabled()).toBe(true);
  const before = await page.getByText(/^Last checked at/).innerText();
  await page.waitForTimeout(1100); // The time shows seconds.
  await button('Check again').click();
  await page.waitForFunction(old => { const now = [...document.querySelectorAll('.meta')].find(e => e.textContent?.startsWith('Last checked at')); return now && now.textContent !== old; }, before);
  await shot('0-setup-sign-in');
  await button('Sign in').click();
  await page.getByText('Waiting for you').waitFor();
  await page.getByText('Ready', { exact: true }).waitFor();
});

it('goes from setup to a sent application, and sends nothing before the click', async () => {
  await page.getByText('Ready', { exact: true }).waitFor();
  await shot('1-setup-ai');
  await button('Continue').click();
  await button('Sign in to Indeed').waitFor();
  await shot('1-setup-sites');
  await button('Continue').click();
  await button('Choose a file').click();
  await page.getByText("Here's what I found.").waitFor();
  await page.getByText('Data Analyst, Riverbend Clinic').waitFor();
  expect(await page.getByLabel('Email').inputValue()).toBe('maya.rao@example.com');
  await button('Remove Excel').click();
  await page.getByText('Excel').waitFor({ state: 'detached' });
  await page.screenshot({ path: join(shots, '1-setup-resume.png'), fullPage: true });
  await button('Continue').click();
  expect(await page.getByLabel('What kind of work?').inputValue()).toBe('Data analyst or reporting analyst');
  expect(await page.getByLabel(/^Where/).inputValue()).toBe('Indianapolis, Indiana');
  await shot('1-setup-want');
  await page.getByLabel(/^Where/).fill('Indianapolis or remote');
  await button('Find my first jobs').click();

  await button('Search yourself').click();
  await page.getByLabel(/Look for something specific/).fill(`${site.url}/simple`);
  await button('Fill in this one').click();
  await button(/Applying now/).click();
  await shot('4-applying-now');
  await button(/^Inbox/).click();

  await button(/One question/).click({ timeout: 40_000 });
  await page.getByRole('heading', { name: 'Can you legally work in the US?' }).waitFor({ timeout: 30_000 });
  await shot('2-inbox-question');
  await button('Yes').click();
  await button('Send answer').click();
  await page.getByText('Got it, finishing the form').waitFor();
  await button(/Ready to submit/).click({ timeout: 40_000 });
  const submit = button('Submit application');
  await submit.waitFor({ timeout: 30_000 });
  expect(await submit.isDisabled()).toBe(true); // The agreement is still open.
  await page.getByLabel('Why this company?').fill('Your reports reach people who need them.');
  await page.getByLabel(/I've read this and agree/).check();
  await shot('2-inbox-ready');
  expect(site.sent).toHaveLength(0);
  await submit.click();
  await page.getByText('Application submitted').waitFor({ timeout: 30_000 });
  await shot('2-inbox-sent');
  expect(site.sent).toHaveLength(1);
  expect(JSON.parse(site.sent[0]!.body)).toMatchObject({ name: 'Maya Rao', work: 'y', why: 'Your reports reach people who need them.', agree: 'on' });

  await button('Applications', ).first().click();
  await button('See answers').click();
  await shot('5-applications');
  await page.getByLabel('Status', { exact: true }).selectOption('interview');
  await page.getByLabel('Next step').fill('Video call, Jan 6 at 10 am');
  await button('Save').click();
  await page.getByRole('cell', { name: 'Interview' }).waitFor();

  await button('My answers').click();
  expect(await page.getByLabel('Can you legally work in the US?').inputValue()).toBe('Yes');
  await shot('6-my-answers');
  await button('Find jobs').click();
  await page.getByRole('heading', { name: /found for you/ }).waitFor();
  await button('Check now').waitFor({ timeout: 60_000 });
  await shot('3-find-jobs');
  await button(/^Inbox/).click();
  await shot('2-inbox-new-job');
}, 150_000);

it('quits the first time it is asked', async () => {
  const gone = new Promise<string>(r => { app.process().once('exit', () => r('gone')); });
  app.process().kill('SIGTERM');
  expect(await Promise.race([gone, new Promise(r => setTimeout(() => r('still there'), 8000))])).toBe('gone');
});
