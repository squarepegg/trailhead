import { describe, expect, it } from 'vitest';
import { NO_INPUT, type Controls } from './bike.ts';
import { EXPERT, expertBot } from './bots.ts';
import * as C from './chunks.ts';
import { GRADE, SECTION_GRADE } from './course.ts';
import { Ground, PathBuilder, type Feature } from './ground.ts';
import { MOVES, MoveTracker } from './moves.ts';
import { Run } from './run.ts';

/** One feature on a run of `grade`, with run-in and run-out, as a course a `Run` can ride. */
function course(chunk: (p: PathBuilder) => void, grade = 0.18) {
  const p = new PathBuilder(-grade);
  p.line(30, -30 * grade);
  chunk(p);
  C.rollers(p, 1);
  p.line(p.x + 40, p.y - 40 * grade);
  const ground = new Ground(p.xs, p.ys, p.pits, p.decks, p.rocks);
  const feature = p.features.find((f) => f.zone)!;
  return { c: { ground, stretches: [], features: p.features, plan: null, checkpoints: [0] } as never, ground, feature };
}

/** Rides it from 14 m before the feature at `v`, pedalling, with `ctl` on top. Returns the run, the time from the feature's zone to its end, and how much of the zone's second half was ridden on wood. */
function ride(chunk: (p: PathBuilder) => void, v: number, ctl: (r: Run, f: Feature) => Partial<Controls> = () => ({}), grade = 0.18) {
  const { c, feature } = course(chunk, grade);
  const r = new Run(c, undefined, feature.x0 - 14, v);
  const z = feature.zone!;
  let t0 = -1;
  let t1 = -1;
  let wood = 0;
  let ticks = 0;
  for (let i = 0; i < 120 * 20 && !r.over && r.crashes === 0; i++) {
    r.step({ ...NO_INPUT, pedal: true, ...ctl(r, feature) });
    const b = r.bike;
    if (t0 < 0 && b.x >= z.x0) t0 = b.time;
    if (t1 < 0 && b.x >= feature.x1) t1 = b.time;
    if (b.x >= (z.x0 + z.x1) / 2 && b.x < z.x1) {
      ticks++;
      if (b.surface === 'wood') wood++;
    }
  }
  return { r, time: t1 - t0, deck: wood / Math.max(1, ticks) };
}

/** Load for 2.2 m and let go 1 m before the fork's deck starts: the hop onto it. */
const hop = (r: Run, f: Feature) => {
  const d = f.zone!.x0 - r.bike.x;
  return { pump: d > EXPERT.forkRelease && d < EXPERT.forkRelease + EXPERT.forkHold };
};

/** Hold back across the pad's top, letting go for a blink every 1.4 s as the expert does. */
const manual = (r: Run, f: Feature) => {
  const b = r.bike;
  const on = b.x > f.zone!.x0 - EXPERT.manualFrom && b.x < f.zone!.x1 - EXPERT.manualTo;
  return { lean: on && b.time % (EXPERT.manualHold + EXPERT.manualRest) < EXPERT.manualHold ? -1 : 0 } as const;
};

const GRADES = [...new Set([-C.S0, ...Object.values(GRADE).flatMap((g) => [g, ...Object.values(SECTION_GRADE).map((o) => Math.round((g + o) * 1000) / 1000)])])].sort((a, b) => a - b);

describe('a fork', () => {
  it('has a deck over the trail that starts within a hop of it, with the low line in a gully well under it', () => {
    const { ground, feature } = course(C.fork);
    const deck = ground.decks.find((d) => d.hop)!;
    const z = feature.zone!;
    expect(deck.xs[0]).toBeCloseTo(z.x0, 6);
    expect(deck.ys[0]! - ground.height(z.x0)).toBeCloseTo(C.SHAPE.forkHop, 6);
    const mid = (z.x0 + z.x1) / 2;
    const i = deck.xs.findIndex((x) => x >= mid);
    expect(deck.ys[i]! - ground.height(deck.xs[i]!)).toBeGreaterThan(1.4);
  });

  it('a rider who does nothing rides the low line under the deck, through the roots, and on without a crash', () => {
    for (const g of [0.08, 0.18, 0.23]) {
      for (const v of [8, 12, 16, 20]) {
        const { r, deck } = ride(C.fork, v, () => ({}), g);
        expect(r.crashes, `${g} ${v}`).toBe(0);
        expect(deck, `${g} ${v}`).toBe(0);
        expect(r.moves.count.highline, `${g} ${v}`).toBe(0);
      }
    }
  });

  it('a hop onto the deck rides the high line, pays HIGH LINE, and is faster than the low line', () => {
    for (const g of [0.08, 0.18, 0.23]) {
      for (const v of [8, 12, 16, 20]) {
        const low = ride(C.fork, v, () => ({}), g);
        const high = ride(C.fork, v, hop, g);
        expect(high.r.crashes, `${g} ${v}`).toBe(0);
        expect(high.deck, `${g} ${v}`).toBeGreaterThan(0.9);
        expect(high.r.moves.count.highline, `${g} ${v}`).toBe(1);
        expect(high.r.moves.points, `${g} ${v}`).toBe(MOVES.highline);
        expect(high.time, `${g} ${v}`).toBeLessThan(low.time - 0.2);
      }
    }
  });

  it('only the wheels ride its deck: the body passes under it', () => {
    const { ground } = course(C.fork);
    const deck = ground.decks.find((d) => d.hop)!;
    const x = deck.xs[4]!;
    const y = deck.ys[4]! + 0.2;
    expect(ground.nearest(x, y, 0.34)?.qy).toBeCloseTo(deck.ys[4]!, 1);
    expect(ground.nearest(x, y, 0.34, true, true)).toBeNull();
  });
});

