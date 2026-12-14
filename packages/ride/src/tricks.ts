import type { Digest } from './digest.ts';
/** Air tricks other than flips. Tap tricks are timed moves that must finish before you land; hold tricks are poses you must release in time. */
export type TrickId = 'whip' | 'barspin' | 'kick' | 'hands' | 'table' | 'superman';

export type Tricks = Record<TrickId, boolean>;

export const NO_TRICKS: Tricks = { whip: false, barspin: false, kick: false, hands: false, table: false, superman: false };

export const TAP_TRICKS = ['whip', 'barspin', 'kick'] as const;
/** Priority order when more than one hold is pressed: only one pose at a time. */
export const HOLD_TRICKS = ['superman', 'table', 'hands'] as const;

export const TRICK_LABEL: Record<TrickId, string> = {
  whip: 'WHIP',
  barspin: 'BARSPIN',
  kick: 'CAN-CAN',
  hands: 'NO HANDER',
  table: 'TABLETOP',
  superman: 'SUPERMAN',
};

/** Every number of the trick system. Mutable for `?tune`. */
export const TRICK = {
  /** Tap tricks: seconds to complete, and points for a completed one. */
  whipTime: 0.45,
  whipPoints: 140,
  barspinTime: 0.35,
  barspinPoints: 90,
  kickTime: 0.3,
  kickPoints: 70,
  /** Hold tricks: points per second held (only if held at least minHold), harder poses pay more. */
  handsRate: 120,
  tableRate: 220,
  supermanRate: 260,
  minHold: 0.25,
  /**
   * A hold is a pose only once held this long (the time it takes to stretch out into it). Shorter, it was a push on the bars into
   * the landing: touching down in it, or just after letting go, costs nothing.
   */
  commit: 0.2,
  /** A hold released less than this many seconds before touchdown is not back on the bars yet: you crash. */
  recover: 0.3,
  /** Different tricks in one jump multiply the trick points by 1 + variety * (distinct - 1). */
  variety: 0.5,
  /** Tricks only start after this many seconds in the air (not off a lip pop). */
  minAir: 0.15,
};

const TAP_TIME: Record<(typeof TAP_TRICKS)[number], keyof typeof TRICK> = { whip: 'whipTime', barspin: 'barspinTime', kick: 'kickTime' };
const TAP_POINTS: Record<(typeof TAP_TRICKS)[number], keyof typeof TRICK> = { whip: 'whipPoints', barspin: 'barspinPoints', kick: 'kickPoints' };
const HOLD_RATE: Record<(typeof HOLD_TRICKS)[number], keyof typeof TRICK> = { superman: 'supermanRate', table: 'tableRate', hands: 'handsRate' };

export interface TrickResult {
  /** Distinct tricks completed this jump, in the order first completed. */
  names: TrickId[];
  points: number;
  /** Why the landing is botched: a hold still on (or just released), or a tap trick unfinished. */
  botched: 'hold' | 'tap' | null;
}

/** Tracks the tricks of one jump. Pure: call `update` once per tick while airborne, `finish` at touchdown. */
export class TrickTracker {
  #prev: Tricks = NO_TRICKS;
  #tap: { id: (typeof TAP_TRICKS)[number]; t: number } | null = null;
  #hold: { id: (typeof HOLD_TRICKS)[number]; t: number } | null = null;
  #sinceRelease = Infinity;
  #done = new Map<TrickId, number>();
  /**
   * Hold tricks whose keys were already down when the wheels left the ground: a pump held over the lip is not a superman. Each starts
   * nothing until its key is let go (and pressed again in the air). Null when none.
   */
  #carried: (typeof HOLD_TRICKS)[number][] | null = null;

  reset(): void {
    this.#prev = NO_TRICKS;
    this.#tap = null;
    this.#hold = null;
    this.#sinceRelease = Infinity;
    this.#done.clear();
    this.#carried = null;
  }

