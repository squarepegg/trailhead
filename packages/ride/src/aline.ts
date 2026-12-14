import { Bike, NO_INPUT, TUNING, type Tuning } from './bike.ts';
import { Ground, overLimit, PathBuilder } from './ground.ts';
import { atan, log } from './fmath.ts';

/**
 * A downhill line built like A-Line at Whistler: steep faces, compressions, steep kick-ups and big tables and step-downs that land
 * on long steep downslopes. The trail is a chain of jumps: each landing is the next run-in. Nothing sits on a fixed baseline; the
 * line's average grade falls out of the shapes (about 18%, against A-Line's 11%: the game's air drag is about twice a real rider's,
 * so the line needs more drop to carry the same speed), and locally it runs from 55% down to 65% up.
 *
 * Every take-off is measured, not assumed: a reference rider (auto-pedal, nothing else, as the game rides) is simulated on the
 * trail as built so far, and each landing is drawn under the flight that rider actually flew, drag included. So a rider who rides
 * the line clean lands on the downslope by construction, and the jump's size follows the speed the line really carries.
 * Mutable for `?tune` (R rebuilds the course).
 */
export const LINE = {
  /** Slope of the roll-in at the top (rise over run, downhill): A-Line's steepest pitch is about 55%. */
  rollIn: 0.55,
  rollInLen: 16,
  /** Take-off: lip slope (0.65 is 33 degrees) and the speed the kick-up is sized for. */
  lip: 0.65,
  lipSpeed: 13,
  /** Height of the kick-up over the compression it rises from (m): sized from the speed at the bottom, within these. */
  minRise: 0.8,
  maxRise: 4.5,
  /** The knuckle is where the slowest designed flight comes down to this far above the deck (m), so that rider lands just past it. */
  clear: 0.45,
  /**
   * The speed window a landing is built for, around the reference rider's lip speed (m/s): `short` slower still clears the deck and
   * lands on the slope; `long` faster still lands on the slope before its run-out.
   */
  short: 1,
  long: 2.5,
  /**
   * A rider who pumps the kick-up leaves the lip up to about this much faster (m/s) than one who rolls it: the landing's clean window
   * runs at least this far over the reference (as `long`), so pumping a lip you came into at the right speed lands on the slope.
   */
  pump: 1.2,
  /** The landing is never steeper than this (rise over run; 0.9 is 42 degrees). */
  maxLand: 0.9,
  /** A table's deck sits this far under the lip (m). The knuckle at its end is rounded over this many metres each side. */
  deck: 0.3,
  knuckle: 1,
  /** The landing's slope is the reference flight's where it has fallen this far below the lip (m); a step-down's further, so steeper. */
  tableDrop: 0.5,
  stepDrop: 2,
  /** Straight landing past where the fastest designed rider touches down (m), then the compression over `compress` metres. */
  landLen: 5,
  compress: 7,
  /** A berm stretch: this long at this grade, then a face of `face` (downhill) for `faceLen` metres into the next compression. */
  bermLen: 22,
  bermGrade: 0.06,
  face: 0.5,
  faceLen: 8,
  /** A rock roll: bare rock face of this slope and length before its kick-up. */
  rockFace: 0.9,
  rockLen: 5,
  /**
   * Rollover over a crest, in metres per radian the trail turns down, at 14 m/s: 1.4 v^2 / g. It grows with the square of the speed
   * the fastest designed rider (`long` over the reference) carries there, so the line stays on the ground.
   */
  rollover: 28,
  /** A gap's pit is this deep under the lip (m): short of the landing is down in it, a crash. */
  pit: 4,
  /** A drop's ledge: the run-out to its edge (m) and how far its face falls before the landing starts (m). */
  ledge: 5,
  dropFace: 1.2,
  /**
   * A kick-up the reference rider comes into faster than `maxRise` can take: 0 sheds the excess on a flat run-up; above 0, on a climb
   * of this grade (rise over run) to the kick-up instead, so the line goes down, up and over the top rather than down and along.
   */
  climb: 0,
};

