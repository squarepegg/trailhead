import { expect, it } from 'vitest';
import type { Journey } from './journey-data.ts';
import { banter, judge, LINE, ORDERS, poured } from './pub.ts';

it('scores best on the line, less either side, and nothing for a spill', () => {
  expect(judge(LINE).points).toBe(10);
  for (const side of [-1, 1]) {
    let last = 10;
    for (let off = 0; off < .12; off += .005) {
      const { points } = judge(LINE + side * off);
      expect(points).toBeLessThanOrEqual(last);
      last = points;
    }
    expect(last).toBeLessThan(6);
  }
  expect(judge(.06).points).toBe(0);
  expect(judge(1).points).toBe(0);
});

it.each(ORDERS)('$drink can be stopped on the line at 60 Hz, and spills if left', ({ flow }) => {
  const levels = Array.from({ length: 600 }, (_, i) => poured(i / 60, flow));
  for (let i = 1; i < levels.length; i++) expect(levels[i]).toBeGreaterThanOrEqual(levels[i - 1]!);
  // At least four frames of grace, or a perfect pour would be luck.
  expect(levels.filter(l => judge(l).points === 10).length).toBeGreaterThanOrEqual(4);
  expect(levels.at(-1)).toBe(1);
});

it('locals talk about real results, and only when you have raced', () => {
  const race = (ahead: string[], at: number) => ({ at, trail: 'meadow-run', time: 60, ahead });
  const journey = (races: Journey['races']): Journey => ({ name: 'Rider', kit: 'local', awards: [], races });
  expect(banter(journey([]), 'Racer')).toBeUndefined();
  expect(banter(journey([race(['Racer'], 1)]), 'Racer')).toMatch(/^I had you on Meadow Run.*You 0, me 1/);
  expect(banter(journey([race(['Racer'], 1)]), 'Local')).toMatch(/^You had me on Meadow Run.*You 1, me 0/);
  expect(banter(journey([race([], 2), race(['Racer'], 1)]), 'Racer')).toMatch(/^You got me back.*You 1, me 1/);
});
