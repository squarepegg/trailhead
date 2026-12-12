import { Bike, NO_INPUT, TUNING, type Tuning } from './bike.ts';
import { Ground, PathBuilder } from './ground.ts';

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
  /** The landing sits this far under the reference rider's flight (m), so riders a little faster or slower still touch down soft. */
  clear: 0.45,
  /** A table's deck sits this far under the lip (m). */
  deck: 0.3,
  /** Where the sweet spot is: this far below the lip (m). A step-down's is further. */
  tableDrop: 0.5,
  stepDrop: 2,
  /** Straight landing past the sweet spot (m), then the compression into the next kick-up over `compress` metres. */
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
  /** Metres of rollover per radian the trail turns down over a crest: about 1.4 v^2 / g at 14 m/s, so the line stays on the ground. */
  rollover: 28,
};

/** Lip slopes under this (from `?tune`, where a slider can reach 0) are raised to it: a flat lip would make the kick-up endless. */
export const MIN_LIP = 0.1;

/** `LINE.lip`, kept to a slope a kick-up can be drawn with: at least `MIN_LIP`, and `MIN_LIP` if it is not a number. */
export const lipSlope = (): number => (Number.isFinite(LINE.lip) ? Math.max(MIN_LIP, LINE.lip) : MIN_LIP);

/** What a jump in the line is. */
export type LineJump = 'table' | 'stepdown' | 'rockroll' | 'skinny';

/** The reference rider: auto-pedal, as the game rides, and no other input. */
const REF = { ...NO_INPUT, pedal: true };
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
 * where it stopped, and a copy of the bike taken as it passed `mark`.
 */
