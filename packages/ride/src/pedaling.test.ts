import { describe, expect, it } from 'vitest';
import { cadenceStrength, PEDAL, Pedaler } from './pedaling.ts';

describe('pedaler', () => {
  it('hold mode never makes strokes (the held pedal flag does the work)', () => {
    const p = new Pedaler();
    expect(p.press('L', 0)).toBe(0);
    expect(p.press('R', 0.3)).toBe(0);
  });

  it('tap mode: every alternation is a full stroke, the same side twice is a fumble, and the next alternation counts again', () => {
    const p = new Pedaler();
    p.mode = 'tap';
    expect(p.press('L', 0)).toBe(1);
    expect(p.press('R', 0.05)).toBe(1);
    expect(p.press('R', 0.1)).toBe(0);
    expect(p.press('L', 0.15)).toBe(1);
  });

  it('cadence mode: the first press is full, a steady rhythm is full, mashing and dawdling are worth less', () => {
    const p = new Pedaler();
    p.mode = 'cadence';
    expect(p.press('L', 0)).toBe(1);
    expect(p.press('R', 0.4)).toBe(1);
    expect(p.press('L', 0.48)).toBeLessThan(0.6);
    expect(p.press('R', 2.2)).toBeLessThan(0.7);
  });

  it('cadence strength rises to the sweet spot, stays full, then falls, and never leaves [minStrength, 1]', () => {
    let prev = -1;
    for (let g = 0; g <= PEDAL.fastest; g += 0.01) {
      const s = cadenceStrength(g);
      expect(s).toBeGreaterThanOrEqual(prev);
      prev = s;
    }
    expect(cadenceStrength((PEDAL.fastest + PEDAL.slowest) / 2)).toBe(1);
    expect(cadenceStrength(PEDAL.slowest + 0.3)).toBeLessThan(1);
    for (const g of [0, 0.01, 0.3, 1, 5, 100]) {
      expect(cadenceStrength(g)).toBeGreaterThanOrEqual(PEDAL.minStrength);
      expect(cadenceStrength(g)).toBeLessThanOrEqual(1);
    }
  });

  it('reset forgets the rhythm', () => {
    const p = new Pedaler();
    p.mode = 'tap';
    p.press('L', 0);
    p.reset();
    expect(p.press('L', 1)).toBe(1);
  });
});
