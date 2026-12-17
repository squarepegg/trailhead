import { Bike, NO_INPUT, TUNING, type Controls, type Tuning } from './bike.ts';
import type { Course } from './course.ts';
import { Digest } from './digest.ts';
import type { Feature } from './ground.ts';
import { MoveTracker } from './moves.ts';
import { makeRival, RIVAL, rivalStarts, riders, stepRivals, type Rival } from './rivals.ts';

export const RUN = {
  distScore: 0.1,
  /** Speed after a respawn. */
  respawnSpeed: 9,
  /** Falling this far below the surface is a crash (pits). */
  fallDepth: 12,
  /** Sinking this far below the line across a pit (a gap you did not clear) is a crash. */
  pitDepth: 3.5,
  /** Rolling slower than this (m/s) for this long (s) is a stall: you ran out of speed in a hole or on a face. */
  stallSpeed: 1,
  stallTime: 1.5,
  /** Crashes you can take: each costs a life and a respawn, the last one ends the run. */
  lives: 3,
} as const;

/** One ride over a course: the bike, the rivals, checkpoints and the score. Pure: no DOM, no clock. */
export class Run {
  readonly course: Course;
  readonly bike: Bike;
  readonly rivals: Rival[];
  /** The natural moves done on the stage (c) features (`moves.ts`). */
  readonly moves = new MoveTracker();
  crashes = 0;
  over = false;
  /** Lives left. At 0 the run is over (game over) and the score is lost to the high score. */
  lives: number = RUN.lives;
  /** Increments on every crash, so a renderer can react. */
  crashSeq = 0;
  /**
   * What caused the latest crash. A landing too hard to ride away from is told apart by where it came down (`landingCrash`): short of
   * the knuckle (`cased`), past the end of the landing (`overshot`), or on it (`landing`).
   */
  lastCrash: CrashCause | null = null;
  #stall = 0;
  #checkpoint = 0;

  /** Player-only measurements. Gameplay and recordings need the full field for rank and replay hashes. */
  static solo(course: Course, startX?: number, startSpeed?: number): Run {
    return new Run(course, TUNING, startX, startSpeed, false);
  }

  constructor(course: Course, tuning: Tuning = TUNING, startX = 2, startSpeed = 12, rivals = true) {
    this.course = course;
    this.bike = new Bike(course.ground, tuning, startX, startSpeed);
    const rough = course.features.filter((f) => f.kind === 'roots' || f.kind === 'garden');
    this.bike.pays = (x) => !rough.some((f) => x >= f.x0 && x < f.x1);
    this.moves.reset(this.bike);
    this.rivals = [];
    if (!rivals) return;
    const starts = rivalStarts(course);
    riders(course).forEach((_, i) => {
      const run = new Run(course, tuning, starts[i]! + startX, startSpeed, false);
      run.lives = RIVAL.lives;
      this.rivals.push(makeRival(course, i, run));
    });
  }

  /** The run ended by running out of lives, not by reaching the finish. */
  get dead(): boolean {
    return this.over && this.lives <= 0;
  }

  get score(): number {
    return Math.round(this.bike.x * RUN.distScore + this.bike.points + this.moves.points);
  }

  /** Where the player ranks among repos by score so far, 1 = ahead of all of them. Rivals ride the same course, so this is a score at the same distance, give or take. */
  get rank(): number {
    return 1 + this.rivals.filter((r) => r.run.score > this.score).length;
  }

  /** Every value of the run's state (bike, rivals, moves, lives, checkpoint) into `d`: two runs hash the same only if bit-identical. */
  digest(d: Digest = new Digest()): Digest {
    d.num(this.crashes).bool(this.over).num(this.lives).num(this.crashSeq).str(this.lastCrash).num(this.#stall).num(this.#checkpoint);
    this.bike.digest(d);
    for (const r of this.rivals) r.run.digest(d);
    return this.moves.digest(d);
  }

  step(c: Controls = NO_INPUT, dt = 1 / 120): void {
    if (this.over) return;
    const b = this.bike;
    b.step(c);
    stepRivals(this.rivals, dt);
    const cps = this.course.checkpoints;
    while (this.#checkpoint + 1 < cps.length && b.x >= cps[this.#checkpoint + 1]!) this.#checkpoint++;
    const g = this.course.ground;
    this.#stall = b.speed < RUN.stallSpeed ? this.#stall + dt : 0;
    const fell = b.y < g.height(b.x) - RUN.fallDepth || (b.y < g.line(b.x) - RUN.pitDepth && g.pits.some((p) => b.x > p.x0 && b.x < p.x1));
    if (b.crashed || fell || this.#stall >= RUN.stallTime) {
      this.lastCrash = b.crashed ? (b.crashCause === 'landing' ? landingCrash(this.course, b.x, b.touchdown) : (b.crashCause ?? 'head')) : fell ? 'fell' : 'stalled';
      this.#stall = 0;
      this.crashes++;
      this.crashSeq++;
      this.lives--;
      b.flow = 0;
      this.moves.crash(this.course.features, b.x);
      if (this.lives <= 0) this.over = true;
      else b.respawn(cps[this.#checkpoint]!, this.course.respawn?.[this.#checkpoint] ?? RUN.respawnSpeed);
      this.moves.reset(b);
      return;
    }
    // Moves are judged only on ticks the rider survives, so a crash on the tick you finish a feature does not pay it.
    this.moves.update(this.course.features, b, c);
    if (b.x >= this.course.ground.length - 5) this.over = true;
  }
}

export type CrashCause = 'head' | 'landing' | 'cased' | 'overshot' | 'trick' | 'loopout' | 'fell' | 'stalled';

/** What the game says on screen for each cause of a crash. */
export const CRASH_TEXT: Record<CrashCause, string> = { head: 'WIPEOUT', landing: 'HARD LANDING', cased: 'CASED IT', overshot: 'TOO FAST: OVERSHOT THE LANDING',
  trick: 'BOTCHED A TRICK', loopout: 'LOOPED OUT', fell: 'SHORT: INTO THE GAP', stalled: 'STALLED' };

/**
 * A crash on landing at `x` (the bike's middle; `wheels`, where its wheels touched), by where it came down on the jump it flew off (the last one whose lip is behind `x`): on a table's deck
 * or short of a landing's knuckle is `cased`; past the end of the landing is `overshot`; anywhere
 * else, or off a jump with no measured landing, it was just too hard (`landing`).
 */
export function landingCrash(c: Course, x: number, wheels: readonly number[] = []): 'landing' | 'cased' | 'overshot' {
  // Any wheel that came down on a deck cased it, as the bike judges a landing, even with the bike's middle past the knuckle.
  if (c.ground.casedAt(x) || wheels.some((w) => c.ground.casedAt(w))) return 'cased';
  let f: Feature | undefined;
  for (const g of c.features) if (g.lip !== undefined && g.lip < x && (!f || g.lip > f.lip!)) f = g;
  // Only a park jump's zone is its landing, measured from the flight off it (it has a `speed`); elsewhere a zone is a move's sweet spot.
  if (!f?.zone || f.speed === undefined || f.kind === 'rockroll') return 'landing';
  if (x < f.zone.x0) return 'cased';
  return x > f.zone.x1 ? 'overshot' : 'landing';
}
