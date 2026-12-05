import { describe, expect, it } from 'vitest';
import { BUDGET_MS, parseTier, pickTier, settingsFor, TIERS } from './tiers.ts';

describe('parseTier', () => {
  it('accepts only the three tier names', () => {
    expect(['low', 'med', 'high', 'ultra', '', null].map(parseTier)).toEqual(['low', 'med', 'high', null, null, null]);
  });
});

describe('pickTier', () => {
  it('gives a faster GPU a tier at least as good as a slower one', () => {
    const rank = { low: 0, med: 1, high: 2 };
    let previous = 3;
    for (const bench of [0.01, 0.1, 0.3, 0.6, 1, 2, 5, 20, Infinity]) {
      const now = rank[pickTier(bench, 1920, 1080, 1)];
      expect(now).toBeLessThanOrEqual(previous);
      previous = now;
    }
  });

  it('falls to low on a GPU that cannot run anything else, and never rejects an instant one', () => {
    expect(pickTier(Infinity, 1920, 1080, 1)).toBe('low');
    expect(pickTier(0.0001, 3840, 2160, 2)).toBe('high');
  });

  it('projects the cost of the window, so a bigger or sharper window gets a lower tier', () => {
    const bench = BUDGET_MS / TIERS.high.cost; // exactly fits high at 1080p, DPR 1
    expect(pickTier(bench, 1920, 1080, 1)).toBe('high');
    expect(pickTier(bench, 1920, 1080, 2)).not.toBe('high');
    expect(pickTier(bench, 3840, 2160, 1)).not.toBe('high');
  });

  it('does not charge for pixels past the tier cap', () => {
    // DPR 3 costs the same as DPR 2 for `high`, which caps at 2.
    expect(pickTier(0.4, 1280, 720, 3)).toBe(pickTier(0.4, 1280, 720, 2));
  });
});

describe('settingsFor', () => {
  it('is the tier as is without overrides', () => {
    const { cost: _cost, ...high } = TIERS.high;
    expect(settingsFor('high', new URLSearchParams())).toEqual(high);
  });

  it('overrides single numbers and flags by name', () => {
    const s = settingsFor('high', new URLSearchParams('trees=0&bloom=0&tilt=1&shadow=0&octaves=1'));
    expect(s).toMatchObject({ trees: 0, bloom: false, tilt: true, shadow: 0, octaves: 1, cover: TIERS.high.cover });
    expect(settingsFor('low', new URLSearchParams('bloom=1')).bloom).toBe(true);
  });
});
