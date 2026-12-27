import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import type { AppTarget } from '../link/index.ts';

const ASK_MS = 20_000;

/** Asks the person, then gets this phone's address from Apple or Google. Null when they say no. */
export async function askInApp(): Promise<AppTarget | null> {
  if ((await PushNotifications.requestPermissions()).receive !== 'granted') return null;
  const service = Capacitor.getPlatform() === 'ios' ? 'apple' : 'google';
  return new Promise((resolve, reject) => {
    const limit = setTimeout(() => reject(new Error('No address for notifications.')), ASK_MS);
    void PushNotifications.addListener('registration', ({ value }) => { clearTimeout(limit); resolve({ service, token: value }); });
    void PushNotifications.addListener('registrationError', ({ error }) => { clearTimeout(limit); reject(new Error(error)); });
    void PushNotifications.register();
  });
}
export const allowedInApp = async (): Promise<boolean> => (await PushNotifications.checkPermissions()).receive === 'granted';

/** The phone's own back button goes back a screen first. A tapped notification opens the inbox. */
export function startInApp(openInbox: () => void): void {
  void App.addListener('backButton', () => {
    const back = document.querySelector<HTMLElement>('.back') ?? document.querySelector<HTMLElement>('.nav:first-child:not([aria-current])');
    if (back) back.click();
    else void App.minimizeApp();
  });
  void PushNotifications.addListener('pushNotificationActionPerformed', openInbox);
}
