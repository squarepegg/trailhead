import type { Summary } from './stats.ts';

/**
 * The skill ladder: on every trail a better rider must score more. Each rung is a pair of personas; the first must out-score the
 * second (strictly) on a trail where they both ran. A rung is broken by the game, not by the baseline, so this holds however the
 * baseline moves.
 */
export const RUNGS: readonly { better: string; worse: string }[] = [
  { better: 'expert', worse: 'coast' },
  { better: 'trickster', worse: 'player' },
];

/**
 * Known breaks, `trail:better>worse`: findings the game has today, so the gate can go green and still catch every new one. An entry
 * that no longer breaks is reported as stale, so fixing the game forces the list to shrink. Empty today.
 */
export const KNOWN_BREAKS: ReadonlySet<string> = new Set();

/**
 * Rungs that do not apply on a trail, `trail:better>worse`, and why. Unlike a known break these are permanent.
 *
 * duffman:trickster>player: Duffman is roots, chutes and a rock face with one bridge drop, too short in the air for a trick, so the
 * trickster has nothing to add to the player and scores the same, give or take the player's pump into that drop.
 */
export const EXEMPT: ReadonlySet<string> = new Set(['duffman:trickster>player']);

export interface LadderResult {
  /** Rungs broken that are not in `KNOWN_BREAKS`. */
  broken: string[];
  /** `KNOWN_BREAKS` entries that hold now (or whose trail did not run). */
  stale: string[];
  /** Known breaks still broken, for the record. */
  known: string[];
}

export function ladder(s: Summary): LadderResult {
  const trails = [...new Set(Object.keys(s.personas).map((k) => k.split(':')[0]!))];
  const broken: string[] = [];
  const known: string[] = [];
  const seen = new Set<string>();
  for (const t of trails) {
    for (const { better, worse } of RUNGS) {
      const b = s.personas[`${t}:${better}`];
      const w = s.personas[`${t}:${worse}`];
      if (!b || !w) continue;
      const id = `${t}:${better}>${worse}`;
      if (EXEMPT.has(id)) continue;
      seen.add(id);
      if (b.score > w.score) continue;
      const line = `${id}: ${better} scored ${b.score}, ${worse} ${w.score}`;
      (KNOWN_BREAKS.has(id) ? known : broken).push(line);
    }
  }
  const stale = [...KNOWN_BREAKS].filter((id) => seen.has(id) && !known.some((l) => l.startsWith(`${id}:`)));
  return { broken, stale, known };
}
