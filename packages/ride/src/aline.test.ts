import { describe, expect, it } from 'vitest';
import { Bike, NO_INPUT, TUNING, type Tuning } from './bike.ts';
import { aLineRun, aLineSets, LIMITS, LINE, LINE_JUMPS, LineBuilder, MIN_LIP } from './aline.ts';
import { Ground, PathBuilder } from './ground.ts';

/** A hot, fresh A-Line (three sets: tables, step-downs, a rock roll and a skinny) after 20 m on an 18% run. */
function build() {
  const p = new PathBuilder(-0.18);
  p.line(20, -20 * 0.18);
  const run = aLineRun(p, aLineSets(3, true, true), 12, -0.18);
  return { p, run, g: new Ground(p.xs, p.ys, p.pits, p.decks, p.rocks, p.cases) };
}
const { p, run, g } = build();

/** Ride from x = 10 at `v` holding pedal (as the game does), and log every air over 0.3 s and the hardest touchdown. */
function ride(v: number, tuning: Partial<Tuning> = {}) {
  const b = new Bike(g, { ...TUNING, ...tuning }, 10, v);
  const airs: { from: number; time: number }[] = [];
  let air = 0;
  let from = 0;
  let impact = 0;
  for (let t = 0; b.x < g.length - 5 && !b.crashed && t < 120 * 240; t++) {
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
  it('builds the sets it is given, a berm and rollers between sets, a speed berm wherever it comes in too fast, and is the same every time', () => {
    const sets = aLineSets(3, true, true);
    expect(run.jumps).toEqual(sets.flat());
    const kinds = p.features.filter((f) => f.kind !== 'steep').map((f) => f.kind);
    expect(kinds.filter((k) => (LINE_JUMPS as readonly string[]).includes(k))).toEqual(sets.flat());
    // Between sets: a berm, then the rollers. Before any jump: at most one berm (a speed berm), never two in a row.
    const between = kinds.map((k, i) => (k === 'rollers' && kinds[i - 1] !== 'rollers' ? kinds[i - 1] : null)).filter((k) => k !== null);
    expect(between).toEqual(sets.slice(1).map(() => 'berm'));
    expect(kinds.some((k, i) => k === 'berm' && kinds[i + 1] === 'berm')).toBe(false);
    expect(build().p.ys).toEqual(p.ys);
  });

  it('is steep for real: a 55% roll-in, 33 degree kick-ups, and an average grade of 18 to 45%', () => {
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
    // The game's air drag is about twice a real rider's, the line runs down its own fall line between features, and every landing
    // runs long and deep enough for riders 2.5 m/s over the reference, so the line drops more than A-Line's 11%: about 40% here.
    const avg = (g.height(20) - g.height(run.runOutAt)) / (run.runOutAt - 20);
    expect(avg).toBeGreaterThan(0.18);
    expect(avg).toBeLessThan(0.45);
  });

  it('draws each landing under the slow end of its speed window, rounded off the deck, and never steeper than maxLand', () => {
    expect(run.flights).toHaveLength(run.jumps.length);
    for (const f of p.features.filter((k) => k.lip !== undefined && k.kind !== 'berm')) {
      const z = f.zone!;
      const from = f.kind === 'rockroll' ? p.cases.find((c) => c.x0 === f.lip)!.x1 : z.x0;
      const to = f.kind === 'rockroll' ? f.x1 - LINE.compress : z.x1;
      let worst = 0;
      for (let x = from; x < to; x += 0.1) {
        expect(g.slope(x), `${f.kind} at ${x.toFixed(1)}`).toBeGreaterThan(-LINE.maxLand - 0.05);
        // No break sharper than 12 degrees over 0.2 m: the knuckle is rounded.
        worst = Math.max(worst, Math.abs(Math.atan(g.slope(x + 0.1)) - Math.atan(g.slope(x - 0.1))));
      }
      expect(worst, `${f.kind} at ${f.lip!.toFixed(0)}`).toBeLessThan(0.21);
      // The deck to the knuckle is a case: landing there is never clean.
      expect(g.casedAt(f.lip! + 1)).toBe(true);
      expect(g.casedAt(from + 0.5)).toBe(false);
    }
  });

  it('a rider leaving any lip from 1 m/s slower to 2.5 m/s faster than the reference lands on the slope, clean, well short of a bail', () => {
    // Ride the reference to each lip, then fly a copy of it off the lip faster or slower and see where and how it lands.
    const b = new Bike(g, { ...TUNING }, 10, 12);
    const pedal = { ...NO_INPUT, pedal: true };
    for (const f of run.flights) {
      while (b.x < f.lipX - 0.6 || b.grounded) b.step(pedal);
      for (const dv of [-LINE.short, -0.5, 0, 1, 2, LINE.long]) {
        const c = b.fork(g);
        const k = (c.speed + dv) / c.speed;
        c.vx *= k;
        c.vy *= k;
        const n = c.landings;
        let impact = 0;
        while (c.landings === n && !c.crashed && c.x < f.lipX + 80) {
          c.step(pedal);
          if (c.grounded) impact = Math.max(impact, c.impact);
        }
        const at = `off ${f.lipX.toFixed(0)} at ${dv >= 0 ? '+' : ''}${dv} m/s`;
        expect(c.crashed, at).toBe(false);
        expect(c.last?.cased, at).toBeUndefined();
        expect(c.last?.clean, at).toBe(true);
        // The reference lands at about 5 to 7 m/s into the slope (faster lips fly further and land harder); the window's ends at most
        // about 9 (a bail is 12.5).
        expect(impact, at).toBeLessThan(dv === 0 ? 7 : 9.5);
      }
      while (!b.grounded) b.step(pedal);
    }
  });

  it('a rider who comes up short cases the deck: the landing counts, but never clean', () => {
    const f = run.flights[0]!;
    const b = new Bike(g, { ...TUNING }, 10, 12);
    while (b.x < f.lipX - 0.6 || b.grounded) b.step({ ...NO_INPUT, pedal: true });
    b.vx *= 0.7;
    b.vy *= 0.7;
    const n = b.landings;
    while (b.landings === n && !b.crashed) b.step({ ...NO_INPUT, pedal: true });
    expect(b.last?.cased).toBe(true);
    expect(b.last?.clean).toBe(false);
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
    expect(r.impact).toBeLessThan(7);
  });

  it('a rider off the reference (entering at 6 to 14 m/s, or with air drag 17% either way) still gets down without a crash', () => {
    for (const v of [6, 8, 10, 14]) expect(ride(v).finished, `${v} m/s`).toBe(true);
    for (const airDrag of [0.5, 0.7]) expect(ride(12, { airDrag }).finished, `drag ${airDrag}`).toBe(true);
  });

  it('a rider far over the window (5 m/s over the reference off a lip) overshoots the landing and crashes', () => {
    const f = run.flights[0]!;
    const b = new Bike(g, { ...TUNING }, 10, 12);
    while (b.x < f.lipX - 0.6 || b.grounded) b.step({ ...NO_INPUT, pedal: true });
    const k = (b.speed + 5) / b.speed;
    b.vx *= k;
    b.vy *= k;
    for (let t = 0; t < 120 * 6 && !b.crashed; t++) b.step({ ...NO_INPUT, pedal: true });
    expect(b.crashed).toBe(true);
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
          // A rock roll's feature starts above its face, so it also spans the face, the compression and a run-up of up to 80 m.
          const before = f.kind === 'rockroll' ? 5 + LINE.rockLen + LINE.compress + 80 : 0;
          expect(f.lip! - f.x0).toBeLessThanOrEqual((2 * LINE.maxRise) / MIN_LIP + 20 + before);
        }
      }
    } finally {
      LINE.lip = saved;
    }
  });

  it('any one LINE value at either end of its limits still builds a whole line', () => {
    const saved = { ...LINE };
    try {
      for (const k of Object.keys(LIMITS) as (keyof typeof LINE)[]) {
        for (const v of LIMITS[k]) {
          Object.assign(LINE, saved, { [k]: v });
          const p = new PathBuilder(-0.18);
          p.line(20, -20 * 0.18);
          const run = aLineRun(p, aLineSets(3, true, true), 12, -0.18);
          expect(run.flights.length, `${k} = ${v}`).toBe(run.jumps.length);
        }
      }
    } finally {
      Object.assign(LINE, saved);
    }
  }, 120_000);

  it('sizes the kick-up with the reference rider’s gravity, not the default', () => {
    // At 8 m/s² the rise over the fall line falls inside its limits, and differs from what 9.81 would give by over half a metre. A kick-up
    // of rise h curving from the fall line f up to the lip slope l climbs h (l + f) / (l - f) above where it started.
    const gravity = 8;
    const fall = -LINE.fall;
    const p = new PathBuilder(fall);
    p.line(20, 20 * fall);
    const L = new LineBuilder(p, 12, { ...TUNING, gravity });
    L.rollIn();
    L.jump('table');
    const k = p.features.find((f) => f.kind === 'table')!;
    const ground = new Ground(p.xs, p.ys, p.pits, p.decks, p.rocks);
    const b = new Bike(ground, { ...TUNING, gravity }, 16, 12);
    while (b.x < k.x0) b.step({ ...NO_INPUT, pedal: true });
    const lift = (LINE.lip + fall) / (LINE.lip - fall);
    const want = (b.speed ** 2 - LINE.lipSpeed ** 2) / (2 * gravity) / lift;
    expect(want).toBeGreaterThan(Math.max(LINE.minRise, (LINE.minKick * (LINE.lip - fall)) / 2));
    expect(want).toBeLessThan(LINE.maxRise);
    const rise = ground.height(k.lip!) - (ground.height(k.x0) + fall * (k.lip! - k.x0));
    expect(rise).toBeCloseTo(want, 0);
  });
});