export type Line = typeof LINE;

/** Lip slopes under this (from `?tune`, where a slider can reach 0) are raised to it: a flat lip would make the kick-up endless. */
export const MIN_LIP = 0.1;

/** [min, max] each `LINE` value is kept to when a line is built: what `?tune` sliders can reach includes values no line can use. */
export const LIMITS: { [K in keyof Line]: [number, number] } = {
  rollIn: [0.05, 1.2],
  rollInLen: [2, 60],
  lip: [MIN_LIP, 1.2],
  lipSpeed: [6, 20],
  minRise: [0.2, 6],
  maxRise: [0.2, 8],
  clear: [0.1, 1.5],
  short: [0, 4],
  long: [0, 6],
  pump: [0, 4],
  maxLand: [0.3, 1.5],
  deck: [0, 1.5],
  knuckle: [0, 3],
  tableDrop: [0.1, 4],
  stepDrop: [0.5, 8],
  landLen: [2, 30],
  compress: [3, 20],
  bermLen: [4, 80],
  bermGrade: [-0.2, 0.3],
  face: [0.1, 1.2],
  faceLen: [2, 40],
  rockFace: [0.2, 1.2],
  rockLen: [2, 20],
  rollover: [14, 80],
  pit: [1.5, 12],
  ledge: [1, 20],
  dropFace: [0.3, 5],
  climb: [0, 0.4],
};

/** `LINE` as a line is built from it: each value within `LIMITS`, the low end if it is not a number, and `maxRise` at least `minRise`. */
export function saneLine(line: Line = LINE): Line {
  const out = { ...line };
  for (const k of Object.keys(LIMITS) as (keyof Line)[]) {
    const [lo, hi] = LIMITS[k];
    const v = line[k];
    out[k] = Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo;
  }
  out.maxRise = Math.max(out.minRise, out.maxRise);
  return out;
}

/** `LINE.lip` as a line uses it (see `saneLine`). */
export const lipSlope = (): number => saneLine().lip;

/** What a jump in the line is. */
export type LineJump = 'table' | 'stepdown' | 'rockroll' | 'skinny' | 'gap' | 'drop';

/** The reference rider: auto-pedal, as the game rides, and no other input. */
const REF = { ...NO_INPUT, pedal: true };
/** The reference rider braking (a `brake` line's zones). */
const BRAKING = { ...NO_INPUT, brake: true };
const STEP = 1 / 120;

/** Recorded flight of the reference rider off one lip: take-off speed, and the path the ground under its wheels would trace. */
export interface Flight {
  lipX: number;
  lipY: number;
  speed: number;
  /** x and the height of the wheels' lowest point (chassis less full suspension travel), every tick from take-off. */
  xs: number[];
  ys: number[];
}

/**
 * Ride the reference rider on from `from` (a bike on an earlier version of this trail) over the trail built so far, with a cliff
 * added past its end so it flies off the last lip freely. Returns its flight off the last lip (null if it never took off), the bike
 * where it stopped, and a copy of the bike taken as it passed `mark`. With `dv`, the rider leaves the lip that much faster (or slower,
 * negative): the flight of a rider who came in faster or slower, for the speed window a landing is drawn for.
 */
