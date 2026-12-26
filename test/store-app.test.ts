import { generateKeyPairSync } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { notify, readAsk } from '../relay/notify.ts';
import type { AppView } from '../src/shared/index.ts';
import { createDemo } from '../src/web/demo.ts';

afterEach(() => { vi.unstubAllGlobals(); });
const APPLE = 'ab'.repeat(32);
const pem = (key: ReturnType<typeof generateKeyPairSync>['privateKey']): string => (key as unknown as { export(o: object): string }).export({ type: 'pkcs8', format: 'pem' });
const keys = {
  APPLE_TEAM: 'TEAM123456', APPLE_KEY_ID: 'KEY1234567', APPLE_KEY: pem(generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey),
  GOOGLE_ACCOUNT: JSON.stringify({ project_id: 'practice', client_email: 'push@practice.example', private_key: pem(generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey) }),
};
function answerWith(reply: (url: string) => Response) {
  const asked: { url: string; headers: Record<string, string>; body: string }[] = [];
  vi.stubGlobal('fetch', async (url: string, init: { headers: Record<string, string>; body: string }) => { asked.push({ url, headers: init.headers, body: String(init.body) }); return reply(url); });
  return asked;
}

it('only takes an address that can belong to a store app', () => {
  expect(readAsk(`notify apple ${APPLE}`)).toEqual({ service: 'apple', token: APPLE });
  expect(readAsk('notify google abc:DEF-123_456789012345')).toEqual({ service: 'google', token: 'abc:DEF-123_456789012345' });
  for (const bad of ['notify apple ../../evil/path/that/is/long', `notify apple ${APPLE} more`, 'notify other abcdefabcdefabcdefabcdef', 'notify google short', `notify apple ${'zz'.repeat(32)}`]) expect(readAsk(bad)).toBeNull();
});

it('tells Apple and Google that something needs the person, and nothing else', async () => {
  const asked = answerWith(url => (url.includes('oauth2') ? Response.json({ access_token: 'pass' }) : new Response('{}')));
  expect(await notify({ service: 'apple', token: APPLE }, keys)).toBe('sent');
  expect(await notify({ service: 'google', token: 'abc:DEF-123_456789012345' }, keys)).toBe('sent');
  const [apple, , google] = asked;
  expect(apple!.url).toBe(`https://api.push.apple.com/3/device/${APPLE}`);
  expect(apple!.headers).toMatchObject({ 'apns-topic': 'io.github.anudeeps28.appaied', 'apns-push-type': 'alert' });
  expect(JSON.parse(apple!.body)).toEqual({ aps: { alert: { title: 'AppAIed', body: 'Something needs you.' }, sound: 'default' } });
  expect(google!.url).toBe('https://fcm.googleapis.com/v1/projects/practice/messages:send');
  expect(JSON.parse(google!.body).message.notification).toEqual({ title: 'AppAIed', body: 'Something needs you.' });
});

it('knows an app that was removed from a service that has trouble, and works without keys', async () => {
  answerWith(url => (url.includes('oauth2') ? Response.json({ access_token: 'pass' }) : url.includes('apple') ? Response.json({ reason: 'Unregistered' }, { status: 410 }) : new Response('{}', { status: 503 })));
  expect(await notify({ service: 'apple', token: APPLE }, keys)).toBe('gone');
  expect(await notify({ service: 'google', token: 'abc:DEF-123_456789012345' }, keys)).toBe('failed');
  expect(await notify({ service: 'apple', token: APPLE }, {})).toBe('failed');
});

it('shows example jobs that behave like real ones, and sends nothing', async () => {
  const asked = answerWith(() => new Response('{}'));
  const { bridge } = await createDemo();
  const view = async (): Promise<AppView> => (await bridge.call('view', []) as { data: AppView }).data;
  const state = async (id: string) => (await view()).applications.find(a => a.id === id)?.state;
  expect((await bridge.call('submit', ['a2'])).ok).toBe(false); // The agreement is still open.
  await bridge.call('edit', ['a2', '0/agree', 'Yes']);
  expect((await bridge.call('submit', ['a2'])).ok).toBe(true);
  await expect.poll(() => state('a2'), { timeout: 5000 }).toBe('submitted');
  await bridge.call('answer', ['a1', '0/start', 'In two weeks', true]);
  await expect.poll(() => state('a1'), { timeout: 6000 }).toBe('ready');
  await bridge.call('applyTo', [['j1']]);
  await expect.poll(() => state('of-j1'), { timeout: 6000 }).toBe('ready');
  expect(await bridge.call('applyToLink', ['https://x.example'])).toMatchObject({ ok: false });
  expect(asked).toEqual([]);
});
