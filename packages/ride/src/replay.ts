import type { ProjectView } from '@viz/core';
import { NO_INPUT, TUNING, type Controls } from './bike.ts';
import { buildCourse, type Course } from './course.ts';
import { buildTrail, trailById } from './park.ts';
import { Digest } from './digest.ts';
import { Run } from './run.ts';
import { NO_TRICKS, type TrickId } from './tricks.ts';
import { changed, set, snapshot, type Overrides } from './tunables.ts';

/**
 * Record and replay. The sim (`Run`) is pure and fixed-step, so a run is fully decided by the course's inputs (the repo views and the
 * clock it was built at), the tunables, the start point and the controls on every tick. A recording stores exactly those, plus what
 * the run came to (`expect`), so it can be replayed anywhere and checked bit for bit.
 */
export const FORMAT = 'trailhead-ride-recording';
export const VERSION = 1;

/** A slider moved during the run: applied before tick `t` is stepped. */
export interface TuneEvent {
  t: number;
  g: string;
  k: string;
  v: number;
}

/** What a run came to. `hash` folds in the full sim state after every tick, so it matches only if every tick matched. */
export interface Outcome {
  hash: string;
  ticks: number;
  /** Sim seconds. */
  time: number;
  score: number;
  crashes: number;
  lives: number;
  /** Reached the finish (as opposed to running out of lives, or the recording stopping mid-run). */
  finished: boolean;
  dead: boolean;
  /** Where the bike is (m). */
  x: number;
  points: number;
  movePoints: number;
  passes: number;
}

/** Hand-written checks for a fixture, kept when `expect` is updated: what the run must still do after the physics changes. */
export interface Requirements {
  finished?: boolean;
  maxCrashes?: number;
  minScore?: number;
  /** The run gets at least this far (m). */
  minX?: number;
}

export interface Recording {
  format: typeof FORMAT;
  version: typeof VERSION;
  /** Git commit (and `-dirty`) the run was recorded on. Information only: a replay runs on whatever code it is given. */
  build: string;
  recordedAt: string;
  /** Who rode it: a browser's user agent, or `bot:<name>`. Bit-identical replays need the same JS engine's Math (see `docs`). */
  rider: string;
  /** Where the course came from: `simulated repos`, `live · github.com/<user>`. */
  source: string;
  course: {
    /** The clock (epoch ms) the course was built at: ages and heat are measured from it. */
    now: number;
    views: ProjectView[];
    /** Tunables that differed from the shipped defaults when the course was built (LINE, SHAPE, ...). */
    tune: Overrides;
    /** A bike park trail's id (`views` is then empty): the course is that trail, not one built from repos. */
    trail?: string;
  };
  run: {
    /** Start point (m), the `?at=` of the page. */
    at: number;
    /** Tunables that differed from the shipped defaults when the run started. */
    tune: Overrides;
  };
  ticks: number;
  /** Controls, run-length encoded: [mask, ticks] (see `encode`). */
  inputs: [number, number][];
  /** Ticks with a pedal stroke, [tick, strength]: the game never sends one, the sandbox does. */
  strokes?: [number, number][];
  tuneEvents?: TuneEvent[];
  expect?: Outcome;
  require?: Requirements;
  /** What the run is for, in words: "cased the second table at speed", ... */
  note?: string;
}

const LEAN_BACK = 8;
const LEAN_FWD = 16;
const TRICK_BIT: Record<TrickId, number> = { whip: 32, barspin: 64, kick: 128, hands: 256, table: 512, superman: 1024 };
const TRICK_IDS = Object.keys(TRICK_BIT) as TrickId[];

/** Controls as one integer (stroke aside): pedal 1, pump 2, brake 4, lean back 8, lean forward 16, then one bit per trick. */
export function encode(c: Controls): number {
  let m = (c.pedal ? 1 : 0) | (c.pump ? 2 : 0) | (c.brake ? 4 : 0) | (c.lean < 0 ? LEAN_BACK : c.lean > 0 ? LEAN_FWD : 0);
  for (const id of TRICK_IDS) if (c.tricks[id]) m |= TRICK_BIT[id];
  return m;
}

export function decode(m: number, stroke = 0): Controls {
  const tricks = { ...NO_TRICKS };
  for (const id of TRICK_IDS) tricks[id] = (m & TRICK_BIT[id]) !== 0;
  return { pedal: (m & 1) !== 0, pump: (m & 2) !== 0, brake: (m & 4) !== 0, lean: m & LEAN_BACK ? -1 : m & LEAN_FWD ? 1 : 0, stroke, tricks };
}

export function outcomeOf(run: Run, hash: string, ticks: number): Outcome {
  const b = run.bike;
  return {
    hash,
    ticks,
    time: b.time,
    score: run.score,
    crashes: run.crashes,
    lives: run.lives,
    finished: run.over && !run.dead,
    dead: run.dead,
    x: b.x,
    points: b.points,
    movePoints: run.moves.points,
    passes: run.passes,
  };
}

