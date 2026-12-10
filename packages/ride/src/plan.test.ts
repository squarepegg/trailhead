import { describe, expect, it } from 'vitest';
import { DAY_MS, type ProjectView } from '@viz/core';
import { buildCourse } from './course.ts';
import type { Feature } from './ground.ts';
import { Plan, PLAN } from './plan.ts';

const now = 1_800_000_000_000;
const view = (name: string, age: number, idle: number, heat: number, events: number): ProjectView => ({
  path: `/${name}`, name, url: '', stage: 'climb', progress: 0, heat,
  firstSeen: now - age * DAY_MS, lastTouched: now - idle * DAY_MS, hue: 100, size: 1, events,
});
const feats: Feature[] = [
  { kind: 'berm', x0: 100, x1: 140, lip: 130 },
  { kind: 'kicker', x0: 160, x1: 180, lip: 170 },
  { kind: 'rollers', x0: 200, x1: 260 },
  { kind: 'berm', x0: 300, x1: 340, lip: 330 },
  { kind: 'gap', x0: 360, x1: 400, lip: 370 },
  { kind: 'swell', x0: 420, x1: 470 },
];

describe('plan', () => {
  it('one metre of profile is one metre of ground, whatever the heading', () => {
    const p = new Plan(500, feats, 7);
    for (let x = -20; x < 520; x += 3.7) {
      const a = p.at(x);
      const b = p.at(x + 1);
      expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeCloseTo(1, 1);
    }
  });

  it('turns only inside turnable features, never in a jump', () => {
    const p = new Plan(500, feats, 7);
    for (const f of [feats[1]!, feats[4]!]) {
      const h0 = p.at(f.x0).h;
      for (let x = f.x0; x <= f.x1; x += 1) expect(p.at(x).h).toBeCloseTo(h0, 9);
    }
    expect(Math.abs(p.at(150).h - p.at(90).h)).toBeGreaterThan(0.3);
  });

  it('swings alternate around the fall line and stay bounded', () => {
    const p = new Plan(500, feats, 3);
    const to = p.turns.map((t) => t.to);
    expect(to.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < to.length; i++) expect(Math.sign(to[i]!)).toBe(-Math.sign(to[i - 1]!));
    const max = PLAN.bermSwing * (1 + PLAN.jitter);
    for (let x = 0; x <= 500; x += 2) expect(Math.abs(p.at(x).h)).toBeLessThanOrEqual(max + 1e-9);
  });

  it('is deterministic per seed and differs between seeds', () => {
    const a = new Plan(500, feats, 1).at(450);
    expect(new Plan(500, feats, 1).at(450)).toEqual(a);
    expect(new Plan(500, feats, 2).at(450)).not.toEqual(a);
  });

  it('a course carries a plan, and different repo sets wind differently', () => {
    const a = buildCourse([view('a', 60, 1, 4, 20), view('b', 30, 0, 9, 40)], now);
    const b = buildCourse([view('c', 60, 1, 4, 20), view('d', 30, 0, 9, 40)], now);
    expect(a.plan.length).toBe(a.ground.length);
    expect(a.plan.at(a.ground.length * 0.9)).not.toEqual(b.plan.at(b.ground.length * 0.9));
  });
});
