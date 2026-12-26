import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const STORE_RULES = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self' wss://appaied-phone.pages.dev; base-uri 'none'; form-action 'none'";

/** The phone's page, served by the mailbox. With `--mode store`: the copy inside the App Store and Play Store apps. */
export default defineConfig(({ mode }) => ({
  root: 'src/web',
  plugins: [react(), {
    name: 'store-rules',
    transformIndexHtml: () => (mode === 'store' ? [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: STORE_RULES }, injectTo: 'head-prepend' as const }] : []),
  }],
  define: { 'import.meta.env.VITE_STORE': JSON.stringify(mode === 'store' ? 'yes' : 'no'), 'import.meta.env.VITE_PUSH': JSON.stringify(process.env.STORE_PUSH === 'yes' ? 'yes' : 'no') },
  build: { outDir: resolve(mode === 'store' ? 'out/store' : 'out/phone'), emptyOutDir: true, target: 'safari16.4', assetsInlineLimit: 0 },
}));
