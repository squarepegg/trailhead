import { rollers } from './chunks.ts';
import type { Course } from './course.ts';
import { Ground, PathBuilder } from './ground.ts';
import { Plan } from './plan.ts';

/**
 * The pump-track sandbox: nothing but rollers on a nearly flat slope, so coasting dies and pumping (plus pedalling) is the only way
 * to keep speed, as on a real pump track. Mutable for `?tune`, but the course is built once at load.
 */
export const SANDBOX = {
  /** Average downhill slope of the whole track (rise over run, negative = down). Almost flat: gravity alone cannot carry you. */
  slope: -0.03,
  /** Metres of run-in before the first roller, and the speed the bike starts with (m/s). */
  leadIn: 20,
  startSpeed: 6,
  /** Section A: long rollers. Section B: short, quick ones. */
  aRolls: 10,
  aRoll: 12,
  aAmp: 0.8,
  bRolls: 8,
  bRoll: 9,
  bAmp: 0.55,
  runOut: 25,
};

/** A one-lap course: run-in, two roller sections, a run-out. No stretches, so no rivals and no billboards. */
export function buildSandbox(s = SANDBOX): Course {
  const p = new PathBuilder(s.slope);
  // Ground behind the start, so the camera never sees the edge of the world.
  p.xs = [-60];
  p.ys = [-60 * s.slope];
  p.line(0, 0);
  p.line(s.leadIn, s.leadIn * s.slope);
  rollers(p, s.aRolls, s.aRoll, s.aAmp, 'rollers', s.slope);
  rollers(p, s.bRolls, s.bRoll, s.bAmp, 'rollers', s.slope);
  p.line(p.x + s.runOut, p.y + s.runOut * s.slope);
  const ground = new Ground(p.xs, p.ys, p.pits, p.decks);
  return { ground, baseSlope: p.slope, stretches: [], features: p.features, plan: new Plan(ground.length, p.features, 0), checkpoints: [0] };
}
