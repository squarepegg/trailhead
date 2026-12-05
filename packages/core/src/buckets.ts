import type { Activity } from './types.ts';

const HOUR_MS = 3_600_000;

/** Activity folded into one weight per UTC hour: compact enough to ship to the database, precise enough for a days-long half-life. */
export interface Bucket {
  /** Hours since the Unix epoch. */
  hour: number;
  weight: number;
}

export function toBuckets(activity: readonly Activity[]): Bucket[] {
  const byHour = new Map<number, number>();
  for (const a of activity) {
    const hour = Math.floor(a.ts / HOUR_MS);
    byHour.set(hour, (byHour.get(hour) ?? 0) + a.weight);
  }
  return [...byHour].map(([hour, weight]) => ({ hour, weight })).sort((a, b) => a.hour - b.hour);
}

/** Each bucket becomes one activity at the end of its hour, so heat never underestimates age by more than an hour. */
export function fromBuckets(buckets: readonly Bucket[]): Activity[] {
  return buckets.map((b) => ({ ts: (b.hour + 1) * HOUR_MS - 1, weight: b.weight }));
}
