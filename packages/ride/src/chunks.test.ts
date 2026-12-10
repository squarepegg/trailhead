import { describe, expect, it } from 'vitest';
import { Bike, NO_INPUT, TUNING } from './bike.ts';
import * as C from './chunks.ts';
import { Ground, PathBuilder } from './ground.ts';

function build(chunk: (p: PathBuilder) => void) {
  const p = new PathBuilder(C.S0);
  p.line(30, 30 * C.S0);
  chunk(p);
  C.rollers(p, 1);
  return { ground: new Ground(p.xs, p.ys, p.pits), feature: p.features.find((f) => f.lip !== undefined) ?? p.features[0]! };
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
  ['gap', C.gap, [14, 16]],
  ['rollers', (p) => C.rollers(p, 3), [8, 12, 16, 20]],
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

  it('jumps really are jumps: a design-speed rider gets real air and a graded clean landing', () => {
    for (const chunk of [C.kicker, C.drop]) {
      const { b } = ride((p) => chunk(p), 14);
      expect(b.clean).toBeGreaterThanOrEqual(1);
      expect(b.totalAir).toBeGreaterThan(0.6);
    }
  });

  it('a gap needs speed: a slow rider does not clear it', () => {
    const slow = ride(C.gap, 8);
    expect(slow.b.crashed || slow.b.x < slow.ground.length - 5).toBe(true);
  });
});
