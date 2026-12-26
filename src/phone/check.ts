import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { z } from 'zod';

const n = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
/** Only the notification services of phone makers, so this computer can't be sent anywhere else. */
const PUSH_HOSTS = /^(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[\w-]+\.notify\.windows\.com)$/;
const key = z.string().regex(/^[\w-]{16,200}=*$/);

const message = z.discriminatedUnion('kind', [
  z.object({ n, kind: z.literal('join'), name: z.string().trim().min(1).max(40), key: z.string().regex(/^[\w-]{87}$/) }),
  z.object({ n, kind: z.literal('hello') }),
  z.object({ n, kind: z.literal('call'), name: z.string().max(40), args: z.array(z.unknown()).max(5), seen: z.string().max(100).optional() }),
  z.object({
    n, kind: z.literal('push'),
    target: z.union([
      z.object({
        endpoint: z.url({ protocol: /^https$/ }).max(2000).refine(u => PUSH_HOSTS.test(new URL(u).host), 'Not a notification service.'),
        keys: z.object({ p256dh: key, auth: key }),
      }),
      z.object({ service: z.literal('apple'), token: z.string().regex(/^[0-9a-fA-F]{20,400}$/) }),
      z.object({ service: z.literal('google'), token: z.string().regex(/^[\w:-]{20,400}$/) }),
    ]),
  }),
]);

export type Message = z.infer<typeof message>;
export const fromPhone = (data: unknown): Message => message.parse(data);

/** This computer itself, the home network, and other addresses that aren't on the internet. */
const HOME = { 4: new BlockList(), 6: new BlockList() }; // Apart, because one list counts every old address as a mapped new one.
([['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]] as const).forEach(([a, bits]) => HOME[4].addSubnet(a, bits, 'ipv4'));
([['::', 96], ['::ffff:0:0', 96], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const).forEach(([a, bits]) => HOME[6].addSubnet(a, bits, 'ipv6'));

/** Whether a link sent by a phone leads to the internet, so a stolen phone can't open the router or this computer. */
export async function isPublic(link: unknown): Promise<boolean> {
  try {
    const host = new URL(String(link)).hostname.replace(/^\[|\]$/g, '');
    const found = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host, { all: true });
    return found.length > 0 && found.every(({ address, family }) => (family === 6 ? !HOME[6].check(address, 'ipv6') : !HOME[4].check(address, 'ipv4')));
  } catch { return false; } // Not a link, or a site that isn't there.
}
