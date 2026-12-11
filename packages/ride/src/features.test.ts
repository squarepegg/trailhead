import { describe, expect, it } from 'vitest';
import { NO_INPUT, type Controls } from './bike.ts';
import { expertBot } from './bots.ts';
import * as C from './chunks.ts';
import { GRADE, SECTION_GRADE } from './course.ts';
import { Ground, PathBuilder, WALL, type Feature } from './ground.ts';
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

/** Rides it from 14 m before the feature at `v`. `ctl` picks the controls each tick; `watch` sees the run after each tick. */
function ride(chunk: (p: PathBuilder) => void, v: number, ctl: (r: Run, f: Feature) => Partial<Controls> = () => ({}), watch: (r: Run, f: Feature) => void = () => {}, grade = 0.18) {
  const { c, feature } = course(chunk, grade);
  const r = new Run(c, undefined, feature.x0 - 14, v);
  for (let i = 0; i < 120 * 20 && !r.over && r.crashes === 0; i++) {
    r.step({ ...NO_INPUT, ...ctl(r, feature) });
    watch(r, feature);
  }
  return { r, feature };
}

/** Load for the 3 m before a lip, let go at it. */
const pop = (r: Run, f: Feature) => ({ pump: f.lip !== undefined && f.lip - r.bike.x > 0 && f.lip - r.bike.x < 3 });

describe('a step-up', () => {
  it('lands higher than its lip', () => {
    const { ground, feature } = course(C.stepUp);
    const lip = ground.height(feature.lip!);
    expect(ground.height(feature.lip! + C.SHAPE.stepUpLand)).toBeGreaterThan(lip + 2);
  });

  it('pays STEPPED UP for popping the lip and landing clean on top', () => {
    const full = ride(C.stepUp, 15, pop).r;
    expect(full.crashes).toBe(0);
    expect(full.moves.count.stepup).toBe(1);
    expect(full.moves.points).toBe(MOVES.stepup);
  });

  it('pays nothing for rolling it without a pop, or for coming up short on its face', () => {
    const rolled = ride(C.stepUp, 15).r;
    expect(rolled.crashes).toBe(0);
    expect(rolled.moves.count.stepup).toBe(0);
    const short = ride(C.stepUp, 9, pop).r;
    expect(short.crashes).toBe(0);
    expect(short.moves.count.stepup).toBe(0);
    // Loading and holding it through takeoff is not a pop: letting go is what pushes you up.
    const held = ride(C.stepUp, 15, (r, f) => ({ pump: f.lip! - r.bike.x < 3 && r.bike.x < f.lip! + 3 })).r;
    expect(held.crashes).toBe(0);
    expect(held.moves.count.stepup).toBe(0);
  });
});

describe('a step-down', () => {
  it('lands well below its lip, on a steep landing', () => {
    const { ground, feature } = course(C.stepDown);
    const z = (feature.zone!.x0 + feature.zone!.x1) / 2;
    expect(ground.height(z)).toBeLessThan(ground.height(feature.lip!) - 3);
    expect(ground.slope(z)).toBeLessThan(-0.5);
  });

  it('pays SENT DEEP for a clean landing in the sweet spot, and nothing for landing short', () => {
    const deep = ride(C.stepDown, 15, pop).r;
    expect(deep.crashes).toBe(0);
    expect(deep.moves.count.stepdown).toBe(1);
    const short = ride(C.stepDown, 8).r;
    expect(short.crashes).toBe(0);
    expect(short.moves.count.stepdown).toBe(0);
  });

  it('pays once: a second clean landing in the same sweet spot pays nothing until a crash resets it', () => {
    const { c, feature } = course(C.stepDown);
    const at = (feature.zone!.x0 + feature.zone!.x1) / 2;
    const bike = { x: at, ext: 0, grounded: true, holdingWall: false, landings: 0, last: { clean: true, x: at } };
    const m = new MoveTracker();
    const land = () => {
      bike.landings++;
      m.update((c as { features: Feature[] }).features, bike as never, NO_INPUT);
    };
    land();
    land();
    expect(m.count.stepdown).toBe(1);
    m.reset();
    land();
    expect(m.count.stepdown).toBe(2);
  });
});

describe('a rock roll', () => {
  it('is a steep face of bare rock, steeper than any drop-in', () => {
    const { ground, feature } = course(C.rockRoll);
    const mid = (feature.zone!.x0 + feature.zone!.x1) / 2 + 1;
    expect(ground.onRock(mid)).toBe(true);
    expect(ground.slope(mid)).toBeLessThan(-0.6);
  });

  it('pays COMMITTED for rolling the face without the brake, and nothing if you brake on it', () => {
    const rolled = ride(C.rockRoll, 12).r;
    expect(rolled.crashes).toBe(0);
    expect(rolled.moves.count.rockroll).toBe(1);
    const braked = ride(C.rockRoll, 12, (r, f) => ({ brake: r.bike.x > f.zone!.x0 && r.bike.x < f.zone!.x1 })).r;
    expect(braked.crashes).toBe(0);
    expect(braked.moves.count.rockroll).toBe(0);
  });

  it('pays nothing for flying over the face: at 16 m/s you clear it without touching the rock', () => {
    let on = 0;
    const flown = ride(C.rockRoll, 16, () => ({}), (r, f) => {
      if (r.bike.x > f.zone!.x0 && r.bike.x < f.zone!.x1 && r.bike.surface === 'rock') on++;
    }).r;
    expect(flown.crashes).toBe(0);
    expect(on).toBe(0);
    expect(flown.moves.count.rockroll).toBe(0);
  });

  it('a crash on the tick you finish the face pays nothing', () => {
    const { c, feature } = course(C.rockRoll);
    const r = new Run(c, undefined, feature.x0 - 14, 12);
    const step = r.bike.step.bind(r.bike);
    // Crash the bike on the very tick it crosses the end of the face.
    r.bike.step = (ctl) => {
      const before = r.bike.x;
      step(ctl);
      if (before < feature.zone!.x1 && r.bike.x >= feature.zone!.x1) r.bike.crashed = true;
    };
    for (let i = 0; i < 120 * 10 && r.crashes === 0; i++) r.step(NO_INPUT);
    expect(r.crashes).toBe(1);
    expect(r.moves.count.rockroll).toBe(0);
    expect(r.moves.points).toBe(0);
  });

  it('brakes barely bite on it: braking down the face still ends faster than it started', () => {
    let top = 0;
    let bottom = 0;
    ride(C.rockRoll, 10, (r, f) => ({ brake: r.bike.x > f.zone!.x0 && r.bike.x < f.zone!.x1 }), (r, f) => {
      if (!top && r.bike.x >= f.zone!.x0) top = r.bike.speed;
      if (!bottom && r.bike.x >= f.zone!.x1) bottom = r.bike.speed;
    });
    expect(bottom).toBeGreaterThan(top);
  });
});

