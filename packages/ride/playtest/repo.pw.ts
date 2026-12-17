import { expect, test } from '@playwright/test';
import { DEMO_NOW } from '../src/course.ts';
import { badLandings, clip, onKeys, open, rideLikeNode } from './checks.ts';

/**
 * The courses built from repos, outside the bike park, ridden in a real browser by the scripted player on the keyboard (pedals, brakes
 * before the lips, pumps into every jump). The demo repos make a different course as time passes, so the player rides three: the repos
 * as they stand now, 10 days on and 120 days on. Node rides each lap to the end; the browser rides the first 90 s of it (a whole lap through
 * the 3D view takes minutes) and must ride that exactly as Node does, with no crash and no cased or sketchy landing.
 */
const DAY = 86_400_000;

for (const days of [0, 10, 120]) {
  test(`rides the repo course ${days} days on, pumping into every jump, clean`, async ({ page }, info) => {
    const rec = onKeys('player', undefined, 900, DEMO_NOW + days * DAY);
    expect(rec.expect!.finished, 'the scripted player finishes in Node').toBe(true);
    // The browser rides only the first 90 s, so the whole lap is checked here, in Node.
    expect(rec.expect!.crashes, 'no crashes in the whole lap').toBe(0);
    expect(badLandings(rec), 'no cased or sketchy landings in the whole lap').toEqual([]);
    const errors = await open(page);

    const { got } = await rideLikeNode(page, info, clip(rec, 90 * 120), `repos-${days}d`);

    expect(got.expect!.crashes, 'no crashes').toBe(0);
    expect(badLandings(got), 'no cased or sketchy landings').toEqual([]);
    expect(errors, 'no errors on the page').toEqual([]);
  });
}
