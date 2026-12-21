import { defineConfig, devices } from '@playwright/test';

/**
 * Browser playtests: `pnpm --filter @viz/ride playtest`. Chromium only by default; `PLAYTEST_ENGINES=all` adds Firefox and WebKit,
 * which should replay the same bits as Node now the sim's transcendental Math is `fmath.ts`. WebKit draws the 3D view slowly on a CI
 * runner, so they get a longer timeout. `waitForFunction` polls on a timer: the clock owns `requestAnimationFrame`.
 */
const all = process.env.PLAYTEST_ENGINES === 'all';
const built = process.env.MOUNTAIN_BUILD === '1';
const PORT = built ? 5211 : 5210;

export default defineConfig({
  testDir: 'playtest',
  testMatch: '*.pw.ts',
  timeout: 10 * 60_000,
  // The 3D view is the only view and draws in software WebGL: one ride uses about six cores, so more workers only slow every ride.
  workers: process.env.CI ? 2 : 3,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: { baseURL: `http://localhost:${PORT}`, viewport: { width: 960, height: 540 }, acceptDownloads: true },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 960, height: 540 },
      launchOptions: process.platform === 'darwin' ? { args: ['--enable-gpu'] } : {} } },
    ...(all
      ? [
          { name: 'firefox', timeout: 15 * 60_000, use: { ...devices['Desktop Firefox'], viewport: { width: 960, height: 540 } } },
          { name: 'webkit', timeout: 15 * 60_000, use: { ...devices['Desktop Safari'], viewport: { width: 960, height: 540 } } },
        ]
      : []),
  ],
  webServer: {
    command: built ? `pnpm --filter @viz/web exec vite preview --port ${PORT} --strictPort` : `pnpm exec vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/?demo`, reuseExistingServer: !process.env.CI,
  },
});
