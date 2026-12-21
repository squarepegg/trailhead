import { STEP } from '../src/bike.ts';
import { Keys } from '../src/input.ts';
import { keysFor, type KeyStep } from '../src/keyplan.ts';
import { buildTrail, type Trail } from '../src/park.ts';
import { Run } from '../src/run.ts';
import { rushBot } from '../src/rush.ts';

/** Precompute steering outside the measured browser. The soak delivers changes
 * on real frames, so use the fixed-clock playtest for exact replay comparisons. */
export function downhillPlan(trail: Trail, seconds: number): KeyStep[] {
  const run = Run.solo(buildTrail(trail));
  const bot = rushBot(15);
  const keys = new Keys();
  keys.steering = true;
  const steps: KeyStep[] = [];
  for (let t = 0; t < seconds / STEP && !run.over; t++) {
    const { held, tap } = keysFor(bot(run), true);
    const up = [...keys.held].filter(k => !held.has(k));
    const down = [...held].filter(k => !keys.held.has(k));
    if (up.length || down.length || tap.size) {
      steps.push({ t, up, down, tap: [...tap] });
      for (const key of up) keys.up(key);
      for (const key of down) keys.down(key);
      for (const key of tap) { keys.down(key); keys.up(key); }
    }
    run.step(keys.take());
  }
  return steps;
}
