import { describe, expect, it } from 'vitest';
import { Bike, NO_INPUT, TUNING, type Tuning } from './bike.ts';
import { aLineRun, aLineSets, LINE, LineBuilder, MIN_LIP } from './aline.ts';
import { Ground, PathBuilder } from './ground.ts';

/** A hot, fresh A-Line (three sets: tables, step-downs, a rock roll and a skinny) after 20 m on an 18% run. */
function build() {
  const p = new PathBuilder(-0.18);
  p.line(20, -20 * 0.18);
  const run = aLineRun(p, aLineSets(3, true, true), 12, -0.18);
  return { p, run, g: new Ground(p.xs, p.ys, p.pits, p.decks, p.rocks) };
}
const { p, run, g } = build();

/** Ride from x = 10 at `v` holding pedal (as the game does), and log every air over 0.3 s and the hardest touchdown. */
function ride(v: number, tuning: Partial<Tuning> = {}) {
  const b = new Bike(g, { ...TUNING, ...tuning }, 10, v);
  const airs: { from: number; time: number }[] = [];
  let air = 0;
  let from = 0;
  let impact = 0;
  for (let t = 0; b.x < g.length - 5 && !b.crashed && t < 120 * 120; t++) {
    b.step({ ...NO_INPUT, pedal: true });
    if (!b.grounded) {
      if (air === 0) from = b.x;
      air += 1 / 120;
    } else if (air > 0) {
      if (air > 0.3) airs.push({ from, time: air });
      impact = Math.max(impact, b.impact);
      air = 0;
    }
  }
  return { b, airs, impact, finished: !b.crashed && b.x >= g.length - 5 };
}

describe('an A-Line run is a real downhill line', () => {
  it('builds the sets it is given, a berm between sets, and is the same every time', () => {
    expect(run.jumps).toEqual(aLineSets(3, true, true).flat());
    const kinds = p.features.filter((f) => f.kind !== 'steep').map((f) => f.kind);
    expect(kinds).toEqual(aLineSets(3, true, true).flatMap((set, i) => (i > 0 ? ['berm', ...set] : set)));
    expect(build().p.ys).toEqual(p.ys);
  });

  it('is steep for real: a 55% roll-in, 33 degree kick-ups, and an average grade of 12 to 22%', () => {
    let down = 0;
    for (let x = 20; x < run.jumpsAt; x += 0.5) down = Math.min(down, g.slope(x));
    expect(down).toBeCloseTo(-LINE.rollIn, 1);
    for (const f of p.features.filter((f) => f.lip !== undefined && f.kind !== 'berm')) {
      // A skinny's kick-up is its plank.
      const d = f.kind === 'skinny' ? p.decks.find((k) => k.xs[0]! >= f.x0 && k.xs[0]! < f.lip!)! : null;
      const n = d ? d.xs.length - 1 : 0;
      const slope = d ? (d.ys[n]! - d.ys[n - 1]!) / (d.xs[n]! - d.xs[n - 1]!) : g.slope(f.lip! - 0.2);
      expect(slope, f.kind).toBeGreaterThan(0.6);
    }
    // The game's air drag is about twice a real rider's, so the line needs more drop than A-Line's 11% to carry its speed.
    const avg = (g.height(20) - g.height(run.runOutAt)) / (run.runOutAt - 20);
    expect(avg).toBeGreaterThan(0.12);
    expect(avg).toBeLessThan(0.22);
  });

  it('draws each landing under the flight the reference rider flew off its lip, the clearance below it', () => {
    expect(run.flights).toHaveLength(run.jumps.length);
    run.flights.forEach((f, j) => {
      // From the knuckle (where the flight less `clear` comes down to the deck) to the sweet spot, the ground is `clear` under it,
      // within the 0.25 m steps it is drawn in.
      const drop = run.jumps[j] === 'stepdown' ? LINE.stepDrop : LINE.tableDrop;
      const top = f.ys.indexOf(Math.max(...f.ys));
      let n = 0;
      for (let i = top; i < f.ys.length && f.ys[i]! > f.ys[0]! - drop; i++) {
        if (g.slope(f.xs[i]!) > -0.15) continue; // still over the table's deck, which falls 2% to the knuckle
        expect(Math.abs(g.height(f.xs[i]!) - (f.ys[i]! - LINE.clear)), `${run.jumps[j]} at ${f.xs[i]!.toFixed(1)}`).toBeLessThan(0.12);
        n++;
      }
      expect(n).toBeGreaterThan(0);
    });
  });

  it('a rock roll launches off bare rock, and a skinny off the end of a plank above the dirt', () => {
    const rock = p.features.find((f) => f.kind === 'rockroll')!;
    expect(g.onRock(rock.zone!.x0 + 1)).toBe(true);
    const skinny = p.features.find((f) => f.kind === 'skinny')!;
    const deck = p.decks.find((d) => d.xs[0]! >= skinny.x0 && d.xs[0]! < skinny.lip!)!;
    expect(deck.xs[deck.xs.length - 1]!).toBeCloseTo(skinny.lip!, 1);
    expect(deck.ys[deck.ys.length - 1]! - g.height(skinny.lip! - 0.1)).toBeGreaterThan(1);
  });

  it('the reference rider flies every jump for 1.2 s or more and lands each one clean on the downslope', () => {
    const r = ride(12);
    expect(r.finished).toBe(true);
    for (const f of run.flights) {
      const a = r.airs.find((x) => Math.abs(x.from - f.lipX) < 1.5);
      expect(a?.time, `off ${f.lipX.toFixed(0)}`).toBeGreaterThan(1.15);
    }
    expect(Math.max(...r.airs.map((a) => a.time))).toBeGreaterThan(1.6);
    // Every jump, and the crest onto the rock roll's face, which throws a rider at line speed into the air too.
    expect(r.b.clean).toBe(r.airs.length);
    expect(r.airs.length).toBeLessThanOrEqual(run.jumps.length + 1);
    expect(r.b.sketchy).toBe(0);
    expect(r.impact).toBeLessThan(5);
  });

  it('a rider off the reference (entering at 6 to 14 m/s, or with air drag 17% either way) still gets down without a crash', () => {
    for (const v of [6, 8, 10, 14]) expect(ride(v).finished, `${v} m/s`).toBe(true);
    for (const airDrag of [0.5, 0.7]) expect(ride(12, { airDrag }).finished, `drag ${airDrag}`).toBe(true);
  });

  it('a rider who carries 20 m/s into the first jump without braking overshoots it and crashes', () => {
    const r = ride(20);
    expect(r.b.crashed).toBe(true);
    expect(r.b.x).toBeLessThan(run.flights[1]!.lipX);
  });
});

