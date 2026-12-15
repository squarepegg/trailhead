import type { Summary } from './stats.ts';

/**
 * The skill ladder: on every trail a better rider must score more. Each rung is a pair of personas; the first must out-score the
 * second (strictly) on a trail where they both ran. A rung is broken by the game, not by the baseline, so this holds however the
 * baseline moves.
 */
export const RUNGS: readonly { better: string; worse: string }[] = [
  { better: 'expert', worse: 'coast' },
  { better: 'trickster', worse: 'player' },
  // Skills only add: a rider who also does tricks, or also pops lips and logs, must not score less than the same rider without.
  { better: 'skills/tricks', worse: 'skills/none' },
  { better: 'skills/pop', worse: 'skills/none' },
];

/**
 * Known breaks, `trail:better>worse`: findings the game has today, so the gate can go green and still catch every new one. An entry
 * that no longer breaks is reported as stale, so fixing the game forces the list to shrink. 
 */
export const KNOWN_BREAKS: ReadonlySet<string> = new Set([
  // Coasting out-scores the expert on the repo courses (39877 vs 38681 on demo+0d): the accidental air and combo of a coaster pays more
  // than the expert's clean, slower line there.
  'demo+0d:expert>coast',
  'demo+10d:expert>coast',
  'demo+120d:expert>coast',
  // Popping lips and logs costs points on Crabapple and the repo courses (2584 without it, 2394 with it, on Crabapple): a bot or scoring
  // problem to look at, since a skill should never pay less.
  'crabapple:skills/pop>skills/none',
  'demo+0d:skills/pop>skills/none',
  'demo+10d:skills/pop>skills/none',
  'demo+120d:skills/pop>skills/none',
]);

/**
 * Rungs that do not apply on a trail, `trail:better>worse`, and why. Unlike a known break these are permanent.
 *
 * duffman:trickster>player: Duffman is roots, chutes and a rock face with one bridge drop, too short in the air for a trick, so the
 * trickster has nothing to add to the player and scores the same, give or take the player's pump into that drop. The same for
 * `skills/tricks` against `skills/none` there: no air, nothing to do tricks in.
 */
export const EXEMPT: ReadonlySet<string> = new Set(['duffman:trickster>player', 'duffman:skills/tricks>skills/none']);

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
