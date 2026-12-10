import { describe, expect, it } from 'vitest';
import { Bike, NO_INPUT, TUNING } from './bike.ts';
import * as C from './chunks.ts';
import { Ground, PathBuilder } from './ground.ts';

function build(chunk: (p: PathBuilder) => void) {
  const p = new PathBuilder(C.S0);
  p.line(30, 30 * C.S0);
  chunk(p);
  C.rollers(p, 1);
  return { ground: new Ground(p.xs, p.ys, p.pits, p.decks), feature: p.features.find((f) => f.lip !== undefined) ?? p.features[0]! };
}

/** A rider who does nothing at all enters the chunk 14 m before it at speed v. */
function ride(chunk: (p: PathBuilder) => void, v: number) {
  const { ground, feature } = build(chunk);
  const b = new Bike(ground, { ...TUNING }, feature.x0 - 14, v);
  let ticks = 0;
  while (b.x < ground.length - 5 && !b.crashed && ticks++ < 120 * 15) b.step(NO_INPUT);
  return { b, ground };
}

const FAIR: [string, (p: PathBuilder) => void, number[]][] = [
  ['kicker', (p) => C.kicker(p), [10, 12, 14, 16]],
  ['drop', C.drop, [10, 12, 14, 16, 18]],
  ['bridge', (p) => C.bridge(p), [10, 12, 14, 18]],
  ['rollers', (p) => C.rollers(p, 3), [8, 12, 16, 20]],
  ['bigDrop', C.bigDrop, [10, 12, 14, 16]],
  ['berm', C.berm, [12, 14, 16]],
  ['skinny', (p) => C.skinny(p), [10, 12, 14, 16]],
  ['whoops', (p) => C.whoops(p), [8, 12, 16]],
  ['logs', (p) => C.logs(p), [8, 12, 16]],
  ['table', C.table, [10, 12, 14, 16, 18]],
  ['steep', (p) => C.steep(p), [8, 12, 16]],
  ['slab', C.slab, [8, 12, 16]],
];

describe('every chunk is fair to a rider who does nothing', () => {
  for (const [name, chunk, speeds] of FAIR) {
    for (const v of speeds) {
      it(`${name} at ${v} m/s: no crash, no sketchy landing, finishes`, () => {
        const { b, ground } = ride(chunk, v);
        expect(b.crashed).toBe(false);
        expect(b.sketchy).toBe(0);
        expect(b.x).toBeGreaterThanOrEqual(ground.length - 5);
      });
    }
  }

  it('jumps really are jumps: a rider carrying speed (and popping the lip) gets real air and a graded clean landing', () => {
    for (const chunk of [C.kicker, C.drop]) {
      const { b } = rideWith((p) => chunk(p), 16, true);
      expect(b.clean).toBeGreaterThanOrEqual(1);
      expect(b.totalAir).toBeGreaterThan(0.6);
    }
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
