import type { ProjectView } from '@viz/core';
import { NO_INPUT, TUNING, type Controls } from './bike.ts';
import { buildCourse, type Course } from './course.ts';
import { buildTrail, trailById } from './park.ts';
import { Digest } from './digest.ts';
import { Run } from './run.ts';
import type { Activity, SessionMode } from './activity.ts';
import { activityCourse, validateActivity } from './drop.ts';
import { validSetup } from './bikes.ts';
import { validRuts } from './handling.ts';
import { CONDITIONS, DIFFICULTIES, EVENTS, routeRevision, SUPPORTED_PHYSICS, type Condition, type CrewEvent, type Difficulty } from './mountain.ts';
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
  rank: number;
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
    /** Long park rides only. Recordings made before difficulty selection use Simulation. */
    difficulty?: Difficulty;
    physics?: number;
    revision?: number;
  };
  run: SessionMode & {
    speed?: number;
    /** Start point (m), the `?at=` of the page. */
    at: number;
    /** Assists change recorded controls; ride modes also change simulation rules. */
    party?: boolean;
    event?: CrewEvent;
    section?: number;
    condition?: Condition;
    practice?: boolean;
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
const LEFT = 2048;
const RIGHT = 4096;
const FRONT = 8192;
const REAR = 16384;
const SPIN = 32768;
const TRICK_BIT: Record<TrickId, number> = { whip: 32, barspin: 64, kick: 128, hands: 256, table: 512, superman: 1024 };
const TRICK_IDS = Object.keys(TRICK_BIT) as TrickId[];

// Keep the low 16 keyboard bits. Pack the rest by mixed radix, not shifts
// (JS truncates to int32). For analogue front braking, FRONT selects the
// upper 50 hundredths. Digit zero still means digital on/off. This leaves
// room for sprint even at full deflection on both sticks and both triggers.
const BUTTONS = 65536;
const MAX_MASK = BUTTONS * 4 * 100 * 51 * 101 * 201 * 201 - 1; // < 2^53
const axis = (v: number) => Math.round(Math.max(-1, Math.min(1, v)) * 100);
const signed = (n: number) => n < 0 ? 100 - n : n;
const unpack = (n: number) => (n > 100 ? 100 - n : n) / 100;

export function validMask(m: number): boolean {
  if (!Number.isSafeInteger(m) || m < 0 || m > MAX_MASK || (m & 24) === 24 || (m & (LEFT | RIGHT)) === (LEFT | RIGHT)) return false;
  // Reject steering without a direction or simultaneous digital and analogue rear brakes.
  return m < BUTTONS || encode(decode(m)) === m;
}

/** Controls as one integer (the sandbox's variable-strength stroke aside). */
export function encode(c: Controls): number {
  let m = (c.pedal ? 1 : 0) | (c.pump ? 2 : 0) | (c.brake ? 4 : 0) | (c.lean < 0 ? LEAN_BACK : c.lean > 0 ? LEAN_FWD : 0);
  const steer = c.steer ? axis(c.steer) : 0;
  if (steer) m |= steer < 0 ? LEFT : RIGHT;
  const front = typeof c.front === 'number' ? Math.max(0, axis(c.front)) : 0;
  if (c.front === true || front > 50) m |= FRONT;
  if (c.rear === true) m |= REAR;
  if (c.spin) m |= SPIN;
  for (const id of TRICK_IDS) if (c.tricks[id]) m |= TRICK_BIT[id];
  const rear = typeof c.rear === 'number' ? Math.max(0, axis(c.rear)) : 0;
  const body = signed(axis(c.bodyX ?? 0)) + 201 * signed(axis(c.bodyY ?? 0));
  const levers = (front > 50 ? front - 50 : front) + 51 * (rear + 101 * body);
  const drive = (c.power ? 1 : 0) + (c.sprint ? 2 : 0);
  return m + BUTTONS * (drive + 4 * (Math.abs(steer) % 100 + 100 * levers));
}

export function decode(m: number, stroke = 0): Controls {
  const tricks = { ...NO_TRICKS };
  for (const id of TRICK_IDS) tricks[id] = (m & TRICK_BIT[id]) !== 0;
  const c: Controls = { pedal: (m & 1) !== 0, pump: (m & 2) !== 0, brake: (m & 4) !== 0, lean: m & LEAN_BACK ? -1 : m & LEAN_FWD ? 1 : 0, stroke, tricks };
  if (m & (LEFT | RIGHT)) c.steer = m & LEFT ? -1 : 1;
  if (m & FRONT) c.front = true;
  if (m & REAR) c.rear = true;
  if (m & SPIN) c.spin = true;
  if (m >= BUTTONS) {
    let n = Math.floor(m / BUTTONS);
    if (n % 2) c.power = true;
    if (n % 4 >= 2) c.sprint = true;
    n = Math.floor(n / 4);
    if (n % 100 && c.steer) c.steer *= (n % 100) / 100;
    n = Math.floor(n / 100);
    if (n % 51) c.front = (n % 51 + (c.front ? 50 : 0)) / 100;
    n = Math.floor(n / 51);
    if (n % 101) c.rear = (n % 101) / 100;
    n = Math.floor(n / 101);
    if (n % 201) c.bodyX = unpack(n % 201);
    if (n >= 201) c.bodyY = unpack(Math.floor(n / 201));
  }
  return c;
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
    rank: run.rank,
  };
}

