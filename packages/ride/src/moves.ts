import type { Digest } from './digest.ts';
import type { Bike, Controls } from './bike.ts';
import type { Feature } from './ground.ts';

/** The one natural move each feature from stage (c) on offers. */
export type MoveId = 'stepup' | 'stepdown' | 'rockroll' | 'wallride' | 'manual' | 'highline' | 'techline';

export const MOVE_LABEL: Record<MoveId, string> = {
  stepup: 'STEPPED UP',
  stepdown: 'SENT DEEP',
  rockroll: 'COMMITTED',
  wallride: 'WALLRIDE',
  manual: 'MANUAL',
  highline: 'HIGH LINE',
  techline: 'CLEAN LINE',
};

/** Points for each move. Mutable for `?tune`. Added to the score as they are, outside the landing combo. */
export const MOVES: Record<MoveId, number> = {
  stepup: 150,
  stepdown: 120,
  rockroll: 100,
  wallride: 200,
  manual: 150,
  highline: 150,
  techline: 100,
};

/** Metres past a step-up's lip by which the rider must have let go of a load for it to count as a pop. */
const POP_LATE = 0.5;

/** What a rock roll asks: the share of its face you must ride with the wheels on the rock. */
const ROCK_ON = 0.5;

/** What a wallride asks: the share of the wall you must ride with the wheels on it. */
const WALL_ON = 0.9;

/** What a manual asks: the share of the pad's top you must ride on the back wheel. */
const MANUAL_ON = 0.8;

/** What a high line asks: the share of the second half of a fork's deck you must ride on it (the first half has the hop in it). */
const DECK_ON = 0.8;

/** What a clean line asks: how much faster than a tech feature's `limit` (m/s) the rider may enter it, and still be a rider who knew the line. */
const LINE_SLACK = 0.5;

/** Metres past a fork's end that a fast rider's drop can still land and pay HIGH LINE. */
const HIGH_LONG = 10;

/**
 * Judges the natural moves. Pure: call `update` once per tick after the bike steps and survives, `reset` after a crash.
 * - step-up: pop its lip (load the bike in the last 3 m before it, let go by `POP_LATE` past it) and land clean on its top (`zone`), not short on its face.
 * - step-down: a clean landing in its sweet spot (`zone`), not short and not flat beyond it.
 * - rock roll: the whole face (`zone`) with the brake never touched and the wheels on the rock at least half the way.
 * - wallride: the whole wall (`zone`) without sliding off, wheels on it nearly all the way.
 * - manual: a pad's top (`zone`) on the back wheel, front up at least `MANUAL_ON` of the way.
 * - clean line: a park tech feature (chute, roots, garden, ledge, bridge: anything with a `limit`) entered at no more than its limit and ridden through
 *   to its end without a crash. A feature the rider crashed in never pays,
 *   not even on the retry after the respawn. Paid once per feature, and not again after a crash sends the rider back past it. This is what skill pays on a
 *   trail with nothing to jump (Duffman): the limit is what a rider who has scrubbed to the line enters at, so a coaster that survives it
 *   at speed is not paid.
 * - high line: a fork's deck (`zone`) ridden to its end, then a clean landing off its drop before the fork ends.
 */
export class MoveTracker {
  points = 0;
  /** Increments on every move, so a renderer can toast it. */
  seq = 0;
  last: MoveId | null = null;
  readonly count: Record<MoveId, number> = { stepup: 0, stepdown: 0, rockroll: 0, wallride: 0, manual: 0, highline: 0, techline: 0 };
  #landings = 0;
  /** Step-up lips: how deep the rider loaded on the approach, and whether the lip was popped. */
  #load = 0;
  #released = false;
  readonly #popped = new Set<Feature>();
  /** Step-ups and step-downs already paid since the last crash: a second clean landing in the same zone pays nothing. */
  readonly #paid = new Set<Feature>();
  #prevX = 0;
  /** The tech feature being ridden and whether it was entered within its limit; the ones already paid (kept across a crash). */
  #line: { f: Feature; ok: boolean } | null = null;
  readonly #lined = new Set<Feature>();
  /** Tech features the rider crashed in: not a clean line, so a retry after the respawn pays nothing either. */
  readonly #blown = new Set<Feature>();
  #rock: { f: Feature; braked: boolean; on: number; ticks: number } | null = null;
  #wall: { f: Feature; on: number; ticks: number; lost: boolean } | null = null;
  #pad: { f: Feature; on: number; ticks: number } | null = null;
  #deck: { f: Feature; on: number; ticks: number } | null = null;
  /** A fork whose deck was ridden to its end: its drop's landing is what pays. */
  #high: Feature | null = null;

