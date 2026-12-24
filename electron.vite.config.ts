import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

export default defineConfig({
  main: { build: { rollupOptions: { input: { main: resolve('src/main.ts') } } } },
  preload: {
    build: {
      externalizeDeps: false,
      rollupOptions: { input: { preload: resolve('src/preload.ts') }, output: { format: 'cjs', entryFileNames: '[name].cjs' } },
    },
  },
  renderer: {
    root: 'src/ui',
    plugins: [react()],
    build: { outDir: resolve('out/renderer'), rollupOptions: { input: resolve('src/ui/index.html') } },
  },
});
