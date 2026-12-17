import { Bike, NO_INPUT, TUNING, type Tuning } from './bike.ts';
import { Ground, PathBuilder } from './ground.ts';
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
  /**
   * The fall line: the grade the whole run keeps between features (rise over run, downhill). Nothing in a line is flat: kick-ups rise
   * off it, decks and berms follow it down, and every compression eases back onto it. A run's own grade replaces this one.
   */
  fall: 0.18,
  /** Metres of fall line between one jump's compression and the next kick-up: short, so the jumps flow into each other. */
  link: 4,
  /** Take-off: lip slope (0.65 is 33 degrees up) and the speed the kick-up is sized for. */
  lip: 0.65,
  lipSpeed: 15,
  /** Height of the lip over the fall line it rises from (m): sized from the speed at the bottom, within these. */
  minRise: 0.8,
  maxRise: 5,
  /** A kick-up is never shorter than this (m): a shorter one would be all transition, and a plank shorter than the bike. */
  minKick: 4,
  /** Coming into a jump faster than this (m/s), the line turns through a berm first: the berm is where the line sheds speed. */
  bermSpeed: 24,
  /** ...or this, before a skinny. */
  skinnySpeed: 20,
  /** The knuckle is where the slowest designed flight comes down to this far above the deck (m), so that rider lands just past it. */
  clear: 0.45,
  /**
   * The speed window a landing is built for, around the reference rider's lip speed (m/s): `short` slower still clears the deck and
   * lands on the slope; `long` faster still lands on the slope before its run-out.
   */
  short: 1,
  long: 2.5,
  /** The landing is never steeper than this (rise over run; 0.9 is 42 degrees). */
  maxLand: 0.9,
  /** A table's deck sits this far under the lip (m). The knuckle at its end is rounded over this many metres each side. */
  deck: 0.3,
  /** A drop: its ledge's lip slope (rise over run, up), and how far the cliff under it falls (m) before the ground follows the fall line. */
  dropLip: 0.08,
  dropDepth: 2.5,
  /** A gap: how deep its pit is under the deck it replaces (m). */
  pitDepth: 5,
  knuckle: 1,
  /** The landing's slope is the reference flight's where it has fallen this far below the lip (m); a step-down's further, so steeper. */
  tableDrop: 2,
  stepDrop: 4,
  /** Straight landing past where the fastest designed rider touches down (m), then the compression over `compress` metres. */
  landLen: 5,
  compress: 7,
  /** A berm: the line turns across the hill for this long at this grade (downhill), then rolls back over onto the fall line. */
  bermLen: 18,
  /** A berm is never longer than this (m), however fast the rider comes in: the jumps after it take the rest of the speed. */
  bermMax: 50,
  bermGrade: 0.1,
  /** Pump rollers between sets: how many, how long each is, and how high (m), on the fall line. */
  rollers: 2,
  rollerLen: 24,
  rollerAmp: 0.9,
  /** A rock roll: bare rock face of this slope and length before its kick-up. */
  rockFace: 0.9,
  rockLen: 5,
  /**
   * Rollover over a crest, in metres per radian the trail turns down, at 14 m/s: 1.4 v^2 / g. It grows with the square of the speed
   * the fastest designed rider (`long` over the reference) carries there, so the line stays on the ground.
   */
  rollover: 28,
};

export type Line = typeof LINE;

/** Lip slopes under this (from `?tune`, where a slider can reach 0) are raised to it: a flat lip would make the kick-up endless. */
export const MIN_LIP = 0.1;

