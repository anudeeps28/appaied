import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { tempDir } from './helpers.ts';

const freePort = (): Promise<number> => new Promise(done => {
  const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => done(port)); });
});

/** The real mailbox with its real settings, running on this computer only. */
export async function startMailbox(...vars: string[]): Promise<{ url: string; close(): void }> {
  mkdirSync('out/phone', { recursive: true });
  const port = await freePort();
  const child = spawn(process.execPath, [resolve('node_modules/wrangler/bin/wrangler.js'), 'dev', '--config', 'relay/wrangler.jsonc', '--env', 'local', '--ip', '127.0.0.1', '--port', String(port), '--inspector-port', '0', '--persist-to', tempDir(), ...vars.flatMap(v => ['--var', v])],
    { env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let said = '';
  child.stdout.on('data', d => { said += d; });
  child.stderr.on('data', d => { said += d; });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 150; i += 1) {
    if (child.exitCode !== null) break;
    if (await fetch(`${url}/room/none`).then(() => true, () => false)) return { url, close: () => { child.kill(); } };
    await new Promise(r => setTimeout(r, 200));
  }
  child.kill();
  throw new Error(`The mailbox did not start: ${said}`);
}
