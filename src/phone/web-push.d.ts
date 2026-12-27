declare module 'web-push' {
  export function generateVAPIDKeys(): { publicKey: string; privateKey: string };
  export function sendNotification(target: { endpoint: string; keys: { p256dh: string; auth: string } }, payload: string,
    options: { vapidDetails: { subject: string; publicKey: string; privateKey: string }; TTL: number; timeout: number; urgency: 'normal' | 'high' }): Promise<unknown>;
}
