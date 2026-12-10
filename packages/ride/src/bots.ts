import { NO_INPUT, type Controls } from './bike.ts';
import type { Run } from './run.ts';

/** A scripted rider: reads the run, returns the controls for this tick. Used by tests to measure what skill is worth. */
export type Bot = (run: Run) => Controls;

/** Does nothing at all. */
export const coastBot: Bot = () => NO_INPUT;

/** Holds pedal, nothing else. */
export const pedalBot: Bot = () => ({ ...NO_INPUT, pedal: true });

export const EXPERT = {
  /** Pop this many metres before a lip (hold) and release at the lip. */
  popWindow: 3,
  /** Brake when faster than this and a lip is within `brakeRange` metres. */
  maxLipSpeed: 17,
  brakeRange: 30,
  /** Hop a log: hold while its crest is between `logRelease` and `logRelease + logHold` metres ahead, so the push comes about 3 m before the crest. */
  logRelease: 3,
  logHold: 1.8,
  /** Pump a roller: start loading once the face is steeper than baseline by this (slope) and flattening; push once it is steepening again within this of baseline. */
  loadFrom: 0.05,
  pushWithin: 0.12,
} as const;

/** Which skills a scripted rider has. */
export interface Skills {
  /** Pump rollers and swells: load over the crest, push into the trough. */
  pumpTerrain: boolean;
  /** Pop every lip and hop every log. */
  pop: boolean;
}

/**
 * A rider who pedals, sheds speed before a jump that would overshoot, and (by `skills`) pumps rollers and pops lips and logs.
 * Uses only the course and the bike state.
 */
export function expertBot(skills: Skills = { pumpTerrain: true, pop: true }, baseSlope = -0.12): Bot {
  let loading = false;
  /** Log crests (local maxima of the ground inside a logs feature), found once. */
  let crests: number[] | null = null;
  return (run) => {
    const b = run.bike;
    const g = run.course.ground;
    let pump = false;
    let brake = false;
    let special = false;
    let onRollers = false;
    for (const f of run.course.features) {
      if (f.x1 < b.x - 1 || f.x0 > b.x + EXPERT.brakeRange) continue;
      if (f.lip !== undefined && f.lip > b.x) {
        const d = f.lip - b.x;
        if (d < EXPERT.popWindow) {
          pump = skills.pop;
          special = true;
        } else {
          // Settle before a jump: no pumping on the approach, shed speed if it would overshoot.
          special = true;
          if (b.speed > EXPERT.maxLipSpeed) brake = true;
        }
      }
      if (f.kind === 'logs' && b.x > f.x0 - 3 && b.x < f.x1) {
        special = true;
        // Hold, then release as a log crest arrives.
        crests ??= logCrests(run);
        pump = skills.pop && crests.some((x) => x - b.x > EXPERT.logRelease && x - b.x < EXPERT.logRelease + EXPERT.logHold);
      }
      if (f.kind === 'whoops' && b.x > f.x0 - 1 && b.x < f.x1) special = true;
      if ((f.kind === 'rollers' || f.kind === 'swell') && b.x >= f.x0 && b.x < f.x1) onRollers = true;
    }
    if (!special && onRollers && b.grounded && skills.pumpTerrain) {
      // Pump the terrain: hold from over the crest, let go as the dip comes.
      const r = g.slope(b.x) - baseSlope;
      const flattening = g.slope(b.x + 1) < g.slope(b.x);
      if (!loading && r > EXPERT.loadFrom && flattening) loading = true;
      else if (loading && r < -0.01 && r > -EXPERT.pushWithin && !flattening) loading = false;
      pump = loading;
    } else loading = false;
    return { pedal: true, brake: brake && !pump, pump, lean: 0, stroke: 0 };
  };
}

function logCrests(run: Run): number[] {
  const g = run.course.ground;
  const out: number[] = [];
  for (const f of run.course.features) {
    if (f.kind !== 'logs') continue;
    for (let i = 1; i < g.xs.length - 1; i++) {
      const x = g.xs[i]!;
      if (x > f.x0 && x < f.x1 && g.ys[i]! > g.ys[i - 1]! && g.ys[i + 1]! < g.ys[i]!) out.push(x);
    }
  }
  return out;
}
