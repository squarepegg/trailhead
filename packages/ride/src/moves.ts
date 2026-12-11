import type { Bike, Controls } from './bike.ts';
import type { Feature } from './ground.ts';

/** The one natural move each stage (c) feature offers. */
export type MoveId = 'stepup' | 'stepdown' | 'rockroll' | 'wallride';

export const MOVE_LABEL: Record<MoveId, string> = {
  stepup: 'STEPPED UP',
  stepdown: 'SENT DEEP',
  rockroll: 'COMMITTED',
  wallride: 'WALLRIDE',
};

/** Points for each move. Mutable for `?tune`. Added to the score as they are, outside the landing combo. */
export const MOVES: Record<MoveId, number> = {
  stepup: 150,
  stepdown: 120,
  rockroll: 100,
  wallride: 200,
};

/** Metres past a step-up's lip by which the rider must have let go of a load for it to count as a pop. */
const POP_LATE = 0.5;

/** What a rock roll asks: the share of its face you must ride with the wheels on the rock. */
const ROCK_ON = 0.5;

/** What a wallride asks: the share of the wall you must ride with the wheels on it. */
const WALL_ON = 0.9;

/**
 * Judges the natural moves. Pure: call `update` once per tick after the bike steps and survives, `reset` after a crash.
 * - step-up: pop its lip (load the bike in the last 3 m before it, let go by `POP_LATE` past it) and land clean on its top (`zone`), not short on its face.
 * - step-down: a clean landing in its sweet spot (`zone`), not short and not flat beyond it.
 * - rock roll: the whole face (`zone`) with the brake never touched and the wheels on the rock at least half the way.
 * - wallride: the whole wall (`zone`) without sliding off, wheels on it nearly all the way.
 */
export class MoveTracker {
  points = 0;
  /** Increments on every move, so a renderer can toast it. */
  seq = 0;
  last: MoveId | null = null;
  readonly count: Record<MoveId, number> = { stepup: 0, stepdown: 0, rockroll: 0, wallride: 0 };
  #landings = 0;
  /** Step-up lips: how deep the rider loaded on the approach, and whether the lip was popped. */
  #load = 0;
  #released = false;
  readonly #popped = new Set<Feature>();
  /** Step-ups and step-downs already paid since the last crash: a second clean landing in the same zone pays nothing. */
  readonly #paid = new Set<Feature>();
  #prevX = 0;
  #rock: { f: Feature; braked: boolean; on: number; ticks: number } | null = null;
  #wall: { f: Feature; on: number; ticks: number; lost: boolean } | null = null;

  /** After a crash: drop every attempt in progress and pick up from where the bike is now (its respawn point). */
  reset(b?: Pick<Bike, 'landings' | 'x'>): void {
    if (b) {
      this.#landings = b.landings;
      this.#prevX = b.x;
    }
    this.#rock = null;
    this.#wall = null;
    this.#popped.clear();
    this.#paid.clear();
    this.#load = 0;
    this.#released = false;
  }

  update(features: readonly Feature[], b: Bike, c: Controls): void {
    const prev = this.#prevX;
    this.#prevX = b.x;
    for (const f of features) {
      if (f.kind !== 'stepup') continue;
      const end = f.lip! + POP_LATE;
      if (b.x > f.lip! - 3 && b.x < f.lip!) this.#load = Math.min(this.#load, b.ext);
      // A pop is a load and then a release: letting go is what pushes the bike up off the lip.
      if (b.x > f.lip! - 3 && b.x < end && this.#load < -0.08 && !c.pump) this.#released = true;
      if (prev < end && b.x >= end) {
        if (this.#released) this.#popped.add(f);
        this.#load = 0;
        this.#released = false;
      }
    }
    if (b.landings !== this.#landings) {
      this.#landings = b.landings;
      const l = b.last;
      if (l?.clean) {
        const f = features.find((f) => (f.kind === 'stepup' || f.kind === 'stepdown') && f.zone && l.x >= f.zone.x0 && l.x <= f.zone.x1);
        if (f && !this.#paid.has(f) && (f.kind === 'stepdown' || this.#popped.has(f))) {
          this.#paid.add(f);
          this.#award(f.kind as MoveId);
        }
      }
    }
    const here = (kind: Feature['kind']) => features.find((f) => f.kind === kind && f.zone && b.x >= f.zone.x0 && b.x < f.zone.x1);

    const rock = here('rockroll');
    if (rock && this.#rock?.f !== rock) this.#rock = { f: rock, braked: false, on: 0, ticks: 0 };
    if (this.#rock) {
      const k = this.#rock;
      if (c.brake && b.grounded) k.braked = true;
      if (b.x < k.f.zone!.x1) {
        k.ticks++;
        if (b.grounded && b.surface === 'rock') k.on++;
      } else {
        // Rolled, not jumped: flying over the face is not committing to it.
        if (!k.braked && k.on >= ROCK_ON * k.ticks) this.#award('rockroll');
        this.#rock = null;
      }
    }

    const wall = here('wallride');
    if (wall && this.#wall?.f !== wall) this.#wall = { f: wall, on: 0, ticks: 0, lost: false };
    if (this.#wall) {
      const w = this.#wall;
      if (b.x < w.f.zone!.x1) {
        w.ticks++;
        if (!b.holdingWall) w.lost = true;
        else if (b.surface === 'wood') w.on++;
      } else {
        if (!w.lost && w.on >= WALL_ON * w.ticks) this.#award('wallride');
        this.#wall = null;
      }
    }
  }

  #award(id: MoveId): void {
    this.points += MOVES[id];
    this.count[id]++;
    this.last = id;
    this.seq++;
  }
}
