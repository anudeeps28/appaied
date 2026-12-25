import { setTimeout as sleep } from 'node:timers/promises';
import type { Browser } from '../browser/index.ts';
import type { AccountSite } from '../shared/index.ts';

const POLL_MS = 1500;
const WAIT_MS = 600_000; // Signing in can mean finding a password and a code on a phone.

/** `cookies` are the ones each site sets only once someone is signed in. Only their names are looked at. */
export const ACCOUNTS: Record<AccountSite, { name: 'LinkedIn' | 'Indeed'; login: string; home: string; cookies: string[] }> = {
  linkedin: { name: 'LinkedIn', login: 'https://www.linkedin.com/login', home: 'https://www.linkedin.com/jobs/', cookies: ['li_at'] },
  indeed: { name: 'Indeed', login: 'https://secure.indeed.com/auth', home: 'https://www.indeed.com/', cookies: ['PPID', 'SHOE', 'SOCK'] },
};

export type SignInResult = 'in' | 'closed' | 'gave_up';

/** Opens the site's own sign-in page and waits until the person is in, says so, or closes Chrome. */
export async function waitForSignIn(browser: Browser, site: AccountSite, said: () => boolean, pollMs = POLL_MS): Promise<SignInResult> {
  const { login, home, cookies } = ACCOUNTS[site];
  await browser.openForPerson(login);
  const deadline = Date.now() + WAIT_MS;
  while (Date.now() < deadline) {
    if (said()) return 'in';
    const names = await browser.cookieNames(home);
    if (names === null) return 'closed';
    if (cookies.some(c => names.includes(c))) return 'in';
    await sleep(pollMs);
  }
  return 'gave_up';
}
