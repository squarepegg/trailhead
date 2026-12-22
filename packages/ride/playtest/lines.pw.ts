import { setTimeout as delay } from 'node:timers/promises';
import { expect, test } from '@playwright/test';
import { CHECKPOINTS, JUMP, LAST_BANK, LENGTH, LINES, STEP_UP } from '../src/proto/world.ts';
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
  // Keep the finger down: the meter must run out and show it.
  const meter = page.getByRole('meter', { name: 'Focus' });
  await expect(meter).toBeVisible();
  await runTicks(page, 60, 2);
  await expect.poll(async () => Number(await meter.getAttribute('aria-valuenow'))).toBeLessThan(100);
  await page.screenshot({ path: test.info().outputPath('draw.png') });
  await runTicks(page, 360, 2);
  await expect(meter).toHaveAttribute('aria-valuenow', '0');
  await page.mouse.up();
  expect(await page.evaluate(() => window.__proto.sim.path.length)).toBeGreaterThan(0);
  await expect(page.getByRole('button', { name: 'Pop', exact: true })).toBeHidden();
  await page.mouse.click(370, 180);
  expect(await page.evaluate(() => window.__proto.sim.pops.length)).toBe(1);
  await runTicks(page, 2, 2);
  await page.screenshot({ path: test.info().outputPath('tap.png') });
  expect(errors).toEqual([]);
});

test('High Stakes banks at the board ride arches and retries from the last one earned', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  await installClock(page);
  await page.goto('/');
  await page.getByRole('link', { name: /High Stakes/ }).tap();
  await expect(page).toHaveTitle('High Stakes · Trailhead');
  await expect(page.getByRole('group', { name: 'Steering' })).toBeHidden();
  await expect(page.getByRole('meter', { name: 'Focus' })).toBeVisible();
  await sync(page);
  const advance = async (to: number) => {
    await page.evaluate(to => {
      const sim = window.__proto.sim;
      for (let i = 0; i < 330 && sim.s < to && !sim.down && !sim.finished; i++) window.__clock.run(10);
    }, to);
  };
  await page.evaluate(() => window.__proto.sim.draw([{ s: 36, d: 1.5 }, { s: 82, d: 1.5 }]));
  await advance(CHECKPOINTS[0]);
  const banked = Number(await page.locator('#banked').textContent());
  expect(banked).toBeGreaterThan(100);
  await expect(page.locator('#toast')).toHaveText(`BANKED +${banked}`);
  await page.evaluate(({ step, end }) => {
    const sim = window.__proto.sim;
    sim.draw([{ s: 106, d: 1.5 }, { s: 127, d: 1.5 }, { s: 138, d: 1.1 }, { s: end, d: 1.5 }]);
    sim.tapPop({ s: step - 2.5, d: 1.5 });
  }, { step: STEP_UP.s, end: LENGTH });
  await advance(LAST_BANK - 6);
  await expect(page.locator('#hint')).toContainText('Left: bank and roll');
  await page.screenshot({ path: info.outputPath('bank-or-gap.png') });
  await expect(page.locator('#risk')).toHaveText('250');
  const brake = page.getByRole('button', { name: 'Brake' });
  const box = (await brake.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await advance(JUMP.lip + .25);
  await page.mouse.up();
  await page.screenshot({ path: info.outputPath('gap.png') });
  await advance(LENGTH);
  await expect(page.locator('#toast')).toHaveText('SHORT ON THE GAP · lost 250');
  await expect(page.locator('#banked')).toHaveText(String(banked));
  await expect(page.locator('#risk')).toHaveText('0');
  await page.evaluate(() => {
    for (let i = 0; i < 140 && window.__proto.sim.down > 0; i++) window.__clock.run(1);
  });
  expect(await page.evaluate(() => window.__proto.sim.s)).toBe(CHECKPOINTS[0]);
  const safe = [...LINES[0]!.points.map(([s, d]) => ({ s, d })), { s: LENGTH, d: -1.1 }];
  await page.evaluate(points => window.__proto.sim.draw(points), safe);
  await advance(LENGTH);
  await expect(page.getByRole('heading', { name: 'Finished' })).toBeVisible();
  await expect(page.locator('#crashes')).toHaveText('1');
  await expect(page.locator('#clean-best')).toHaveText('—');
  await expect(page.locator('#score')).toHaveText(String(banked));
  await expect(page.locator('#best')).toContainText(`${banked} ·`);
  await page.getByRole('button', { name: 'Ride again' }).tap();
  await advance(5);
  await expect(page.locator('#banked')).toHaveText('0');
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.evaluate(points => window.__proto.sim.draw(points), safe);
  await advance(LENGTH);
  await expect(page.getByRole('heading', { name: 'Clean finish' })).toBeVisible();
  await expect(page.locator('#clean-best')).toContainText(' s');
  expect(errors).toEqual([]);
});

