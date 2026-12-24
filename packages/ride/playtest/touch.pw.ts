import { setTimeout as delay } from 'node:timers/promises';
import { expect, test, type Locator } from '@playwright/test';
import { decode, replay } from '../src/replay.ts';
import { installClock, runTicks, sync } from './clock.ts';

test.use({ hasTouch: true, viewport: { width: 390, height: 720 } });
test.beforeEach(async ({ browserName }) => {
  test.skip(browserName !== 'chromium', 'Uses CDP to hold, move and cancel real browser touches');
});

async function center(control: Locator, id: number) {
  await expect(control).toBeVisible();
  const { x, y, width, height } = (await control.boundingBox())!;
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
  // Letting go of the crouch hops, so by now Sprint may have become a trick: check every button.
  await expect(page.locator('#thumbs .held')).toHaveCount(0);

  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  await rideInput(true, false);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await rideInput(false, false);
  await expect(crouch).not.toHaveClass(/\bheld\b/);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
});

test('touch stick meters steering through a berm and centres when interrupted', async ({ page, context }) => {
  await installClock(page);
  await page.goto('/?trail=a-line-rush&at=87');
  await page.waitForFunction(() => !!window.__ride?.run, undefined, { polling: 50 });
  await page.keyboard.press('Enter');
  await sync(page);
  await runTicks(page, 2);
  const pad = page.getByRole('group', { name: 'Steer and pitch' });
  const knob = pad.locator('i');
  const at = await center(pad, 1);
  const cdp = await context.newCDPSession(page);
  async function sample() {
    await runTicks(page, 18);
    const { mask, carve } = await page.evaluate(() => ({
      mask: window.__ride.recording()!.inputs.at(-1)![0],
      carve: window.__ride.run!.rush!.carve,
    }));
    const input = decode(mask);
    return { steer: input.steer ?? 0, lean: input.lean, carve };
  }

  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...at, x: at.x - 3 }] });
  expect(await sample()).toMatchObject({ steer: 0, lean: 0 });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...at, x: at.x - 14, y: at.y + 9 }] });
  await expect(knob).toHaveCSS('translate', /^-/);
  const fine = await sample();
  expect(fine.steer).toBeGreaterThan(-0.5);
  expect(fine.steer).toBeLessThan(-0.12);
  expect(fine.lean).toBe(0);
  expect(fine.carve).toBeLessThan(-0.08);

  // Stay captured beyond the rim, then countersteer without lifting.
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...at, x: at.x + 52 }] });
  await expect(knob).toHaveCSS('translate', /^[1-9]/);
  const lock = await sample();
  expect(lock.steer).toBe(1);
  expect(lock.carve).toBeGreaterThan(0);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  expect(await sample()).toMatchObject({ steer: 0, lean: 0 });
  await expect(pad).not.toHaveClass(/\bheld\b/);

  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...at, x: at.x - 24 }] });
  expect((await sample()).steer).toBeLessThan(-0.5);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  expect(await sample()).toMatchObject({ steer: 0, lean: 0 });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

  const rec = (await page.evaluate(() => window.__ride.recording()))!;
  expect(replay(rec).outcome).toEqual(rec.expect);
});