/** [min, max] each `LINE` value is kept to when a line is built: what `?tune` sliders can reach includes values no line can use. */
export const LIMITS: { [K in keyof Line]: [number, number] } = {
  rollIn: [0.05, 1.2],
  rollInLen: [2, 60],
  fall: [0.05, 0.45],
  link: [0, 40],
  lip: [MIN_LIP, 1.2],
  lipSpeed: [6, 17],
  minRise: [0.2, 6],
  maxRise: [1.5, 8],
  minKick: [2, 12],
  bermSpeed: [8, 30],
  skinnySpeed: [8, 30],
  clear: [0.1, 1.5],
  short: [0, 4],
  long: [0, 6],
  maxLand: [0.3, 1.5],
  deck: [0, 1.5],
  dropLip: [0, 0.5],
  dropDepth: [0.5, 8],
  pitDepth: [1, 12],
  knuckle: [0, 3],
  tableDrop: [0.1, 4],
  stepDrop: [0.5, 8],
  landLen: [2, 30],
  compress: [3, 20],
  bermLen: [4, 50],
  bermMax: [20, 150],
  bermGrade: [0, 0.3],
  rollers: [0, 6],
  rollerLen: [12, 40],
  rollerAmp: [0, 2.5],
  rockFace: [0.2, 1.2],
  rockLen: [2, 20],
  rollover: [14, 80],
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

/**
 * What a jump in the line is. A table lands past a deck that follows the fall line; a step-down lands further down, steeper; a rock
 * roll launches off a bare rock face; a skinny off the end of a plank on stilts; a gap has a pit where a table has its deck (come up
 * short and you are in it); a drop leaves a ledge with a flat lip, over a cliff onto the landing.
 */
export type LineJump = 'table' | 'stepdown' | 'rockroll' | 'skinny' | 'gap' | 'drop';
export const LINE_JUMPS: readonly LineJump[] = ['table', 'stepdown', 'rockroll', 'skinny', 'gap', 'drop'];

/** The reference rider: auto-pedal, as the game rides, and no other input. */
export const REF = { ...NO_INPUT, pedal: true };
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
export function probe(p: PathBuilder, from: Bike, mark = Infinity, dv = 0, ride: (b: Bike) => typeof REF = () => REF): { flight: Flight | null; bike: Bike; atMark: Bike | null; lip: Bike | null } {
  const lipX = p.x;
  const lipY = p.y;
  const g = new Ground([...p.xs, lipX + 0.5, lipX + 80], [...p.ys, lipY - 1, lipY - 300], p.pits, p.decks, p.rocks);
  const b = from.fork(g);
  let ticks = 0;
  let atMark: Bike | null = null;
  while (ticks++ < 120 * 30 && !b.crashed) {
    b.step(ride(b));
    if (!atMark && b.x >= mark && b.grounded) atMark = b.fork(g);
    if (!b.grounded && b.x >= lipX - 0.6) break;
  }
  if (b.crashed || b.grounded || b.x < lipX - 0.6) return { flight: null, bike: b, atMark, lip: null };
  const lip = b.fork(g);
  return { flight: fly(b, lipX, lipY, dv), bike: b, atMark, lip };
}

/**
 * The flight of a bike that has just left the lip at (lipX, lipY), `dv` faster (or slower, negative) than it left: the flight of a rider
 * who came in faster or slower, for the speed window a landing is drawn for. Steps `b` on.
 */
export function fly(b: Bike, lipX: number, lipY: number, dv = 0): Flight {
  if (dv !== 0) {
    const k = Math.max(0.05, (b.speed + dv) / b.speed);
    b.vx *= k;
    b.vy *= k;
  }
  // In the air the wheels hang at full travel under the chassis: that is where the ground has to be to meet them.
  const hang = b.tuning.wheelRadius + b.tuning.wheelDrop;
  const flight: Flight = { lipX, lipY, speed: b.speed, xs: [], ys: [] };
  for (let ticks = 0; ticks < 120 * 30 && b.y > lipY - 40; ticks++) {
    flight.xs.push(b.x);
    flight.ys.push(b.y - hang);
    b.step(REF);
  }
  return flight;
}

/** Height of the recorded flight at x (linear between ticks), and its slope there. */
export function along(f: Flight, x: number): { y: number; m: number } {
  const xs = f.xs;
  let i = 0;
  while (i < xs.length - 2 && xs[i + 1]! < x) i++;
  const m = (f.ys[i + 1]! - f.ys[i]!) / (xs[i + 1]! - xs[i]!);
  return { y: f.ys[i]! + m * (x - xs[i]!), m };
}

/** First x on the flight, past its top, where the wheels have fallen `drop` metres below where they left the lip. */
export function fallen(f: Flight, drop: number): number {
  for (let i = 1; i < f.xs.length; i++) if (f.ys[i]! < f.ys[i - 1]! && f.ys[i]! <= f.ys[0]! - drop) return f.xs[i]!;
  return f.xs[f.xs.length - 1]!;
}

/** A line under construction: the trail, where the reference rider restarts, and the next mark to measure its speed at. */
export class LineBuilder {
  readonly p: PathBuilder;
  readonly flights: Flight[] = [];
  /** `LINE` as this line is built from it, within its limits (`saneLine`). */
  readonly L: Line;
  /** The fall line's slope (negative: downhill): what every compression eases back onto, and what decks and rollers follow. */
  readonly fall: number;
  /** The reference rider as it passed the middle of the last straight landing: where each probe rides on from. */
  #ref: Bike;
  #mark: number;

  /**
   * Starts at the cursor of `p` (which should be on a straight stretch) with the reference rider 4 m back at `speed`, on a fall line of
   * `grade` (rise over run, downhill; by default `LINE.fall`).
   */
  constructor(p: PathBuilder, speed: number, tuning: Tuning = TUNING, line: Line = LINE, grade = line.fall) {
    this.p = p;
    this.L = saneLine(line);
    const [lo, hi] = LIMITS.fall;
    this.fall = -(Number.isFinite(grade) ? Math.min(hi, Math.max(lo, grade)) : this.L.fall);
    this.#ref = new Bike(groundOf(p), { ...tuning }, p.x - 4, speed);
    this.#mark = Infinity;
  }

  /**
   * The steep roll-in at the top: over the crest onto `pitch` (rise over run, downhill; by default `LINE.rollIn`, and never gentler
   * than the fall line), down it, and through a compression onto the fall line. A `rock` roll-in is a bare rock slab.
   */
  rollIn(pitch = this.L.rollIn, rock = false): void {
    const p = this.p;
    const { L } = this;
    const x0 = p.x;
    const m = Math.min(-(Number.isFinite(pitch) ? pitch : L.rollIn), this.fall);
    p.blendTo(this.#rollover(this.#ref.speed, p.slope, m), m, p.slope);
    const face = p.x;
    p.line(p.x + L.rollInLen, p.y + m * L.rollInLen);
    if (rock) p.rocks.push({ x0: face, x1: p.x });
    this.#compress(m);
    p.features.push({ kind: rock ? 'slab' : 'steep', x0, x1: p.x });
  }

  /**
   * A feature built by `build` (a chunk from `chunks.ts`) on the fall line: it starts and ends on the cursor's slope, which is the
   * fall line here, then `link` metres of fall line to the next.
   */
  chunk(build: (p: PathBuilder) => void): void {
    const p = this.p;
    const v = this.#speedHere(true);
    p.slope = this.fall;
    build(p);
    p.slope = this.fall;
    this.#run(this.L.link);
    // The reference rider only pedals: a feature it cannot ride that way (logs it does not hop) restarts it past the feature at the
    // speed it came in with, so the jumps after it are still sized for a rider who rode it.
    const r = probe(p, this.#ref);
    if (r.bike.crashed || r.bike.x < p.x - 1) {
      this.#ref = new Bike(groundOf(p), { ...this.#ref.tuning }, p.x - 3, v);
      this.#mark = Infinity;
    }
  }

  /** Metres of rollover to turn from slope `from` down to `m` at speed `v`, sized for the fastest designed rider (see `LINE.rollover`). */
  #rollover(v: number, from: number, m: number): number {
    const fast = (v + this.L.long) / 14;
    return Math.max(5, this.L.rollover * fast * fast * Math.abs(atan(m) - atan(from)));
  }

  /**
   * Ease from slope `m` (downhill, steeper than the fall line) onto the fall line: the bottom of a compression. It is `LINE.compress`
   * metres long, or longer for a rider coming in at `v`: half the rollover per radian a crest takes at that speed, so the push of the
   * turn stays well short of a bail.
   */
  #compress(m: number, v = 0): void {
    const p = this.p;
    const fast = (v + this.L.long) / 14;
    const w = Math.max(this.L.compress, v > 0 ? (this.L.rollover / 2) * fast * fast * Math.abs(atan(m) - atan(this.fall)) : 0);
    p.spline([[p.x, p.y, m], [p.x + w, p.y + ((m + this.fall) * w) / 2, this.fall]]);
    p.slope = this.fall;
  }

  /** Down the fall line for `len` metres. */
  #run(len: number): void {
    const p = this.p;
    if (len > 0) p.line(p.x + len, p.y + this.fall * len);
    p.slope = this.fall;
  }

  /** Speed of the reference rider at the end of the trail so far; with `move`, the restart point also moves up to the last landing. */
  #speedHere(move: boolean): number {
    const r = probe(this.p, this.#ref, move ? this.#mark : Infinity);
    if (r.bike.crashed) throw new Error(`reference rider crashed (${r.bike.crashCause}) at x=${r.bike.x.toFixed(1)} before x=${this.p.x.toFixed(1)}, after ${this.p.features.slice(-3).map((f) => `${f.kind} ${f.x0.toFixed(0)}-${f.x1.toFixed(0)}`).join(", ")}`);
    if (move && r.atMark) this.#ref = r.atMark;
    return r.flight?.speed ?? r.bike.speed;
  }

  /**
   * One jump off the fall line: a kick-up sized so the reference rider leaves its lip at about `LINE.lipSpeed`, its flight measured,
   * then a deck that follows the fall line and a landing drawn for a window of lip speeds around it: the knuckle is where a rider
   * `short` slower comes down, the landing is a straight slope at the angle the reference falls at (always steeper than the fall
   * line), and it runs on past where a rider `long` faster touches down, then a compression back onto the fall line and `link` metres
   * of it to the next feature. Landing on the deck is casing it (`Ground.cases`). A rider coming in over `bermSpeed` turns through a
   * berm first.
   */
  jump(kind: LineJump): void {
    const p = this.p;
    const { L } = this;
    const fall = this.fall;
    const g = this.#ref.tuning.gravity;
    // Each probe moves the reference rider's restart up to the last landing, so the next one rides only what was built since.
    // A skinny's plank is ridden under control: the line turns through a berm before one at a lower speed.
    if (this.#speedHere(true) > (kind === 'skinny' ? Math.min(L.bermSpeed, L.skinnySpeed) : L.bermSpeed)) {
      this.berm();
      this.#run(L.link);
    }
    if (kind === 'rockroll') {
      // Roll over the top and down a face of bare rock into the compression; the kick-up is rock too.
      const top = p.x;
      this.#run(3);
      this.face(-L.rockFace, L.rockLen, fall);
      p.rocks.push({ x0: top + 2, x1: p.x });
    }
    const face0 = p.x - L.compress - L.rockLen;
    const vb = this.#speedHere(true);
    // A kick-up of height h over the fall line, curving from the fall line up to the lip over wl metres, climbs h (lip + fall) / (lip - fall)
    // in all: sized so that climb takes the rider from vb down to `lipSpeed`, within `minRise` and `maxRise`. A drop's ledge is a low
    // swell (`minRise`) to a nearly flat lip.
    const drop = kind === 'drop';
    const lipM = drop ? Math.max(fall + 0.05, L.dropLip) : L.lip;
    const lift = (lipM + fall) / (lipM - fall);
    const climb = (vb * vb - L.lipSpeed * L.lipSpeed) / (2 * g);
    const sized = Math.min(L.maxRise, Math.max(L.minRise, lift > 0.05 ? climb / lift : L.maxRise));
    const rise = Math.max(drop ? L.minRise : sized, (L.minKick * (lipM - fall)) / 2);
    const x0 = p.x;
    const y0 = p.y;
    const wl = (2 * rise) / (lipM - fall);
    const kick = (u: number) => y0 + fall * u + ((lipM - fall) / (2 * wl)) * u * u;
    if (kind === 'skinny') {
      // A plank kicker on stilts: the deck rises off the bottom on the same curve, over dirt that stays low under it.
      const xs: number[] = [];
      const ys: number[] = [];
      for (let i = 0; i <= Math.ceil(wl / 0.25); i++) {
        const u = Math.min(wl, i * 0.25);
        xs.push(x0 + u);
        ys.push(kick(u));
      }
      p.decks.push({ xs, ys });
      p.line(x0 + 1, y0 + fall - 0.6);
      p.line(x0 + wl, y0 + fall * wl - 0.6);
      // The probe needs the cursor at the lip: ride it on a copy whose last point is the deck's end.
      p.xs.push(x0 + wl + 0.01);
      p.ys.push(kick(wl));
    } else {
      p.spline([[x0, y0, fall], [x0 + wl, kick(wl), lipM]]);
    }
    const lipX = p.x;
    const lipY = p.y;
    if (kind === 'rockroll') p.rocks.push({ x0, x1: lipX });
    const { flight, bike, lip } = probe(p, this.#ref);
    if (!flight) throw new Error(`reference rider did not leave the lip at x=${lipX.toFixed(1)}: from ${this.#ref.x.toFixed(1)} at ${this.#ref.speed.toFixed(1)}, ended at ${bike.x.toFixed(1)} going ${bike.speed.toFixed(1)}${bike.crashed ? `, crashed (${bike.crashCause})` : ''}, bottom ${vb.toFixed(1)}, rise ${rise.toFixed(1)}`);
    // The slow and fast riders leave the same lip from the same take-off, only slower or faster.
    const slow = L.short > 0 ? fly(lip!.fork(lip!.ground), lipX, lipY, -Math.min(L.short, flight.speed - 2)) : flight;
    const fast = L.long > 0 ? fly(lip!.fork(lip!.ground), lipX, lipY, L.long) : flight;
    this.flights.push(flight);
    if (kind === 'skinny') {
      // Back to the ditch under the deck's end.
      p.xs.pop();
      p.ys.pop();
    }

    // The landing. The knuckle is where the slow rider's wheels come down to `clear` above the deck, so it lands just past it. From
    // there the landing follows the slow rider's flight, `clear` under it, until that flight falls as steeply as the reference does
    // where it has dropped `tableDrop` below its lip (a step-down: `stepDrop`), and runs straight on at that slope (no steeper than
    // `maxLand`, never as gentle as the fall line). A rider in the window lands on it close to the angle it flies at.
    const deckFrom = kind === 'skinny' ? lipX + 0.5 : drop ? lipX + 0.6 : lipX + 1.2;
    const deckY = lipY - (drop ? L.dropDepth : L.deck) + fall * (deckFrom - lipX);
    const deckAt = (x: number) => deckY + fall * (x - deckFrom);
    let knuckle = Math.max(deckFrom + L.knuckle, slow.xs[0]!);
    while (knuckle < lipX + 300 && along(slow, knuckle).y - L.clear > deckAt(knuckle)) knuckle += 0.25;
    const ms = Math.max(-Math.max(L.maxLand, 0.15 - fall), Math.min(fall - 0.15, along(flight, fallen(flight, kind === 'stepdown' ? L.stepDrop : L.tableDrop)).m));
    let xt = knuckle;
    while (xt < lipX + 300 && along(slow, xt).m > ms) xt += 0.1;
    const yt = along(slow, xt).y - L.clear;
    const land = {
      y: (x: number) => (x < xt ? along(slow, x).y - L.clear : yt + ms * (x - xt)),
      m: (x: number) => (x < xt ? along(slow, x).m : ms),
    };
    const r = L.knuckle;
    if (kind === 'skinny' || drop) {
      // The dirt comes up under the plank's end to the table's deck: short off the plank, you case the deck as on any table. A drop's
      // ledge ends in a cliff down to the ground under it.
      p.line(deckFrom, deckY);
    } else if (kind === 'gap') {
      // A pit where the deck would be, walled at the knuckle: short, and you are in it.
      const bottom = (x: number) => deckAt(x) - L.pitDepth;
      p.line(lipX + 0.6, lipY - 1.5);
      p.line(lipX + 1.6, bottom(lipX + 1.6));
      if (knuckle - r - 0.8 > p.x) p.line(knuckle - r - 0.8, bottom(knuckle - r - 0.8));
      p.line(Math.max(p.x + 0.2, knuckle - r), deckAt(knuckle - r));
      p.pits.push({ x0: lipX, x1: p.x });
    } else {
      // Backside of the lip onto the table's deck.
      p.spline([[lipX, lipY, L.lip], [deckFrom, deckY, fall]]);
    }
    // The deck to the knuckle, rounded over `knuckle` metres each side onto the landing.
    if (knuckle - r > p.x) p.line(knuckle - r, deckAt(knuckle - r));
    const k1 = Math.max(p.x + 0.25, knuckle + r);
    if (r > 0) p.spline([[p.x, p.y, fall], [k1, land.y(k1), land.m(k1)]]);
    // Where the fast rider's wheels meet it: the landing runs on `landLen` past that.
    let end = Math.max(k1, xt);
    while (end < lipX + 300 && along(fast, end).y > land.y(end)) end += 0.25;
    for (let x = k1 + 0.25; x < end; x += 0.25) p.line(x, land.y(x));
    const ye = land.y(end);
    const m = land.m(end);
    p.line(end, ye);
    p.line(end + L.landLen, ye + m * L.landLen);
    this.#mark = end + L.landLen / 2;
    // The speed at the bottom of the landing, from the lip down (drag left out, so it errs fast).
    this.#compress(m, Math.sqrt(flight.speed ** 2 + 2 * g * Math.max(0, lipY - (ye + m * L.landLen))));
    if (kind !== 'gap') p.cases.push({ x0: lipX, x1: knuckle - r });
    const zone = kind === 'rockroll' ? { x0: face0, x1: x0 } : { x0: knuckle - r, x1: end + L.landLen };
    p.features.push({ kind, x0: kind === 'rockroll' ? face0 - 5 : x0, x1: p.x, lip: lipX, speed: flight.speed, zone });
    this.#run(L.link);
  }

  /**
   * A berm: the line turns across the hill, easing off the fall line onto `bermGrade`, where it sheds the speed the jumps built, then
   * rolls back over onto the fall line. It is `bermLen` long, or longer when the rider comes in fast: long enough for drag to bring the
   * reference rider down to a metre a second over `lipSpeed` (v^2 eases toward the berm's coasting speed as exp(-2 airDrag x / mass)).
   */
  berm(grade = this.L.bermGrade): void {
    const p = this.p;
    const { L } = this;
    const fall = this.fall;
    const slope = Math.max(fall, -grade);
    const t = this.#ref.tuning;
    const v = this.#speedHere(true);
    const coast = (t.mass * t.gravity * Math.max(0, -slope)) / Math.sqrt(1 + slope * slope) / t.airDrag;
    const want = (L.lipSpeed + 1) ** 2;
    const shed = v * v > want && want > coast ? (t.mass / (2 * t.airDrag)) * log((v * v - coast) / (want - coast)) : 0;
    const len = Math.max(L.bermLen, Math.min(L.bermMax, shed));
    const x0 = p.x;
    p.spline([[x0, p.y, fall], [x0 + 6, p.y + (fall + slope) * 3, slope]]);
    p.line(p.x + len, p.y + slope * len);
    p.blendTo(this.#rollover(this.#speedHere(false), slope, fall), fall, slope);
    p.slope = fall;
    // No lip: nothing here leaves the ground, so nothing should be popped or braked for.
    p.features.push({ kind: 'berm', x0, x1: p.x });
  }

  /** Pump rollers on the fall line: `n` humps of `rollerLen` metres, `rollerAmp` high, that a rider can pump for speed. */
  rollers(n = this.L.rollers): void {
    const p = this.p;
    const { L } = this;
    const fall = this.fall;
    for (let i = 0; i < n; i++) {
      const x0 = p.x;
      const y0 = p.y;
      // A smooth hump over the fall line: up `rollerAmp` at its middle and back down, its sides no steeper than the fall line allows.
      const w = L.rollerLen;
      const h = L.rollerAmp;
      p.spline([[x0, y0, fall], [x0 + w / 2, y0 + fall * (w / 2) + h, fall], [x0 + w, y0 + fall * w, fall]]);
      p.features.push({ kind: 'rollers', x0, x1: p.x });
    }
    p.slope = fall;
  }

  /** Roll over onto a face of slope `m` (downhill, negative), down `len` metres of it, and through a compression onto the fall line. */
  face(m: number, len: number, from = this.fall): void {
    const p = this.p;
    // A rollover tight enough to throw a rider into the air would land them flat in the compression: its radius grows with the speed
    // the reference rider has at the crest (measured), plus the window a landing is built for.
    p.blendTo(this.#rollover(this.#speedHere(false), from, m), m, from);
    p.line(p.x + len, p.y + m * len);
    this.#compress(m);
  }

  /** Off the fall line onto a run-out at `slope`. */
  runOut(slope: number, len = 30): void {
    const p = this.p;
    const fall = this.fall;
    p.spline([[p.x, p.y, fall], [p.x + 6, p.y + (slope + fall) * 3, slope]]);
    p.line(p.x + len, p.y + slope * len);
    p.slope = slope;
  }
}

/** The ground of the trail built so far. */
export const groundOf = (p: PathBuilder): Ground => new Ground(p.xs, p.ys, p.pits, p.decks, p.rocks, p.cases);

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
export function aLineRun(p: PathBuilder, sets: LineJump[][], speed: number = arrivalSpeed(p), endSlope: number = p.slope, grade = LINE.fall): LineRun {
  const L = new LineBuilder(p, speed, TUNING, LINE, grade);
  L.rollIn();
  const jumpsAt = p.x;
  const jumps: LineJump[] = [];
  sets.forEach((set, i) => {
    if (i > 0) {
      L.berm();
      L.rollers();
    }
    for (const j of set) {
      L.jump(j);
      jumps.push(j);
    }
  });
  const runOutAt = p.x;
  L.runOut(endSlope);
  return { jumpsAt, runOutAt, jumps, flights: L.flights };
}
