/** Placement riding: the player says where the bike should be and the bike goes there. No balance, no drift. */
import { BERM, BOULDERS, CHECKPOINTS, GAP, GRADE, HALF, JUMP, LAST_BANK, LENGTH, STEP_UP, bankSlope, curvature, rightEdge } from './world.ts';

export type Mode = 'place' | 'draw';
export type Trick = 'whip-left' | 'whip-right' | 'tabletop';
const TRICK_LABEL: Record<Trick, string> = { 'whip-left': 'WHIP', 'whip-right': 'WHIP', tabletop: 'TABLETOP' };
const TRICK_POINTS = 150;
const TRICK_WINDOW = .3;
const JUMP_AIR = 2;
export interface Input { brake: boolean; load: boolean }
export interface PathPoint { s: number; d: number }

const G = 9.81, AIR = .55, RIDER = .22;
/** How fast time runs while a finger is drawing with focus left. */
export const SLOW = .35;
/** Real seconds of slow motion in a full meter. */
export const FOCUS_SECONDS = 3;
/** Points that fill an empty meter. */
const FOCUS_POINTS = 500;
/** Focus one planned pop costs. */
export const TAP_COST = .1;
/** Metres before a planned pop that the rider starts to load up. */
const LOAD_AHEAD = 7;
/** Metres a second a perfect pump adds: in the berm a pop is a pump, and the wheels stay down. */
export const PUMP = 3.5;
/** Seconds a pump's extra speed takes to wash off. */
const PUMP_SECONDS = 6;

export class Sim {
  mode: Mode;
  s = 0; d = 0; v = 7; time = 0;
  /** Where the bike is heading, metres right of centre. */
  target = 0;
  /** Drawn line, ascending in s. Only used in `draw`. */
  path: PathPoint[] = [];
  /** Planned pops still ahead, ascending in s. Only used in `draw`. Replaced, never mutated. */
  pops: readonly PathPoint[] = [];
  /** Height above the ground from a pop. */
  air = 0;
  loading = false;
  /** 0..1: how well the height on the wall matches the speed. */
  rail = 0;
  /** Points at risk until the next checkpoint, and points kept. */
  risk = 0; banked = 0;
  /** Seconds left lying down. */
  down = 0;
  crashes = 0;
  finished = false;
  /** 0..1: slow motion left. Spent by drawing, earned by scoring. */
  focus = 1;
  /** Speed a pump added that air drag isn't taking back yet. */
  boost = 0;
  /** One pump per pass through the berm. */
  #pumped = false;
  /** Latest thing worth saying; `seq` changes each time. */
  message = ''; seq = 0;
  #checkpoint = 0;
  /** A retry gets the focus its checkpoint was reached with. */
  #checkpointFocus = 1;
  #airTime = 0;
  #jump = false;
  #trick: { kind: Trick; startedWith: number } | null = null;

  get trickWindow(): boolean {
    return this.mode === 'draw' && this.#jump && this.down <= 0 && !this.finished;
  }

