import { describe, expect, it } from 'vitest';
import { Digest } from './digest.ts';
import * as F from './fmath.ts';

/**
 * Inputs over the ranges the sim uses and far past them, plus random bit patterns (NaNs, subnormals, huge). The same in every engine:
 * the magnitudes come from `F.exp`, not `10 **`, because `**` with a fractional power is the engine's own (Node 22 and Node 24 differ).
 */
function inputs(n: number, seed: number): number[] {
  let s = seed;
  const rnd = () => {
    s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x297a2d39) >>> 0;
    return s / 2 ** 32;
  };
  const f = new Float64Array(1);
  const u = new Uint32Array(f.buffer);
  const out: number[] = [0, -0, 1, -1, Infinity, -Infinity, NaN, Math.PI, -Math.PI, Math.PI / 2, 5e-324, 709.78, -745.2, 2 ** 52];
  for (let i = 0; i < n; i++) {
    const k = i % 3;
    if (k === 0) out.push((rnd() - 0.5) * F.exp((rnd() * 12 - 6) * Math.LN10));
    else if (k === 1) out.push((rnd() - 0.5) * 8);
    else {
      u[0] = (rnd() * 2 ** 32) >>> 0;
      u[1] = (rnd() * 2 ** 32) >>> 0;
      out.push(f[0]!);
    }
  }
  return out;
}

/** Past 2^19 * pi/2, `F.sin` and `F.cos` hand over to the engine's Math (the sim never gets there), so the hash leaves those out. */
function engineTrig(x: number): boolean {
  const f = new Float64Array([x]);
  const ix = new Uint32Array(f.buffer)[1]! & 0x7fffffff;
  return ix > 0x413921fb && ix < 0x7ff00000;
}

/** A NaN's payload bits are the engine's to choose, so every NaN hashes the same. */
function put(d: Digest, v: number): void {
  if (Number.isNaN(v)) d.bool(false);
  else d.num(v);
}

const ONE = { sin: Math.sin, cos: Math.cos, atan: Math.atan, exp: Math.exp, log: Math.log, log2: Math.log2 } as const;

describe('fmath', () => {
  const xs = inputs(60000, 7);
  const ys = inputs(60000, 11);

  it("gives Node's V8 Math to the last bit (both are fdlibm), so recordings made before it still replay", () => {
    for (const name of Object.keys(ONE) as (keyof typeof ONE)[]) {
      const bad = xs.filter((x) => !Object.is(F[name](x), ONE[name](x)));
      expect(bad.slice(0, 3), `${name} differs from Math.${name}`).toEqual([]);
    }
    const bad = xs.map((x, i) => [ys[i]!, x] as const).filter(([y, x]) => !Object.is(F.atan2(y, x), Math.atan2(y, x)));
    expect(bad.slice(0, 3), 'atan2 differs from Math.atan2').toEqual([]);
    const badH = xs.map((x, i) => [x, ys[i]!] as const).filter(([x, y]) => !Object.is(F.hypot(x, y), Math.hypot(x, y)));
    expect(badH.slice(0, 3), 'hypot differs from Math.hypot').toEqual([]);
  });

  it('gives the same bits as when it was written (whatever this engine Math does)', () => {
    const d = new Digest();
    for (const name of Object.keys(ONE) as (keyof typeof ONE)[]) {
      for (const x of xs) if (!((name === 'sin' || name === 'cos') && engineTrig(x))) put(d, F[name](x));
    }
    for (let i = 0; i < xs.length; i++) put(d, F.atan2(ys[i]!, xs[i]!));
    expect(d.hex()).toBe('601d9bc6440bea6c');
    const h = new Digest();
    for (let i = 0; i < xs.length; i++) put(h, F.hypot(xs[i]!, ys[i]!));
    expect(h.hex()).toBe('9466da9d66d17229');
  });
});