export function probe(p: PathBuilder, from: Bike, mark = Infinity, dv = 0, ride: (b: Bike) => typeof REF = () => REF): { flight: Flight | null; bike: Bike; atMark: Bike | null } {
  const lipX = p.x;
  const lipY = p.y;
  const g = new Ground([...p.xs, lipX + 0.5, lipX + 80], [...p.ys, lipY - 1, lipY - 300], p.pits, p.decks, p.rocks);
  const b = from.fork(g);
  // In the air the wheels hang at full travel under the chassis: that is where the ground has to be to meet them.
  const hang = b.tuning.wheelRadius + b.tuning.wheelDrop;
  let ticks = 0;
  let atMark: Bike | null = null;
  while (ticks++ < 120 * 30 && !b.crashed) {
    b.step(ride(b));
    if (!atMark && b.x >= mark && b.grounded) atMark = b.fork(g);
    if (!b.grounded && b.x >= lipX - 0.6) break;
  }
  if (b.crashed || b.grounded || b.x < lipX - 0.6) return { flight: null, bike: b, atMark };
  if (dv !== 0) {
    const k = Math.max(0.05, (b.speed + dv) / b.speed);
    b.vx *= k;
    b.vy *= k;
  }
  const flight: Flight = { lipX, lipY, speed: b.speed, xs: [], ys: [] };
  while (ticks++ < 120 * 30 && b.y > lipY - 40) {
    flight.xs.push(b.x);
    flight.ys.push(b.y - hang);
    b.step(REF);
  }
  return { flight, bike: b, atMark };
}

/** Height of the recorded flight at x (linear between ticks), and its slope there. */
function along(f: Flight, x: number): { y: number; m: number } {
  const xs = f.xs;
  let i = 0;
  while (i < xs.length - 2 && xs[i + 1]! < x) i++;
  const m = (f.ys[i + 1]! - f.ys[i]!) / (xs[i + 1]! - xs[i]!);
  return { y: f.ys[i]! + m * (x - xs[i]!), m };
}

/** First x on the flight, past its top, where the wheels have fallen `drop` metres below where they left the lip. */
function fallen(f: Flight, drop: number): number {
  for (let i = 1; i < f.xs.length; i++) if (f.ys[i]! < f.ys[i - 1]! && f.ys[i]! <= f.ys[0]! - drop) return f.xs[i]!;
  return f.xs[f.xs.length - 1]!;
}

/** A line under construction: the trail, where the reference rider restarts, and the next mark to measure its speed at. */
export class LineBuilder {
  readonly p: PathBuilder;
  readonly flights: Flight[] = [];
  /** `LINE` as this line is built from it, within its limits (`saneLine`). */
  readonly L: Line;
  /** The reference rider as it passed the middle of the last straight landing: where each probe rides on from. */
  #ref: Bike;
  #mark: number;
  /**
   * With `brake`, a jump whose run-in comes in too fast is not given a flat run-up to shed the speed: the reference rider brakes in the
   * last metres before the kick-up instead (`brakeZone`), so the line stays steep and speed control is the rider's job. Each zone is
   * where, and down to what speed, the reference rider braked.
   */
  readonly brake: boolean;
  readonly zones: { x0: number; x1: number; v: number }[] = [];
  readonly #ride = (b: Bike): typeof REF =>
    this.zones.some((z) => b.x >= z.x0 && b.x < z.x1 && b.speed > z.v) || (this.brake && overLimit(this.p.features, b.x, b.speed)) ? BRAKING : REF;

  /** The reference rider as it started. */
  readonly #start: Bike;

  /** Starts at the cursor of `p` (which should be on a straight stretch) with the reference rider 4 m back at `speed`. */
  constructor(p: PathBuilder, speed: number, tuning: Tuning = TUNING, line: Line = LINE, opts: { brake?: boolean } = {}) {
    this.p = p;
    this.L = saneLine(line);
    this.#ref = new Bike(groundOf(p), { ...tuning }, p.x - 4, speed);
    this.#start = this.#ref.fork(groundOf(p));
    this.#mark = Infinity;
    this.brake = opts.brake ?? false;
  }

