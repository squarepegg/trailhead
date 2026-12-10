import { S0, rollers } from './chunks.ts';
import type { Course } from './course.ts';
import { Ground, PathBuilder } from './ground.ts';

/** The pump-track sandbox: nothing but rollers, so pumping and pedalling are the whole game. Mutable for `?tune`. */
export const SANDBOX = {
  /** Metres of flat-ish run-in before the first roller, and the speed the bike starts with (m/s). Low, so pedalling matters. */
  leadIn: 20,
  startSpeed: 8,
  /** Section A: long rollers. Section B: short, quick ones. */
  aRolls: 8,
  aRoll: 14,
  aAmp: 0.9,
  bRolls: 6,
  bRoll: 10,
  bAmp: 0.6,
  runOut: 25,
};

/** A one-lap course: run-in, two roller sections, a run-out. No stretches, so no rivals and no billboards. */
export function buildSandbox(s = SANDBOX): Course {
  const p = new PathBuilder(S0);
  // Ground behind the start, so the camera never sees the edge of the world.
  p.xs = [-60];
  p.ys = [60 * -S0];
  p.line(0, 0);
  p.line(s.leadIn, s.leadIn * S0);
  rollers(p, s.aRolls, s.aRoll, s.aAmp);
  rollers(p, s.bRolls, s.bRoll, s.bAmp);
  p.line(p.x + s.runOut, p.y + s.runOut * S0);
  return { ground: new Ground(p.xs, p.ys, p.pits, p.decks), stretches: [], features: p.features, checkpoints: [0] };
}