  /** This tracker's state into `d` (see `Bike.digest`). */
  digest(d: Digest): Digest {
    d.json(this.#prev).str(this.#tap?.id).num(this.#tap?.t ?? NaN).str(this.#hold?.id).num(this.#hold?.t ?? NaN).num(this.#sinceRelease);
    for (const [id, n] of this.#done) d.str(id).num(n);
    // Only when set, so a run that never carries a hold key over a lip hashes as it did before this existed.
    if (this.#carried) d.str('carried').json(this.#carried);
    return d;
  }

  /** What to draw right now: the trick and its progress 0..1, or null. A tap trick shows over a hold. */
  get pose(): { id: TrickId; p: number } | null {
    if (this.#tap) return { id: this.#tap.id, p: Math.min(1, this.#tap.t / TRICK[TAP_TIME[this.#tap.id]]) };
    if (this.#hold) return { id: this.#hold.id, p: Math.min(1, this.#hold.t / TRICK.commit) };
    return null;
  }

  /** True when touching down now would botch the landing. */
  get risky(): boolean {
    // As `finish` judges it: a hold dabbed for less than `commit` costs nothing yet.
    return this.#tap !== null || (this.#hold !== null && this.#hold.t >= TRICK.commit) || this.#sinceRelease < TRICK.recover;
  }

  update(dt: number, input: Tricks, airTime: number): void {
    const prev = this.#prev;
    this.#prev = input;
    // The first tick in the air (`airTime` counts from the tick the wheels left): note the hold keys already down; drop each once let go.
    if (airTime <= dt) this.#carried = HOLD_TRICKS.filter((id) => input[id]);
    if (this.#carried) this.#carried = this.#carried.filter((id) => input[id]);
    if (this.#carried?.length === 0) this.#carried = null;
    if (airTime < TRICK.minAir) return;
    this.#sinceRelease += dt;
    if (this.#tap) {
      this.#tap.t += dt;
      if (this.#tap.t >= TRICK[TAP_TIME[this.#tap.id]]) {
        this.#done.set(this.#tap.id, (this.#done.get(this.#tap.id) ?? 0) + 1);
        this.#tap = null;
      }
    } else {
      for (const id of TAP_TRICKS) {
        if (input[id] && !prev[id]) {
          this.#tap = { id, t: 0 };
          break;
        }
      }
    }
    const want = HOLD_TRICKS.find((id) => input[id] && !this.#carried?.includes(id)) ?? null;
    if (this.#hold && want !== this.#hold.id) {
      if (this.#hold.t >= TRICK.minHold) this.#done.set(this.#hold.id, (this.#done.get(this.#hold.id) ?? 0) + this.#hold.t);
      if (this.#hold.t >= TRICK.commit) this.#sinceRelease = 0;
      this.#hold = null;
    }
    if (this.#hold) this.#hold.t += dt;
    else if (want) this.#hold = { id: want, t: 0 };
  }

  /** Touchdown: what was done, what it is worth, and whether the landing is botched. Resets the tracker. */
  finish(): TrickResult {
    const botched = this.#hold && this.#hold.t >= TRICK.commit ? 'hold' : this.#sinceRelease < TRICK.recover ? 'hold' : this.#tap ? 'tap' : null;
    let base = 0;
    for (const [id, v] of this.#done) {
      base += id === 'whip' || id === 'barspin' || id === 'kick' ? v * TRICK[TAP_POINTS[id]] : v * TRICK[HOLD_RATE[id]];
    }
    const names = [...this.#done.keys()];
    const points = Math.round(base * (1 + TRICK.variety * Math.max(0, names.length - 1)));
    this.reset();
    return { names, points, botched };
  }
}

/** Which keys drive which trick. Hands and tabletop share the arrow/WASD keys with pedalling and braking, which do nothing in the air. */
export const TRICK_KEYS: Record<TrickId, readonly string[]> = {
  whip: ['KeyZ'],
  barspin: ['KeyX'],
  kick: ['KeyC'],
  hands: ['ArrowUp', 'KeyW'],
  table: ['ArrowDown', 'KeyS'],
  superman: ['Space'],
};

export function tricksFromKeys(down: ReadonlySet<string>): Tricks {
  const out = { ...NO_TRICKS };
  for (const id of Object.keys(TRICK_KEYS) as TrickId[]) out[id] = TRICK_KEYS[id].some((k) => down.has(k));
  return out;
}
