import { DAY_MS, type ProjectView } from '@viz/core';
import { describe, expect, it } from 'vitest';
import { buildCourse, kickersFor, MAP, rollsFor } from './course.ts';
import { paceFor } from './rivals.ts';
import { Run } from './run.ts';
import { NO_INPUT } from './bike.ts';

const now = 1_800_000_000_000;
const view = (name: string, ageDays: number, idleDays: number, heat: number, events = 5): ProjectView => ({
  path: `/${name}`, name, url: '', stage: 'climb', progress: 0, heat,
  firstSeen: now - ageDays * DAY_MS, lastTouched: now - idleDays * DAY_MS, hue: 100, size: 1, events,
});

describe('repos to course', () => {
  it('orders stretches oldest to newest, contiguous, one per repo', () => {
    const c = buildCourse([view('new', 5, 0, 8), view('old', 300, 100, 0), view('mid', 100, 10, 3)], now);
    expect(c.stretches.map((s) => s.view.name)).toEqual(['old', 'mid', 'new']);
    for (let i = 1; i < c.stretches.length; i++) expect(c.stretches[i]!.x0).toBe(c.stretches[i - 1]!.x1);
    expect(c.checkpoints).toHaveLength(c.stretches.length);
  });

  it('more events means more jumps, capped; more age span means more rollers', () => {
    const ks = [0, 3, 15, 5000].map((e) => kickersFor(view('a', 10, 0, 1, e)));
    expect(ks).toEqual([...ks].sort((a, b) => a - b));
    expect(ks[0]).toBe(1);
    expect(ks[3]).toBe(MAP.maxKickers);
    const rs = [1, 50, 400, 2000].map((d) => rollsFor(view('a', d, 0, 1)));
    expect(rs).toEqual([...rs].sort((a, b) => a - b));
    expect(rs[3]).toBe(MAP.maxRolls);
  });

  it('fresh repos get a gap jump; dormant repos get only the mellow stretch', () => {
    const c = buildCourse([view('fresh', 30, 1, 5), view('dormant', 400, 200, 0, 50)], now);
    const [d, f] = c.stretches;
    expect(f!.fresh).toBe(true);
    expect(c.features.some((x) => x.kind === 'gap' && x.x0 >= f!.x0 && x.x1 <= f!.x1)).toBe(true);
    expect(d!.dormant).toBe(true);
    expect(d!.kickers).toBe(1);
    expect(d!.extras).toEqual([]);
    expect(d!.rating).toBe('green');
    expect(f!.rating).toBe('black');
    expect(c.features.some((x) => x.kind === 'gap' && x.x0 >= d!.x0 && x.x1 <= d!.x1)).toBe(false);
  });

  it('a hotter repo makes a faster rival', () => {
    const paces = [0, 2, 8, 30].map(paceFor);
    expect(paces).toEqual([...paces].sort((a, b) => a - b));
  });
});

describe('run', () => {
  const course = buildCourse([view('a', 60, 1, 4), view('b', 30, 0, 9, 40), view('c', 90, 3, 1)], now);

  it('a pedalling rider with no other input finishes the course, crashes at most a few times, and passes rivals', () => {
    const r = new Run(course);
    for (let i = 0; i < 120 * 300 && !r.over; i++) r.step({ ...NO_INPUT, pedal: true });
    expect(r.over).toBe(true);
    expect(r.crashes).toBeLessThanOrEqual(2);
    expect(r.score).toBeGreaterThan(0);
  });

  it('a crash respawns at the last checkpoint passed, not the start', () => {
    const r = new Run(course);
    const cp = course.checkpoints[1]!;
    Object.assign(r.bike, { x: cp + 5 });
    r.step({ ...NO_INPUT, pedal: true });
    r.bike.crashed = true;
    r.step({ ...NO_INPUT, pedal: true });
    expect(r.crashes).toBe(1);
    expect(r.bike.x).toBeGreaterThanOrEqual(cp);
    expect(r.bike.x).toBeLessThan(cp + 5);
  });
});
