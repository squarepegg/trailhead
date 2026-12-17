import { DAY_MS, type ProjectView } from '@viz/core';
import { describe, expect, it } from 'vitest';
import { buildCourse, MAP } from './course.ts';
import { buildTrail, TRAILS } from './park.ts';
import { RIVAL, skillOf, skillsFor, stepRivals } from './rivals.ts';
import { Run } from './run.ts';

const now = 1_800_000_000_000;
const view = (name: string, heat: number): ProjectView => ({
  path: `/${name}`, name, url: '', stage: 'climb', progress: 0, heat,
  firstSeen: now - 60 * DAY_MS, lastTouched: now - DAY_MS, hue: 100, size: 1, events: 20,
});
const course = buildCourse([view('cold', 0), view('warm', 3), view('hot', 12)], now);

/** Ride the rivals alone (the player coasts at the back) until every rival is over, or `seconds`. Returns each one's finish time or null. */
function race(seconds: number): { heat: number; time: number | null }[] {
  const run = new Run(course);
  const done: (number | null)[] = run.rivals.map(() => null);
  const out = () => run.rivals.map((r, k) => ({ heat: r.heat, time: done[k]! })).sort((a, b) => a.heat - b.heat);
  for (let i = 0; i < 120 * seconds; i++) {
    stepRivals(run.rivals, 1 / 120);
    run.rivals.forEach((r, k) => { if (done[k] === null && r.run.over) done[k] = r.run.bike.time; });
    if (done.every((d) => d !== null)) break;
  }
  return out();
}

describe('rivals ride the real bike sim', () => {
  it('each rival is its own bike on the same ground, started level with the player', () => {
    const run = new Run(course);
    expect(run.rivals.map((r) => r.run.bike.ground)).toEqual([course.ground, course.ground, course.ground]);
    expect(run.rivals.every((r) => r.x >= run.bike.x && r.x - run.bike.x < 5)).toBe(true);
    expect(new Set(run.rivals.map((r) => r.x)).size).toBe(3);
  });

  it('a rival moves with its bike and rides the course: positions come from the sim and nobody is on a ghost line', () => {
    const run = new Run(course);
    for (let i = 0; i < 120 * 20; i++) run.step();
    for (const r of run.rivals) {
      expect(r.x).toBe(r.run.bike.x);
      expect(r.speed).toBe(r.run.bike.speed);
      expect(r.x).toBeGreaterThan(100);
      expect(r.run.bike.y).toBeGreaterThanOrEqual(course.ground.height(r.x) - 12);
    }
  });

  it('skill comes from heat: a hotter repo rides bolder, and only the skilled pump and pop', () => {
    expect(skillOf(0, [0, 3, 12])).toBe(0);
    expect(skillOf(12, [0, 3, 12])).toBe(1);
    expect(skillOf(5, [5, 5])).toBe(0.5);
    expect(skillsFor(0).pumpTerrain).toBe(false);
    expect(skillsFor(1).pumpTerrain).toBe(true);
    expect(skillsFor(0).nerve).toBeCloseTo(RIVAL.nerveMin);
    expect(skillsFor(1).nerve).toBeCloseTo(RIVAL.nerveMax);
    expect(skillsFor(0.4).tricks).toBeUndefined();
    expect(skillsFor(1).trickEvery).toBe(2);
    expect(skillsFor(0.5).trickEvery).toBe(4);
  });

  it('all of them finish (a fall costs time, not the run); skill does not change finish time on a line built for one speed', () => {
    const t = race(1500);
    expect(t.every((x) => x.time !== null)).toBe(true);
    expect(Math.max(...t.map((x) => x.time!)) - Math.min(...t.map((x) => x.time!))).toBeLessThan(15);
  });

  it('a park trail is raced by the whole field of repos, not just its own stretch, and the same field every time', () => {
    const t = buildTrail(TRAILS[2]!);
    expect(t.stretches).toHaveLength(1);
    const run = new Run(t);
    expect(run.rivals.length).toBe(MAP.maxStretches);
    expect(run.rivals.map((r) => r.name)).toEqual(buildTrail(TRAILS[2]!).field!.map((v) => v.name));
    expect(new Set(run.rivals.map((r) => r.run.bike.ground)).size).toBe(1);
  });
});
