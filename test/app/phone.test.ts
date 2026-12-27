import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium, webkit, devices, type Browser, type ElectronApplication, type Page } from 'playwright-core';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { findChrome } from '../../src/browser/chrome.ts';
import { startMailbox } from '../mailbox.ts';
import { startPractice, type Practice } from '../practice/server.ts';
import { startApp } from './start.ts';

/** PHONE=iphone tries it in Safari's engine instead. Needs `npx playwright-core install webkit` once. */
const iphone = process.env.PHONE === 'iphone';
const shots = resolve(iphone ? 'test/app/pictures/iphone' : 'test/app/pictures');
let site: Practice;
let box: Awaited<ReturnType<typeof startMailbox>>;
let app: ElectronApplication;
let stop: (() => void) | undefined;
let home: Page;
let chrome: Browser;
let phone: Page;
const errors: string[] = [];
const shot = (name: string) => phone.screenshot({ path: join(shots, `phone-${name}.png`) });
const tap = (name: string | RegExp) => phone.getByRole('button', { name }).first().tap({ timeout: 40_000 });
const fits = () => phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

beforeAll(async () => {
  mkdirSync(shots, { recursive: true });
  [site, box] = await Promise.all([startPractice(), startMailbox()]);
  ({ app, page: home, stop } = await startApp({ APPAIED_PHONE_URL: box.url }));
  chrome = iphone ? await webkit.launch() : await chromium.launch({ executablePath: findChrome()! });
  phone = await (await chrome.newContext({ ...devices[iphone ? 'iPhone 15' : 'Pixel 7'] })).newPage();
  phone.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  phone.on('pageerror', e => errors.push(String(e)));
  home.setDefaultTimeout(15_000);
  phone.setDefaultTimeout(20_000);
}, 90_000);
afterEach(async ctx => {
  if (ctx.task.result?.state !== 'fail') return;
  await shot('failed');
  await home.screenshot({ path: join(shots, 'failed.png') });
  console.log(await phone.evaluate(() => document.body.innerText), errors);
});
afterAll(async () => { stop?.(); await chrome?.close(); await site?.close(); box?.close(); });

it('connects with the code on the computer’s screen', async () => {
  const on = (name: string | RegExp) => home.getByRole('button', { name });
  await on('Sign in').click();
  await home.getByText('Ready', { exact: true }).waitFor();
  await on('Continue').click();
  await on('Sign in to Indeed').waitFor();
  await on('Continue').click();
  await on('Choose a file').click();
  await home.getByText("Here's what I found.").waitFor();
  await on('Continue').click();
  await on('Find my first jobs').click();
  await on('My phone').click();
  await on('Connect your phone').click();
  await home.getByRole('img', { name: /Code to scan/ }).waitFor();
  await home.screenshot({ path: join(shots, '7-my-phone.png') });
  await phone.goto(box.url);
  await phone.getByRole('button', { name: 'Scan the code' }).waitFor();
  await shot('0-welcome');
  const { link } = await home.evaluate(() => (window as unknown as { appaiedBridge: { call(n: string, a: unknown[]): Promise<{ data: { phones: { connecting: { link: string } } } }> } }).appaiedBridge.call('view', []).then(r => r.data.phones.connecting));
  await phone.goto('about:blank');
  await phone.goto(link);
  if (iphone) {
    await phone.getByText('Add AppAIed to your Home Screen').waitFor();
    await shot('0-home-screen');
    await tap('Use it here, without notifications');
  }
  await phone.getByText('Computer connected').waitFor();
  expect(await phone.evaluate(() => location.hash)).toBe('');
  await home.getByText('Open right now').waitFor();
});

it('applies from the phone: asks, shows the answers, and sends only after the tap', async () => {
  await tap(/^Jobs/);
  await phone.getByRole('button', { name: 'Search yourself' }).tap();
  await phone.getByLabel(/Look for something specific/).fill(`${site.url}/simple`);
  await tap('Fill in this one');
  await phone.getByText(/can’t open that link/).waitFor(); // The practice site is on this computer, which a phone may not reach.
  await home.evaluate(url => (window as unknown as { appaiedBridge: { call(n: string, a: unknown[]): Promise<unknown> } }).appaiedBridge.call('applyToLink', [url]), `${site.url}/simple`);
  await tap(/^Inbox/);
  await tap(/One question/);
  await phone.getByRole('heading', { name: 'Can you legally work in the US?' }).waitFor();
  await shot('2-question');
  await tap('Yes');
  await tap('Send answer');
  await phone.getByText('Got it, finishing the form').waitFor();
  const submit = phone.getByRole('button', { name: 'Submit application' });
  await submit.waitFor();
  expect(await submit.isDisabled()).toBe(true);
  await phone.getByLabel('Why this company?').fill('Written on my phone.');
  await phone.waitForTimeout(1500);
  await home.getByRole('button', { name: /^Inbox/ }).click();
  await home.getByRole('button', { name: /Ready to submit/ }).click();
  expect(await home.getByLabel('Why this company?').inputValue()).toBe('Written on my phone.');
  await home.getByLabel('Why this company?').fill('Changed at home.');
  await phone.waitForFunction(() => [...document.querySelectorAll('textarea,input')].some(e => (e as HTMLInputElement).value === 'Changed at home.')); // The phone shows what it would send.
  await phone.getByLabel('Why this company?').fill('Written on my phone.');
  const agree = phone.getByLabel(/I've read this and agree/);
  await agree.evaluate(e => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await phone.waitForTimeout(500);
  const at = (await agree.boundingBox())!;
  await phone.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
  expect(await agree.isChecked()).toBe(true);
  await shot('3-ready');
  expect(await fits()).toBe(true);
  expect(site.sent).toHaveLength(0);
  await submit.tap();
  await phone.getByText('Application submitted').waitFor({ timeout: 40_000 });
  await shot('4-sent');
  expect(site.sent).toHaveLength(1);
  expect(JSON.parse(site.sent[0]!.body)).toMatchObject({ why: 'Written on my phone.', agree: 'on', work: 'y' });
}, 150_000);

it('fits every screen on a phone', async () => {
  await phone.reload();
  await phone.getByText('Computer connected').waitFor();
  const ask = phone.getByRole('button', { name: 'Turn on notifications' });
  if (iphone) expect(await ask.count()).toBe(0); // An iPhone only allows them from the Home Screen.
  else expect(await ask.evaluate(e => e.getBoundingClientRect().top)).toBeGreaterThan(50);
  await home.getByRole('button', { name: 'Find jobs' }).click();
  await home.getByRole('button', { name: 'Check now' }).waitFor({ timeout: 60_000 });
  for (const [tab, name] of [[/^Inbox/, '1-inbox'], [/^Jobs/, '5-jobs'], [/^Now/, '6-now'], [/^Sent/, '7-applications'], [/^Answers/, '8-answers']] as const) {
    await tap(tab);
    await phone.waitForTimeout(300);
    await shot(name);
    expect(await fits(), name).toBe(true);
  }
}, 100_000);

it('stops working and forgets everything once disconnected', async () => {
  await tap(/^Answers/);
  await home.getByRole('button', { name: 'My phone' }).click();
  await home.getByRole('button', { name: 'Disconnect' }).click();
  await phone.getByText('This phone was disconnected').waitFor();
  await shot('9-disconnected');
  expect(await phone.evaluate(() => localStorage.length)).toBe(0);
  expect(errors.filter(e => !/WebSocket|Failed to load/.test(e))).toEqual([]);
});
