import { describe, expect, it } from 'vitest';
import { proximity } from './audio.ts';

describe('proximity', () => {
  it('is full at and inside near, silent at and beyond far', () => {
    expect(proximity(0, 5, 50)).toBe(1);
    expect(proximity(5, 5, 50)).toBe(1);
    expect(proximity(50, 5, 50)).toBe(0);
    expect(proximity(500, 5, 50)).toBe(0);
  });

  it('falls steadily with distance', () => {
    const levels = [5, 15, 25, 35, 45].map((d) => proximity(d, 5, 50));
    expect(levels).toEqual([...levels].sort((a, b) => b - a));
    expect(levels[2]).toBeGreaterThan(0);
    expect(levels[2]).toBeLessThan(1);
  });
});
