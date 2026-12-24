import { NO_INPUT, type Controls } from './bike.ts';
import type { Run } from './run.ts';
import { wildControls } from './wild.ts';

/**
 * A person's thumbs, not a good rider's. It sees the trail late, corrects in coarse steps and misses the lip by a little. The bots in
 * `bots.ts` and `rush.ts` show that a trail can be ridden; this shows whether it forgives the people who will ride it.
 */
export const HABITS = ['steer', 'pop', 'late', 'tuck', 'brake', 'panic', 'sprint'] as const;
/**
 * `steer` never touches a button. `pop` lets go of Crouch at the lip and `late` after it. `tuck` never lets go. `brake` keeps the speed
 * down everywhere, `panic` only on steep ground. `sprint` holds Sprint.
 */
export type Habit = typeof HABITS[number];

const LOOK = .12, REACT = .18, WOBBLE = .16, STEPS = 4;
/** Seconds before the lip a good pop lets go, and how far off a thumb is either way. */
const LEAD = .09, MISS = .06;

export class Thumb {
  /** Where across the trail to ride: -1 the left edge, 1 the right. */
  aim = 0;
  habit: Habit;
  #seed: number;
  #looked = -Infinity;
  #held = 0;
  #queue: { at: number; steer: number }[] = [];
  #lip = NaN;
  #lead = LEAD;

  constructor(habit: Habit, seed = 1) {
    this.habit = habit;
    this.#seed = seed * 48271 % 2147483647;
  }

  #random(): number {
    this.#seed = this.#seed * 16807 % 2147483647;
    return this.#seed / 2147483647;
  }

  /** Call as often as you like: it moves on the run's clock, not on calls. */
  step(run: Run): Controls {
    const b = run.bike, r = run.rush!, now = b.time;
    if (now < this.#looked) { // a new run on the same thumb
      this.#looked = -Infinity;
      this.#queue.length = 0;
      this.#held = 0;
    }
    if (now - this.#looked >= LOOK) {
      this.#looked = now;
      const lane = this.aim * .6 * (r.trail.track?.width ?? 1.1);
      const choice = r.trail.choice;
      const boards = !choice || this.aim * Math.sign(choice.line.d) > .45;
      const want = r.wild ? wildControls(run, 15, lane, boards).steer! :
        run.line.plan.turn(b.x + 2) * 18 - (r.offset - lane) * 1.4 - r.heading * 5;
      const steer = Math.max(-1, Math.min(1, want)) + (this.#random() - .5) * 2 * WOBBLE;
      this.#queue.push({ at: now + REACT, steer: Math.max(-1, Math.min(1, Math.round(steer * STEPS) / STEPS)) });
    }
    while (this.#queue.length && this.#queue[0]!.at <= now) this.#held = this.#queue.shift()!.steer;

    const c: Controls = { ...NO_INPUT, pedal: true, steer: b.grounded ? this.#held : 0 };
    const jump = run.line.features.find(f => f.lip !== undefined && b.x >= f.x0 - 6 && b.x < f.lip + 6);
    if (jump && jump.lip !== this.#lip) {
      this.#lip = jump.lip!;
      this.#lead = LEAD + (this.#random() - .5) * 2 * MISS;
    }
    const toLip = jump ? (jump.lip! - b.x) / Math.max(4, b.vx) : Infinity;
    switch (this.habit) {
      case 'pop': c.pump = !!jump && toLip > this.#lead; break;
      case 'late': c.pump = !!jump && toLip > -.15; break;
      case 'tuck': c.pump = true; break;
      case 'brake': c.brake = b.grounded && b.speed > 17; break;
      case 'panic': c.brake = b.grounded && b.speed > 14 && b.ground.slope(b.x) < -.5; break;
      case 'sprint': c.sprint = true; break;
    }
    return c;
  }
}
