import { describe, expect, it } from 'vitest';
import { Bike, NO_INPUT, TUNING } from './bike.ts';
import { expertBot } from './bots.ts';
import * as C from './chunks.ts';
import { GRADE } from './course.ts';
import { Ground, PathBuilder } from './ground.ts';
import { Run } from './run.ts';

/** The chunk on a run whose baseline is `slope` (default the old fixed baseline), with run-in and a roller after. */
function build(chunk: (p: PathBuilder) => void, slope = C.S0) {
  const p = new PathBuilder(slope);
  p.line(30, 30 * slope);
  chunk(p);
  C.rollers(p, 1);
  return { ground: new Ground(p.xs, p.ys, p.pits, p.decks, p.rocks), feature: p.features.find((f) => f.lip !== undefined) ?? p.features[0]!, end: p.slope };
}

/** A rider who does nothing at all enters the chunk 14 m before it at speed v. */
function ride(chunk: (p: PathBuilder) => void, v: number, slope = C.S0) {
  const { ground, feature } = build(chunk, slope);
  const b = new Bike(ground, { ...TUNING }, feature.x0 - 14, v);
  let ticks = 0;
  while (b.x < ground.length - 5 && !b.crashed && ticks++ < 120 * 15) b.step(NO_INPUT);
  return { b, ground };
}

/**
 * Entry speeds a rider who does nothing must survive, per chunk. Coasting tops out at 9.8 m/s on the flattest section (a dormant
 * run's pump section, 8%) and 16.9 on the steepest (a tech section, 23%); a long landing (a gap's) can throw a rider into the next feature at up to about 22, which is why gaps are not fair.
 */
const FAIR: [string, (p: PathBuilder) => void, number[]][] = [
  ['kicker', (p) => C.kicker(p), [10, 12, 14, 16, 18, 20]],
  ['drop', C.drop, [10, 12, 14, 16, 18, 20]],
  ['bridge', (p) => C.bridge(p), [11, 12, 14, 16, 18, 20]],
  ['rollers', (p) => C.rollers(p, 3), [8, 12, 16, 20]],
  ['bigDrop', C.bigDrop, [10, 12, 14, 16, 18, 20]],
  ['berm', C.berm, [12, 14, 16, 18, 20]],
  ['skinny', (p) => C.skinny(p), [10, 12, 14, 16, 18]],
  ['whoops', (p) => C.whoops(p), [8, 12, 16, 20]],
  ['logs', (p) => C.logs(p), [8, 12, 15]],
  ['table', C.table, [10, 12, 14, 16, 18, 20]],
  ['steep', (p) => C.steep(p), [8, 12, 16, 20]],
  ['slab', (p) => C.slab(p), [8, 12, 16, 20]],
  ['stepUp', C.stepUp, [10, 12, 14, 16, 18, 20]],
  ['stepDown', C.stepDown, [10, 12, 14, 16, 18, 20]],
  ['rockRoll', C.rockRoll, [8, 10, 12, 14, 16, 18, 20]],
  ['wallride', C.wallride, [8, 10, 12, 14, 16, 18, 20]],
  ['manualPad', C.manualPad, [8, 10, 12, 14, 16, 18, 20]],
  ['manualPad (rock)', (p) => C.manualPad(p, true), [8, 10, 12, 14, 16, 18, 20]],
  ['fork', C.fork, [8, 10, 12, 14, 16, 18, 20]],
];

/** The grades the chunks were designed on (8% to 23%: the section grades of the courses built from them). */
const DESIGN = [0.08, 0.1, 0.12, 0.14, 0.16, 0.18, 0.2, 0.21, 0.23];
/** Chunks a line places on its fall line (`course.ts`): they must also be fair on the fall line of every run that places them. */
const PLACED = new Set(['bridge', 'whoops', 'logs', 'wallride', 'manualPad (rock)', 'fork']);
const FALL_LINES = [GRADE.tech, GRADE.woods, GRADE.dormant];
const GRADES = [...new Set([-C.S0, ...DESIGN, ...FALL_LINES])].sort((a, b) => a - b);

