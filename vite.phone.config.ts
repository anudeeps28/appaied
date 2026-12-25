import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/** The phone's page, served by the mailbox. */
export default defineConfig({
  root: 'src/web', plugins: [react()],
  build: { outDir: resolve('out/phone'), emptyOutDir: true, target: 'safari16.4', assetsInlineLimit: 0 },
});
