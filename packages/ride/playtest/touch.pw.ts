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

test('phone riders can pitch and perform tricks in the same jump', async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await installClock(page);
  await page.goto('/');
  await page.locator('[data-meadow]').tap();
  await sync(page);
  await runTicks(page, 24);
  const controls = page.locator('#thumbs');
  const cdp = await context.newCDPSession(page);
  const retry = controls.getByRole('button', { name: 'Retry' });

  for (const [name, id, pitch, sign] of [
    ['Whip', 'whip', 'Nose up', 1],
    ['Barspin', 'barspin', 'Nose down', -1],
    ['Tabletop', 'table', 'Nose up', 1],
  ] as const) {
    const crouch = await center(controls.getByRole('button', { name: 'Crouch' }), 1);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [crouch] });
    await runTicks(page, 66);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    let air = 0;
    for (let i = 0; i < 12 && air < 0.15; i++) {
      await runTicks(page, 4);
      air = await page.evaluate(() => window.__ride.run!.bike.airTime);
    }
    expect(air, 'release crouch into a jump').toBeGreaterThanOrEqual(0.15);

    const nose = await center(controls.getByRole('button', { name: pitch }), 1);
    const trick = await center(controls.getByRole('button', { name, exact: true }), 2);
    const before = await page.evaluate(() => window.__ride.run!.bike.angle);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [nose, trick] });
    await runTicks(page, 16);
    const bike = await page.evaluate(() => {
      const b = window.__ride.run!.bike;
      return { angle: b.angle, pose: b.jumpTricks.pose?.id };
    });
    expect(bike.pose).toBe(id);
    expect(sign * (bike.angle - before)).toBeGreaterThan(0.1);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await runTicks(page, 2);
    const [mask] = (await page.evaluate(() => window.__ride.recording()?.inputs.at(-1)))!;
    const input = decode(mask);
    expect({ lean: input.lean, trick: input.tricks[id] }).toEqual({ lean: 0, trick: false });
    await retry.tap();
    await sync(page);
    await runTicks(page, 24);
  }

  for (const [width, height] of [[320, 640], [640, 320]] as const) {
    await page.setViewportSize({ width, height });
    const blocked = await controls.getByRole('button').evaluateAll(buttons => buttons.flatMap(button => {
      const { x, y, right, bottom, width, height } = button.getBoundingClientRect();
      const target = document.elementFromPoint(x + width / 2, y + height / 2);
      return x < 0 || y < 0 || right > innerWidth || bottom > innerHeight || !button.contains(target) ? [button.textContent] : [];
    }));
    expect(blocked, `${width}×${height} touch layout`).toEqual([]);
  }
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
