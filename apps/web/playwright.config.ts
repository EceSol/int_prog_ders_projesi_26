import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';
import path from 'node:path';

const envFile = path.join(import.meta.dirname, '../../.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const api = path.join(import.meta.dirname, '../api');
const reuseExistingServer = !process.env.CI;

/** Uçtan uca testler: gerçek tarayıcı, derlenmiş uygulama, gerçek veritabanı, Mailpit. Önce `pnpm build`. */
export default defineConfig({
  testDir: './e2e',
  // Testler aynı IP'den gelir ve giriş hız sınırını paylaşır.
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:3000',
    channel: 'chrome',
    locale: 'tr-TR',
    contextOptions: { reducedMotion: 'reduce' },
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'node --env-file=../../.env dist/main.js',
      cwd: api,
      url: 'http://localhost:3001/api/health',
      reuseExistingServer,
    },
    { command: 'node --env-file=../../.env dist/worker.js', cwd: api, wait: { stdout: /Worker hazır/ } },
    {
      command: 'pnpm start',
      env: { NODE_ENV: 'production' }, // .env'deki "development" değeri web sunucusuna geçmesin.
      url: 'http://localhost:3000/giris',
      reuseExistingServer,
    },
  ],
});
