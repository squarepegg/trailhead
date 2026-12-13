import { defineConfig, devices } from '@playwright/test';

/**
 * Browser playtests: `pnpm --filter @viz/ride playtest`. Chromium only by default; `PLAYTEST_ENGINES=all` adds Firefox and WebKit,
 * to see whether their Math gives the same runs as V8 (recordings are only promised to match on the engine that made them).
 */
const all = process.env.PLAYTEST_ENGINES === 'all';
const PORT = 5210;

export default defineConfig({
  testDir: 'playtest',
  testMatch: '*.pw.ts',
  timeout: 5 * 60_000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: { baseURL: `http://localhost:${PORT}`, viewport: { width: 960, height: 540 }, acceptDownloads: true },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 960, height: 540 } } },
    ...(all
      ? [
          { name: 'firefox', use: { ...devices['Desktop Firefox'], viewport: { width: 960, height: 540 } } },
          { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 960, height: 540 } } },
        ]
      : []),
  ],
  webServer: { command: `pnpm exec vite --port ${PORT} --strictPort`, url: `http://localhost:${PORT}/?demo`, reuseExistingServer: !process.env.CI },
});