export function probe(p: PathBuilder, from: Bike, mark = Infinity): { flight: Flight | null; bike: Bike; atMark: Bike | null } {
  const lipX = p.x;
  const lipY = p.y;
  const g = new Ground([...p.xs, lipX + 0.5, lipX + 80], [...p.ys, lipY - 1, lipY - 300], p.pits, p.decks, p.rocks);
  const b = from.fork(g);
  // In the air the wheels hang at full travel under the chassis: that is where the ground has to be to meet them.
  const hang = b.tuning.wheelRadius + b.tuning.wheelDrop;
  let ticks = 0;
  let atMark: Bike | null = null;
  while (ticks++ < 120 * 30 && !b.crashed) {
    b.step(REF);
    if (!atMark && b.x >= mark && b.grounded) atMark = b.fork(g);
    if (!b.grounded && b.x >= lipX - 0.6) break;
  }
  if (b.crashed || b.grounded || b.x < lipX - 0.6) return { flight: null, bike: b, atMark };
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
  /** The reference rider as it passed the middle of the last straight landing: where each probe rides on from. */
  #ref: Bike;
  #mark: number;

  /** Starts at the cursor of `p` (which should be on a straight stretch) with the reference rider 4 m back at `speed`. */
  constructor(p: PathBuilder, speed: number, tuning: Tuning = TUNING) {
    this.p = p;
    this.#ref = new Bike(new Ground(p.xs, p.ys, p.pits, p.decks, p.rocks), { ...tuning }, p.x - 4, speed);
    this.#mark = Infinity;
  }

  /** The steep roll-in at the top: onto `LINE.rollIn`, down it, and through a compression to the bottom of the first kick-up. */
  rollIn(): void {
    const p = this.p;
    p.blendTo(6, -LINE.rollIn, p.slope);
    p.line(p.x + LINE.rollInLen, p.y - LINE.rollIn * LINE.rollInLen);
    this.#compress(-LINE.rollIn);
    p.features.push({ kind: 'steep', x0: p.x - LINE.rollInLen - 6 - LINE.compress, x1: p.x });
  }

  /** Ease from slope `m` (downhill, negative) to flat over `LINE.compress` metres: the bottom of a compression. */
  #compress(m: number): void {
    const p = this.p;
    const w = LINE.compress;
    p.spline([[p.x, p.y, m], [p.x + w, p.y + (m * w) / 2, 0]]);
  }

  /** Speed of the reference rider at the bottom the cursor is at; also moves the restart point up to the last landing. */
  #bottomSpeed(): number {
    const r = probe(this.p, this.#ref, this.#mark);
    if (r.bike.crashed) throw new Error(`reference rider crashed (${r.bike.crashCause}) before x=${this.p.x.toFixed(1)}`);
    if (r.atMark) this.#ref = r.atMark;
    return r.flight?.speed ?? r.bike.speed;
  }

  /**
   * One jump from the bottom of a compression: a kick-up sized so the reference rider leaves its lip at about `LINE.lipSpeed`, its
   * flight measured, and a deck and landing drawn under that flight, onto a straight downslope and the next compression.
   */
  jump(kind: LineJump): void {
    const p = this.p;
    const g = this.#ref.tuning.gravity;
    const lip = lipSlope();
    if (kind === 'rockroll') {
      // Roll over the top and down a face of bare rock into the compression; the kick-up is rock too.
      const top = p.x;
      p.line(p.x + 3, p.y);
      this.face(-LINE.rockFace, LINE.rockLen);
      p.rocks.push({ x0: top + 2, x1: p.x });
    }
    const face0 = p.x - LINE.compress - LINE.rockLen;
    const vb = this.#bottomSpeed();
    const rise = Math.min(LINE.maxRise, Math.max(LINE.minRise, (vb * vb - LINE.lipSpeed * LINE.lipSpeed) / (2 * g)));
    const x0 = p.x;
    const y0 = p.y;
    const wl = (2 * rise) / lip;
    if (kind === 'skinny') {
      // A plank kicker on stilts: the deck rises off the bottom on the same curve, over dirt that stays low under it.
      const xs: number[] = [];
      const ys: number[] = [];
      for (let i = 0; i <= Math.ceil(wl / 0.25); i++) {
        const u = Math.min(wl, i * 0.25);
        xs.push(x0 + u);
        ys.push(y0 + (lip / (2 * wl)) * u * u);
      }
      p.decks.push({ xs, ys });
      p.line(x0 + 1, y0 - 0.6);
      p.line(x0 + wl, y0 - 0.6);
      // The probe needs the cursor at the lip: ride it on a copy whose last point is the deck's end.
      p.xs.push(x0 + wl + 0.01);
      p.ys.push(y0 + rise);
    } else {
      p.spline([[x0, y0, 0], [x0 + wl, y0 + rise, lip]]);
    }
    const lipX = p.x;
    const lipY = p.y;
    if (kind === 'rockroll') p.rocks.push({ x0, x1: lipX });
    const { flight, bike } = probe(p, this.#ref);
    if (!flight) throw new Error(`reference rider did not leave the lip at x=${lipX.toFixed(1)}: from ${this.#ref.x.toFixed(1)} at ${this.#ref.speed.toFixed(1)}, ended at ${bike.x.toFixed(1)} going ${bike.speed.toFixed(1)}${bike.crashed ? `, crashed (${bike.crashCause})` : ''}, bottom ${vb.toFixed(1)}, rise ${rise.toFixed(1)}`);
    this.flights.push(flight);
    if (kind === 'skinny') {
      // Back to the ditch under the deck's end.
      p.xs.pop();
      p.ys.pop();
    }

    const drop = kind === 'stepdown' ? LINE.stepDrop : LINE.tableDrop;
    const xs = fallen(flight, drop);
    const deckY = lipY - LINE.deck;
    // Where the landing surface (the flight less `clear`) comes down to deck height: the knuckle.
    let knuckle = lipX + 1.2;
    while (knuckle < xs && along(flight, knuckle).y - LINE.clear > deckY + 0.01) knuckle += 0.25;
    if (kind === 'skinny') {
      // The dirt comes up under the plank's end to the table's deck: short off the plank, you case the deck as on any table.
      p.line(lipX + 0.5, deckY);
      if (knuckle > p.x) p.line(knuckle, deckY - 0.02 * (knuckle - p.x));
    } else {
      // Backside of the lip, then the table's deck to the knuckle.
      p.spline([[lipX, lipY, lip], [lipX + 1.2, deckY, 0]]);
      if (knuckle > p.x) p.line(knuckle, deckY - 0.02 * (knuckle - p.x));
    }
    let x: number;
    // The landing: under the flight to the sweet spot, then straight on its tangent.
    for (x = knuckle + 0.25; x < xs; x += 0.25) p.line(x, along(flight, x).y - LINE.clear);
    const { y: ys, m } = along(flight, xs);
    p.line(xs, ys - LINE.clear);
    p.line(xs + LINE.landLen, ys - LINE.clear + m * LINE.landLen);
    this.#mark = xs + LINE.landLen / 2;
    this.#compress(m);
    const zone = kind === 'rockroll' ? { x0: face0, x1: x0 } : { x0: knuckle, x1: xs + LINE.landLen };
    p.features.push({ kind, x0: kind === 'rockroll' ? face0 - 5 : x0, x1: p.x, lip: lipX, speed: flight.speed, zone });
  }

  /**
   * A flatter stretch with a berm, where the line turns and sheds the speed a jump set built, then a steep face back down into the
   * next compression.
   */
  berm(len = LINE.bermLen, slope = -LINE.bermGrade): void {
    const p = this.p;
    const x0 = p.x;
    p.spline([[x0, p.y, 0], [x0 + 5, p.y + slope * 2.5, slope]]);
    p.line(p.x + len, p.y + slope * len);
    const lip = p.x;
    this.face(-LINE.face, LINE.faceLen, slope);
    p.features.push({ kind: 'berm', x0, x1: p.x, lip });
  }

  /** Roll over onto a face of slope `m` (downhill, negative), down `len` metres of it, and through a compression to flat. */
  face(m: number, len: number, from = 0): void {
    const p = this.p;
    // A rollover tight enough to throw a rider at line speed into the air would land them flat in the compression: keep its radius
    // over about v^2 / g.
    p.blendTo(Math.max(5, LINE.rollover * Math.abs(Math.atan(m) - Math.atan(from))), m, from);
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
 * reference rider starts the roll-in at `speed`.
 */
export function aLineRun(p: PathBuilder, sets: LineJump[][], speed: number, endSlope: number): LineRun {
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
