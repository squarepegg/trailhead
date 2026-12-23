import { expect, test } from '@playwright/test';
import { installClock, runTicks, sync } from './clock.ts';

test.use({ hasTouch: true, viewport: { width: 740, height: 360 } });
test.skip(({ browserName }) => browserName === 'firefox', 'Phone browser coverage');

test('the Trail Board opens native A-Line with Draw, focus and the full chase rider', async ({ page, context, browserName }, info) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await installClock(page);
  await page.goto('/');
  await page.getByRole('link', { name: /High Stakes/ }).tap();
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
