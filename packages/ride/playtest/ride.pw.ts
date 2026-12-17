import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { keyPlan } from '../src/keyplan.ts';
import { check, differences, replay } from '../src/replay.ts';
import { clip } from './checks.ts';
import { installClock } from './clock.ts';
import { ride, shotTicks } from './rider.ts';

/**
 * Every recording in `src/replays/` that a keyboard could have made (a run you saved with P, or a bot recorded with `--keys`) is ridden
 * in a real browser with real key presses, tick for tick. The browser's own recording of that ride must come out bit for bit as the
 * file says, and must replay headlessly to the same state (the first 90 s of a longer one). Screenshots every 20 s and just after each crash are attached to the report.
 */
const dir = join(import.meta.dirname, '../src/replays');
const files = readdirSync(dir).filter((f) => f.endsWith('.json'));

for (const f of files) {
  // Long recordings are ridden for their first 90 s: a whole lap through the 3D view takes minutes.
  const rec = clip(check(JSON.parse(readFileSync(join(dir, f), 'utf8'))), 90 * 120);
  const plan = keyPlan(rec);
  test(`rides ${f} on the keyboard`, async ({ page }, info) => {
    test.skip('reason' in plan, `not from a keyboard: ${'reason' in plan ? plan.reason : ''}`);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await installClock(page);
    await page.goto('/?demo');
    await page.waitForFunction(() => window.__ride?.run !== null, undefined, { polling: 100 });

    await ride(page, rec, {
      shots: shotTicks(rec),
      shot: async (t) => {
        const name = `${f.replace(/\.json$/, '')}-${String(t).padStart(6, '0')}.png`;
        await info.attach(`tick ${t} (${(t / 120).toFixed(1)} s)`, { body: await page.screenshot({ path: info.outputPath(name) }), contentType: 'image/png' });
      },
    });

    const got = await page.evaluate(() => window.__ride.recording());
    expect(got, 'the browser recorded the ride').not.toBeNull();
    expect(got!.ticks).toBe(rec.ticks);
    expect(got!.course).toEqual(rec.course);
    expect(got!.inputs, 'every tick got the controls the file has').toEqual(rec.inputs);
    expect(differences(got!.expect!, rec), 'the ride came out as the file says').toEqual([]);
    expect(replay(got!).outcome, 'the browser recording replays headlessly to the same state').toEqual(got!.expect);
    expect(errors, 'no errors on the page').toEqual([]);
  });
}
