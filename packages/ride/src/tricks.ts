import type { Digest } from './digest.ts';
import type { Bike, Controls } from './bike.ts';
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

type Foot = 'one' | 'none' | 'can-can';
type Tap = { id: typeof TAP_TRICKS[number]; t: number; dir?: number; foot?: Foot; out: number; peak: number; scrub?: number };
type HeldPose = { id: typeof HOLD_TRICKS[number]; dir: number; tweak: number };
type Hold = { id: typeof HOLD_TRICKS[number]; t: number; dir?: number; tweak: number; extension: number; from?: HeldPose };

export interface TrickPose {
  id: TrickId;
  p: number;
  dir?: number;
  foot?: Foot;
  tweak?: number;
  /** Signed fraction of full extension, not the phase of a canned animation. */
  whip?: number;
  scrub?: boolean;
  /** Blend out of this pose as p rises to 1, without returning to the bars. */
  from?: HeldPose;
}

/** Captured at first contact, carried with that landing through the bike's confirmation window. */
export interface AirStyle {
  moves: { name: string; dir: number; points: number; transition?: boolean }[];
  takeoffX: number;
  fakie: boolean;
  flip?: 'FRONTFLIP' | 'BACKFLIP';
  axis?: number;
  cork?: boolean;
  extended?: boolean;
}

const halfTurn = 0.4;
const minExtension = 0.4;

export interface TrickResult {
  /** Distinct tricks completed this jump, in the order first completed. */
  names: TrickId[];
  points: number;
  style?: AirStyle;
  /** Why the landing is botched: a hold still on (or just released), or a tap trick unfinished. */
  botched: 'hold' | 'tap' | null;
}

