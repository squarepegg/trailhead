import { S0 } from './chunks.ts';
import type { Controls } from './bike.ts';
import type { Ground } from './ground.ts';
import type { PedalMode } from './pedaling.ts';
import type { Run } from './run.ts';

const G = 9.81;
/** A pump cycle's gain is read this long (s) after the press: about one roller, so the push has played out. */
const SETTLE = 1;

export interface PumpCycle {
  mode: PedalMode;
  /** Session time (s) of the release. */
  t: number;
  /** How long the pump was held (s). */
  hold: number;
  /** Metres from the release to the nearest trough (positive: the trough is ahead), or null when there is none near. */
  release: number | null;
  /** Metres from the start of the load to the nearest crest (positive: ahead). */
  load: number | null;
  /** The pump was pressed with both wheels off the ground, so it could do nothing (a mistimed press, or the track threw you). */
  airborne: boolean;
  /** Energy-equivalent speed change over the cycle (m/s): sqrt(v^2 + 2 g dy) at the end minus v at the start. Includes drag. */
  gain: number;
}

export interface LapRecord {
  mode: PedalMode;
  start: number;
  time: number;
  outcome: 'finish' | 'crash' | 'restart';
  cause: string | null;
  x: number;
  exitSpeed: number;
  meanSpeed: number;
  pumps: number;
  strokes: number;
  /** Distinct input presses: pump presses, strokes, and pedal-hold presses. */
  presses: number;
  /** Seconds from the lap start to the first input, or null if there was none. */
  firstInput: number | null;
}

/** Nearest local extremum of the ground relative to the baseline slope, within [lo, hi] metres of x. Signed distance, or null. */
export function extremumNear(g: Ground, x: number, kind: 'min' | 'max', lo = -8, hi = 12, baseSlope = S0): number | null {
  const z = (u: number) => g.height(u) - baseSlope * u;
  let best: number | null = null;
  for (let d = lo; d <= hi; d += 0.25) {
    const u = x + d;
    const a = z(u - 0.25);
    const b = z(u);
    const c = z(u + 0.25);
    const hit = kind === 'min' ? a > b && b <= c : a < b && b >= c;
    if (hit && (best === null || Math.abs(d) < Math.abs(best))) best = d;
  }
  return best;
}

interface Open {
  holdStart: number;
  airborne: boolean;
  y0: number;
  v0: number;
  load: number | null;
  releaseAt: number | null;
  release: number | null;
}

/** Everything the sandbox records about how you ride. Pure: feed it ticks. */
export class Telemetry {
  readonly laps: LapRecord[] = [];
  readonly cycles: PumpCycle[] = [];
  readonly ratings: Partial<Record<PedalMode, number>> = {};
  readonly #baseSlope: number;
  #mode: PedalMode = 'auto';
  #lapStart = 0;
  #speedSum = 0;
  #ticks = 0;
  #pumps = 0;
  #strokes = 0;
  #presses = 0;
  #firstInput: number | null = null;
  #prev: Controls | null = null;
  /** Pump cycles waiting for their settle time; a new press can start before the last one is read. */
  #open: Open[] = [];

  /** `baseSlope`: the track's average slope, so crests and troughs are found relative to it. */
  constructor(baseSlope = S0) {
    this.#baseSlope = baseSlope;
  }

  beginLap(mode: PedalMode, now: number): void {
    this.#mode = mode;
    this.#lapStart = now;
    this.#speedSum = this.#ticks = this.#pumps = this.#strokes = this.#presses = 0;
    this.#firstInput = null;
    this.#prev = null;
    this.#open = [];
  }

