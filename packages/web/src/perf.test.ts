import { describe, expect, it } from 'vitest';
import { summarize } from './perf.ts';

describe('summarize', () => {
  it('is zero for no frames', () => {
    expect(summarize([])).toEqual({ mean: 0, p99: 0 });
  });

  it('reports the mean and the hitch, not just the mean', () => {
    const frames = [...Array(99).fill(16), 100];
    const { mean, p99 } = summarize(frames);
    expect(mean).toBeCloseTo(16.84);
    expect(p99).toBe(100);
  });

  it('does not reorder the caller samples', () => {
    const frames = [30, 10, 20];
    summarize(frames);
    expect(frames).toEqual([30, 10, 20]);
  });
});