  /**
   * The reference rider's speed as it passes each x (ascending) on the whole trail as built: the speed the line was built for there,
   * and so the speed to put a rider back on the trail at after a crash. NaN where it never got (it does not crash on its own line).
   */
  speedsAt(xs: readonly number[]): number[] {
    const b = this.#start.fork(groundOf(this.p));
    const out = xs.map(() => NaN);
    let i = 0;
    for (let t = 0; t < 120 * 600 && i < xs.length && !b.crashed; t++) {
      b.step(this.#ride(b));
      while (i < xs.length && b.x >= xs[i]!) out[i++] = b.speed;
    }
    return out;
  }

  /** Metres before a kick-up where a braking reference rider sheds speed. */
  static readonly brakeZone = 14;

  /** The steep roll-in at the top: over the crest onto `rollIn`, down it, and through a compression to the bottom of the first kick-up. */
  rollIn(): void {
    const p = this.p;
    const { L } = this;
    const x0 = p.x;
    p.blendTo(this.#rollover(this.#ref.speed, p.slope, -L.rollIn), -L.rollIn, p.slope);
    p.line(p.x + L.rollInLen, p.y - L.rollIn * L.rollInLen);
    this.#compress(-L.rollIn);
    p.features.push({ kind: 'steep', x0, x1: p.x });
  }

  /** Metres of rollover to turn from slope `from` down to `m` at speed `v`, sized for the fastest designed rider (see `LINE.rollover`). */
  #rollover(v: number, from: number, m: number): number {
    const fast = (v + this.L.long) / 14;
    return Math.max(5, this.L.rollover * fast * fast * Math.abs(atan(m) - atan(from)));
  }

  /** Ease from slope `m` (downhill, negative) to flat over `LINE.compress` metres: the bottom of a compression. */
  #compress(m: number): void {
    const p = this.p;
    const w = this.L.compress;
    p.spline([[p.x, p.y, m], [p.x + w, p.y + (m * w) / 2, 0]]);
  }

  /** Speed of the reference rider at the end of the trail so far; with `move`, the restart point also moves up to the last landing. */
  #speedHere(move: boolean): number {
    const r = probe(this.p, this.#ref, move ? this.#mark : Infinity, 0, this.#ride);
    if (r.bike.crashed) throw new Error(`reference rider crashed (${r.bike.crashCause}) before x=${this.p.x.toFixed(1)}`);
    if (move && r.atMark) this.#ref = r.atMark;
    return r.flight?.speed ?? r.bike.speed;
  }

