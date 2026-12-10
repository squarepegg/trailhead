import { describe, expect, it } from 'vitest';
import { STEP, Sim, TUNING, type Tuning } from './sim.ts';
import { fakeTerrain, fromPoints, withProfiles, kicker, drop, type Heightfield } from './terrain.ts';

const flat: Heightfield = { length: 1000, height: () => 0, slope: () => 0, curve: () => 0 };
const descent: Heightfield = { length: 1000, height: (x) => 100 - 0.3 * x, slope: () => -0.3, curve: () => 0 };
const upslope: Heightfield = { length: 1000, height: (x) => 0.3 * x, slope: () => 0.3, curve: () => 0 };

/** Airborne rider whose body keeps the thrown angle (no easing toward the flight direction), so the landing grade is what is under test. */
function air(ground: Heightfield, p: { y: number; vx: number; vy: number; angle: number }): Sim {
  const s = new Sim(ground, { ...TUNING, alignRate: 0 });
  Object.assign(s, { grounded: false, x: 10, ...p });
  return s;
}

function land(s: Sim): void {
  for (let i = 0; i < 2000 && !s.grounded; i++) s.step(false);
  expect(s.grounded).toBe(true);
}

describe('sim', () => {
  it('never ends up below the ground, whatever the input', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const ground = fakeTerrain(seed, 1500);
      let n = seed;
      const rnd = () => ((n = (n * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
      const s = new Sim(ground);
      let hold = false;
      for (let i = 0; i < 120 * 90 && !s.over; i++) {
        if (rnd() < 0.02) hold = !hold;
        s.step(hold);
        expect(s.y).toBeGreaterThanOrEqual(ground.height(s.x) - 1e-9);
      }
    }
  });

  it('gains speed going down a slope', () => {
    const s = new Sim(descent);
    for (let i = 0; i < 120; i++) s.step(false);
    expect(s.speed).toBeGreaterThan(TUNING.startSpeed + 5);
  });

  it('holding dives: faster down a slope, slower up one', () => {
    const run = (g: Heightfield, hold: boolean) => {
      const s = new Sim(g);
      s.speed = 20;
      for (let i = 0; i < 30; i++) s.step(hold);
      return s.speed;
    };
    expect(run(descent, true)).toBeGreaterThan(run(descent, false));
    expect(run(upslope, true)).toBeLessThan(run(upslope, false));
  });

  it('releasing anywhere pops the rider off, higher the longer it was held', () => {
    const apex = (holdSteps: number) => {
      const s = new Sim(flat);
      for (let i = 0; i < holdSteps; i++) s.step(true);
      s.step(false);
      expect(s.grounded).toBe(false);
      let top = 0;
      while (!s.grounded) { s.step(false); top = Math.max(top, s.y); }
      return top;
    };
    expect(apex(1)).toBeGreaterThan(0.2);
    expect(apex(30)).toBeGreaterThan(apex(1) * 1.5);
    expect(apex(500)).toBeGreaterThan(apex(30));
  });

  it('releasing in a dip pops higher than on the flat', () => {
    const dip = fromPoints([[0, 10], [60, 0], [120, 10]]);
    const apex = (g: Heightfield, x: number) => {
      const s = new Sim(g);
      s.x = x;
      s.speed = 25;
      for (let i = 0; i < 40; i++) s.step(true);
      s.step(false);
      const base = s.y;
      let top = base;
      while (!s.grounded) { s.step(false); top = Math.max(top, s.y); }
      return top - base;
    };
    expect(apex(dip, 55)).toBeGreaterThan(apex(flat, 55) * 1.3);
  });

  it('a landing aligned with the slope is clean and keeps speed', () => {
    const s = air(flat, { y: 10, vx: 20, vy: -5, angle: 0 });
    land(s);
    expect(s.last?.clean).toBe(true);
    expect(s.clean).toBe(1);
    expect(s.speed).toBeGreaterThan(19);
  });

  it('a landing flat on the back is not clean and costs speed', () => {
    const aligned = air(flat, { y: 10, vx: 20, vy: -5, angle: 0 });
    land(aligned);
    for (const angle of [Math.PI, 1.4, -1.4]) {
      const s = air(flat, { y: 10, vx: 20, vy: -5, angle });
      land(s);
      expect(s.last?.clean).toBe(false);
      expect(s.bad).toBe(1);
      expect(s.speed).toBeLessThan(aligned.speed * 0.7);
    }
  });

  it('a full front flip held in the air scores when landed clean', () => {
    const t: Tuning = { ...TUNING, spinRate: 14 };
    const s = Object.assign(new Sim(descent, t), { grounded: false, x: 10, y: 117, vx: 40, vy: 0, angle: Math.atan(-0.3) });
    for (let i = 0; i * STEP < (2 * Math.PI) / t.spinRate; i++) s.step(true);
    land(s);
    expect(s.last?.clean).toBe(true);
    expect(s.flips).toBe(1);
  });

  it('a hop shorter than minAir is not graded', () => {
    const s = air(flat, { y: 0.05, vx: 20, vy: 0, angle: 0 });
    land(s);
    expect(s.landings).toBe(0);
    expect(s.score).toBe(Math.round(s.x * TUNING.distScore));
  });

  it('ends at the end of the ground', () => {
    const g = fromPoints([[0, 0], [100, 0]]);
    const s = new Sim(g);
    for (let i = 0; i < 120 * 30 && !s.over; i++) s.step(false);
    expect(s.over).toBe(true);
  });

  it('a kicker throws a rider upward; a drop edge throws them off the ground', () => {
    const peak = (g: Heightfield) => {
      const s = new Sim(g);
      s.speed = 25;
      let flew = false;
      let top = -Infinity;
      for (let i = 0; i < 120 * 10 && !s.over; i++) {
        s.step(false);
        if (!s.grounded) { flew = true; top = Math.max(top, s.y); }
      }
      return { flew, top, landed: s.landings };
    };
    const k = peak(withProfiles(flat, [kicker(100, 4)]));
    expect(k.flew).toBe(true);
    expect(k.top).toBeGreaterThan(4 + 0.5);
    expect(k.landed).toBeGreaterThan(0);
    const d = peak(withProfiles(flat, [drop(100, 4)]));
    expect(d.flew).toBe(true);
    expect(d.landed).toBeGreaterThan(0);
  });

  it('hitting a bug on the ground costs speed; jumping it scores', () => {
    const hit = new Sim(flat, TUNING, [50]);
    hit.speed = 20;
    for (let i = 0; i < 120 * 4; i++) hit.step(false);
    expect(hit.bugsHit).toBe(1);
    expect(hit.bugsCleared).toBe(0);
    expect(hit.speed).toBeLessThan(15);

    const jump = new Sim(flat, TUNING, [50]);
    jump.speed = 20;
    for (let i = 0; i < 120 * 4 && !jump.over; i++) {
      // Charge fully, then release 6 m before the bug.
      jump.step(jump.x < 44 && jump.grounded ? jump.x > 10 : false);
    }
    expect(jump.bugsHit).toBe(0);
    expect(jump.bugsCleared).toBe(1);
    expect(jump.score).toBeGreaterThanOrEqual(Math.round(jump.x * TUNING.distScore) + TUNING.bugScore);
  });
});
