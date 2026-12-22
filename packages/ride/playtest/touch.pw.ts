import { setTimeout as delay } from 'node:timers/promises';
import { expect, test, type Locator } from '@playwright/test';
import { decode } from '../src/replay.ts';
import { installClock, runTicks, sync } from './clock.ts';

test.use({ hasTouch: true, viewport: { width: 390, height: 720 } });
test.beforeEach(async ({ browserName }) => {
  test.skip(browserName !== 'chromium', 'Uses CDP to hold, move and cancel real browser touches');
});

async function center(button: Locator, id: number) {
  await expect(button).toBeVisible();
  const { x, y, width, height } = (await button.boundingBox())!;
  return { x: x + width / 2, y: y + height / 2, id };
}

test('downhill controls survive a long press and release on lift, cancellation and blur', async ({ page, context }) => {
  await installClock(page);
  await page.goto('/');
  await page.locator('[data-meadow]').tap();
  await sync(page);
  await runTicks(page, 2);
  const crouch = page.getByRole('button', { name: 'Crouch', exact: true });
  const sprint = page.getByRole('button', { name: 'Sprint', exact: true });
  const point = await center(crouch, 1), second = await center(sprint, 2);
  const cdp = await context.newCDPSession(page);
  async function rideInput(pump: boolean, sprint: boolean) {
    await runTicks(page, 12);
    const [mask] = (await page.evaluate(() => window.__ride.recording()?.inputs.at(-1)))!;
    const input = decode(mask);
    expect({ pump: input.pump, sprint: !!input.sprint }).toEqual({ pump, sprint });
  }

  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  // Give the browser's native long-press recognizer time to fire; game time is fixed separately.
  await delay(650);
  expect(await page.evaluate(() => document.getSelection()?.toString())).toBe('');
  await rideInput(true, false);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...point, y: point.y - 130 }] });
  await rideInput(true, false);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await rideInput(false, false);

  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point, second] });
  await rideInput(true, true);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await rideInput(false, false);
  await expect(crouch).not.toHaveClass(/\bheld\b/);
  await expect(sprint).not.toHaveClass(/\bheld\b/);

  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  await rideInput(true, false);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await rideInput(false, false);
  await expect(crouch).not.toHaveClass(/\bheld\b/);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
});

test('opening the range map releases the held ride button', async ({ page, context }) => {
  await installClock(page);
  await page.goto('/?trail=switchback');
  await page.locator('[data-desk="hub"]').tap();
  await page.locator('[data-explore="summit"]').tap();
  await sync(page);
  const range = page.locator('.range-ui');
  const ride = range.getByRole('button', { name: 'Ride', exact: true });
  const point = await center(ride, 1);
  expect(await ride.evaluate(button => button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))).toBe(false);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  await runTicks(page, 60);
  await expect(range.locator('output')).toHaveText(/^[1-9]\d* km\/h/);
  await page.keyboard.press('m');
  await expect(range.getByRole('heading', { name: 'Field notes' })).toBeVisible();
  // Reset to a stop while the original touch is still down, then unpause the course.
  await page.keyboard.press('Home');
  await runTicks(page, 60);
  await expect(range.locator('output')).toHaveText(/^0 km\/h/);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
});