describe('every chunk is fair to a rider who does nothing, on every grade it is built on', () => {
  for (const g of GRADES) {
    for (const [name, chunk, speeds] of FAIR) {
      if (!DESIGN.includes(g) && g !== -C.S0 && !PLACED.has(name)) continue;
      it(`${name} on a ${Math.round(g * 100)}% run at ${speeds.join(', ')} m/s: no crash, no sketchy landing, finishes`, () => {
        for (const v of speeds) {
          const { b, ground } = ride(chunk, v, -g);
          expect({ v, crashed: b.crashed, sketchy: b.sketchy }).toEqual({ v, crashed: false, sketchy: 0 });
          expect(b.x).toBeGreaterThanOrEqual(ground.length - 5);
        }
      });
    }
  }

  it('every chunk ends on the baseline of the run it is built on', () => {
    for (const g of GRADES) {
      for (const [, chunk] of [...FAIR, ['gap', C.gap], ['double', C.double]] as [string, (p: PathBuilder) => void][]) {
        const p = new PathBuilder(-g);
        p.line(30, -30 * g);
        chunk(p);
        const n = p.xs.length;
        // Most chunks end on a curve sampled every 0.25 m that arrives tangent to the baseline, so a plain end
        // chord is off by half a sample of curvature: fit a parabola through the last three points and read its
        // slope at the end. Bridge and logs end on one long straight segment, where the chord is the slope.
        const [x0, x1, x2] = [p.xs[n - 3]!, p.xs[n - 2]!, p.xs[n - 1]!];
        const [y0, y1, y2] = [p.ys[n - 3]!, p.ys[n - 2]!, p.ys[n - 1]!];
        const tangent =
          x2 - x1 > 1
            ? (y2 - y1) / (x2 - x1)
            : (y0 * (x2 - x1)) / ((x0 - x1) * (x0 - x2)) +
              (y1 * (x2 - x0)) / ((x1 - x0) * (x1 - x2)) +
              (y2 * (2 * x2 - x0 - x1)) / ((x2 - x0) * (x2 - x1));
        expect(Math.abs(tangent + g)).toBeLessThan(0.005);
      }
    }
  });

  it('a drop-in can start on one run grade and land on another', () => {
    const p = new PathBuilder(-0.14);
    p.line(30, -30 * 0.14);
    const from = p.slope;
    p.slope = -0.21;
    const k = p.xs.length - 1; // the join: the last run-in point, where the drop-in starts
    C.steep(p, -0.4, 30, 'steep', from);
    const n = p.xs.length;
    // The drop-in's first sample leaves the join on the old run's grade (within half a sample of curvature),
    // not on the new run's -0.21.
    expect(Math.abs((p.ys[k + 1]! - p.ys[k]!) / (p.xs[k + 1]! - p.xs[k]!) + 0.14)).toBeLessThan(0.02);
    expect((p.ys[n - 1]! - p.ys[n - 2]!) / (p.xs[n - 1]! - p.xs[n - 2]!)).toBeCloseTo(-0.21, 2);
  });

  it('jumps really are jumps: a rider carrying speed (and popping the lip) gets real air and a graded clean landing', () => {
    for (const chunk of [C.kicker, C.drop]) {
      const { b } = rideWith((p) => chunk(p), 16, true);
      expect(b.clean).toBeGreaterThanOrEqual(1);
      expect(b.totalAir).toBeGreaterThan(0.6);
    }
  });

  it('a zero or negative ROLL grade or stretch from ?tune leaves rollers at their 12% size', () => {
    const saved = { ...C.ROLL };
    try {
      for (const [grade, stretch] of [[0, 1], [-0.1, 1], [0.12, 0], [0.12, -1]] as const) {
        Object.assign(C.ROLL, { grade, stretch });
        for (const slope of [0, -0.12, -0.23]) expect(C.rollStretch(slope)).toBe(1);
      }
    } finally {
      Object.assign(C.ROLL, saved);
    }
  });

  it('rollers on a steep run throw a rider who does nothing no more than rollers on a 12% run', () => {
    // A rider who does nothing (the game pedals for them, so this one pedals) was in the air for half of every 14 m roller on a 23%
    // run (4 s of every 10): the bike floated from crest to crest. Stretched for the grade, the rollers leave them in the air about as much as at 12%.
    const airShare = (grade: number) => {
      const p = new PathBuilder(-grade);
      p.line(30, -30 * grade);
      C.rollers(p, 6);
      const end = p.x;
      p.line(p.x + 60, p.y - 60 * grade);
      const b = new Bike(new Ground(p.xs, p.ys, p.pits, p.decks, p.rocks), { ...TUNING }, 2, 10);
      let air = 0;
      let ticks = 0;
      while (b.x < 30) b.step({ ...NO_INPUT, pedal: true });
      while (b.x < end && !b.crashed) {
        b.step({ ...NO_INPUT, pedal: true });
        ticks++;
        if (!b.grounded) air++;
      }
      expect(b.crashed).toBe(false);
      return air / ticks;
    };
    const base = airShare(0.12);
    for (const g of [0.15, 0.18, 0.2, 0.23, 0.25]) expect(airShare(g), `${g}`).toBeLessThan(base + 0.05);
  });

  it('hopping logs on a timed pump keeps far more speed than rolling them', () => {
    const { ground, feature } = build((p) => C.logs(p));
    const crests: number[] = [];
    for (let i = 1; i < ground.xs.length - 1; i++) {
      if (ground.ys[i]! > ground.ys[i - 1]! && ground.ys[i + 1]! < ground.ys[i]! && ground.xs[i]! > feature.x0 && ground.xs[i]! < feature.x1) crests.push(ground.xs[i]!);
    }
    expect(crests).toHaveLength(3);
    const speedAfter = (hop: boolean) => {
      const b = new Bike(ground, { ...TUNING }, feature.x0 - 6, 14);
      let ticks = 0;
      while (b.x < feature.x1 && !b.crashed && ticks++ < 120 * 10) {
        // Load for 1.8 m, let go 3 m before each crest.
        const loading = crests.some((x) => x - b.x > 3 && x - b.x < 4.8);
        b.step({ ...NO_INPUT, pedal: true, pump: hop && loading });
      }
      expect(b.crashed).toBe(false);
      return b.speed;
    };
    expect(speedAfter(true)).toBeGreaterThan(speedAfter(false) + 2);
  });
});

