import { defineConfig, devices } from '@playwright/test';

/**
 * Browser playtests: `pnpm --filter @viz/ride playtest`. Chromium only by default; `PLAYTEST_ENGINES=all` adds Firefox and WebKit,
 * which should replay the same bits as Node now the sim's transcendental Math is `fmath.ts`. WebKit draws the 3D view slowly on a CI
 * runner, so they get a longer timeout. `waitForFunction` polls on a timer: the clock owns `requestAnimationFrame`.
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
          { name: 'firefox', timeout: 15 * 60_000, use: { ...devices['Desktop Firefox'], viewport: { width: 960, height: 540 } } },
          { name: 'webkit', timeout: 15 * 60_000, use: { ...devices['Desktop Safari'], viewport: { width: 960, height: 540 } } },
        ]
      : []),
  ],
  webServer: { command: `pnpm exec vite --port ${PORT} --strictPort`, url: `http://localhost:${PORT}/?demo`, reuseExistingServer: !process.env.CI },
});
