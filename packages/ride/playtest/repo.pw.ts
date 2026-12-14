import { expect, test } from '@playwright/test';
import { DEMO_NOW } from '../src/course.ts';
import { badLandings, onKeys, open, rideLikeNode } from './checks.ts';

/**
 * The courses built from repos, outside the bike park, ridden in a real browser by the scripted player on the keyboard (pedals, brakes
 * before the lips, pumps into every jump). The demo repos make a different course as time passes, so the player rides three: the repos
 * as they stand now, 10 days on and 120 days on. Each must finish clean, and the browser must ride it exactly as Node does.
 */
const DAY = 86_400_000;

for (const days of [0, 10, 120]) {
  test(`rides the repo course ${days} days on, pumping into every jump, clean`, async ({ page }, info) => {
    const rec = onKeys('player', undefined, 900, DEMO_NOW + days * DAY);
    expect(rec.expect!.finished, 'the scripted player finishes in Node').toBe(true);
    const errors = await open(page);

    const { got } = await rideLikeNode(page, info, rec, `repos-${days}d`);

    expect(got.expect!.finished, 'finished the lap').toBe(true);
    expect(got.expect!.crashes, 'no crashes').toBe(0);
    expect(badLandings(got), 'no cased or sketchy landings').toEqual([]);
    expect(errors, 'no errors on the page').toEqual([]);
  });
}
