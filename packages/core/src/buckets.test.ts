import { describe, expect, it } from 'vitest';
import { fromBuckets, toBuckets } from './buckets.ts';
import { DAY_MS, heatAt } from './trail.ts';

const H = 3_600_000;

describe('buckets', () => {
  it('sums activity within an hour and keeps hours apart, sorted', () => {
    const b = toBuckets([
      { ts: 5 * H + 10, weight: 3 },
      { ts: 2 * H, weight: 1 },
      { ts: 5 * H + 59 * 60_000, weight: 0.3 },
    ]);
    expect(b).toEqual([
      { hour: 2, weight: 1 },
      { hour: 5, weight: 3.3 },
    ]);
  });

  it('preserves total weight and heat to within an hour of decay', () => {
    const activity = Array.from({ length: 200 }, (_, i) => ({ ts: i * 37 * 60_000, weight: i % 3 === 0 ? 3 : 0.3 }));
    const now = 10 * DAY_MS;
    const direct = heatAt(activity, now, 4);
    const viaBuckets = heatAt(fromBuckets(toBuckets(activity)), now, 4);
    expect(viaBuckets).toBeGreaterThanOrEqual(direct);
    expect(viaBuckets / direct).toBeLessThan(2 ** (1 / 24 / 4) + 1e-9); // < one hour of decay
  });
});
