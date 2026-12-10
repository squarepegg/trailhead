import { describe, expect, it } from 'vitest';
import { fakeTerrain, fromPoints, withBumps, type Heightfield } from './terrain.ts';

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

  it('bumps keep analytic derivatives and leave the ground untouched outside them', () => {
    const base = fromPoints([[0, 10], [100, 0], [300, 0]]);
    const g = withBumps(base, [{ x: 150, width: 18, height: 3 }, { x: 40, width: 12, height: 2 }]);
    check(g, 1, 290);
    expect(g.height(159)).toBeCloseTo(base.height(159) + 3);
    expect(g.height(149)).toBe(base.height(149));
    expect(g.height(168)).toBe(base.height(168));
    expect(() => withBumps(base, [{ x: 0, width: 10, height: 1 }, { x: 5, width: 10, height: 1 }])).toThrow();
  });

  it('control points are hit exactly with zero slope', () => {
    const g = fromPoints([[0, 3], [10, -2], [30, 8]]);
    expect(g.height(10)).toBeCloseTo(-2);
    expect(g.height(30)).toBeCloseTo(8);
    expect(g.slope(10)).toBeCloseTo(0);
  });
});