  get trick(): Trick | null { return this.#trick?.kind ?? null; }

  get trickPose(): number {
    return this.#trick ? Math.sin(Math.PI * this.#airTime / this.#trick.startedWith) : 0;
  }

  flick(kind: Trick): void {
    if (!this.trickWindow || this.#trick || this.#airTime < TRICK_WINDOW) return;
    this.#trick = { kind, startedWith: this.#airTime };
    this.#say(TRICK_LABEL[kind]);
  }
  /** The current flight was planned by a tap, which must be better placed to clear the step. */
  #planned = false;

  readonly stakes: boolean;
  constructor(mode: Mode = 'place', stakes = false) {
    this.stakes = stakes;
    this.mode = stakes ? 'draw' : mode;
  }

  /** `place`: move the target by a drag, in metres. */
  drag(dd: number): void {
    this.target = Math.max(-HALF + .1, Math.min(rightEdge(this.s) - .1, this.target + dd));
  }

  /** `draw`: a new stroke replaces everything from where it starts. */
  draw(points: readonly PathPoint[]): void {
    if (this.down > 0 || this.finished) return;
    const stroke: PathPoint[] = [];
    for (const p of points) {
      if (p.s > this.s + .5 && (!stroke.length || p.s > stroke.at(-1)!.s + .2)) stroke.push({ s: p.s, d: p.d });
    }
    if (!stroke.length) return;
    this.path = [...this.path.filter(p => p.s < stroke[0]!.s - 2), ...stroke];
  }

  /** `draw`: a tap plans a pop there, replacing any planned within 3 m. */
  tapPop(p: PathPoint): void {
    if (this.down > 0 || this.finished || p.s <= this.s + .5) return;
    this.focus = Math.max(0, this.focus - TAP_COST);
    this.pops = [...this.pops.filter(q => Math.abs(q.s - p.s) > 3), { s: p.s, d: p.d }].sort((a, b) => a.s - b.s);
  }

  /** Spends focus on `real` seconds of drawing and returns the game seconds they last. */
  slow(real: number): number {
    if (this.down > 0 || this.finished) return real;
    const covered = Math.min(real, this.focus * FOCUS_SECONDS);
    this.focus = Math.max(0, this.focus - covered / FOCUS_SECONDS);
    return covered * SLOW + (real - covered);
  }

  #earn(points: number): void {
    this.risk += points;
    this.focus = Math.min(1, this.focus + points / FOCUS_POINTS);
  }

  #bank(at: number): void {
    const points = Math.round(this.risk);
    this.#checkpoint = at;
    this.#checkpointFocus = this.focus;
    this.banked += points;
    this.risk = 0;
    this.finished = at === LENGTH;
    if (this.stakes || points) this.#say(points ? `BANKED +${points}` : 'CHECKPOINT');
  }