/** The expert (pedals, pops lips, hops logs, sheds speed over 17 m/s) enters the chunk 14 m before it at v. */
function rideExpert(chunk: (p: PathBuilder) => void, grade: number, v: number) {
  const p = new PathBuilder(-grade);
  p.line(16, -16 * grade);
  chunk(p);
  C.rollers(p, 2);
  p.line(p.x + 40, p.y - 40 * grade);
  const ground = new Ground(p.xs, p.ys, p.pits, p.decks, p.rocks);
  const course = { ground, stretches: [], features: p.features, plan: null, checkpoints: [0] } as never;
  const r = new Run(course, undefined, 2, v);
  const bot = expertBot({ pumpTerrain: true, pop: true }, -grade);
  for (let i = 0; i < 120 * 20 && !r.over && r.crashes === 0; i++) r.step(bot(r));
  return r;
}

/**
 * Crashes from a pop come in narrow windows (popping a skinny's deck end once crashed at 14.0 m/s on 23% and nowhere near it),
 * so this sweeps entry speed in 0.1 m/s steps across every section grade, up to where the expert starts braking.
 */
describe('the expert survives every feature with a lip or logs, on every section grade, at 10 to 17 m/s', () => {
  // Step-ups, step-downs, rock rolls and walls get the same sweep in features.test.ts, so no one test file runs long enough to stall the test runner.
  const LIPS: [string, (p: PathBuilder) => void][] = [['kicker', (p) => C.kicker(p)], ['drop', C.drop], ['bigDrop', C.bigDrop], ['skinny', (p) => C.skinny(p)], ['table', C.table], ['bridge', (p) => C.bridge(p)], ['berm', C.berm], ['logs', (p) => C.logs(p)]];
  for (const [name, chunk] of LIPS) {
    it(`${name}`, () => {
      const crashes: string[] = [];
      for (const g of GRADES) {
        for (let i = 0; i <= 70; i++) {
          const v = 10 + i / 10;
          if (rideExpert(chunk, g, v).crashes) crashes.push(`${Math.round(g * 100)}% at ${v.toFixed(1)}`);
        }
      }
      expect(crashes).toEqual([]);
    }, 60_000);
  }
});

