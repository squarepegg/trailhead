import { describe, expect, it } from 'vitest';
import { DAY_MS, DEFAULTS, SEGMENTS, heatAt, placeAll } from './trail.ts';
import type { ProjectInput } from './types.ts';

const NOW = Date.UTC(2026, 11, 4);
const daysAgo = (d: number) => NOW - d * DAY_MS;
const proj = (name: string, firstSeenDays: number, activity: [number, number][]): ProjectInput => ({
  path: `/p/${name}`,
  name,
  firstSeen: daysAgo(firstSeenDays),
  activity: activity.map(([d, weight]) => ({ ts: daysAgo(d), weight })),
});

describe('heatAt', () => {
  it('halves every half-life', () => {
    const a = [{ ts: daysAgo(0), weight: 8 }];
    expect(heatAt(a, NOW, 4)).toBeCloseTo(8);
    expect(heatAt(a, NOW + 4 * DAY_MS, 4)).toBeCloseTo(4);
    expect(heatAt(a, NOW + 8 * DAY_MS, 4)).toBeCloseTo(2);
  });

  it('treats future timestamps as now', () => {
    expect(heatAt([{ ts: NOW + DAY_MS, weight: 3 }], NOW, 4)).toBeCloseTo(3);
  });
});

describe('placeAll', () => {
  it('puts a young project on the climb, further along the older it is', () => {
    const [a, b] = placeAll([proj('a', 1, [[1, 1]]), proj('b', 8, [[1, 1]])], NOW);
    expect(a!.stage).toBe('climb');
    expect(b!.stage).toBe('climb');
    expect(b!.progress).toBeGreaterThan(a!.progress);
    expect(b!.progress).toBeLessThan(SEGMENTS.climbEnd);
  });

  it('sends a hot project to the summit, inside the summit segment', () => {
    const [p] = placeAll([proj('hot', 100, [[0, 10]])], NOW);
    expect(p!.stage).toBe('summit');
    expect(p!.progress).toBeGreaterThanOrEqual(SEGMENTS.climbEnd);
    expect(p!.progress).toBeLessThanOrEqual(SEGMENTS.summitEnd);
  });

  it('lets a brand-new but busy project skip the climb', () => {
    const [p] = placeAll([proj('rocket', 1, [[0, 10]])], NOW);
    expect(p!.stage).toBe('summit');
  });

  it('caps the summit and bumps the coolest rider down the trail', () => {
    const cfg = { ...DEFAULTS, summitCapacity: 2 };
    const items = [proj('a', 100, [[0, 30]]), proj('b', 100, [[0, 20]]), proj('c', 100, [[0, 10]])];
    const [a, b, c] = placeAll(items, NOW, cfg);
    expect([a!.stage, b!.stage, c!.stage]).toEqual(['summit', 'summit', 'descent']);
    expect(a!.progress).not.toBe(b!.progress);
    expect(c!.progress).toBeCloseTo(SEGMENTS.summitEnd);
  });

  it('rolls idle projects down the trail and parks them at the pub', () => {
    const [fresh, mid, late, stale] = placeAll(
      [proj('f', 100, [[2, 1]]), proj('m', 100, [[20, 1]]), proj('l', 100, [[59, 1]]), proj('s', 100, [[60, 1]])],
      NOW,
    );
    expect(fresh!.stage).toBe('descent');
    expect(mid!.stage).toBe('descent');
    // The pub and an overgrown trail are the same 60 days (docs/TRAIL-CONDITIONS.md, decision 3).
    expect(late!.stage).toBe('descent');
    expect(mid!.progress).toBeGreaterThan(fresh!.progress);
    expect(stale).toMatchObject({ stage: 'pub', progress: 1 });
  });

  it('sends a pub project back to the top when it gets touched again', () => {
    const quiet = proj('x', 200, [[90, 1]]);
    expect(placeAll([quiet], NOW)[0]!.stage).toBe('pub');
    const touched = { ...quiet, activity: [...quiet.activity, { ts: NOW, weight: 10 }] };
    expect(placeAll([touched], NOW)[0]!.stage).toBe('summit');
  });

  it('is independent of input order', () => {
    const items = [proj('a', 100, [[0, 30]]), proj('b', 100, [[0, 20]]), proj('c', 50, [[30, 1]])];
    const fwd = placeAll(items, NOW);
    const rev = placeAll([...items].reverse(), NOW).reverse();
    expect(rev).toEqual(fwd);
  });
});
