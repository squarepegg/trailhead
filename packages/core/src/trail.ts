import type { Activity, Config, Placement, ProjectInput } from './types.ts';

export const DAY_MS = 86_400_000;

export const DEFAULTS: Config = {
  halfLifeDays: 4,
  summitHeat: 6,
  summitCapacity: 5,
  newDays: 10,
  pubAfterDays: 45,
};

/** Trail progress boundaries: [0, climbEnd) fire road, [climbEnd, summitEnd] viewpoint, then singletrack to the pub at 1. */
export const SEGMENTS = { climbEnd: 0.3, summitEnd: 0.4 } as const;

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

/** Exponentially decayed sum of activity weights. Future timestamps count as "now". */
export function heatAt(activity: readonly Activity[], now: number, halfLifeDays: number): number {
  let heat = 0;
  for (const a of activity) {
    const ageDays = Math.max(0, now - a.ts) / DAY_MS;
    heat += a.weight * 0.5 ** (ageDays / halfLifeDays);
  }
  return heat;
}

export function lastTouched(p: ProjectInput): number {
  let last = p.firstSeen;
  for (const a of p.activity) if (a.ts > last) last = a.ts;
  return last;
}

/**
 * Place every project at once, because summit spots are scarce: only the
 * `summitCapacity` hottest projects at or above `summitHeat` keep one.
 * Result order matches `items`.
 */
export function placeAll(
  items: readonly ProjectInput[],
  now: number,
  cfg: Config = DEFAULTS,
): Placement[] {
  const heats = items.map((p) => heatAt(p.activity, now, cfg.halfLifeDays));

  const summit = heats
    .map((heat, i) => ({ heat, i }))
    .filter((h) => h.heat >= cfg.summitHeat)
    .sort((a, b) => b.heat - a.heat || a.i - b.i)
    .slice(0, cfg.summitCapacity);
  const rankByIndex = new Map(summit.map((h, rank) => [h.i, rank]));

  return items.map((p, i): Placement => {
    const heat = heats[i] ?? 0;
    const rank = rankByIndex.get(i);
    if (rank !== undefined) {
      const span = SEGMENTS.summitEnd - SEGMENTS.climbEnd;
      return { stage: 'summit', heat, progress: SEGMENTS.climbEnd + span * ((rank + 0.5) / cfg.summitCapacity) };
    }

    const ageDays = (now - p.firstSeen) / DAY_MS;
    if (ageDays < cfg.newDays) {
      return { stage: 'climb', heat, progress: SEGMENTS.climbEnd * clamp01(ageDays / cfg.newDays) };
    }

    const idleDays = (now - lastTouched(p)) / DAY_MS;
    if (idleDays >= cfg.pubAfterDays) return { stage: 'pub', heat, progress: 1 };
    return {
      stage: 'descent',
      heat,
      progress: SEGMENTS.summitEnd + (1 - SEGMENTS.summitEnd) * clamp01(idleDays / cfg.pubAfterDays),
    };
  });
}
