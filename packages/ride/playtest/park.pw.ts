import { expect, test } from '@playwright/test';
import { TRAILS, trailById } from '../src/park.ts';
import { differences, replay } from '../src/replay.ts';
import { badLandings, onKeys, open, screenshot } from './checks.ts';
import { ride, shotTicks } from './rider.ts';

/**
 * The bike park in a real browser, ridden the way a person rides it: every trail, with real key presses from a scripted player who
 * pedals, brakes before the lips and pumps into every jump (Space held through the compression, let go on the kick-up). The ride must
 * finish with no crash, no cased landing and no sketchy one, and the browser's recording of it must match the one made in Node tick
 * for tick, so the browser rides the same physics the tests do. Screenshots along the way are attached to the report.
 */

for (const t of TRAILS) {
  test(`rides ${t.name} on the keyboard, pumping into every jump, clean`, async ({ page }, info) => {
    const rec = onKeys('player', t.id);
    expect(rec.expect!.finished, 'the scripted player finishes in Node').toBe(true);
    const errors = await open(page, t.id);

    await ride(page, rec, { shots: shotTicks(rec, 30 * 120, 8), shot: screenshot(page, info, t.id) });

    const got = await page.evaluate(() => window.__ride.recording());
    expect(got, 'the browser recorded the ride').not.toBeNull();
    expect(got!.course).toEqual(rec.course);
    expect(got!.inputs, 'every tick got the keys the player pressed').toEqual(rec.inputs);
    expect(differences(got!.expect!, rec), 'the browser rode it exactly as Node did').toEqual([]);
    expect(got!.expect!.finished, 'finished the lap').toBe(true);
    expect(got!.expect!.crashes, 'no crashes').toBe(0);
    expect(badLandings(got!), 'no cased or sketchy landings').toEqual([]);
    expect(await page.evaluate(() => window.__ride.run?.over), 'the run is over: lap done').toBe(true);
    expect(errors, 'no errors on the page').toEqual([]);
  });
}

test('tells a rider who lets it run into the pro line that they overshot, not that they cased it', async ({ page }, info) => {
  // Coasting into Crabapple's first gap without braking flies past the landing. The game has to say so.
  const t = trailById('crabapple')!;
  const rec = onKeys('coast', t.id, 30);
  let crash = 0;
  replay(rec, (tick, _, run) => {
    if (!crash && run.crashes > 0) crash = tick;
  });
  expect(crash, 'coasting crashes on the first gap').toBeGreaterThan(0);
  const errors = await open(page, t.id);
  const said: string[] = [];
  await ride(page, rec, {
    upTo: crash + 30,
    shots: [crash + 30],
    shot: async (tick) => {
      said.push(...(await page.evaluate(() => window.__ride.toasts)));
      await screenshot(page, info, t.id)(tick);
    },
  });
  expect(said.join(' / ')).toContain('TOO FAST: OVERSHOT THE LANDING');
  expect(said.join(' / ')).not.toContain('CASED IT');
  expect(errors, 'no errors on the page').toEqual([]);
});
