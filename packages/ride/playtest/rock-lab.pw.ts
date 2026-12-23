import { expect, test } from '@playwright/test';
import { installClock, runTicks, sync } from './clock.ts';

test.skip(({ browserName }) => browserName === 'firefox', 'Phone controls are checked in Chromium and WebKit');
test.use({ hasTouch: true, viewport: { width: 740, height: 360 } });

test('Rock Lab drops straight in with a Pop button', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await installClock(page);
  await page.goto('/?trail=rock-lab');
  await page.locator('[data-action="start"]').tap();
  await sync(page);
  await runTicks(page, 24);
  await expect(page.getByRole('button', { name: 'Pop', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Crouch' })).toHaveCount(0);
  expect(await page.evaluate(() => window.__ride.run!.course.trail!.id)).toBe('rock-lab');
  expect(errors).toEqual([]);

  // Leaving goes back to the board with this trail picked, so its map route has to exist.
  await page.goto('/?trail=rock-lab');
  await expect(page.locator('[data-trail="rock-lab"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-route="rock-lab"]')).toHaveClass(/picked/);
  expect(errors).toEqual([]);

  for (const [name, at] of [['berm', 95], ['rock', 221]] as const) {
    await page.goto(`/?trail=rock-lab&at=${at}`);
    await page.waitForFunction(() => !!window.__ride?.run, undefined, { polling: 50 });
    await page.keyboard.press('Enter');
    await sync(page);
    await runTicks(page, 24, 2);
    await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
  }
  expect(errors).toEqual([]);
});
