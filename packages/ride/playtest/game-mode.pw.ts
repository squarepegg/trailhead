import { expect, test, type Page } from '@playwright/test';

test.skip(({ browserName }) => browserName === 'firefox', 'Playwright cannot emulate a phone in Firefox');
test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 760 } });

const rideUrl = process.env.MOUNTAIN_BUILD === '1' ? '/ride/' : '/';
const full = (page: Page) => page.evaluate(() => !!document.fullscreenElement);
const retry = (page: Page) => page.getByRole('button', { name: 'Retry', exact: true });
const fullScreen = (page: Page) => page.getByRole('button', { name: 'Full screen', exact: true });

test.describe('Fullscreen-capable touch browser', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Use Chromium’s fullscreen API');

  test('fullscreen is opt-in without a rotation lock, even after the browser exits it', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(ScreenOrientation.prototype, 'lock', { configurable: true, value: async () => {
        Reflect.set(window, 'requestedRotationLock', true);
      } });
    });
    await page.goto(rideUrl);
    await page.locator('[data-meadow]').tap();
    const toggle = fullScreen(page);
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(await full(page)).toBe(false);
    await expect(page.locator('#home'), 'no link out of the game under the thumbs').toBeHidden();

    await toggle.tap();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(await full(page)).toBe(true);
    expect(await page.evaluate(() => Reflect.get(window, 'requestedRotationLock'))).toBeUndefined();

    await page.evaluate(() => document.exitFullscreen());
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await retry(page).tap();
    await expect.poll(() => page.evaluate(() => window.__ride.ticks)).toBeGreaterThan(10);
    expect(await full(page)).toBe(false);
    await toggle.tap();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await toggle.tap();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(await full(page)).toBe(false);
    await toggle.focus();
    await toggle.press('Enter');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Leave ride' }).tap();
    await expect.poll(() => full(page)).toBe(false);
  });

  test('exploring the range stays in the tab', async ({ page }) => {
    await page.goto(rideUrl);
    await page.locator('[data-desk="hub"]').tap();
    await page.locator('[data-explore="summit"]').tap();
    await expect(page.locator('.range-ui')).toBeVisible();
    expect(await full(page)).toBe(false);
  });

  test('a refused fullscreen request leaves the ride running', async ({ page }) => {
    const errors: Error[] = [];
    page.on('pageerror', error => errors.push(error));
    await page.addInitScript(() => {
      Element.prototype.requestFullscreen = async () => { throw new DOMException('refused', 'NotAllowedError'); };
    });
    await page.goto(rideUrl);
    await page.locator('[data-meadow]').tap();
    await fullScreen(page).tap();
    const ticks = await page.evaluate(() => window.__ride.ticks);
    await expect.poll(() => page.evaluate(() => window.__ride.ticks)).toBeGreaterThan(ticks + 10);
    expect(await full(page)).toBe(false);
    expect(errors).toEqual([]);
  });
});

test('iPhone browsers offer the Home Screen, and the ride still starts in the tab', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: false });
    Object.defineProperty(document, 'fullscreenEnabled', { value: false });
  });
  await page.goto(rideUrl);
  await page.getByRole('button', { name: 'Display', exact: true }).tap();
  await expect(page.getByText(/Add to Home Screen/)).toBeVisible();
  await page.getByRole('button', { name: /^Done/ }).tap();
  await page.locator('[data-meadow]').tap();
  await expect(retry(page)).toBeVisible();
  await expect(fullScreen(page)).toBeHidden();
  expect(await full(page)).toBe(false);
});

test('opened from the Home Screen, the install note is gone', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  await page.goto(rideUrl);
  await page.getByRole('button', { name: 'Display', exact: true }).tap();
  await expect(page.getByRole('heading', { name: 'Display', exact: true })).toBeVisible();
  await expect(page.getByText(/Add to Home Screen/)).toHaveCount(0);
});

test.describe('Display settings', () => {
  test.use({ deviceScaleFactor: 2 });

  test('low power chosen in the lodge follows the ride but leaves the HUD crisp', async ({ page }) => {
    await page.goto(`${rideUrl}?q=high`);
    const display = page.getByRole('button', { name: 'Display', exact: true });
    const low = page.getByRole('button', { name: 'Low power', exact: true });
    await display.tap();
    await expect(page.getByRole('button', { name: 'Full detail' })).toHaveAttribute('aria-pressed', 'true');
    await low.tap();
    await page.getByRole('button', { name: /^Done/ }).tap();
    await page.locator('[data-meadow]').tap();
    await expect(retry(page)).toBeVisible();
    await expect.poll(() => page.evaluate(() => [
      window.__ride.scene3d.canvas.width / innerWidth,
      document.querySelector<HTMLCanvasElement>('#c')!.width / innerWidth,
    ])).toEqual([1, 2]);

    await page.goto(rideUrl);
    await display.tap();
    await expect(low).toHaveAttribute('aria-pressed', 'true');
  });
});

for (const [width, height] of [[844, 390], [640, 320], [320, 640], [390, 760]] as const) {
  test(`every ride control is reachable at ${width}×${height}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await page.goto(rideUrl);
    await page.locator('[data-meadow]').tap();
    await expect(retry(page)).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__ride.ticks)).toBeGreaterThan(30);
    const blocked = await page.locator('#thumbs').locator('.thumb-pad, button:not([hidden])').evaluateAll(controls => controls.flatMap(control => {
      const { x, y, right, bottom, width, height } = control.getBoundingClientRect();
      const hit = document.elementFromPoint(x + width / 2, y + height / 2);
      return x < 0 || y < 0 || right > innerWidth || bottom > innerHeight || !control.contains(hit) ? [control.getAttribute('aria-label') ?? control.textContent] : [];
    }));
    expect(blocked).toEqual([]);
    await info.attach('ride', { body: await page.screenshot({ path: info.outputPath('ride.png') }), contentType: 'image/png' });
  });
}