  #follow(): void {
    const next = this.path.findIndex(p => p.s >= this.s + .8);
    if (next < 0) {
      this.target = this.path.at(-1)?.d ?? this.target;
      return;
    }
    const b = this.path[next]!, a = this.path[next - 1] ?? { s: this.s, d: this.d };
    const t = Math.max(0, Math.min(1, (this.s + .8 - a.s) / Math.max(.2, b.s - a.s)));
    this.target = a.d + (b.d - a.d) * t;
  }

  #say(text: string): void {
    this.message = text;
    this.seq++;
  }

  /** Drive out of the wall. It pays by how well your height matches your speed. */
  #pump(): void {
    if (this.#pumped) return;
    const up = Math.max(0, Math.min(BERM.top, this.d));
    const off = 2 * BERM.rise * up / BERM.top ** 2 - this.v ** 2 / (BERM.radius * G);
    const fit = Math.max(0, 1 - Math.abs(off) / .6);
    if (fit < .25) return this.#say(off < 0 ? 'TOO LOW TO PUMP' : 'TOO HIGH TO PUMP');
    this.#pumped = true;
    const gain = PUMP * fit;
    this.v += gain;
    this.boost = gain;
    this.#earn(100 * fit);
    this.#say(`PUMP +${Math.round(gain * 3.6)} km/h`);
  }

  #crash(why: string): void {
    this.crashes++;
    this.down = 1.1;
    this.boost = 0;
    this.#jump = false;
    this.#trick = null;
    this.#say(this.risk >= 1 ? `${why} · lost ${Math.round(this.risk)}` : why);
    this.risk = 0;
  }

  step(dt: number, input: Input): void {
    if (this.finished) return;
    this.time += dt;
    if (this.down > 0) {
      this.down -= dt;
      if (this.down <= 0) {
        this.down = this.air = this.#airTime = 0;
        this.s = this.#checkpoint;
        this.d = this.target = 0;
        this.path = [];
        this.pops = [];
        this.loading = this.#pumped = false;
        this.v = 7;
        this.focus = this.#checkpointFocus;
      }
      return;
    }
    const from = this.s;
    let landing = false;
    if (this.mode === 'draw') this.#follow();
    if (this.#airTime > 0) {
      this.#airTime = Math.max(0, this.#airTime - dt);
      const u = 1 - this.#airTime / (this.#jump ? JUMP_AIR : AIR);
      this.air = (this.#jump ? 10 : 3.2) * u * (1 - u);
      landing = this.#jump && !this.#airTime;
      if (landing) this.#jump = false;
    } else {
      // Settle onto the target quickly, but never slide sideways faster than the wheels roll.
      const want = (this.target - this.d) * (1 - Math.exp(-dt * 11));
      const cap = Math.min(5.5, .9 * this.v) * dt;
      this.d += Math.max(-cap, Math.min(cap, want));
      const next = this.pops[0];
      const due = !!next && next.s <= this.s;
      if (due || (this.loading && !input.load && !(next && next.s - this.s < LOAD_AHEAD))) {
        if (this.s >= BERM.s0 && this.s <= BERM.s1) this.#pump();
        else {
          this.#airTime = AIR;
          this.#planned = due;
        }
      }
    }
    // A pop passed in the air is missed.
    if (this.pops.length && this.pops[0]!.s <= this.s) this.pops = this.pops.slice(1);
    this.loading = input.load || (!!this.pops[0] && this.pops[0].s - this.s < LOAD_AHEAD);

    this.boost = input.brake ? 0 : Math.max(0, this.boost - dt * PUMP / PUMP_SECONDS);
    let accel = G * GRADE - .012 * (this.v - this.boost) ** 2 - (input.brake && !this.air ? 5.5 : 0);
    const k = curvature(this.s);
    this.rail = 0;
    if (k > .02 && !this.air) {
      // The wall angle that would hold this speed with no help from the tyres.
      const ideal = this.v * this.v * k / G, slope = bankSlope(this.s, this.d), off = slope - ideal;
      this.rail = Math.max(0, 1 - Math.abs(off) / .45);
      accel += 1.1 * this.rail;
      this.#earn(60 * this.rail * dt);
      // Too low for the speed and the tyres scrub; too high and you climb for nothing.
      accel -= off < -.45 ? 4 * (-off - .45) : off > .45 ? 2.5 * (off - .45) : 0;
    }
    this.v = Math.max(2, Math.min(14 + this.boost, this.v + accel * dt));
    this.s += this.v * dt;
    this.d = Math.max(-HALF + .1, Math.min(rightEdge(this.s) - .1, this.d));
    if (from < JUMP.lip && this.s >= JUMP.lip && !this.#airTime && (!this.stakes || this.d >= GAP.edge)) {
      this.#jump = true;
      this.#airTime = JUMP_AIR;
    }

    for (const b of BOULDERS) {
      if (Math.hypot(b.s - this.s, b.d - this.d) < b.r + RIDER) return this.#crash('HIT A ROCK');
    }
    if (from < STEP_UP.s && this.s >= STEP_UP.s && this.d > STEP_UP.d0 && this.d < STEP_UP.d1) {
      if (this.air < (this.#planned ? .55 : .15)) return this.#crash('CLIPPED THE STEP');
      this.#earn(250);
      this.#say('CLEAN STEP +250');
    }
    if (this.stakes) {
      if (this.d >= GAP.edge && this.s > GAP.from && this.s < GAP.to && !this.#airTime) {
        return this.#crash('SHORT ON THE GAP');
      }
      if (from < LAST_BANK && this.s >= LAST_BANK && this.d < GAP.edge) this.#bank(LAST_BANK);
    }
    if (landing) {
      const bonus = this.stakes && this.s >= GAP.to && this.#checkpoint < LAST_BANK ? GAP.bonus : 0;
      const trick = this.#trick;
      this.#trick = null;
      if (bonus || trick) {
        const points = bonus + (trick ? TRICK_POINTS : 0);
        this.#earn(points);
        this.#say(`${trick ? TRICK_LABEL[trick.kind] : 'CLEAN GAP'} +${points}`);
      }
    }
    const next = CHECKPOINTS.find(c => c > from && c <= this.s);
    if (next !== undefined) this.#bank(next);
  }
}