/** Pedal held; `pop` loads the pump for the 3 m before the lip and lets go at it. */
function rideWith(chunk: (p: PathBuilder) => void, v: number, pop: boolean) {
  const { ground, feature } = build(chunk);
  const b = new Bike(ground, { ...TUNING }, feature.x0 - 14, v);
  let ticks = 0;
  let stalled = 0;
  while (b.x < ground.length - 5 && !b.crashed && ticks++ < 120 * 20) {
    const d = feature.lip! - b.x;
    b.step({ ...NO_INPUT, pedal: true, pump: pop && d > 0 && d < 3 });
    stalled = b.speed < 1.5 && b.x > feature.lip! ? stalled + 1 : 0;
    if (stalled > 240) break;
  }
  return { b, ground, cleared: !b.crashed && b.x >= ground.length - 5 };
}

describe('gaps and doubles have consequences', () => {
  const speeds = (chunk: (p: PathBuilder) => void, vs: number[]) => vs.map((v) => [rideWith(chunk, v, false).cleared, rideWith(chunk, v, true).cleared]);

  it('a gap is cleared with speed, with or without a pop', () => {
    for (const [plain, popped] of speeds(C.gap, [13, 15, 17])) {
      expect(plain).toBe(true);
      expect(popped).toBe(true);
    }
  });

  it('a slow rider falls into a gap and is not carried over', () => {
    for (const v of [8, 10]) {
      const r = rideWith(C.gap, v, false);
      expect(r.cleared).toBe(false);
      expect(r.b.y).toBeLessThan(r.ground.height(r.b.x) + 3);
    }
  });

  it('a double is cleared with speed and lands on the table', () => {
    for (const [plain] of speeds(C.double, [14, 16, 19])) expect(plain).toBe(true);
    const r = rideWith(C.double, 15, false);
    expect(r.b.clean).toBeGreaterThanOrEqual(1);
  });

  it('a rider who is short on a double hits the trough or wall hard: a crash or a stall, never a clean ride on', () => {
    for (const v of [10, 11]) {
      const r = rideWith(C.double, v, false);
      expect(r.cleared).toBe(false);
      expect(r.b.crashed || r.b.speed < 3).toBe(true);
    }
  });

  it('a skinny puts the rider up on a deck, well above the ground under it', () => {
    const { ground, feature } = build((p) => C.skinny(p));
    expect(ground.decks).toHaveLength(1);
    const b = new Bike(ground, { ...TUNING }, feature.x0 - 6, 13);
    const deck = ground.decks[0]!;
    const mid = (deck.xs[0]! + deck.xs[deck.xs.length - 1]!) / 2;
    let ticks = 0;
    let lowest = Infinity;
    while (b.x < deck.xs[deck.xs.length - 1]! - 1 && ticks++ < 120 * 10) {
      b.step(NO_INPUT);
      if (b.x > mid - 3) lowest = Math.min(lowest, b.y - ground.height(b.x));
    }
    // Over the second half of the plank the rider is carried on the deck, not the ground below.
    expect(lowest).toBeGreaterThan(1.8);
    expect(b.crashed).toBe(false);
  });
});
