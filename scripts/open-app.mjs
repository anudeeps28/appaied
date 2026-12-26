// Opens an installed AppAIed and checks that its first screen appears.
// Usage: node scripts/open-app.mjs <path to the app's program> <folder for its data and a picture>
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const [program, folder] = process.argv.slice(2);
const PORT = 9377;
const app = spawn(program, [`--user-data-dir=${join(folder, 'data')}`, `--remote-debugging-port=${PORT}`], { stdio: 'inherit' });
app.on('error', error => { console.error(`Could not start it: ${error.message}`); process.exit(1); });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

let browser = null;
for (let i = 0; i < 120 && !browser; i++) {
  await wait(1000);
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch(() => null);
}
let opened = false;
if (browser) {
  let page;
  for (let i = 0; i < 60 && !(page = browser.contexts()[0].pages()[0]); i++) await wait(500);
  if (page) {
    opened = await page.getByRole('heading', { name: 'Connect Claude' }).waitFor({ timeout: 60_000 }).then(() => true, () => false);
    await page.screenshot({ path: join(folder, 'opened.png') });
    console.log(await page.evaluate(() => document.body.innerText));
  }
}
app.kill();
console.log(opened ? 'The app opened.' : 'The app did not open.');
process.exit(opened ? 0 : 1);
