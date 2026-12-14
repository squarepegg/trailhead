import { expect, test, type Page } from '@playwright/test';
import { installClock, runTicks, sync } from './clock.ts';
import { pumpTrackLap, rollersA } from './pumptrack.ts';

/**
 * The pump-track sandbox page (sandbox.html) in a real browser, in auto mode, where it pedals for you. A lap of rollers is ridden three
 * ways with real presses of Space: not pumping, pumping well (load over the crest, push into the trough) and pumping at the wrong time
 * (pushing uphill). Each lap must take exactly as long as it does in Node, and pumping well must be clearly faster than not pumping,
 * and pumping badly clearly slower. That is the whole point of the page: timing is the skill.
 */

async function rideALap(page: Page, pump: (x: number) => boolean) {
  const lap = pumpTrackLap(pump);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await installClock(page);
  await page.goto('/sandbox.html?mode=auto');
  await page.waitForFunction(() => window.__sandbox !== undefined, undefined, { polling: 100 });
  expect(await page.evaluate(() => window.__sandbox.mode)).toBe('auto');
  await sync(page);
  let cur = 0;
  const to = async (t: number) => {
    if (t > cur) await runTicks(page, t - cur);
    cur = t;
  };
  for (const p of lap.presses) {
    await to(p.down);
    await page.keyboard.down('Space');
    await to(p.up);
    await page.keyboard.up('Space');
  }
  await to(lap.ticks + 2);
  const got = await page.evaluate(() => window.__sandbox.tel.laps.map((l) => ({ time: l.time, outcome: l.outcome, pumps: l.pumps })));
  return { lap, got, errors };
}

test('the pump track rewards pumping on the backsides and punishes pumping uphill', async ({ page, context }, info) => {
  const none = await rideALap(page, () => false);
  await info.attach('not pumping', { body: await page.screenshot(), contentType: 'image/png' });

  const goodPage = await context.newPage();
  const good = await rideALap(goodPage, rollersA(4, 12));
  await info.attach('pumping well', { body: await goodPage.screenshot(), contentType: 'image/png' });

  const badPage = await context.newPage();
  const bad = await rideALap(badPage, rollersA(0, 3));
  await info.attach('pumping uphill', { body: await badPage.screenshot(), contentType: 'image/png' });

  for (const [name, r] of [['not pumping', none], ['pumping well', good], ['pumping uphill', bad]] as const) {
    expect(r.lap.outcome, `${name}: finishes in Node`).toBe('finish');
    expect(r.got, `${name}: one lap, finished`).toHaveLength(1);
    expect(r.got[0]!.outcome, `${name}: finished in the browser`).toBe('finish');
    expect(r.got[0]!.time, `${name}: the browser lap takes as long as the Node one`).toBeCloseTo(r.lap.time, 6);
    expect(r.got[0]!.pumps, `${name}: every press of Space counted`).toBe(r.lap.presses.length);
    expect(r.errors, `${name}: no errors on the page`).toEqual([]);
  }
  expect(good.got[0]!.time, 'pumping well is over a second faster than not pumping').toBeLessThan(none.got[0]!.time - 1);
  expect(bad.got[0]!.time, 'pumping uphill is slower than not pumping').toBeGreaterThan(none.got[0]!.time + 0.5);
});