describe('a manual pad', () => {
  it('pays MANUAL for riding its top on the back wheel', () => {
    for (const rock of [false, true]) {
      for (const v of [8, 12, 16]) {
        const { r } = ride((p) => C.manualPad(p, rock), v, manual);
        expect(r.crashes, `${rock} ${v}`).toBe(0);
        expect(r.moves.count.manual, `${rock} ${v}`).toBe(1);
        expect(r.moves.points, `${rock} ${v}`).toBe(MOVES.manual);
      }
    }
  });

  it('pays nothing for rolling it, or for a manual held so long that it loops out on the top', () => {
    const rolled = ride(C.manualPad, 12).r;
    expect(rolled.crashes).toBe(0);
    expect(rolled.moves.count.manual).toBe(0);
    // Held from 14 m before the top without a break, the balance point drifts into a loop-out on it.
    const held = ride(C.manualPad, 6, (r, f) => ({ lean: r.bike.x > f.zone!.x0 - 14 && r.bike.x < f.zone!.x1 ? -1 : 0 }), 0.08).r;
    expect(held.crashes).toBe(1);
    expect(held.lastCrash).toBe('loopout');
    expect(held.moves.count.manual).toBe(0);
  });
});

describe('HIGH LINE grading', () => {
  it('pays a touchdown inside the window even when it counts after the rider has passed the window', () => {
    const { c, feature: f } = course(C.fork);
    const features = (c as { features: Feature[] }).features;
    const z = f.zone!;
    const bike = { x: (z.x0 + z.x1) / 2 + 1, ext: 0, grounded: true, surface: 'wood', manualing: false, holdingWall: false, landingPending: false, landings: 0, last: null as { clean: boolean; x: number } | null };
    const m = new MoveTracker();
    const at = (x: number, b: Partial<typeof bike> = {}) => {
      Object.assign(bike, { x }, b);
      m.update(features, bike as never, NO_INPUT);
    };
    for (let x = bike.x; x < z.x1; x += 0.2) at(x);
    at(z.x1 + 0.1, { grounded: false, surface: 'dirt' });
    // Touchdown 5 m past the design landing at 20 m/s: 0.4 s later, when it counts, the rider is 8 m further on.
    at(f.x1 + 5, { grounded: true, landingPending: true });
    at(f.x1 + 12);
    at(f.x1 + 13, { landingPending: false, landings: 1, last: { clean: true, x: f.x1 + 5 } });
    expect(m.count.highline).toBe(1);
    // Past the window with nothing waiting, the attempt is forgotten.
    const late = new MoveTracker();
    Object.assign(bike, { landings: 0, last: null, landingPending: false, surface: 'wood', grounded: true });
    for (let x = (z.x0 + z.x1) / 2 + 1; x < z.x1; x += 0.2) {
      bike.x = x;
      late.update(features, bike as never, NO_INPUT);
    }
    for (const x of [z.x1 + 0.1, f.x1 + 12]) {
      bike.x = x;
      late.update(features, bike as never, NO_INPUT);
    }
    Object.assign(bike, { x: f.x1 + 13, landings: 1, last: { clean: true, x: f.x1 + 5 } });
    late.update(features, bike as never, NO_INPUT);
    expect(late.count.highline).toBe(0);
  });
});

describe('the expert survives forks and manual pads with clean landings, on every section grade, at 10 to 17 m/s in 0.1 m/s steps', () => {
  const FEATURES: [string, (p: PathBuilder) => void, boolean][] = [['fork', C.fork, false], ['fork (tricks)', C.fork, true], ['manualPad', C.manualPad, true], ['manualPad (rock)', (p) => C.manualPad(p, true), true]];
  for (const [name, chunk, tricks] of FEATURES) {
    it(name, () => {
      const crashes: string[] = [];
      for (const g of GRADES) {
        const { c, feature } = course(chunk, g);
        for (let i = 0; i <= 70; i++) {
          const v = 10 + i / 10;
          const r = new Run(c, undefined, feature.x0 - 14, v);
          const bot = expertBot({ pumpTerrain: true, pop: true, tricks }, -g);
          let landings = 0;
          let unclean = 0;
          for (let t = 0; t < 120 * 20 && !r.over && r.crashes === 0; t++) {
            r.step(bot(r));
            if (r.bike.landings !== landings) {
              landings = r.bike.landings;
              if (!r.bike.last!.clean) unclean++;
            }
          }
          if (r.crashes) crashes.push(`${Math.round(g * 100)}% at ${v.toFixed(1)}: ${r.lastCrash}`);
          else if (unclean) crashes.push(`${Math.round(g * 100)}% at ${v.toFixed(1)}: ${unclean} sketchy landing(s)`);
          else if (feature.kind === 'fork' && r.moves.count.highline !== 1) crashes.push(`${Math.round(g * 100)}% at ${v.toFixed(1)}: no high line`);
          else if (feature.kind === 'manual' && r.moves.count.manual !== 1) crashes.push(`${Math.round(g * 100)}% at ${v.toFixed(1)}: no manual`);
        }
      }
      expect(crashes).toEqual([]);
    }, 60_000);
  }
});
