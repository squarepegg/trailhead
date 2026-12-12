/** Rules of a played run down the jump line. Pure: the rider feeds in what happened, this says what it was worth. */

export type Trick = 'hop' | 'spin' | 'tabletop' | 'backflip' | 'whip' | 'sideflip' | 'cork';
/** How well the pop off the lip was timed and lined up. */
export type Grade = 'perfect' | 'good' | 'weak';

/** Seconds between the pop key and the front wheel leaving the lip that still count. */
export const POP_WINDOW = { perfect: 0.12, good: 0.3 } as const;
/** Furthest the rider can steer off the trail's centre line, in world units. */
export const LANE_MAX = 1.5;
/** Past this far off centre at the lip the rider has missed the ramp's sweet spot: the pop is weak. */
export const LINE_TOLERANCE = 1.1;
/** Peak height of the jump arc relative to a good pop. */
export const GRADE_AIR: Record<Grade, number> = { perfect: 1.2, good: 1, weak: 0.75 };
const GRADE_MULT: Record<Grade, number> = { perfect: 2, good: 1.5, weak: 0.5 };
export const TRICK_POINTS: Record<Trick, number> = { hop: 100, spin: 300, tabletop: 300, whip: 350, sideflip: 450, backflip: 500, cork: 700 };
/** The same trick twice in a row is worth this much of its score. */
const REPEAT = 0.5;
/** Seconds of countdown before the gate drops. */
export const COUNTDOWN = 2.5;
/** Seconds of finish bonus per second under par. */
const TIME_POINTS = 40;

/** Timing of a pop: `since` is the seconds from the pop key to the lip (late or never is `Infinity` or negative). */
export function popGrade(since: number): Grade {
  if (since >= 0 && since <= POP_WINDOW.perfect) return 'perfect';
  if (since >= 0 && since <= POP_WINDOW.good) return 'good';
  return 'weak';
}

/** The arrow keys held at the pop choose the trick; none is a plain hop. */
export function trickFor(keys: { up: boolean; down: boolean; left: boolean; right: boolean }): Trick {
  const { up, down, left, right } = keys;
  if (up && right) return 'cork';
  if (up && left) return 'sideflip';
  if (up) return 'backflip';
  if (down) return 'tabletop';
  if (left) return 'whip';
  if (right) return 'spin';
  return 'hop';
}

/** A weak pop cannot carry a trick: it is cased, and the rider just hops. */
export function resolveTrick(wanted: Trick, grade: Grade): Trick {
  return grade === 'weak' ? 'hop' : wanted;
}

export interface JumpResult {
  /** Which jump on the line, from the top. */
  index: number;
  trick: Trick;
  wanted: Trick;
  grade: Grade;
  cased: boolean;
  points: number;
}

export interface RunSummary {
  score: number;
  jumpPoints: number;
  timeBonus: number;
  time: number;
  jumps: readonly JumpResult[];
}

/** One timed ride from the gate to the pub. */
export class Run {
  phase: 'ready' | 'running' | 'done' = 'ready';
  /** Seconds left before the gate drops while ready; seconds since it dropped after that. */
  clock = COUNTDOWN;
  readonly jumps: JumpResult[] = [];
  readonly par: number;
  #points = 0;

  /** `par` is the time in seconds a clean run takes; each second under it is worth points. */
  constructor(par: number) {
    this.par = par;
  }

  get time(): number {
    return this.phase === 'ready' ? 0 : this.clock;
  }

  get score(): number {
    return this.#points;
  }

  tick(dt: number): void {
    if (this.phase === 'done') return;
    if (this.phase === 'ready') {
      this.clock -= dt;
      if (this.clock <= 0) {
        this.phase = 'running';
        this.clock = 0;
      }
    } else this.clock += dt;
  }

  /** Score a landed jump. */
  land(index: number, wanted: Trick, trick: Trick, grade: Grade): JumpResult {
    const last = this.jumps.at(-1);
    const repeat = last !== undefined && last.trick === trick && trick !== 'hop' ? REPEAT : 1;
    const result: JumpResult = {
      index,
      trick,
      wanted,
      grade,
      cased: wanted !== trick,
      points: Math.round(TRICK_POINTS[trick] * GRADE_MULT[grade] * repeat),
    };
    this.jumps.push(result);
    this.#points += result.points;
    return result;
  }

  finish(): RunSummary {
    this.phase = 'done';
    const timeBonus = Math.max(0, Math.round((this.par - this.clock) * TIME_POINTS));
    this.#points += timeBonus;
    const jumpPoints = this.jumps.reduce((a, j) => a + j.points, 0);
    return { score: this.#points, jumpPoints, timeBonus, time: this.clock, jumps: this.jumps };
  }
}