describe('a wallride', () => {
  /** Height of the rider over the dirt at the middle of the wall, the share of the wall ridden in the air, and whether it paid. */
  const middle = (v: number) => {
    let over = -Infinity;
    let air = 0;
    let ticks = 0;
    const { r } = ride(C.wallride, v, () => ({}), (run, f) => {
      const x = (f.zone!.x0 + f.zone!.x1) / 2;
      if (over === -Infinity && run.bike.x >= x) over = run.bike.y - run.course.ground.height(run.bike.x);
      if (run.bike.x >= f.zone!.x0 && run.bike.x < f.zone!.x1) {
        ticks++;
        if (!run.bike.grounded) air++;
      }
    });
    return { over, air: air / ticks, r };
  };

  it('holds a rider above the stick speed all the way over its top, and pays WALLRIDE', () => {
    for (const v of [12, 15, 18]) {
      const { over, r } = middle(v);
      expect(r.crashes, `${v}`).toBe(0);
      // On the wall: about the wall's height plus the rider's own (0.7 m) over the dirt.
      expect(over, `${v}`).toBeGreaterThan(C.SHAPE.wallHeight + 0.4);
      expect(over, `${v}`).toBeLessThan(C.SHAPE.wallHeight + 1.2);
      expect(r.moves.count.wallride, `${v}`).toBe(1);
      expect(middle(v).air, `${v}`).toBeLessThan(0.05);
    }
  });

  it('it is the pull that holds you: with no pull a fast rider is thrown off the top', () => {
    const pull = WALL.pull;
    WALL.pull = 0;
    try {
      const { air, r } = middle(18);
      expect(air).toBeGreaterThan(0.15);
      expect(r.moves.count.wallride).toBe(0);
    } finally {
      WALL.pull = pull;
    }
  });

  it('a rider below the stick speed slides off onto the dirt under it, unhurt, and is not paid', () => {
    const { over, r } = middle(8);
    expect(r.crashes).toBe(0);
    expect(over).toBeLessThan(1.2);
    expect(r.moves.count.wallride).toBe(0);
  });

  it('once you slide off, the wall does not take you back, even when you are fast again', () => {
    const { c, feature } = course(C.wallride);
    const r = new Run(c, undefined, feature.x0 + 4, 8);
    // Slide off near its start, then pedal on under it.
    let fastUnder = 0;
    for (let i = 0; i < 120 * 6 && r.bike.x < feature.zone!.x1; i++) {
      r.step({ ...NO_INPUT, pedal: true });
      if (r.bike.x > feature.x0 + 8) {
        expect(r.bike.holdingWall).toBe(false);
        if (r.bike.speed >= WALL.stickSpeed) fastUnder++;
      }
    }
    expect(r.crashes).toBe(0);
    // It really got fast again while still under the wall, so the wall had its chance to take the rider back.
    expect(fastUnder).toBeGreaterThan(60);
  });
});

/** Every baseline a course can use, as in chunks.test.ts: the old fixed one, and each run grade with each section's offset. */
const GRADES = [...new Set([-C.S0, ...Object.values(GRADE).flatMap((g) => [g, ...Object.values(SECTION_GRADE).map((o) => Math.round((g + o) * 1000) / 1000)])])].sort((a, b) => a - b);

describe('the expert survives every stage (c) feature, on every section grade, at 10 to 17 m/s in 0.1 m/s steps', () => {
  const FEATURES: [string, (p: PathBuilder) => void][] = [['stepUp', C.stepUp], ['stepDown', C.stepDown], ['rockRoll', C.rockRoll], ['wallride', C.wallride]];
  for (const [name, chunk] of FEATURES) {
    it(name, () => {
      const crashes: string[] = [];
      for (const g of GRADES) {
        const { c, feature } = course(chunk, g);
        for (let i = 0; i <= 70; i++) {
          const v = 10 + i / 10;
          const r = new Run(c, undefined, feature.x0 - 14, v);
          const bot = expertBot({ pumpTerrain: true, pop: true }, -g);
          for (let t = 0; t < 120 * 20 && !r.over && r.crashes === 0; t++) r.step(bot(r));
          if (r.crashes) crashes.push(`${Math.round(g * 100)}% at ${v.toFixed(1)}`);
        }
      }
      expect(crashes).toEqual([]);
    }, 60_000);
  }
});