/** The course a recording's course fields describe, built with whatever tunables are set now. */
function build(c: Recording['course'], event?: CrewEvent, activity?: Activity): Course {
  if (activity) return activityCourse(activity);
  if (c.trail === undefined) return buildCourse(c.views, c.now);
  const t = trailById(c.trail);
  if (!t) throw new Error(`recording rides the trail ${c.trail}, which this build does not have`);
  return buildTrail(t, event, c.difficulty);
}

/** The course a recording rides, built as it was: its tunables set for the build, then put back. */
export function courseOf(rec: Recording): Course {
  const before = snapshot();
  try {
    set(rec.course.tune);
    return build(rec.course, rec.run.event, rec.run.activity);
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
    // A caller other than the gamepad may supply more than two decimals.
    // Step the exact quantized values on the original ride as well.
    if ((c.steer && c.steer !== axis(c.steer) / 100) ||
        (c.bodyX && c.bodyX !== axis(c.bodyX) / 100) || (c.bodyY && c.bodyY !== axis(c.bodyY) / 100) ||
        (typeof c.front === 'number' && c.front !== Math.max(0, axis(c.front)) / 100) ||
        (typeof c.rear === 'number' && c.rear !== Math.max(0, axis(c.rear)) / 100)) c = decode(m, c.stroke);
    run.step(c);
    run.digest(this.#digest);
    this.#ticks++;
  }

  /** A tunable changed (a slider): it takes effect from the next tick. */
  tune(g: string, k: string, v: number): void {
    this.#tune.push({ t: this.#ticks, g, k, v });
  }

  /** Branch the practice run at an earlier tick. Reuse the built trail, but
   * rebuild all private suspension, timer, checkpoint and hash state from input.
   * The observer reconstructs section clocks on that same timeline. */
  rewind(run: Run, ticks: number, observe: (ride: Run) => void): { run: Run; recorder: Recorder } {
    if (!run.practice) throw new Error('Rewind is only available in practice');
    const stop = Math.max(0, this.#ticks - ticks);
    set(this.#head.run.tune);
    const branch = new Run(run.course, TUNING, this.#head.run.at, run.startSpeed, false, run);
    const recorder = new Recorder({ ...this.#head, at: this.#head.run.at });
    let event = 0, stroke = 0;
    for (const [mask, count] of this.#inputs) {
      if (recorder.ticks >= stop) break;
      const c = decode(mask);
      for (let i = 0; i < count && recorder.ticks < stop; i++) {
        const t = recorder.ticks;
        while (this.#tune[event]?.t === t) {
          const { g, k, v } = this.#tune[event++]!;
          recorder.tune(g, k, v);
          set({ [g]: { [k]: v } }, snapshot());
        }
        c.stroke = this.#strokes[stroke]?.[0] === t ? this.#strokes[stroke++]![1] : 0;
        recorder.step(branch, c);
        observe(branch);
      }
    }
    return { run: branch, recorder };
  }

  /** The recording so far, with what `run` (the run recorded) has come to as its `expect`. */
  recording(run: Run): Recording {
    const head = structuredClone(this.#head);
    if (run.rush) {
      head.run.condition = run.condition;
      head.course.physics = SUPPORTED_PHYSICS;
      const revision = routeRevision(head.course.trail);
      if (revision) head.course.revision = revision;
      if (run.activity) head.run.activity = run.activity;
      else if (run.course.trail?.wild) head.course.difficulty = run.course.trail.wild.difficulty ?? 'simulation';
      if (run.setup) head.run.setup = run.setup;
      if (run.startSpeed !== 12) head.run.speed = run.startSpeed;
      if (run.initialRuts?.length) head.run.initialRuts = run.initialRuts;
      head.run.practice = run.practice;
      if (run.party) head.run.party = true;
      if (run.event) head.run.event = run.event;
      if (run.section !== undefined) head.run.section = run.section;
    }
    return {
      ...head,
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
  if (!Number.isSafeInteger(r.ticks) || r.ticks < 0) throw new Error(`recording has ${r.ticks} ticks`);
  for (const e of r.inputs) {
    if (!Array.isArray(e) || e.length !== 2 || !validMask(e[0]) || !Number.isSafeInteger(e[1]) || e[1] < 1) {
      throw new Error(`recording has a bad input run: ${JSON.stringify(e)}`);
    }
  }
  const n = r.inputs.reduce((s, [, k]) => s + k, 0);
  if (n !== r.ticks) throw new Error(`recording has ${n} ticks of input for ${r.ticks} ticks`);
  if (!isOverrides(r.course.tune)) throw new Error('recording has bad course tunables');
  if (!r.run || typeof r.run !== 'object' || !Number.isFinite(r.run.at) || !isOverrides(r.run.tune)) throw new Error('recording is missing its run');
  const trail = r.course.trail === undefined ? undefined : trailById(r.course.trail);
  if (r.run.activity !== undefined) validateActivity(r.run.activity);
  else if (r.course.trail !== undefined && !trail) throw new Error(`recording rides the trail ${String(r.course.trail)}, which this build does not have`);
  if (r.course.difficulty !== undefined && (r.run.activity || !trail?.wild || !DIFFICULTIES.includes(r.course.difficulty))) {
    throw new Error('invalid long ride difficulty');
  }
  if ((r.run.activity || trail?.downhill) && (r.course.physics !== SUPPORTED_PHYSICS || r.course.revision !== routeRevision(r.course.trail))) {
    throw new Error('This recording uses incompatible downhill physics.');
  }
  if (r.run.setup !== undefined && !validSetup(r.run.setup)) throw new Error('invalid bike setup');
  if (r.run.initialRuts !== undefined && !validRuts(r.run.initialRuts)) throw new Error('invalid trail wear');
  if (r.run.speed !== undefined && (!Number.isFinite(r.run.speed) || r.run.speed < 0 || r.run.speed > 100)) throw new Error('invalid start speed');
  if (r.run.condition !== undefined && !CONDITIONS.includes(r.run.condition)) throw new Error('unknown ride condition');
  if (r.run.practice !== undefined && typeof r.run.practice !== 'boolean') throw new Error('invalid practice setting');
  if (r.run.party !== undefined && (typeof r.run.party !== 'boolean' || (r.run.party && r.run.practice))) throw new Error('invalid party setting');
  if (r.run.event !== undefined && !EVENTS.includes(r.run.event)) throw new Error('unknown trail event');
  if (r.run.section !== undefined && (!r.run.practice || !Number.isInteger(r.run.section) || r.run.section < 0)) throw new Error('invalid practice section');
  const livingDrill = r.run.activity?.kind === 'living' && r.run.section !== undefined && !r.run.party && !r.run.event;
  if (!livingDrill && (r.run.party || r.run.event || r.run.section !== undefined) && !trail?.downhill) throw new Error('expected downhill trail');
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
      this.course = build(rec.course, rec.run.event, rec.run.activity);
      this.unknown.push(...set(rec.run.tune));
      this.run = new Run(this.course, TUNING, rec.run.at, rec.run.speed, true, rec.run);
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