  /**
   * One jump from the bottom of a compression: a kick-up sized so the reference rider leaves its lip at about `LINE.lipSpeed`, its
   * flight measured, then a deck and a landing drawn for a window of lip speeds around it: the knuckle is where a rider `short`
   * slower comes down, the landing is a straight slope at the angle the reference falls at, and it runs on past where a rider `long`
   * faster touches down. Landing on the deck is casing it (`Ground.cases`).
   */
  jump(kind: LineJump): void {
    const p = this.p;
    const { L } = this;
    const g = this.#ref.tuning.gravity;
    if (kind === 'rockroll') {
      // Roll over the top and down a face of bare rock into the compression; the kick-up is rock too.
      const top = p.x;
      p.line(p.x + 3, p.y);
      this.face(-L.rockFace, L.rockLen);
      p.rocks.push({ x0: top + 2, x1: p.x });
    }
    const face0 = p.x - L.compress - L.rockLen;
    let vb = this.#speedHere(true);
    // Coming in faster than the tallest kick-up can take down to `lipSpeed`: a flat run-up first, long enough for drag to shed the
    // excess (v^2 falls as exp(-2 airDrag x / mass)), so every lip is ridden at the speed it was built for and the line never runs away.
    const t = this.#ref.tuning;
    const most = L.lipSpeed * L.lipSpeed + (kind === 'drop' ? 0 : 2 * g * L.maxRise * 0.85);
    let climbed = 0;
    if (vb * vb > most && this.brake) {
      this.zones.push({ x0: p.x - LineBuilder.brakeZone, x1: p.x + 1, v: Math.sqrt(most) });
      vb = this.#speedHere(false);
    } else if (vb * vb > most && L.climb > 0 && kind !== 'drop') {
      // Up a climb: v^2 falls as (v0^2 + c) exp(-2 k x) - c, with k = airDrag / mass and c = g climb / k.
      const k = t.airDrag / t.mass;
      const c = (g * L.climb) / k;
      const run = Math.min(80, log((vb * vb + c) / (most + c)) / (2 * k));
      p.line(p.x + run, p.y + L.climb * run);
      climbed = L.climb;
      vb = this.#speedHere(false);
    } else if (vb * vb > most) {
      const run = Math.min(80, (t.mass / (2 * t.airDrag)) * log((vb * vb) / most));
      p.line(p.x + run, p.y - 0.01 * run);
      vb = this.#speedHere(false);
    }
    const rise = Math.min(L.maxRise, Math.max(L.minRise, (vb * vb - L.lipSpeed * L.lipSpeed) / (2 * g)));
    const x0 = p.x;
    const y0 = p.y;
    const wl = (2 * rise) / L.lip;
    if (kind === 'drop') {
      // A ledge: off the compression onto a near-flat run-out to an edge, no kick-up.
      p.spline([[x0, y0, 0], [x0 + 3, y0 - 0.06, -0.04]]);
      p.line(p.x + L.ledge, p.y - 0.04 * L.ledge);
    } else if (kind === 'skinny') {
      // A plank kicker on stilts: the deck rises off the bottom on the same curve, over dirt that stays low under it.
      const xs: number[] = [];
      const ys: number[] = [];
      for (let i = 0; i <= Math.ceil(wl / 0.25); i++) {
        const u = Math.min(wl, i * 0.25);
        xs.push(x0 + u);
        ys.push(y0 + (L.lip / (2 * wl)) * u * u);
      }
      p.decks.push({ xs, ys });
      p.line(x0 + 1, y0 - 0.6);
      p.line(x0 + wl, y0 - 0.6);
      // The probe needs the cursor at the lip: ride it on a copy whose last point is the deck's end.
      p.xs.push(x0 + wl + 0.01);
      p.ys.push(y0 + rise);
    } else {
      p.spline([[x0, y0, climbed], [x0 + wl, y0 + rise, L.lip]]);
    }
    const lipX = p.x;
    const lipY = p.y;
    if (kind === 'rockroll') p.rocks.push({ x0, x1: lipX });
    const { flight, bike } = probe(p, this.#ref, Infinity, 0, this.#ride);
    if (!flight) throw new Error(`reference rider did not leave the lip at x=${lipX.toFixed(1)}: from ${this.#ref.x.toFixed(1)} at ${this.#ref.speed.toFixed(1)}, ended at ${bike.x.toFixed(1)} going ${bike.speed.toFixed(1)}${bike.crashed ? `, crashed (${bike.crashCause})` : ''}, bottom ${vb.toFixed(1)}, rise ${rise.toFixed(1)}`);
    const slow = (L.short > 0 && probe(p, this.#ref, Infinity, -Math.min(L.short, flight.speed - 2), this.#ride).flight) || flight;
    const over = Math.max(L.long, L.pump);
    const fast = (over > 0 && probe(p, this.#ref, Infinity, over, this.#ride).flight) || flight;
    this.flights.push(flight);
    if (kind === 'skinny') {
      // Back to the ditch under the deck's end.
      p.xs.pop();
      p.ys.pop();
    }

    // The landing. The knuckle is where the slow rider's wheels come down to `clear` above the deck, so it lands just past it. From
    // there the landing follows the slow rider's flight, `clear` under it, until that flight falls as steeply as the reference does
    // where it has dropped `tableDrop` below its lip (a step-down: `stepDrop`), and runs straight on at that slope (no steeper than
    // `maxLand`). A rider in the window lands on it close to the angle it flies at: slower ones on the curve, faster ones on the straight.
    const deckY = lipY - L.deck;
    const deckFrom = kind === 'skinny' ? lipX + 0.5 : lipX + 1.2;
    const deckAt = (x: number) => deckY - 0.02 * (x - deckFrom);
    let knuckle = kind === 'drop' ? lipX + 0.5 : Math.max(deckFrom + L.knuckle, slow.xs[0]!);
    if (kind === 'drop') while (knuckle < lipX + 300 && along(slow, knuckle).y - L.clear > lipY - L.dropFace) knuckle += 0.1;
    else while (knuckle < lipX + 300 && along(slow, knuckle).y - L.clear > deckAt(knuckle)) knuckle += 0.25;
    const ms = Math.max(-L.maxLand, Math.min(-0.1, along(flight, fallen(flight, kind === 'stepdown' || kind === 'drop' ? L.stepDrop : L.tableDrop)).m));
    let xt = knuckle;
    while (xt < lipX + 300 && along(slow, xt).m > ms) xt += 0.1;
    const yt = along(slow, xt).y - L.clear;
    const land = {
      y: (x: number) => (x < xt ? along(slow, x).y - L.clear : yt + ms * (x - xt)),
      m: (x: number) => (x < xt ? along(slow, x).m : ms),
    };
    // A gap and a drop have no deck: a gap is a pit from its lip to the landing's wall, a drop a face straight down to its landing.
    const open = kind === 'gap' || kind === 'drop';
    const r = open ? 0 : L.knuckle;
    if (kind === 'gap') {
      const floor = lipY - L.pit;
      p.line(lipX + 1, floor);
      if (knuckle - 1 > p.x + 0.25) p.line(knuckle - 1, floor);
      p.line(knuckle, land.y(knuckle));
      p.pits.push({ x0: lipX, x1: knuckle });
    } else if (kind === 'drop') {
      p.line(lipX + 0.15, lipY - 0.3);
      p.line(knuckle, land.y(knuckle));
    } else if (kind === 'skinny') {
      // The dirt comes up under the plank's end to the table's deck: short off the plank, you case the deck as on any table.
      p.line(deckFrom, deckY);
    } else {
      // Backside of the lip onto the table's deck.
      p.spline([[lipX, lipY, L.lip], [deckFrom, deckY, 0]]);
    }
    // The deck to the knuckle, rounded over `knuckle` metres each side onto the landing.
    if (!open && knuckle - r > p.x) p.line(knuckle - r, deckAt(knuckle - r));
    const k1 = Math.max(p.x + 0.25, knuckle + r);
    if (r > 0) p.spline([[p.x, p.y, -0.02], [k1, land.y(k1), land.m(k1)]]);
    // Where the fast rider's wheels meet it: the landing runs on `landLen` past that.
    let end = Math.max(k1, xt);
    while (end < lipX + 300 && along(fast, end).y > land.y(end)) end += 0.25;
    for (let x = k1 + 0.25; x < end; x += 0.25) p.line(x, land.y(x));
    const ye = land.y(end);
    const m = land.m(end);
    p.line(end, ye);
    p.line(end + L.landLen, ye + m * L.landLen);
    this.#mark = end + L.landLen / 2;
    this.#compress(m);
    if (!open) p.cases.push({ x0: lipX, x1: knuckle - r });
    const zone = kind === 'rockroll' ? { x0: face0, x1: x0 } : { x0: knuckle - r, x1: end + L.landLen };
    p.features.push({ kind, x0: kind === 'rockroll' ? face0 - 5 : x0, x1: p.x, lip: lipX, speed: flight.speed, zone });
  }

  /**
   * A flatter stretch with a berm, where the line turns and sheds the speed a jump set built, then a steep face back down into the
   * next compression.
   */
  berm(len = this.L.bermLen, slope = -this.L.bermGrade): void {
    const p = this.p;
    const x0 = p.x;
    p.spline([[x0, p.y, 0], [x0 + 5, p.y + slope * 2.5, slope]]);
    p.line(p.x + len, p.y + slope * len);
    const lip = p.x;
    this.face(-this.L.face, this.L.faceLen, slope);
    p.features.push({ kind: 'berm', x0, x1: p.x, lip });
  }

  /** Roll over onto a face of slope `m` (downhill, negative), down `len` metres of it, and through a compression to flat. */
  face(m: number, len: number, from = 0): void {
    const p = this.p;
    // A rollover tight enough to throw a rider into the air would land them flat in the compression: its radius grows with the speed
    // the reference rider has at the crest (measured), plus the window a landing is built for.
    p.blendTo(this.#rollover(this.#speedHere(false), from, m), m, from);
    p.line(p.x + len, p.y + m * len);
    this.#compress(m);
  }

  /** Off the last landing's compression onto a gentle run-out at `slope`. */
  runOut(slope: number, len = 30): void {
    const p = this.p;
    p.spline([[p.x, p.y, 0], [p.x + 6, p.y + slope * 3, slope]]);
    p.line(p.x + len, p.y + slope * len);
    p.slope = slope;
  }
}

/** The ground of the trail built so far. */
const groundOf = (p: PathBuilder): Ground => new Ground(p.xs, p.ys, p.pits, p.decks, p.rocks, p.cases);

/**
 * The speed a rider who only auto-pedals carries at the end of the trail so far: ridden from `back` metres before it (where it has
 * forgotten what it started at, about 1.4 drag lengths of m / airDrag), and from nearer if something on the way throws it. What an
 * A-Line's reference rider starts its roll-in at, so the line is sized for the speed a rider really arrives with.
 */
export function arrivalSpeed(p: PathBuilder, tuning: Tuning = TUNING, back = 200): number {
  const end = p.x - 4;
  const g = new Ground([...p.xs, p.x + 40], [...p.ys, p.y + 40 * p.slope], p.pits, p.decks, p.rocks, p.cases);
  for (let d = back; d >= 25; d /= 2) {
    const x = Math.max(p.xs[0]! + 1, end - d);
    const b = new Bike(g, { ...tuning }, x, 12);
    for (let t = 0; t < 120 * 60 && !b.crashed && !(b.x >= end && b.grounded); t++) b.step(REF);
    if (!b.crashed) return b.speed;
  }
  return 12;
}

/** The jumps of an A-Line run, set by set, with a berm between sets. */
export function aLineSets(jumps: number, hot: boolean, fresh: boolean): LineJump[][] {
  const first: LineJump[] = [...Array.from({ length: jumps }, () => 'table' as const), 'stepdown'];
  const second: LineJump[] = ['rockroll', 'table', fresh ? 'skinny' : 'stepdown', 'table'];
  const sets = [first, second];
  if (hot) sets.push(['table', 'stepdown', 'table']);
  return sets;
}

export interface LineRun {
  /** Where the roll-in ends and the run-out starts. */
  jumpsAt: number;
  runOutAt: number;
  /** Every jump in order. */
  jumps: LineJump[];
  flights: Flight[];
}

/**
 * A whole A-Line run from the cursor: the roll-in, then the sets of jumps with a berm between, then a run-out onto `endSlope`. The
 * reference rider starts the roll-in at `speed` (by default `arrivalSpeed`: what a rider carries off the trail before it).
 */
export function aLineRun(p: PathBuilder, sets: LineJump[][], speed: number = arrivalSpeed(p), endSlope: number = p.slope): LineRun {
  const L = new LineBuilder(p, speed);
  L.rollIn();
  const jumpsAt = p.x;
  const jumps: LineJump[] = [];
  sets.forEach((set, i) => {
    if (i > 0) L.berm();
    for (const j of set) {
      L.jump(j);
      jumps.push(j);
    }
  });
  const runOutAt = p.x;
  L.runOut(endSlope);
  return { jumpsAt, runOutAt, jumps, flights: L.flights };
}
