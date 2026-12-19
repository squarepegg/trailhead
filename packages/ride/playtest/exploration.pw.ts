import { expect, test } from '@playwright/test';
import { open } from './checks.ts';
import { idle, runTicks, sync } from './clock.ts';

test('keyboard exploration, map pins and exit survive denied gamepads and full storage', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Uses Chromium’s gamepad Permissions Policy');
  await page.route(url => url.search === '?trail=switchback', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'Permissions-Policy': 'gamepad=()' } });
  });
  const errors = await open(page, 'switchback');
  await idle(page);
  await expect(page.evaluate(() => navigator.getGamepads())).rejects.toThrow(/SecurityError/);
  await page.locator('[data-desk="hub"]').click();
  await page.locator('[data-explore="summit"]').click();
  await sync(page);
  await runTicks(page, 12);
  const stats = page.locator('.range-ui output');
  await expect(stats).toHaveText(/^0 km\/h/);
  await page.keyboard.press('p');
  // Fill this isolated origin without touching the game's keys. Leave less
  // than a map entry free even when the browser's quota varies.
  await page.evaluate(() => {
    for (let size = 8 * 1024 * 1024; size >= 16; size /= 2) {
      try { localStorage.setItem(`pressure-${size}`, 'x'.repeat(size)); }
      catch (e) { if (!(e instanceof DOMException && e.name === 'QuotaExceededError')) throw e; }
    }
  });
  await expect(page.evaluate(() => localStorage.setItem('probe', 'x'.repeat(64)))).rejects.toThrow(/QuotaExceededError/);
  await page.keyboard.down('w');
  await runTicks(page, 180, 8);
  await page.keyboard.up('w');
  await expect(stats).toHaveText(/^[1-9]\d* km\/h/);
  await page.keyboard.press('m');
  await expect(page.locator('.range-pins button')).toHaveCount(1);
  await page.keyboard.press('r');
  await runTicks(page, 12);
  await expect(stats).toHaveText(/^0 km\/h/);
  await page.locator('.range-ui [data-key="Escape"]').click();
  await expect(page.locator('.open-range')).toHaveCount(0);
  await expect(page.locator('[data-explore="summit"]')).toBeVisible();
  expect(errors).toEqual([]);
});