test('phone riders can pitch and perform tricks in the same jump', async ({ page, context }, info) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await installClock(page);
  await page.goto('/');
  await page.locator('[data-meadow]').tap();
  await sync(page);
  await runTicks(page, 24);
  const controls = page.locator('#thumbs');
  const cdp = await context.newCDPSession(page);
  const retry = controls.getByRole('button', { name: 'Retry' });
  const at = await center(controls.getByRole('group', { name: 'Steer and pitch' }), 1);

  const actions = controls.getByRole('group', { name: 'Ride and tricks' }).getByRole('button');
  for (const [name, id, sign, sideways] of [
    ['Whip', 'whip', 1, 30],
    ['Barspin', 'barspin', -1, 0],
    ['Tabletop', 'table', 1, 0],
  ] as const) {
    await expect(actions).toHaveText(['Sprint', 'Brake', 'Crouch']);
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

    const nose = { ...at, x: at.x + sideways, y: at.y - sign * 25 };
    const before = await page.evaluate(() => window.__ride.run!.bike.angle);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [nose] });
    await runTicks(page, 2);
    const trick = await center(controls.getByRole('button', { name, exact: true }), 2);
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

  // Riding went full screen, and a full-screen window cannot be resized.
  await page.evaluate(() => document.exitFullscreen());
  for (const [width, height] of [[320, 640], [640, 320]] as const) {
    await page.setViewportSize({ width, height });
    await runTicks(page, 2);
    const blocked = await controls.locator('.thumb-pad, button:not([hidden])').evaluateAll(buttons => buttons.flatMap(button => {
      const { x, y, right, bottom, width, height } = button.getBoundingClientRect();
      const target = document.elementFromPoint(x + width / 2, y + height / 2);
      return x < 0 || y < 0 || right > innerWidth || bottom > innerHeight || !button.contains(target) ? [button.textContent] : [];
    }));
    expect(blocked, `${width}×${height} touch layout`).toEqual([]);
    const cluster = (await controls.getByRole('group', { name: 'Ride and tricks' }).boundingBox())!;
    expect(cluster.height, 'right cluster leaves the trail ahead clear').toBeLessThan(160);
    await info.attach(`${width}×${height}`, { body: await page.screenshot(), contentType: 'image/png' });
  }
});

test('a sprint held off a lip stays a sprint until it is let go', async ({ page, context }) => {
  await installClock(page);
  await page.goto('/');
  await page.locator('[data-meadow]').tap();
  await sync(page);
  await runTicks(page, 24);
  const cdp = await context.newCDPSession(page);
  const crouch = await center(page.getByRole('button', { name: 'Crouch' }), 1);
  const sprint = await center(page.getByRole('button', { name: 'Sprint', exact: true }), 2);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [crouch] });
  await runTicks(page, 66);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [sprint] });
  await expect(page.getByRole('button', { name: 'Tabletop' })).toHaveCount(0);
  for (let i = 0; i < 12 && !await page.getByRole('button', { name: 'Tabletop' }).count(); i++) await runTicks(page, 4);
  await expect(page.getByRole('button', { name: 'Tabletop' }), 'in the air').toBeVisible();
  await expect(page.getByRole('button', { name: 'Sprint', exact: true })).toHaveClass(/\bheld\b/);
  expect(await page.evaluate(() => window.__ride.run!.bike.jumpTricks.pose?.id)).toBeUndefined();

  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await runTicks(page, 2);
  await expect(page.getByRole('button', { name: 'Barspin' })).toBeVisible();
  await runTicks(page, 2);
  const inputs = (await page.evaluate(() => window.__ride.recording()))!.inputs;
  expect(!!decode(inputs.at(-1)![0]).sprint, 'the lifted sprint is released').toBe(false);
});

test('POV switches to first person and is remembered', async ({ page }, info) => {
  await page.setViewportSize({ width: 740, height: 360 });
  await installClock(page);
  await page.goto('/');
  await page.locator('[data-meadow]').tap();
  await sync(page);
  await runTicks(page, 60);
  const pov = page.getByRole('button', { name: 'First-person view' });
  await expect(pov).toHaveAttribute('aria-pressed', 'false');
  await page.screenshot({ path: info.outputPath('chase.png') });
  await pov.tap();
  await runTicks(page, 4);
  await expect(pov).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: info.outputPath('pov.png') });

  await page.reload();
  await page.locator('[data-meadow]').tap();
  await sync(page);
  await runTicks(page, 2);
  await expect(pov).toHaveAttribute('aria-pressed', 'true');
  await pov.tap();
  await runTicks(page, 2);
  await expect(pov).toHaveAttribute('aria-pressed', 'false');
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