test('High Stakes keeps its ink panels clear of the controls on a small portrait phone', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await installClock(page);
  await page.goto('/lines.html?ride=stakes');
  await sync(page);
  await runTicks(page, 20, 2);
  const score = (await page.locator('#stats').boundingBox())!;
  const focus = (await page.getByRole('meter', { name: 'Focus' }).boundingBox())!;
  expect(score.x + score.width).toBeLessThan(focus.x);
  const brake = page.getByRole('button', { name: 'Brake' });
  await expect(brake).toBeInViewport();
  await expect(page.locator('#ride-name')).toBeVisible();
  await page.screenshot({ path: info.outputPath('ink-portrait.png') });
});

for (const [name, dx, dy] of [['WHIP', 56, 3], ['TABLETOP', -4, 55]] as const) {
  test(`a phone flick lands a ${name} without redrawing or spending focus`, async ({ page, context, browserName }, info) => {
    await installClock(page);
    await page.goto('/lines.html');
    await page.getByRole('button', { name: 'Draw', exact: true }).tap();
    await page.evaluate(s => { window.__proto.sim.s = s; }, JUMP.approach - 2);
    await sync(page);
    await runTicks(page, 15);
    await expect(page.locator('#hint')).toContainText('Jump ahead');
    await page.screenshot({ path: info.outputPath('approach.png') });
    for (let i = 0; i < 15 && !await page.evaluate(() => window.__proto.sim.trickWindow); i++) await runTicks(page, 8);
    await expect(page.locator('#hint')).toContainText('Swipe sideways');

    const point = { x: 330, y: 170 };
    const cdp = browserName === 'chromium' ? await context.newCDPSession(page) : null;
    const swipe = async (x: number, y: number, cancel = false, ticks = 4) => {
      if (cdp) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: point.x + x, y: point.y + y }] });
        await Promise.all([runTicks(page, ticks), ticks > 4 ? delay(350) : undefined]);
        await cdp.send('Input.dispatchTouchEvent', { type: cancel ? 'touchCancel' : 'touchEnd', touchPoints: [] });
      } else {
        await page.mouse.move(point.x, point.y);
        await page.mouse.down();
        await page.mouse.move(point.x + x, point.y + y);
        await Promise.all([runTicks(page, ticks), ticks > 4 ? delay(350) : undefined]);
        await page.mouse.up();
      }
    };
    if (cdp) await swipe(dx, dy, true);
    await swipe(44, 44); // ambiguous diagonal
    expect(await page.evaluate(() => window.__proto.sim.trick)).toBeNull();
    // Give the player time to notice takeoff, then let them trace a deliberate swipe.
    await runTicks(page, 100);
    await swipe(dx / 2, dy / 2, false, 52);
    await runTicks(page, 24, 2);
    await expect(page.locator('#toast')).toHaveText(name);
    await expect(page.getByRole('meter', { name: 'Focus' })).toHaveAttribute('aria-valuenow', '100');
    expect(await page.evaluate(() => {
      const { path, pops, risk, trickPose } = window.__proto.sim;
      return { path, pops, risk, posing: trickPose > .4 };
    })).toEqual({ path: [], pops: [], risk: 0, posing: true });
    await page.screenshot({ path: info.outputPath('trick.png') });
    await runTicks(page, 70);
    await expect(page.locator('#toast')).toHaveText(`${name} +150`);
  });
}
