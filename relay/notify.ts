/**
 * Notifications for the App Store and Play Store apps. Their makers only take these from the app's owner, so they leave from here.
 * The words are always the same, so neither Apple, Google nor this mailbox learns anything about a job.
 */
export type Service = 'apple' | 'google';
export type Told = 'sent' | 'gone' | 'failed';
export interface NotifyKeys {
  /** Apple's team, the key's id and the key itself (the .p8 file). */
  APPLE_TEAM?: string; APPLE_KEY_ID?: string; APPLE_KEY?: string;
  /** Google's service account file, as it was downloaded. */
  GOOGLE_ACCOUNT?: string;
}

export const APP_ID = 'io.github.anudeeps28.appaied';
export const NEWS = { title: 'AppAIed', body: 'Something needs you.' };
const KEEP_S = 12 * 60 * 60;
const PASS_MS = 40 * 60 * 1000; // Apple wants a pass used for 20 to 60 minutes. Google's lasts an hour.
const LIMIT_MS = 15_000;

const base64 = (data: ArrayBuffer | string): string =>
  btoa(typeof data === 'string' ? data : String.fromCharCode(...new Uint8Array(data))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const keyBytes = (pem: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(pem.replace(/-----[^-]+-----|\s/g, '')), c => c.charCodeAt(0));

async function sign(head: object, body: object, pem: string, kind: 'ES256' | 'RS256'): Promise<string> {
  const how = kind === 'ES256' ? { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' } : { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  const key = await crypto.subtle.importKey('pkcs8', keyBytes(pem), how, false, ['sign']);
  const text = `${base64(JSON.stringify({ alg: kind, ...head }))}.${base64(JSON.stringify(body))}`;
  return `${text}.${base64(await crypto.subtle.sign(how, key, new TextEncoder().encode(text)))}`;
}

const passes = new Map<Service, { pass: string; until: number }>();
async function passFor(service: Service, make: () => Promise<string>): Promise<string> {
  const known = passes.get(service);
  if (known && known.until > Date.now()) return known.pass;
  const pass = await make();
  passes.set(service, { pass, until: Date.now() + PASS_MS });
  return pass;
}
const now = (): number => Math.floor(Date.now() / 1000);
const post = (url: string, headers: Record<string, string>, body: string | URLSearchParams): Promise<Response> => fetch(url, { method: 'POST', headers, body, signal: AbortSignal.timeout(LIMIT_MS) });

async function apple(token: string, keys: NotifyKeys): Promise<Told> {
  const { APPLE_TEAM: team, APPLE_KEY_ID: id, APPLE_KEY: pem } = keys;
  if (!team || !id || !pem) return 'failed';
  const pass = await passFor('apple', () => sign({ kid: id }, { iss: team, iat: now() }, pem, 'ES256'));
  const reply = await post(`https://api.push.apple.com/3/device/${token}`, {
    authorization: `bearer ${pass}`, 'apns-topic': APP_ID, 'apns-push-type': 'alert', 'apns-priority': '10', 'apns-expiration': String(now() + KEEP_S), 'apns-collapse-id': 'needs-you',
  }, JSON.stringify({ aps: { alert: NEWS, sound: 'default' } }));
  if (reply.ok) return 'sent';
  const { reason = '' } = await reply.json().catch(() => ({})) as { reason?: string };
  if (reason === 'ExpiredProviderToken' || reason === 'InvalidProviderToken') passes.delete('apple');
  return reply.status === 410 || reason === 'BadDeviceToken' || reason === 'Unregistered' ? 'gone' : 'failed';
}

async function google(token: string, keys: NotifyKeys): Promise<Told> {
  if (!keys.GOOGLE_ACCOUNT) return 'failed';
  const account = JSON.parse(keys.GOOGLE_ACCOUNT) as { project_id: string; client_email: string; private_key: string };
  const pass = await passFor('google', async () => {
    const claim = { iss: account.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now(), exp: now() + 3600 };
    const reply = await post('https://oauth2.googleapis.com/token', {}, new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: await sign({ typ: 'JWT' }, claim, account.private_key, 'RS256') }));
    if (!reply.ok) throw new Error(`Google said ${reply.status}.`);
    return (await reply.json() as { access_token: string }).access_token;
  });
  const reply = await post(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, { authorization: `Bearer ${pass}`, 'content-type': 'application/json' },
    JSON.stringify({ message: { token, notification: NEWS, android: { priority: 'HIGH', ttl: `${KEEP_S}s`, collapse_key: 'needs-you' } } }));
  if (reply.ok) return 'sent';
  if (reply.status === 401) passes.delete('google');
  return reply.status === 404 ? 'gone' : 'failed';
}

/** What a computer may ask for: `notify apple <address>` or `notify google <address>`. */
export function readAsk(message: string): { service: Service; token: string } | null {
  const [, service, token] = /^notify (apple|google) ([\w:-]{20,400})$/.exec(message) ?? [];
  return service && token && (service === 'google' || /^[0-9a-f]+$/i.test(token)) ? { service: service as Service, token } : null;
}

export async function notify(ask: { service: Service; token: string }, keys: NotifyKeys): Promise<Told> {
  try { return await (ask.service === 'apple' ? apple : google)(ask.token, keys); } catch { return 'failed'; } // The computer writes it in its log.
}
