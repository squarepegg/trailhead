import { DAY_MS, hash32, type ProjectView } from '@viz/core';
import { describe, expect, it } from 'vitest';
import { buildCourse, GRADE, gradeAt, kickersFor, MAP, pitchFor, rollsFor } from './course.ts';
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

describe('a stretch is more than rolling dirt', () => {
  const STYLE_ORDER = ['flow', 'tech', 'send', 'woods'];
  const named = (style: string): string => {
    for (let i = 0; ; i++) if (STYLE_ORDER[hash32(`/r${i}`) % 4] === style) return `r${i}`;
  };

  it('every stretch drops in on a pitch, and has at least four features that are not rollers', () => {
    const c = buildCourse([view('a', 60, 1, 4), view('b', 30, 0, 9, 40), view('c', 90, 3, 1)], now);
    for (const s of c.stretches) {
      const inside = c.features.filter((f) => f.x0 >= s.x0 && f.x1 <= s.x1);
      expect(inside.some((f) => f.kind === 'steep' || f.kind === 'slab')).toBe(true);
      expect(inside.filter((f) => f.kind !== 'rollers' && f.kind !== 'swell').length).toBeGreaterThanOrEqual(s.dormant ? 2 : 4);
    }
  });

  it('a hotter repo drops in steeper, a dormant one gently', () => {
    const slopes = [0, 2, 8, 30].map((heat) => pitchFor(view('a', 60, 1, heat)));
    expect(slopes).toEqual([...slopes].sort((a, b) => a - b));
    const c = buildCourse([view('hot', 60, 1, 30), view('quiet', 400, 200, 0)], now);
    const pitch = (n: string) => c.stretches.find((s) => s.view.name === n)!.pitch;
    expect(pitch('hot')).toBeGreaterThan(pitch('quiet'));
  });

  it('a tech repo drops in on a rock slab, and the ground there is rock', () => {
    const c = buildCourse([view(named('tech'), 60, 1, 4), view(named('flow'), 60, 2, 4)], now);
    const tech = c.stretches.find((s) => s.style === 'tech')!;
    const flow = c.stretches.find((s) => s.style === 'flow')!;
    expect(tech.dropIn).toBe('slab');
    expect(flow.dropIn).toBe('steep');
    const slab = c.features.find((f) => f.kind === 'slab' && f.x0 >= tech.x0)!;
    expect(c.ground.onRock((slab.x0 + slab.x1) / 2 - 8)).toBe(true);
    expect(c.ground.onRock(flow.x0 + 5)).toBe(false);
  });

  it('a style is the same every time for the same repo, and a style only uses its own features', () => {
    for (const style of STYLE_ORDER) {
      const v = view(named(style), 60, 1, 8);
      const a = buildCourse([v], now);
      expect(buildCourse([v], now).features).toEqual(a.features);
      expect(a.stretches[0]!.style).toBe(style);
    }
    const flow = buildCourse([view(named('flow'), 60, 1, 8)], now).stretches[0]!;
    expect(flow.extras.every((e) => ['berm', 'table', 'whoops', 'drop'].includes(e))).toBe(true);
  });

  it('each run has its own baseline grade by style, steeper than the old fixed 12%, and a dormant run is the mellowest', () => {
    const c = buildCourse([view(named('flow'), 90, 1, 4), view(named('send'), 80, 2, 4), view(named('tech'), 70, 3, 4), view(named('woods'), 60, 4, 4), view('quiet', 400, 200, 0)], now);
    for (const s of c.stretches) {
      expect(s.grade).toBe(s.dormant ? GRADE.dormant : GRADE[s.style]);
      expect(s.grade).toBeGreaterThan(0.12);
      expect(s.grade).toBeGreaterThanOrEqual(GRADE.dormant);
      // Every stretch ends with a 12 m roller whose two troughs sit on the run's baseline, so they are one grade apart.
      expect((c.ground.height(s.x1) - c.ground.height(s.x1 - 12)) / 12).toBeCloseTo(-s.grade, 6);
      expect(gradeAt(c, (s.x0 + s.x1) / 2)).toBe(s.grade);
      // The drop-in is steeper than the run it opens.
      expect(s.pitch).toBeGreaterThan(s.grade);
    }
    expect(gradeAt(c, -10)).toBe(c.stretches[0]!.grade);
    expect(gradeAt(c, c.ground.length)).toBe(c.stretches[c.stretches.length - 1]!.grade);
  });
});

