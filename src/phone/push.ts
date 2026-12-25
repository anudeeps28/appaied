import { generateVAPIDKeys, sendNotification } from 'web-push';
import type { PushTarget } from '../link/index.ts';

export interface PushKeys { publicKey: string; privateKey: string }
const ABOUT = 'https://anudeeps28.github.io/appaied/'; // Notification services want to know who sends.
const KEEP_S = 12 * 60 * 60;

export const newPushKeys = (): PushKeys => generateVAPIDKeys();

/** Sends one notification straight to the phone's own service. It is locked for that phone. `gone`: the service doesn't know this phone, which can also be a passing mistake on its side. */
export async function sendPush(target: PushTarget, news: { title: string; body: string }, keys: PushKeys): Promise<'sent' | `gone ${number}`> {
  try {
    await sendNotification(target, JSON.stringify(news), { vapidDetails: { subject: ABOUT, ...keys }, TTL: KEEP_S, timeout: 20_000, urgency: 'high' });
    return 'sent';
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) return `gone ${status}`;
    throw new Error(`The notification service said ${status ?? 'nothing'}.`); // Its own error holds the phone's address.
  }
}
