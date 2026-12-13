import type { Course } from './course.ts';
import { exp } from './fmath.ts';

/** A repo's ghost rider: follows the design line of the course at a pace set by the repo's heat. */
export interface Rival {
  name: string;
  hue: number;
  heat: number;
  x: number;
  speed: number;
  /** Cruise speed in m/s on the baseline slope. */
  pace: number;
}

export const RIVAL = {
  /** pace = base + range * (1 - exp(-heat / scale)). Hotter repos ride faster. */
  base: 9,
  range: 8,
  heatScale: 6,
  /** How strongly slope changes a rival's speed (fraction of pace per unit slope). */
  slopeGain: 4,
  /** Head start of the slowest rival, and the gap between rivals, in metres. */
  firstGap: 10,
  spacing: 5,
} as const;

export function paceFor(heat: number): number {
  return RIVAL.base + RIVAL.range * (1 - exp(-Math.max(0, heat) / RIVAL.heatScale));
}

/** Rivals start ahead of the player, the hottest furthest: something to chase from the first second. */
export function makeRivals(course: Course): Rival[] {
  const paces = course.stretches.map((s) => paceFor(s.view.heat));
  const order = [...paces.keys()].sort((a, b) => paces[a]! - paces[b]! || a - b);
  return course.stretches.map((s, i) => ({
    name: s.view.name,
    hue: s.view.hue,
    heat: s.view.heat,
    x: RIVAL.firstGap + RIVAL.spacing * order.indexOf(i),
    speed: paces[i]!,
    pace: paces[i]!,
  }));
}

/** Advance every rival by dt along the course line. Deterministic: depends only on the course and the pace. */
export function stepRivals(course: Course, rivals: Rival[], dt: number): void {
  const g = course.ground;
  for (const r of rivals) {
    const slope = g.slope(r.x);
    const target = r.pace * Math.min(1.6, Math.max(0.6, 1 - RIVAL.slopeGain * (slope - -0.12) * 0.25));
    r.speed += (target - r.speed) * Math.min(1, dt * 2);
    r.x = Math.min(g.length, r.x + r.speed * dt);
  }
}

/** Rivals the player is now ahead of that they were behind: score for passing. */
export function passed(prevX: number, x: number, rivals: readonly Rival[], rivalsPrevX: readonly number[]): number {
  let n = 0;
  rivals.forEach((r, i) => {
    if (rivalsPrevX[i]! > prevX && r.x <= x) n++;
  });
  return n;
}
