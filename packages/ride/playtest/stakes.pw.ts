import { expect, test } from '@playwright/test';
import { installClock, runTicks, sync } from './clock.ts';

test.use({ hasTouch: true, viewport: { width: 740, height: 360 } });
test.skip(({ browserName }) => browserName === 'firefox', 'Phone browser coverage');

test('the standalone Draw experiment stays off the Trail Board and rides native A-Line', async ({ page, context, browserName }, info) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await installClock(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Your Mountain', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: /High Stakes/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Bike Park', exact: true }).tap();
  await expect(page.getByRole('heading', { name: 'Trail board', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: /High Stakes/ })).toHaveCount(0);
  await page.goto('/high-stakes.html');
  await expect(page).toHaveTitle('High Stakes · A-Line Rush');
  await expect(page.getByRole('heading', { name: 'A-Line Rush' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__stakes?.scene.course?.trail?.id)).toBe('a-line-rush');
  await page.getByRole('button', { name: 'Drop in' }).tap();
  await sync(page);
  await runTicks(page, 24, 2);
  await expect(page.getByRole('dialog')).toBeHidden();
  if (browserName === 'chromium') {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 382, y: 300 }] });
    for (let i = 1; i <= 12; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 382 + 21 * i / 12, y: 300 - 9 * i }] });
    }
    await runTicks(page, 45, 2);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await page.mouse.move(382, 300);
    await page.mouse.down();
    await page.mouse.move(403, 192, { steps: 12 });
    await runTicks(page, 45, 2);
    await page.mouse.up();
  }
  expect(await page.evaluate(() => window.__stakes.ride.path.length)).toBeGreaterThan(1);
  expect(Number(await page.getByRole('meter', { name: 'Focus' }).getAttribute('aria-valuenow'))).toBeLessThan(100);
  await page.screenshot({ path: info.outputPath('native-aline.png') });
  await page.getByRole('button', { name: 'Restart run' }).tap();
  await runTicks(page, 8, 2);
  await expect(page.getByRole('meter', { name: 'Focus' })).toHaveAttribute('aria-valuenow', '100');
  expect(errors).toEqual([]);
});

test('bullet time slows the ride, releases instantly and runs out while held', async ({ page }, info) => {
  await installClock(page);
  await page.goto('/high-stakes.html');
  await page.waitForFunction(() => !!window.__stakes, undefined, { polling: 50 });
  await page.getByRole('button', { name: 'Drop in' }).tap();
  await sync(page);
  const time = () => page.evaluate(() => window.__stakes.ride.time);
  const meter = page.getByRole('meter', { name: 'Focus' });
  await runTicks(page, 60);
  const before = await time();
  await page.mouse.move(370, 250);
  await page.mouse.down();
  await runTicks(page, 60);
  const slow = await time();
  expect(slow - before).toBeCloseTo(.1, 2);
  await expect(meter).toHaveText('Focus · 0.2×');
  await page.screenshot({ path: info.outputPath('bullet-time.png') });

  await page.mouse.move(370, 225);
  await page.mouse.up();
  await runTicks(page, 60);
  expect(await time() - slow).toBeCloseTo(.5, 2);
  await expect(meter).toHaveText('Focus');

  await page.getByRole('button', { name: 'Restart run' }).tap();
  await sync(page);
  await runTicks(page, 12);
  await page.mouse.move(370, 250);
  await page.mouse.down();
  await runTicks(page, 380);
  await expect(meter).toHaveAttribute('aria-valuenow', '0');
  await expect(meter).toHaveText('Focus empty');
  const empty = await time();
  await runTicks(page, 60);
  expect(await time() - empty).toBeCloseTo(.5, 2);
  await page.mouse.up();
});

test('a burst of drawing input still advances the ride and captures the end of the line', async ({ page }) => {
  await installClock(page);
  await page.goto('/high-stakes.html');
  await page.waitForFunction(() => !!window.__stakes, undefined, { polling: 50 });
  await page.getByRole('button', { name: 'Drop in' }).tap();
  await sync(page);
  await runTicks(page, 24, 2);
  await page.mouse.move(382, 300);
  await page.mouse.down();
  for (let i = 1; i <= 5; i++) {
    await page.mouse.move(382 + 3 * i, 300 - 16 * i, { steps: 20 });
    await runTicks(page, 6, 2);
  }
  const drawing = await page.evaluate(() => {
    const { time, path } = window.__stakes.ride;
    return { time, end: path.at(-1)?.x ?? 0 };
  });
  expect(drawing.time).toBeGreaterThan(.23);
  expect(drawing.end).toBeGreaterThan(0);
  const target = await page.evaluate(() => {
    const { ride, scene } = window.__stakes;
    const p = scene.trailPoint(scene.camera.position.clone(), ride.path.at(-1)!.x + 3, 0).project(scene.camera);
    return { x: (p.x + 1) * innerWidth / 2, y: (1 - p.y) * innerHeight / 2 };
  });
  await page.mouse.move(target.x, target.y, { steps: 20 });
  await page.mouse.up(); // No intervening animation frame for the last group of moves.
  expect(await page.evaluate(() => window.__stakes.ride.path.at(-1)!.x)).toBeGreaterThan(drawing.end);
  await runTicks(page, 60, 2);
  expect(await page.evaluate(() => window.__stakes.ride.time)).toBeGreaterThan(drawing.time + .49);
});

test('losing and restoring the WebGL surface never silently runs the ride', async ({ page, browserName }, info) => {
  test.skip(browserName !== 'chromium', 'Force WebGL loss and restoration in Chromium');
  await installClock(page);
  await page.goto('/high-stakes.html');
  await page.waitForFunction(() => !!window.__stakes, undefined, { polling: 50 });
  await page.getByRole('button', { name: 'Drop in' }).tap();
  await sync(page);
  await runTicks(page, 24, 2);
  await page.mouse.move(382, 285);
  await page.mouse.down();
  await runTicks(page, 30, 2);
  const lose = await page.evaluateHandle(() => window.__stakes.scene.canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!);
  await lose.evaluate(ext => ext.loseContext());
  const interruption = page.getByRole('dialog', { name: 'Ride interrupted' });
  await expect(interruption).toContainText('lost the 3D view');
  await page.mouse.up();
  const hold = () => page.evaluate(() => {
    const { time, focus, banked } = window.__stakes.ride;
    return { time, focus, banked };
  });
  const before = await hold();
  await runTicks(page, 240);
  expect(await hold()).toEqual(before);
  await page.screenshot({ path: info.outputPath('graphics-interrupted.png') });

  await lose.evaluate(ext => ext.restoreContext());
  const resumeRide = page.getByRole('button', { name: 'Resume ride' });
  await expect(resumeRide).toBeVisible();
  await runTicks(page, 240);
  expect(await hold()).toEqual(before);
  await resumeRide.tap();
  await runTicks(page, 60, 2);
  await expect(interruption).toBeHidden();
  const after = await hold();
  expect(after.time - before.time).toBeCloseTo(.5, 2);
  expect(after.focus).toBe(before.focus);
  expect(after.banked).toBe(before.banked);
});
