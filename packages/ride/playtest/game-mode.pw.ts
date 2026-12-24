import { expect, test, type Page } from '@playwright/test';

test.skip(({ browserName }) => browserName === 'firefox', 'Playwright cannot emulate a phone in Firefox');
test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 760 } });

/** Headless browsers have no screen to turn: note each request, and whether the page was full screen when it came. */
async function stubLock(page: Page, outcome: 'turns' | 'refuses') {
  await page.addInitScript(result => {
    const locks: string[] = [];
    Object.assign(window, { locks });
    Object.defineProperty(ScreenOrientation.prototype, 'lock', { configurable: true, value: async (to: string) => {
      locks.push(`${to} ${document.fullscreenElement ? 'full screen' : 'in a tab'}`);
      if (result === 'refuses') throw new DOMException('refused', 'NotSupportedError');
    } });
  }, outcome);
}
const locks = (page: Page) => page.evaluate(() => Reflect.get(window, 'locks') as string[]);
const full = (page: Page) => page.evaluate(() => !!document.fullscreenElement);
const retry = (page: Page) => page.getByRole('button', { name: 'Retry' });

test.describe('Android', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Android browsers only');

  test('starting a ride fills the screen sideways, and a tap brings it back after a swipe out', async ({ page }) => {
    await stubLock(page, 'turns');
    await page.goto('/');
    await page.getByRole('button', { name: 'Bike Park', exact: true }).tap();
    await page.locator('[data-page="conditions"]').tap();
    await expect(page.getByRole('heading', { name: 'Conditions' })).toBeVisible();
    expect(await full(page), 'browsing the lodge leaves the browser alone').toBe(false);
    await page.locator('[data-page="trails"]').first().tap();

    await page.locator('[data-meadow]').tap();
    await expect.poll(() => locks(page)).toEqual(['landscape full screen']);
    await expect(page.locator('#home'), 'no link out of the game under the thumbs').toBeHidden();

    await page.evaluate(() => document.exitFullscreen());
    await retry(page).tap();
    await expect.poll(() => locks(page)).toEqual(['landscape full screen', 'landscape full screen']);
    await page.getByRole('button', { name: 'Leave ride' }).tap();
    await expect(page.locator('[data-meadow]')).toBeVisible();
    expect(await full(page), 'the lodge between rides stays full screen').toBe(true);
  });

  test('exploring the range fills the screen too', async ({ page }) => {
    await stubLock(page, 'turns');
    await page.goto('/');
    await page.locator('[data-desk="hub"]').tap();
    await page.locator('[data-explore="summit"]').tap();
    await expect.poll(() => locks(page)).toEqual(['landscape full screen']);
  });

  test('a refused turn leaves the ride running', async ({ page }) => {
    const errors: Error[] = [];
    page.on('pageerror', error => errors.push(error));
    await stubLock(page, 'refuses');
    await page.goto('/');
    await page.locator('[data-meadow]').tap();
    await expect.poll(() => locks(page)).toHaveLength(1);
    await expect.poll(() => page.evaluate(() => window.__ride.ticks)).toBeGreaterThan(10);
    expect(errors).toEqual([]);
  });
});

test('iPhone browsers offer the Home Screen, and the ride still starts in the tab', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: false });
    Reflect.deleteProperty(ScreenOrientation.prototype, 'lock');
  });
  await page.goto('/');
  await expect(page.getByText('Add to Home Screen')).toBeVisible();
  await page.locator('[data-meadow]').tap();
  await expect(retry(page)).toBeVisible();
  expect(await full(page)).toBe(false);
});

test('opened from the Home Screen, the install note is gone', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  await page.goto('/');
  await expect(page.locator('[data-meadow]')).toBeVisible();
  await expect(page.getByText('Add to Home Screen')).toHaveCount(0);
});

for (const [width, height] of [[844, 390], [740, 360], [390, 760]] as const) {
  test(`every ride control is reachable at ${width}×${height}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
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