  /** This tracker's state into `d` (see `Bike.digest`). Features go in by where they start. */
  digest(d: Digest): Digest {
    d.num(this.points).num(this.seq).str(this.last).json(this.count).num(this.#landings).num(this.#load).bool(this.#released).num(this.#prevX);
    for (const set of [this.#popped, this.#paid]) {
      d.num(set.size);
      for (const f of set) d.num(f.x0);
    }
    for (const z of [this.#rock, this.#wall, this.#pad, this.#deck]) {
      if (!z) d.str(null);
      else d.num(z.f.x0).num(z.on).num(z.ticks).json({ ...z, f: undefined });
    }
    d.num(this.#high?.x0 ?? NaN);
    d.num(this.#line?.f.x0 ?? NaN).bool(this.#line?.ok ?? false);
    for (const set of [this.#lined, this.#blown]) {
      d.num(set.size);
      for (const f of set) d.num(f.x0);
    }
    return d;
  }

  /**
   * A crash at `x`, before the respawn: the tech feature it happened in is blown, whether or not the rider was already counted as in it
   * (the crash tick is not judged, so one that crosses a feature's start is not), and so is the one being ridden (one that crosses its
   * end has `x` already outside it).
   */
  crash(features: readonly Feature[], x: number): void {
    if (this.#line) this.#blown.add(this.#line.f);
    for (const f of features) if (f.limit !== undefined && x >= f.x0 && x < f.x1) this.#blown.add(f);
  }

  /** After a crash: drop every attempt in progress and pick up from where the bike is now (its respawn point). */
  reset(b?: Pick<Bike, 'landings' | 'x'>): void {
    if (b) {
      this.#landings = b.landings;
      this.#prevX = b.x;
    }
    this.#rock = null;
    this.#wall = null;
    this.#pad = null;
    this.#deck = null;
    this.#high = null;
    this.#line = null;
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
      const h = this.#high;
      if (h) {
        if (l?.clean && l.x >= h.zone!.x1 && l.x <= h.x1 + HIGH_LONG) this.#award('highline');
        this.#high = null;
      }
    }
    for (const f of features) {
      if (f.limit === undefined) continue;
      if (prev <= f.x0 && b.x > f.x0 && this.#line?.f !== f && !this.#lined.has(f) && !this.#blown.has(f)) this.#line = { f, ok: b.speed <= f.limit + LINE_SLACK };
      if (this.#line?.f === f && prev < f.x1 && b.x >= f.x1) {
        if (this.#line.ok) {
          this.#lined.add(f);
          this.#award('techline');
        }
        this.#line = null;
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

    const pad = here('manual');
    if (pad && this.#pad?.f !== pad) this.#pad = { f: pad, on: 0, ticks: 0 };
    if (this.#pad) {
      const k = this.#pad;
      if (b.x < k.f.zone!.x1) {
        k.ticks++;
        if (b.manualing) k.on++;
      } else {
        if (k.on >= MANUAL_ON * k.ticks) this.#award('manual');
        this.#pad = null;
      }
    }

    // A drop rolled too short to be a graded landing pays nothing, and is forgotten once the rider is past it. A touchdown counts 0.4 s
    // late, so one still waiting (inside the window, the rider already past it at speed) keeps the attempt until it is graded.
    if (this.#high && b.x > this.#high.x1 + HIGH_LONG && !b.landingPending) this.#high = null;
    const fork = here('fork');
    if (fork && this.#deck?.f !== fork) this.#deck = { f: fork, on: 0, ticks: 0 };
    if (this.#deck) {
      const k = this.#deck;
      const z = k.f.zone!;
      if (b.x < z.x1) {
        if (b.x >= (z.x0 + z.x1) / 2) {
          k.ticks++;
          if (b.surface === 'wood') k.on++;
        }
      } else {
        if (k.ticks > 0 && k.on >= DECK_ON * k.ticks) this.#high = k.f;
        this.#deck = null;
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