/** The course a recording's course fields describe, built with whatever tunables are set now. */
function build(c: Recording['course']): Course {
  if (c.trail === undefined) return buildCourse(c.views, c.now);
  const t = trailById(c.trail);
  if (!t) throw new Error(`recording rides the trail ${c.trail}, which this build does not have`);
  return buildTrail(t);
}

/** The course a recording rides, built as it was: its tunables set for the build, then put back. */
export function courseOf(rec: Recording): Course {
  const before = snapshot();
  try {
    set(rec.course.tune);
    return build(rec.course);
  } finally {
    set({}, before);
  }
}

/** Records a run as it is played: step the run through `step` instead of `run.step`. */
export class Recorder {
  readonly #head: Omit<Recording, 'ticks' | 'inputs' | 'strokes' | 'tuneEvents' | 'expect'>;
  readonly #inputs: [number, number][] = [];
  readonly #strokes: [number, number][] = [];
  readonly #tune: TuneEvent[] = [];
  readonly #digest = new Digest();
  #ticks = 0;

  /**
   * `course` is what the course was built from (with the tunables changed at that moment); the run's own tunables are read now, so
   * make the recorder as the run starts.
   */
  constructor(meta: { build: string; rider: string; source: string; course: Recording['course']; at: number }) {
    this.#head = {
      format: FORMAT,
      version: VERSION,
      build: meta.build,
      recordedAt: new Date().toISOString(),
      rider: meta.rider,
      source: meta.source,
      course: structuredClone(meta.course),
      run: { at: meta.at, tune: changed() },
    };
  }

  get ticks(): number {
    return this.#ticks;
  }

  /** The running state hash, after the last tick. */
  get hash(): string {
    return this.#digest.hex();
  }

  /** Step `run` with `c` and record it. Does nothing once the run is over, as `run.step` does. */
  step(run: Run, c: Controls): void {
    if (run.over) return;
    const m = encode(c);
    const last = this.#inputs[this.#inputs.length - 1];
    if (last && last[0] === m) last[1]++;
    else this.#inputs.push([m, 1]);
    if (c.stroke) this.#strokes.push([this.#ticks, c.stroke]);
    run.step(c);
    run.digest(this.#digest);
    this.#ticks++;
  }

  /** A tunable changed (a slider): it takes effect from the next tick. */
  tune(g: string, k: string, v: number): void {
    this.#tune.push({ t: this.#ticks, g, k, v });
  }

  /** The recording so far, with what `run` (the run recorded) has come to as its `expect`. */
  recording(run: Run): Recording {
    return {
      ...structuredClone(this.#head),
      ticks: this.#ticks,
      inputs: this.#inputs.map(([m, n]) => [m, n]),
      ...(this.#strokes.length ? { strokes: this.#strokes.map(([t, s]) => [t, s]) } : {}),
      ...(this.#tune.length ? { tuneEvents: this.#tune.map((e) => ({ ...e })) } : {}),
      expect: outcomeOf(run, this.hash, this.#ticks),
    };
  }
}

/** Throws unless `x` looks like a recording this build can play. */
export function check(x: unknown): Recording {
  const r = x as Partial<Recording> | null;
  if (!r || r.format !== FORMAT) throw new Error('not a ride recording');
  if (r.version !== VERSION) throw new Error(`recording version ${String(r.version)}, this build plays ${VERSION}`);
  if (!r.course || !Array.isArray(r.course.views) || typeof r.course.now !== 'number' || !Array.isArray(r.inputs) || typeof r.ticks !== 'number') {
    throw new Error('recording is missing its course or inputs');
  }
  if (!Number.isInteger(r.ticks) || r.ticks < 0) throw new Error(`recording has ${r.ticks} ticks`);
  for (const e of r.inputs) {
    if (!Array.isArray(e) || e.length !== 2 || !Number.isInteger(e[0]) || e[0] < 0 || !Number.isInteger(e[1]) || e[1] < 1) {
      throw new Error(`recording has a bad input run: ${JSON.stringify(e)}`);
    }
  }
  const n = r.inputs.reduce((s, [, k]) => s + k, 0);
  if (n !== r.ticks) throw new Error(`recording has ${n} ticks of input for ${r.ticks} ticks`);
  if (!isOverrides(r.course.tune)) throw new Error('recording has bad course tunables');
  if (r.course.trail !== undefined && !trailById(r.course.trail)) throw new Error(`recording rides the trail ${String(r.course.trail)}, which this build does not have`);
  if (!r.run || typeof r.run !== 'object' || !Number.isFinite(r.run.at) || !isOverrides(r.run.tune)) throw new Error('recording is missing its run');
  // Playback walks strokes and tune events in tick order.
  let last = -1;
  for (const e of r.strokes ?? []) {
    if (!Array.isArray(e) || e.length !== 2 || !Number.isInteger(e[0]) || e[0] <= last || !Number.isFinite(e[1])) {
      throw new Error(`recording has a bad pedal stroke: ${JSON.stringify(e)}`);
    }
    last = e[0];
  }
  last = 0;
  for (const e of r.tuneEvents ?? []) {
    if (!e || !Number.isInteger(e.t) || e.t < last || typeof e.g !== 'string' || typeof e.k !== 'string' || !Number.isFinite(e.v)) {
      throw new Error(`recording has a bad tunable change: ${JSON.stringify(e)}`);
    }
    last = e.t;
  }
  return r as Recording;
}

/** `{ GROUP: { key: number } }`, as `changed` makes. */
function isOverrides(x: unknown): x is Overrides {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return false;
  return Object.values(x).every((kv) => kv && typeof kv === 'object' && !Array.isArray(kv) && Object.values(kv).every((v) => Number.isFinite(v)));
}

/**
 * Plays a recording back one tick at a time: builds its course, sets its tunables, and feeds its controls. The tunables stay set until
 * `close`, so a renderer can show the run between ticks. Headless replays use `replay`, which closes for you.
 */
export class Playback {
  readonly rec: Recording;
  readonly course: Course;
  readonly run: Run;
  /** Tunables in the recording this build does not have (renamed or removed): skipped. */
  readonly unknown: string[] = [];
  readonly #before = snapshot();
  readonly #digest = new Digest();
  #tick = 0;
  #run = 0;
  #left: number;
  #stroke = 0;
  #event = 0;
  #closed = false;

  constructor(rec: Recording) {
    this.rec = check(rec);
    try {
      this.unknown.push(...set(rec.course.tune));
      this.course = build(rec.course);
      this.unknown.push(...set(rec.run.tune));
      this.run = new Run(this.course, TUNING, rec.run.at);
    } catch (e) {
      set({}, this.#before);
      throw e;
    }
    this.#left = rec.inputs[0]?.[1] ?? 0;
  }

  get tick(): number {
    return this.#tick;
  }

  get hash(): string {
    return this.#digest.hex();
  }

  /** Every recorded tick has been played (or the run ended). */
  get done(): boolean {
    return this.#tick >= this.rec.ticks || this.run.over;
  }

  /** The controls of the next tick, without playing it. */
  get next(): Controls {
    const m = this.rec.inputs[this.#run]?.[0];
    return m === undefined ? NO_INPUT : decode(m, this.#strokeAt(this.#tick));
  }

  /** Play one tick. Returns false (and does nothing) when done. */
  step(): boolean {
    if (this.done || this.#closed) return false;
    const events = this.rec.tuneEvents ?? [];
    while (this.#event < events.length && events[this.#event]!.t <= this.#tick) {
      const e = events[this.#event++]!;
      this.unknown.push(...set({ [e.g]: { [e.k]: e.v } }, snapshot()));
    }
    const c = this.next;
    this.run.step(c);
    this.run.digest(this.#digest);
    this.#tick++;
    if (--this.#left <= 0) this.#left = this.rec.inputs[++this.#run]?.[1] ?? 0;
    return true;
  }

  outcome(): Outcome {
    return outcomeOf(this.run, this.hash, this.#tick);
  }

  /** Put the tunables back as they were before the playback. */
  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    set({}, this.#before);
  }

  #strokeAt(t: number): number {
    const s = this.rec.strokes;
    if (!s) return 0;
    while (this.#stroke < s.length && s[this.#stroke]![0] < t) this.#stroke++;
    return s[this.#stroke]?.[0] === t ? s[this.#stroke]![1] : 0;
  }
}

/** Replay a recording headlessly to its end. `onTick` sees the state hash after every tick. */
export function replay(rec: Recording, onTick?: (tick: number, hash: string, run: Run) => void): { outcome: Outcome; unknown: string[] } {
  const p = new Playback(rec);
  try {
    while (p.step()) onTick?.(p.tick, p.hash, p.run);
    return { outcome: p.outcome(), unknown: [...new Set(p.unknown)] };
  } finally {
    p.close();
  }
}

/** What differs between an outcome and what was expected of it, in words; empty when it all matches. */
export function differences(got: Outcome, rec: Recording): string[] {
  const out: string[] = [];
  const want = rec.expect;
  if (want) {
    for (const k of Object.keys(want) as (keyof Outcome)[]) {
      if (!Object.is(got[k], want[k])) out.push(`${k}: expected ${String(want[k])}, got ${String(got[k])}`);
    }
  }
  const req = rec.require ?? {};
  if (req.finished !== undefined && got.finished !== req.finished) out.push(`require.finished: ${req.finished}, got ${got.finished}`);
  if (req.maxCrashes !== undefined && got.crashes > req.maxCrashes) out.push(`require.maxCrashes: ${req.maxCrashes}, got ${got.crashes}`);
  if (req.minScore !== undefined && got.score < req.minScore) out.push(`require.minScore: ${req.minScore}, got ${got.score}`);
  if (req.minX !== undefined && got.x < req.minX) out.push(`require.minX: ${req.minX}, got ${got.x}`);
  return out;
}
