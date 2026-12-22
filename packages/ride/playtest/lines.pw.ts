import { expect, test } from '@playwright/test';
import { installClock, runTicks, sync } from './clock.ts';

test.skip(({ browserName }) => browserName === 'firefox', 'Phone controls are checked in Chromium and WebKit');
test.use({ hasTouch: true, viewport: { width: 740, height: 360 } });

test('the lines prototype places the bike with a drag and follows a drawn swipe', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await installClock(page);
  await page.goto('/lines.html');
  await page.waitForFunction(() => !!window.__proto, undefined, { polling: 50 });
  await sync(page);
  await runTicks(page, 24, 2);

  const target = () => page.evaluate(() => window.__proto.sim.target);
  const before = await target();
  await page.mouse.move(280, 240);
  await page.mouse.down();
  await page.mouse.move(340, 240, { steps: 4 });
  await page.mouse.up();
  expect(await target()).toBeGreaterThan(before + 1);
  await runTicks(page, 60, 2);
  await page.screenshot({ path: test.info().outputPath('place.png') });

  await page.getByRole('button', { name: 'Draw', exact: true }).tap();
  await runTicks(page, 24, 2);
  await page.mouse.move(370, 300);
  await page.mouse.down();
  await page.mouse.move(370, 140, { steps: 12 });
  await page.mouse.up();
  expect(await page.evaluate(() => window.__proto.sim.path.length)).toBeGreaterThan(0);
  await runTicks(page, 2, 2);
  await page.screenshot({ path: test.info().outputPath('draw.png') });
  expect(errors).toEqual([]);
});
