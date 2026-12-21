import { expect, test } from '@playwright/test';

test.use({ deviceScaleFactor: 2, viewport: { width: 1440, height: 900 } });

test('high-DPI rides keep the HUD and photos sharp and restore the ride budget on exit', async ({ page }) => {
  await page.goto('/?trail=meadow-run&at=2');
  await page.waitForFunction(() => window.__ride?.run);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__ride.ticks > 0);
  const size = () => page.evaluate(() => {
    const { width, height } = window.__ride.scene3d.canvas;
    return [width, height] as const;
  });
  const [width, height] = await size();
  expect(width).toBeGreaterThanOrEqual(1440);
  expect(width * height).toBeLessThanOrEqual(2_560_000);
  expect(width / height).toBeCloseTo(1.6, 2);
  await expect(page.locator('#c')).toHaveJSProperty('width', 2880);
  await expect(page.locator('#c')).toHaveJSProperty('height', 1800);
  await page.keyboard.press('i');
  await expect.poll(size).toEqual([2880, 1800]);
  await page.keyboard.press('Escape');
  await expect.poll(size).toEqual([width, height]);
  await page.setViewportSize({ width: 640, height: 400 });
  await expect.poll(size).toEqual([1280, 800]);
});

test('riders can trade detail for speed or select the native Retina image', async ({ page }) => {
  for (const q of ['low', 'high']) {
    await page.goto(`/?trail=a-line&at=2&q=${q}`);
    await page.waitForFunction(() => window.__ride?.run);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__ride.ticks > 0);
    const pixels = await page.evaluate(() => {
      const { width, height } = window.__ride.scene3d.canvas;
      return width * height;
    });
    if (q === 'high') expect(pixels).toBe(2880 * 1800);
    else {
      expect(pixels).toBeGreaterThan(1_000_000);
      expect(pixels).toBeLessThanOrEqual(1_100_000);
    }
  }
});
