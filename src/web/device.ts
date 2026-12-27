import type { PushTarget } from '../link/index.ts';
import { STORE, STORE_PUSH } from './store-app.ts';

const agent = navigator.userAgent;
export const isApple = /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);
export const isInstalled = (): boolean => STORE || matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
export const deviceName = (): string => (/iPad/.test(agent) ? 'iPad' : isApple ? 'iPhone' : /Android/.test(agent) ? 'Android phone' : 'Phone');
export const canNotify = (): boolean => (STORE ? STORE_PUSH : 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window);
/** Whether the person already said yes on this phone. */
export const mayNotify = async (): Promise<boolean> => (STORE ? STORE_PUSH && await (await import('./native.ts')).allowedInApp() : 'Notification' in window && Notification.permission === 'granted');

/** Asks the person, then gets this phone's own address for notifications. Null when they say no. */
export async function askToNotify(pushKey: string): Promise<PushTarget | null> {
  if (STORE) return (await import('./native.ts')).askInApp();
  if (await Notification.requestPermission() !== 'granted') return null;
  const worker = await navigator.serviceWorker.ready;
  const key = Uint8Array.from(atob(pushKey.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  await (await worker.pushManager.getSubscription())?.unsubscribe(); // One made for an earlier computer would not work.
  const { endpoint, keys } = (await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })).toJSON();
  if (!endpoint || !keys?.p256dh || !keys.auth) throw new Error('No address for notifications.');
  return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}
