import { defineConfig, devices } from '@playwright/test';

/**
 * Real-time soak: `pnpm --filter @viz/ride perf`. A production build served by `vite preview`, on the real frame clock, one trail at a
 * time and serially (frame timing is meaningless when pages compete for the machine). Chromium only: it reports long tasks and the heap.
 * Not part of `pnpm playtest`, whose clock replaces the real one.
 */
const PORT = 5211;

export default defineConfig({
  testDir: '.',
  testMatch: '*.pw.ts',
  timeout: 10 * 60_000,
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: 'out/playwright-report' }]] : [['list']],
  outputDir: 'out/test-results',
  use: { baseURL: `http://localhost:${PORT}`, viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1,
    launchOptions: process.platform === 'darwin' ? { args: ['--enable-gpu'] } : {} } }],
  webServer: { command: `pnpm exec vite preview --port ${PORT} --strictPort`, cwd: '..', url: `http://localhost:${PORT}/?demo`, reuseExistingServer: !process.env.CI },
});
