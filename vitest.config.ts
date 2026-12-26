import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['test/**/*.test.ts'], testTimeout: 90_000, hookTimeout: 40_000, maxWorkers: 4, expect: { poll: { timeout: 10_000 } } } });
