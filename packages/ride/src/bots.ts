import { NO_INPUT, type Controls } from './bike.ts';
import { NO_TRICKS, TRICK } from './tricks.ts';
import type { Run } from './run.ts';
import { gradeAt } from './course.ts';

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
  /** Metres before a bridge or logs where the rider stops pumping and sheds speed over `maxLipSpeed`. */
  settle: 18,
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
  /** Whip and barspin in the air whenever there is time to finish before touchdown. */
  tricks?: boolean;
}

/**
 * A rider who pedals, sheds speed before a jump that would overshoot, and (by `skills`) pumps rollers and pops lips and logs.
 * Uses only the course and the bike state. `baseSlope` overrides the run's own baseline (the sandbox has one slope).
 */
export function expertBot(skills: Skills = { pumpTerrain: true, pop: true }, baseSlope?: number): Bot {
  let loading = false;
  let nextTrick: 'whip' | 'barspin' = 'whip';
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
          // A skinny's deck end is rolled, not popped: a pop off it on a steep section noses the bike into the landing.
          pump = skills.pop && f.kind !== 'skinny';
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
      // Settle before planks over holes and before logs: stop pumping (a push hops you, and a hop can land in a hole) and shed speed
      // over what a jump takes.
      if ((f.kind === 'bridge' || f.kind === 'logs') && b.x > f.x0 - EXPERT.settle && b.x < f.x0) {
        special = true;
        if (b.speed > EXPERT.maxLipSpeed) brake = true;
      }
      if ((f.kind === 'rollers' || f.kind === 'swell') && b.x >= f.x0 && b.x < f.x1) onRollers = true;
    }
    if (!special && onRollers && b.grounded && skills.pumpTerrain) {
      // Pump the terrain: hold from over the crest, let go as the dip comes.
      const r = g.slope(b.x) - (baseSlope ?? -gradeAt(run.course, b.x));
      const flattening = g.slope(b.x + 1) < g.slope(b.x);
      if (!loading && r > EXPERT.loadFrom && flattening) loading = true;
      else if (loading && r < -0.01 && r > -EXPERT.pushWithin && !flattening) loading = false;
      pump = loading;
    } else loading = false;
    let tricks = NO_TRICKS;
    if (skills.tricks && !b.grounded && b.airTime > 0.2 && !b.jumpTricks.pose) {
      const ttl = b.timeToLand;
      const need = nextTrick === 'whip' ? TRICK.whipTime : TRICK.barspinTime;
      // A tap is a rising edge: press only while no trick is running, then the pose shows and the press is dropped.
      if (ttl !== null && ttl > need + 0.25) {
        tricks = { ...NO_TRICKS, [nextTrick]: true };
        nextTrick = nextTrick === 'whip' ? 'barspin' : 'whip';
      }
    }
    return { pedal: true, brake: brake && !pump, pump, lean: 0, stroke: 0, tricks };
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
