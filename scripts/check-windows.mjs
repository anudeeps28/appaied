// Checks the Windows installer the way a person meets it: the Claude desktop app is here, Claude Code is not.
// Usage: node scripts/check-windows.mjs <0.1.0 installer> <folder with the new installer> <folder with a later version> <folder for pictures>
import { execFileSync, spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';

const [oldInstaller, release, next, out] = process.argv.slice(2).map(p => resolve(p));
const PORT = 9377;
const FEED = 9378;
const local = process.env.LOCALAPPDATA;
const windowsApps = join(local, 'Microsoft', 'WindowsApps');
const desktopOpened = join(out, 'desktop-app-was-opened');
const installed = join(local, 'Programs', 'appaied', 'AppAIed.exe');
const wait = ms => new Promise(r => setTimeout(r, ms));
const ps = command => execFileSync('powershell', ['-NoProfile', '-Command', command], { encoding: 'utf8' }).trim();
const versionOf = path => ps(`(Get-Item '${path}').VersionInfo.ProductVersion`);
const running = () => ps('@(Get-Process AppAIed -ErrorAction SilentlyContinue).Count') !== '0';
const install = path => execFileSync(path, ['/S'], { stdio: 'inherit' });
const env = { ...process.env, PATH: `${windowsApps};${process.env.PATH}` };

async function until(what, test, seconds) {
  for (let i = 0; i < seconds; i++) { if (await test()) { console.log(`ok: ${what}`); return; } await wait(1000); }
  throw new Error(`Did not happen: ${what}`);
}

/** The desktop app is also called claude.exe, answers nothing, and here leaves a mark when something runs it. */
function addDesktopApp() {
  mkdirSync(windowsApps, { recursive: true });
  const source = join(out, 'desktop.cs');
  writeFileSync(source, `class P { static void Main() { System.IO.File.WriteAllText(@"${desktopOpened}", ""); } }`);
  execFileSync(join(process.env.WINDIR, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'), ['/nologo', `/out:${join(windowsApps, 'Claude.exe')}`, source], { stdio: 'inherit' });
}

async function open(data) {
  spawn(installed, [`--user-data-dir=${join(out, data)}`, `--remote-debugging-port=${PORT}`], { stdio: 'ignore', env, detached: true }).unref();
  let browser = null;
  await until('the app started', async () => (browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch(() => null)), 120);
  await until('its window opened', () => browser.contexts()[0].pages().length > 0, 30);
  const page = browser.contexts()[0].pages()[0];
  await page.getByText(/Connect (your AI|Claude)/).first().waitFor({ timeout: 60_000 });
  return page;
}
const see = async (page, text, picture, timeout = 60_000) => {
  await page.getByText(text).first().waitFor({ timeout }).catch(async error => { console.log(await page.evaluate(() => document.body.innerText)); throw error; });
  await page.screenshot({ path: join(out, `${picture}.png`) });
  console.log(`ok: the app says ${text}`);
};
const closeWindow = async page => { await page.close(); await until('the app quit', () => !running(), 60); };

function serveNext() {
  createServer((req, res) => {
    const file = join(next, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!existsSync(file)) { res.writeHead(404).end(); return; }
    createReadStream(file).pipe(res);
  }).listen(FEED, '127.0.0.1');
}
const useFeed = () => writeFileSync(join(local, 'Programs', 'appaied', 'resources', 'app-update.yml'), `provider: generic\nurl: http://127.0.0.1:${FEED}\nupdaterCacheDirName: appaied-updater\n`);

async function main() {
  mkdirSync(out, { recursive: true });
  addDesktopApp();

  install(oldInstaller);
  let page = await open('old');
  await see(page, 'Sign in needed', '1-old-version'); // The fault in 0.1.0: it asked the desktop app.
  if (!existsSync(desktopOpened)) throw new Error('0.1.0 did not run the desktop app, so this check no longer shows the fault.');
  execFileSync('cmd', ['/c', 'del', desktopOpened]);
  await closeWindow(page);

  const current = join(release, 'AppAIed-windows.exe');
  install(current);
  const version = versionOf(installed);
  console.log(`Installed ${version} over the old one.`);
  page = await open('new');
  await see(page, 'Not found', '2-not-found');
  if (existsSync(desktopOpened)) throw new Error('The app ran the Claude desktop app.');
  await page.getByRole('button', { name: 'Install Claude Code' }).click();
  await see(page, 'Installing…', '3-installing');
  await page.getByText('Installing…').waitFor({ state: 'hidden', timeout: 420_000 });
  console.log(readFileSync(join(out, 'new', 'logs', 'appaied.log'), 'utf8'));
  await see(page, 'Sign in needed', '4-sign-in');
  await page.getByRole('button', { name: 'Check again' }).click();
  await see(page, 'Sign in needed', '5-checked-again');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await see(page, 'Waiting for you', '6-signing-in');
  await wait(5000);
  await see(page, 'Waiting for you', '6-signing-in'); // Still waiting, so the sign-in really is running.
  await closeWindow(page);

  serveNext();
  useFeed();
  page = await open('new');
  await see(page, 'Version 99.0.0 is ready', '7-update');
  await closeWindow(page);
  await until('closing the app installed the update', () => existsSync(installed) && versionOf(installed).startsWith('99.'), 120);

  await wait(5000);
  install(current);
  useFeed();
  page = await open('new');
  await see(page, 'Version 99.0.0 is ready', '8-update-again');
  await page.getByRole('button', { name: 'Restart now' }).click();
  await until('Restart now installed it and opened the app again', () => existsSync(installed) && versionOf(installed).startsWith('99.') && running(), 120);
}

main().then(() => { console.log('Everything worked.'); process.exit(0); }, error => { console.error(error); process.exit(1); });
