import { expect, test, type Page } from '@playwright/test';
import { Demo } from '@viz/core';
import { DEMO_NOW } from '../src/course.ts';
import { fromView, livingCourse } from '../src/living.ts';
import { Keys } from '../src/input.ts';
import { keysFor } from '../src/keyplan.ts';
import type { Scene3D } from '../src/render3d.ts';
import { Run } from '../src/run.ts';
import { rushBot } from '../src/rush.ts';
import { installClock, runTicks, sync } from './clock.ts';

/** Plan on the real course, then press browser keys. No recording or app state is injected. */
async function descent(page: Page, run: Run) {
  const bot = rushBot(15), keys = new Keys();
  keys.steering = true;
  let last = 0, tick = 0;
  await sync(page);
  while (!run.over && tick < 10000) {
    const { held } = keysFor(bot(run), true);
    const up = [...keys.held].filter(k => !held.has(k));
    const down = [...held].filter(k => !keys.held.has(k));
    if (up.length || down.length) {
      if (tick > last) await runTicks(page, tick - last);
      last = tick;
      for (const k of up) { keys.up(k); await page.keyboard.up(k); }
      for (const k of down) { keys.down(k); await page.keyboard.down(k); }
    }
    run.step(keys.take());
    tick++;
  }
  expect(run.over && !run.dead).toBe(true);
  await runTicks(page, tick - last + 12);
  for (const k of keys.held) await page.keyboard.up(k);
  expect(await page.evaluate(() => window.__ride.recording()?.expect?.finished)).toBe(true);
}

test('keyboard lap to saved best, review, retry and a portable friend race', async ({ page, browser }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width: 540, height: 340 });
  const built = process.env.MOUNTAIN_BUILD === '1';
  if (built) {
    await page.goto('/?demo&hour=12&q=low');
    await page.locator('.mr-toggle').click();
    await page.getByLabel('Search repos').fill('brain');
    await page.getByRole('button', {name:'Pin brain', exact:true}).click();
    await page.locator('.mr-trail button:first-child').first().click();
    await expect(page.locator('.mr-body')).toContainText('Closed for CI');
    await installClock(page);
    await page.getByRole('link', {name:'Ride this trail'}).click();
    await expect(page).toHaveURL(/\/ride\/\?.*repo=brain/);
  } else {
    await installClock(page);
    await page.goto('/?demo&repo=brain');
  }
  await expect(page.locator('.welcome small')).toContainText('Closed');
  await page.getByRole('button', {name:'Ride trail', exact:true}).press('Enter');
  const v = new Demo(DEMO_NOW).snapshot(DEMO_NOW).find(v => v.name === 'brain')!;
  // This lap exercises keyboard input and saved results, not frame pacing.
  // Keep sampling the real scene and draw the finish, without making the CI
  // software GPU render hundreds of nearly identical intermediate frames.
  const restore = await page.evaluateHandle(() => {
    const scene = window.__ride.scene3d as Scene3D;
    const render = scene.render;
    let frame = 0;
    scene.render = view => {
      if (view.phase !== 'run' || frame++ % 24 === 0) render.call(scene, view);
    };
    return () => { scene.render = render; };
  });
  try {
    await descent(page, new Run(livingCourse({kind:'living',trail:'living',living:fromView(v,DEMO_NOW)})));
  } finally {
    await restore.evaluate(reset => reset());
    await restore.dispose();
  }
  await expect(page.locator('.receipt p')).toContainText('Personal best');
  if (built) {
    const map = await page.context().newPage();
    try {
      await map.goto('/?demo&q=low');
      await map.locator('.mr-toggle').click();
      const row = map.locator('.mr-trail').first();
      await expect(row).toContainText('brain');
      await expect(row).toContainText('PB');
      await row.locator('button').first().click();
      await map.getByRole('link', {name:'Ride version'}).first().click();
      await expect(map.locator('.receipt')).toContainText('Frozen edition');
      await expect(map.locator('.receipt ol')).toContainText('you');
    } finally { await map.close(); }
  }
  await page.getByRole('button',{name:'Watch section'}).press('Enter');
  await sync(page);
  await runTicks(page,20);
  expect(await page.evaluate(() => window.__ride.playback?.tick)).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Share challenge'}).press('Enter');
  const url = await page.getByLabel('Race link').inputValue();
  const visitor = await browser.newPage();
  try {
    await installClock(visitor);
    await visitor.goto(url);
    await visitor.getByRole('button',{name:'Race ghost'}).press('Enter');
    await sync(visitor);
    await runTicks(visitor,40);
    expect(await visitor.evaluate(() => window.__ride.recording()?.run.activity?.living?.repo)).toBe('brain');
  } finally { await visitor.close(); }
  await page.getByRole('button',{name:'Back to results'}).press('Enter');
  await page.getByRole('button',{name:'Practice section'}).press('Enter');
  await sync(page);
  await runTicks(page,20);
  expect(await page.evaluate(() => window.__ride.recording()?.run.practice)).toBe(true);
  await page.reload();
  await expect(page.locator('.receipt ol')).toContainText('you');
  await page.getByRole('button',{name:'Ride trail', exact:true}).press('Enter');
  await sync(page);
  await runTicks(page,40);
  expect(await page.evaluate(() => window.__ride.ticks)).toBe(40);
  expect(errors).toEqual([]);
});

test.describe('phone', () => {
  test.use({ hasTouch: true, viewport: { width:390, height:720 } });
  test('quick drop, hold to pump and exit from the track', async ({ page }) => {
    await page.goto('/');
    await page.locator('[data-meadow]').tap();
    const pump = page.getByRole('button', {name:'Crouch',exact:true});
    await expect(pump).toBeVisible();
    await expect(page.getByRole('group', {name:'Steer and pitch',exact:true})).toBeVisible();
    await expect(page.getByRole('button', {name:'Sprint',exact:true})).toBeVisible();
    await pump.tap();
    await expect.poll(() => page.evaluate(() => window.__ride.recording()?.inputs.some(([mask]) => (mask & 2) !== 0))).toBe(true);
    await page.getByRole('button',{name:'Leave ride'}).tap();
    await expect(page.locator('[data-meadow]')).toBeVisible();
  });
});