/** Tracks the tricks of one jump. Pure: call `update` once per tick while airborne, `finish` at touchdown. */
export class TrickTracker {
  #prev: Tricks = NO_TRICKS;
  #tap: Tap | null = null;
  #hold: Hold | null = null;
  #moves?: AirStyle['moves'];
  #takeoffX = 0;
  #spinHeld = false;
  #target = 0;
  #turns = 0;
  #spinDir = 1;
  #hopReady = false;
  #technicalHop = false;
  #bank = 0;
  #corked = false;
  #inverted = 0;
  /** Body roll during a laid-over flip and steering around the planted front axle. */
  cork = 0;
  pivot = 0;
  get hopping(): boolean { return this.#technicalHop; }
  /** Orientation persists between jumps; only a remount returns it to forward. */
  fakie = false;
  /** Rear tyre yaw at first contact, read by Rush on that same tick. */
  crossed = 0;

  get yaw(): number { return ((this.fakie ? 1 : 0) + this.#spinDir * this.#turns) * Math.PI + this.pivot + 0.55 * this.cork; }
  get spinning(): boolean { return this.#turns < this.#target; }
  get landsFakie(): boolean { return this.fakie !== (!this.spinning && this.#target % 2 === 1); }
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
    this.#moves = undefined;
    this.#takeoffX = 0;
    this.#spinHeld = this.fakie = false;
    this.#target = this.#turns = this.crossed = 0;
    this.#spinDir = 1;
    this.#hopReady = this.#technicalHop = this.#corked = false;
    this.#bank = this.#inverted = this.cork = this.pivot = 0;
  }

  /** This tracker's state into `d` (see `Bike.digest`). */
  digest(d: Digest): Digest {
    d.json(this.#prev).str(this.#tap?.id).num(this.#tap?.t ?? NaN).str(this.#hold?.id).num(this.#hold?.t ?? NaN).num(this.#sinceRelease);
    for (const [id, n] of this.#done) d.str(id).num(n);
    // Only when set, so a run that never carries a hold key over a lip hashes as it did before this existed.
    if (this.#carried) d.str('carried').json(this.#carried);
    if (this.#tap?.dir) d.json(this.#tap);
    if (this.#hold?.dir) d.json(this.#hold);
    if (this.#moves) d.json(this.#moves);
    if (this.#hopReady || this.#technicalHop) d.str('hop').bool(this.#hopReady).bool(this.#technicalHop);
    if (this.#bank || this.#inverted || this.cork || this.pivot) d.str('axis').num(this.#bank).num(this.#inverted).num(this.cork).num(this.pivot).bool(this.#corked);
    if (this.#takeoffX) d.str('takeoff').num(this.#takeoffX);
    if (this.fakie || this.#target || this.#spinHeld || this.crossed) {
      d.str('yaw').bool(this.fakie).num(this.crossed).num(this.#target).num(this.#turns).num(this.#spinDir).bool(this.#spinHeld);
    }
    return d;
  }

  /** What to draw right now: the trick and its progress 0..1, or null. A tap trick shows over a hold. */
  get pose(): TrickPose | null {
    if (this.#tap) {
      const { id, dir, t, foot, out, peak } = this.#tap;
      const p = Math.min(1, t / TRICK[TAP_TIME[id]]);
      return dir ? { id, p, dir, foot, whip: peak ? out * dir : undefined, scrub: !!this.#tap.scrub } : { id, p };
    }
    if (this.#hold) {
      const { id, dir, t, tweak } = this.#hold;
      const p = Math.min(1, t / TRICK.commit);
      return dir ? { id, p, dir, tweak, from: this.#hold.from } : { id, p };
    }
    return null;
  }

  /** True when touching down now would botch the landing. */
  get risky(): boolean {
    // As `finish` judges it: a hold dabbed for less than `commit` costs nothing yet.
    return this.spinning || this.#tap !== null || (this.#hold !== null && this.#hold.t >= TRICK.commit) || this.#sinceRelease < TRICK.recover;
  }

  #completeTap(tap: Tap): void {
    this.#done.set(tap.id, (this.#done.get(tap.id) ?? 0) + 1);
    if (tap.dir) {
      const name = tap.foot === 'one' ? 'ONE FOOT' : tap.foot === 'none' ? 'NO FOOT' : TRICK_LABEL[tap.id];
      const scale = tap.peak ? 0.5 + 1.25 * tap.peak : tap.foot === 'none' ? 1.5 : tap.foot === 'one' ? 1.2 : 1;
      const scrub = (tap.scrub ?? 0) >= 0.15;
      (this.#moves ??= []).push({ name: scrub ? 'SCRUB WHIP' : name, dir: tap.foot === 'none' ? 0 : tap.dir,
        points: TRICK[TAP_POINTS[tap.id]] * scale + (scrub ? 55 : 0) });
    }
    this.#tap = null;
  }

  /** Downhill only, after each airborne physics step. A throw on the way up
   * redirects lift down-trail; late whips and ordinary spins don't change flight. */
  airborne(b: Bike, c: Controls, dt: number, popped: boolean, linking = false): void {
    if (b.airTime === dt && popped && !c.pump && b.ext < -0.05 && b.vy > 2 && b.vy < 8) {
      this.#hopReady = true;
      // Q can arrive on the release tick, before the first airborne update.
      if (c.spin) {
        this.#target = 1;
        this.#spinDir = Math.sign(c.steer ?? 0) || 1;
        this.#spinHeld = true;
      }
    }
    if (this.#hopReady && (this.#target || c.rear || linking)) this.#technicalHop = true;
    const tap = this.#tap;
    if (tap?.peak && b.airTime < 0.36 && b.vy > 0 && c.tricks.whip && Math.sign(c.steer ?? 0) === tap.dir) {
      const absorbed = Math.min(b.vy, dt * tap.out * 14);
      b.vy -= absorbed;
      b.vx += absorbed * 0.35;
      tap.scrub = (tap.scrub ?? 0) + absorbed;
    }

    // The rider has to commit through inversion, not merely bank on approach.
    const phase = Math.abs(b.airRot) % (2 * Math.PI);
    const tilt = Math.max(0, Math.min(1, phase - 0.45, 2 * Math.PI - phase - 0.45));
    const target = (c.steer ?? 0) * tilt * 0.95;
    this.cork += Math.max(-dt * 6, Math.min(dt * 6, target - this.cork));
    if (phase > Math.PI / 2 && phase < 1.5 * Math.PI) {
      if (Math.abs(this.cork) > Math.abs(this.#bank)) this.#bank = this.cork;
      if (this.spinning && Math.abs(this.cork) >= 0.5) this.#corked = true;
      if (this.#hold && this.#hold.t >= TRICK.commit) this.#inverted += dt;
    }
  }

  /** Supplying downhill controls opts into directional tricks. Classic taps retain their exact timings. */
  update(dt: number, input: Tricks, airTime: number, c?: Controls, x = 0): void {
    const prev = this.#prev;
    this.#prev = input;
    // The first tick in the air (`airTime` counts from the tick the wheels left): note the hold keys already down; drop each once let go.
    if (airTime <= dt) {
      this.#carried = HOLD_TRICKS.filter((id) => input[id]);
      if (c) this.#takeoffX = x;
    }
    if (this.#carried?.some(id => !input[id])) this.#carried = this.#carried.filter(id => input[id]);
    if (this.#carried?.length === 0) this.#carried = null;
    const steer = Math.sign(c?.steer ?? 0);
    if (c?.spin && (this.#hopReady || airTime >= TRICK.minAir) && !this.#spinHeld && this.#target < 4) {
      if (!this.#target) this.#spinDir = steer || 1;
      this.#target++;
    }
    this.#spinHeld = !!c?.spin;
    if (this.spinning) this.#turns = Math.min(this.#target, this.#turns + dt / (this.#hopReady ? 0.23 : halfTurn));
    if (airTime < TRICK.minAir) return;
    this.#sinceRelease += dt;

    const tap = this.#tap;
    if (tap) {
      tap.t += dt;
      if (tap.id === 'whip' && !tap.peak && input.whip && steer && tap.t <= 0.1) {
        // Allow the direction to arrive just after Z rather than requiring a frame-perfect chord.
        tap.dir = steer;
        tap.out = tap.peak = 3.4 * tap.t;
      } else if (tap.peak) {
        // Push the tail out, coast back on release, or catch it faster by reversing the bars.
        const counter = steer === -tap.dir!;
        const rate = counter ? -6 : input.whip && steer ? 3.4 : -2;
        tap.out = Math.max(0, Math.min(1, tap.out + dt * rate));
        tap.peak = Math.max(tap.peak, tap.out);
        if (!tap.out) {
          if (tap.peak >= minExtension) this.#completeTap(tap);
          else this.#tap = null;
        }
      } else if (tap.t >= TRICK[TAP_TIME[tap.id]]) this.#completeTap(tap);
    } else {
      for (const id of TAP_TRICKS) {
        const carriedWhip = id === 'whip' && steer && airTime - dt < TRICK.minAir;
        if (input[id] && (!prev[id] || carriedWhip)) {
          const dir = c ? steer || 1 : undefined;
          const foot = c && id === 'kick' ? (c.brake ? 'none' : steer ? 'one' : 'can-can') : undefined;
          const out = id === 'whip' && steer ? dt * 3.4 : 0;
          this.#tap = { id, t: 0, dir, foot, out, peak: out };
          break;
        }
      }
    }
    const want = HOLD_TRICKS.find((id) => input[id] && !this.#carried?.includes(id)) ?? null;
    let from: HeldPose | undefined;
    if (this.#hold && want !== this.#hold.id) {
      const { id, dir, t, extension } = this.#hold;
      if (t >= TRICK.minHold) {
        this.#done.set(id, (this.#done.get(id) ?? 0) + t);
        if (dir) {
          const move = { name: TRICK_LABEL[id], dir: extension > 0.05 ? dir : 0, points: TRICK[HOLD_RATE[id]] * (t + 0.8 * extension) };
          (this.#moves ??= []).push(this.#hold.from ? { ...move, transition: true, points: move.points + 65 } : move);
          if (want) from = { id, dir, tweak: this.#hold.tweak };
        }
      }
      if (this.#hold.t >= TRICK.commit) this.#sinceRelease = 0;
      this.#hold = null;
    }
    if (this.#hold) {
      const h = this.#hold;
      h.t += dt;
      if (h.dir) {
        if (steer && h.extension === 0) h.dir = steer;
        h.tweak = Math.min(1, Math.max(0, h.tweak + dt * (steer === h.dir ? 4 : -6)));
        h.extension += dt * h.tweak;
      }
    } else if (want) this.#hold = { id: want, t: 0, dir: c ? steer || 1 : undefined, tweak: 0, extension: 0, from };
  }

  /** Touchdown: what was done, what it is worth, and whether the landing is botched. Resets the tracker. */
  finish(airRot = 0): TrickResult {
    const crossed = this.#tap?.peak ? this.#tap.out * this.#tap.dir! : 0;
    const botched = this.spinning || (this.#hold && this.#hold.t >= TRICK.commit) || this.#sinceRelease < TRICK.recover
      ? 'hold' : this.#tap ? 'tap' : null;
    if (this.#target && !this.spinning) {
      const name = (this.#hopReady ? 'BUNNY HOP ' : '') + this.#target * 180;
      (this.#moves ??= []).push({ name, dir: this.#spinDir, points: this.#target * (this.#hopReady ? 205 : 175) });
    }
    const fakie = this.landsFakie;
    const names = [...this.#done.keys()];
    let base = 0;
    if (this.#moves) {
      for (const move of this.#moves) base += move.points;
    } else {
      for (const [id, v] of this.#done) {
        base += id === 'whip' || id === 'barspin' || id === 'kick' ? v * TRICK[TAP_POINTS[id]] : v * TRICK[HOLD_RATE[id]];
      }
    }
    const variety = names.length + Number(this.#target > 0 && !this.spinning);
    const points = Math.round(base * (1 + TRICK.variety * Math.max(0, variety - 1)));
    const result: TrickResult = { names, points, botched };
    if (this.#moves || Math.abs(airRot) >= 1.6 * Math.PI) {
      result.style = { moves: this.#moves ?? [], fakie: this.fakie, takeoffX: this.#takeoffX };
      if (Math.abs(airRot) >= 1.6 * Math.PI) {
        result.style.flip = airRot > 0 ? 'BACKFLIP' : 'FRONTFLIP';
        if (Math.abs(this.#bank) >= 0.5) result.style.axis = Math.sign(this.#bank);
        if (this.#corked) result.style.cork = true;
        if (this.#inverted >= 0.1) result.style.extended = true;
      }
    }
    this.reset();
    this.fakie = fakie;
    this.crossed = crossed;
    return result;
  }
}

/** Which keys drive which trick. Hands and tabletop share the arrow/WASD keys with pedalling and braking, which do nothing in the air. */
export const TRICK_KEYS: Record<TrickId, readonly string[]> = {
  whip: ['KeyZ'],
  barspin: ['KeyX'],
  kick: ['KeyC'],
  hands: ['ArrowUp', 'KeyW'],
  table: ['ArrowDown', 'KeyS', 'KeyT'],
  superman: ['Space', 'KeyY'],
};

const trickIds = Object.keys(TRICK_KEYS) as TrickId[];

export function tricksFromKeys(down: ReadonlySet<string>, downhill = true): Tricks {
  const out = { ...NO_TRICKS };
  for (const id of trickIds) out[id] = TRICK_KEYS[id].some(k => (downhill || (k !== 'KeyT' && k !== 'KeyY')) && down.has(k));
  return out;
}