  /** Call once per sim tick, after stepping the run with `c`. `now` is session time in seconds. */
  tick(run: Run, c: Controls, now: number): void {
    const b = run.bike;
    const g = run.course.ground;
    this.#speedSum += b.speed;
    this.#ticks++;
    const prev = this.#prev;
    const pumpDown = c.pump && !prev?.pump;
    const pedalDown = c.pedal && !prev?.pedal;
    if (c.stroke > 0) this.#strokes++;
    if (pumpDown) this.#pumps++;
    if (pumpDown || pedalDown || c.stroke > 0) this.#presses++;
    if (this.#firstInput === null && (c.pump || c.pedal || c.brake || c.stroke > 0 || c.lean !== 0)) this.#firstInput = now - this.#lapStart;
    if (pumpDown) {
      this.#open.push({ holdStart: now, airborne: !b.grounded, y0: b.y, v0: b.speed, load: extremumNear(g, b.x, 'max', -8, 12, this.#baseSlope), releaseAt: null, release: null });
    }
    const latest = this.#open[this.#open.length - 1];
    if (latest && latest.releaseAt === null && !c.pump) {
      latest.releaseAt = now;
      latest.release = extremumNear(g, b.x, 'min', -8, 12, this.#baseSlope);
    }
    this.#open = this.#open.filter((o) => {
      if (o.releaseAt === null || now - o.holdStart < SETTLE) return true;
      const veq = Math.sqrt(Math.max(0, b.speed * b.speed + 2 * G * (b.y - o.y0)));
      this.cycles.push({ mode: this.#mode, t: o.releaseAt, hold: o.releaseAt - o.holdStart, release: o.release, load: o.load, airborne: o.airborne, gain: veq - o.v0 });
      return false;
    });
    this.#prev = c;
  }

  endLap(outcome: LapRecord['outcome'], run: Run, now: number, cause: string | null = null): LapRecord {
    const lap: LapRecord = {
      mode: this.#mode,
      start: this.#lapStart,
      time: now - this.#lapStart,
      outcome,
      cause,
      x: run.bike.x,
      exitSpeed: run.bike.speed,
      meanSpeed: this.#ticks ? this.#speedSum / this.#ticks : 0,
      pumps: this.#pumps,
      strokes: this.#strokes,
      presses: this.#presses,
      firstInput: this.#firstInput,
    };
    this.laps.push(lap);
    this.#open = [];
    return lap;
  }

  /** Per-mode lap statistics and the pump timing curve: mean gain by where the release fell relative to the trough. */
  summary(): Summary {
    const modes: Summary['modes'] = {};
    for (const mode of ['auto', 'hold', 'tap', 'cadence'] as const) {
      const laps = this.laps.filter((l) => l.mode === mode);
      if (!laps.length) continue;
      const finished = laps.filter((l) => l.outcome === 'finish');
      const minutes = laps.reduce((a, l) => a + l.time, 0) / 60;
      modes[mode] = {
        laps: laps.length,
        finishes: finished.length,
        crashes: laps.filter((l) => l.outcome === 'crash').length,
        restarts: laps.filter((l) => l.outcome === 'restart').length,
        bestLap: finished.length ? Math.min(...finished.map((l) => l.time)) : null,
        meanFinishLap: finished.length ? finished.reduce((a, l) => a + l.time, 0) / finished.length : null,
        meanExitSpeed: finished.length ? finished.reduce((a, l) => a + l.exitSpeed, 0) / finished.length : null,
        lapsPerMinute: minutes > 0 ? laps.length / minutes : 0,
        strokesPerSecond: laps.reduce((a, l) => a + l.strokes, 0) / Math.max(1e-9, laps.reduce((a, l) => a + l.time, 0)),
        meanFirstInput: mean(laps.map((l) => l.firstInput).filter((v): v is number => v !== null)),
        rating: this.ratings[mode] ?? null,
      };
    }
    return { modes, timing: timingCurve(this.cycles) };
  }

  toJSON(): { laps: LapRecord[]; cycles: PumpCycle[]; summary: Summary } {
    return { laps: this.laps, cycles: this.cycles, summary: this.summary() };
  }
}

export interface Summary {
  modes: Partial<
    Record<
      PedalMode,
      {
        laps: number;
        finishes: number;
        crashes: number;
        restarts: number;
        bestLap: number | null;
        meanFinishLap: number | null;
        meanExitSpeed: number | null;
        lapsPerMinute: number;
        strokesPerSecond: number;
        meanFirstInput: number | null;
        rating: number | null;
      }
    >
  >;
  timing: TimingBin[];
}

export interface TimingBin {
  /** Release distance to the trough (m), bin centre; positive = trough ahead. */
  at: number;
  n: number;
  meanGain: number;
}

const mean = (v: number[]): number | null => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);

/** Mean gain by release position in 2 m bins from -8 to +12 m: shows whether timing is a smooth curve or a cliff. */
export function timingCurve(cycles: readonly PumpCycle[]): TimingBin[] {
  const bins: TimingBin[] = [];
  for (let lo = -8; lo < 12; lo += 2) {
    const inBin = cycles.filter((c) => c.release !== null && c.release >= lo && c.release < lo + 2);
    if (inBin.length) bins.push({ at: lo + 1, n: inBin.length, meanGain: inBin.reduce((a, c) => a + c.gain, 0) / inBin.length });
  }
  return bins;
}
