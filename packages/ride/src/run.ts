import { Bike, NO_INPUT, TUNING, type Controls, type Tuning } from './bike.ts';
import type { Course } from './course.ts';
import { makeRivals, passed, stepRivals, type Rival } from './rivals.ts';

export const RUN = {
  distScore: 0.1,
  passScore: 30,
  /** Speed after a respawn. */
  respawnSpeed: 9,
  /** Falling this far below the surface is a crash (pits). */
  fallDepth: 12,
} as const;

/** One ride over a course: the bike, the rivals, checkpoints and the score. Pure: no DOM, no clock. */
export class Run {
  readonly course: Course;
  readonly bike: Bike;
  readonly rivals: Rival[];
  crashes = 0;
  passes = 0;
  over = false;
  /** Increments on every crash, so a renderer can react. */
  crashSeq = 0;
  #checkpoint = 0;

  constructor(course: Course, tuning: Tuning = TUNING, startX = 2) {
    this.course = course;
    this.bike = new Bike(course.ground, tuning, startX, 12);
    this.rivals = makeRivals(course);
    for (const r of this.rivals) r.x += startX - 2;
  }

  get score(): number {
    return Math.round(this.bike.x * RUN.distScore + this.bike.points + this.passes * RUN.passScore);
  }

  /** Where the player ranks among repos, 1 = in front of all of them. */
  get rank(): number {
    return 1 + this.rivals.filter((r) => r.x > this.bike.x).length;
  }

  step(c: Controls = NO_INPUT, dt = 1 / 120): void {
    if (this.over) return;
    const b = this.bike;
    const before = b.x;
    const prev = this.rivals.map((r) => r.x);
    b.step(c);
    stepRivals(this.course, this.rivals, dt);
    this.passes += passed(before, b.x, this.rivals, prev);
    const cps = this.course.checkpoints;
    while (this.#checkpoint + 1 < cps.length && b.x >= cps[this.#checkpoint + 1]!) this.#checkpoint++;
    if (b.crashed || b.y < this.course.ground.height(b.x) - RUN.fallDepth) {
      this.crashes++;
      this.crashSeq++;
      b.respawn(cps[this.#checkpoint]!, RUN.respawnSpeed);
    }
    if (b.x >= this.course.ground.length - 5) this.over = true;
  }
}