describe('LINE tuning from ?tune', () => {
  it('a lip slope of zero, below zero or not a number still builds a finite line', () => {
    const saved = LINE.lip;
    try {
      for (const lip of [0, -1, Number.NaN]) {
        LINE.lip = lip;
        const p = new PathBuilder(-0.18);
        p.line(20, -20 * 0.18);
        const run = aLineRun(p, aLineSets(1, false, true), 12, -0.18);
        expect(run.flights.length).toBe(run.jumps.length);
        for (const f of p.features.filter((k) => k.lip !== undefined && k.kind !== 'berm')) {
          expect(f.lip! - f.x0).toBeLessThanOrEqual((2 * LINE.maxRise) / MIN_LIP + 20);
        }
      }
    } finally {
      LINE.lip = saved;
    }
  });

  it('sizes the kick-up with the reference rider’s gravity, not the default', () => {
    // At 6 m/s² the rise falls inside its limits, and differs from what 9.81 would give by most of a metre.
    const gravity = 6;
    const p = new PathBuilder(-0.18);
    p.line(20, -20 * 0.18);
    const L = new LineBuilder(p, 12, { ...TUNING, gravity });
    L.rollIn();
    L.jump('table');
    const k = p.features.find((f) => f.kind === 'table')!;
    const ground = new Ground(p.xs, p.ys, p.pits, p.decks, p.rocks);
    const b = new Bike(ground, { ...TUNING, gravity }, 16, 12);
    while (b.x < k.x0) b.step({ ...NO_INPUT, pedal: true });
    const want = (b.speed ** 2 - LINE.lipSpeed ** 2) / (2 * gravity);
    expect(want).toBeGreaterThan(LINE.minRise);
    expect(want).toBeLessThan(LINE.maxRise);
    expect(ground.height(k.lip!) - ground.height(k.x0)).toBeCloseTo(want, 0);
  });
});
