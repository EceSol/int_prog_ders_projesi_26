import { defineConfig } from 'vitest/config';

/** Performans ölçümü ayrı komutla çalışır (`pnpm perf`): süreler makineye bağlıdır, CI'ı düşürmemelidir. */
export default defineConfig({
  test: {
    include: ['test/performance/**/*.perf.ts'],
    globalSetup: ['test/support/postgres.ts'],
    testTimeout: 120_000,
    hookTimeout: 120_000,
    maxWorkers: 1,
    reporters: ['default'],
    silent: false,
  },
});
