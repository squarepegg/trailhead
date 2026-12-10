import { describe, expect, it } from 'vitest';
import { fakeTerrain, fromPoints, withProfiles, kicker, drop, type Heightfield } from './terrain.ts';

function check(g: Heightfield, from: number, to: number): void {
  const e = 1e-4;
  for (let x = from; x < to; x += 1.37) {
    expect(g.slope(x)).toBeCloseTo((g.height(x + e) - g.height(x - e)) / (2 * e), 3);
    expect(g.curve(x)).toBeCloseTo((g.slope(x + e) - g.slope(x - e)) / (2 * e), 3);
  }
}

describe('terrain', () => {
  it('analytic slope and curve match finite differences', () => {
    check(fakeTerrain(3, 600), 1, 590);
    check(fromPoints([[0, 14], [40, 0], [90, 12], [140, 0], [300, 5], [440, 0]]), 1, 430);
  });

  it('profiles keep analytic derivatives, are continuous, and add nothing outside themselves', () => {
    const base = fromPoints([[0, 10], [100, 0], [300, 0]]);
    const k = kicker(150, 4);
    const d = drop(220, 4);
    const g = withProfiles(base, [d, k, kicker(40, 2)]);
    check(g, 1, 290);
    expect(g.height(149)).toBe(base.height(149));
    expect(g.height(167)).toBe(base.height(167));
    expect(g.height(150 + 12)).toBeCloseTo(base.height(162) + 4);
    expect(g.height(220 + 6)).toBeCloseTo(base.height(226) - 4);
    expect(g.slope(150 + 12)).toBeCloseTo(0.9);
    expect(() => withProfiles(base, [kicker(0, 1), kicker(5, 1)])).toThrow();
  });

  it('control points are hit exactly with zero slope', () => {
    const g = fromPoints([[0, 3], [10, -2], [30, 8]]);
    expect(g.height(10)).toBeCloseTo(-2);
    expect(g.height(30)).toBeCloseTo(8);
    expect(g.slope(10)).toBeCloseTo(0);
  });
});
