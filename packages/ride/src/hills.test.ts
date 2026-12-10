import { profileEnd } from './terrain.ts';
import { DAY_MS, type ProjectView } from '@viz/core';
import { describe, expect, it } from 'vitest';
import { bugsFor, buildCourse, HILL, featuresFor, hillAt, hillHeight, hillWidth, riddenHills } from './hills.ts';

const now = 1_800_000_000_000;
const view = (name: string, ageDays: number, idleDays: number, heat: number): ProjectView => ({
  path: `/${name}`, name, url: '', stage: 'climb', progress: 0, heat,
  firstSeen: now - ageDays * DAY_MS, lastTouched: now - idleDays * DAY_MS, hue: 100, size: 1, events: 1,
});

describe('hills', () => {
  it('orders oldest to newest, left to right, with valleys between', () => {
    const { hills, ground } = buildCourse([view('new', 5, 0, 8), view('old', 300, 100, 0), view('mid', 100, 10, 3)]);
    expect(hills.map((h) => h.view.name)).toEqual(['old', 'mid', 'new']);
    for (let i = 1; i < hills.length; i++) {
      expect(hills[i]!.x0).toBe(hills[i - 1]!.x1);
      expect(ground.height(hills[i]!.x0)).toBeCloseTo(-HILL.descent * hills[i]!.x0);
    }
    for (const h of hills) expect(ground.height((h.x0 + h.x1) / 2)).toBeCloseTo(h.peak - (HILL.descent * (h.x0 + h.x1)) / 2);
  });

  it('heat makes hills taller, monotonically', () => {
    const hs = [0, 1, 3, 10, 40].map((h) => hillHeight(view('a', 10, 0, h)));
    for (let i = 1; i < hs.length; i++) expect(hs[i]!).toBeGreaterThan(hs[i - 1]!);
  });

  it('age span makes hills wider and never steeper', () => {
    const slopeOf = (v: ProjectView) => hillHeight(v) / hillWidth(v);
    const young = view('y', 10, 0, 5);
    const old = view('o', 400, 0, 5);
    expect(hillWidth(old)).toBeGreaterThan(hillWidth(young));
    expect(slopeOf(old)).toBeLessThan(slopeOf(young));
  });

  it('finds the hill under x and the hills ridden', () => {
    const { hills } = buildCourse([view('a', 50, 0, 1), view('b', 20, 0, 1)]);
    expect(hillAt(hills, 1)).toBeNull();
    expect(hillAt(hills, hills[1]!.x0 + 1)?.view.name).toBe('b');
    expect(riddenHills(hills, hills[0]!.x0 + 1).map((h) => h.view.name)).toEqual(['a']);
  });

  it('more events means more kickers, capped, and they never overlap or reach the valley', () => {
    const counts = [0, 3, 15, 500].map((events) => {
      const { hills } = buildCourse([{ ...view('a', 200, 0, 5), events }]);
      const ks = featuresFor(hills[0]!).filter((p) => p.kind === 'kicker');
      for (let i = 0; i < ks.length; i++) {
        expect(ks[i]!.x).toBeGreaterThan((hills[0]!.x0 + hills[0]!.x1) / 2);
        expect(profileEnd(ks[i]!)).toBeLessThanOrEqual(hills[0]!.x1);
        if (i) expect(ks[i]!.x).toBeGreaterThanOrEqual(profileEnd(ks[i - 1]!));
      }
      return ks.length;
    });
    expect(counts[0]).toBe(1);
    expect(counts[3]).toBeGreaterThan(1);
    expect(counts[3]).toBeLessThanOrEqual(HILL.maxKickers);
    expect([...counts].sort((a, b) => a - b)).toEqual(counts);
  });

  it('gentle hills get taller kickers than steep ones', () => {
    const kick = (heat: number) => featuresFor(buildCourse([view('a', 100, 0, heat)]).hills[0]!).find((p) => p.kind === 'kicker')!.knots[1]![1];
    expect(kick(0)).toBeGreaterThan(kick(40));
  });

  it('bugs are deterministic per repo and sit on the climb side', () => {
    const { hills, bugs } = buildCourse([view('a', 100, 0, 3), view('b', 50, 0, 3)]);
    expect(buildCourse([view('a', 100, 0, 3), view('b', 50, 0, 3)]).bugs).toEqual(bugs);
    for (const h of hills) for (const x of bugsFor(h)) {
      expect(x).toBeGreaterThan(h.x0);
      expect(x).toBeLessThan((h.x0 + h.x1) / 2);
    }
  });
});
