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
]);

/**
 * Rungs that do not apply on a trail, `trail:better>worse`, and why. Unlike a known break these are permanent.
 *
 * duffman:trickster>player: Duffman is roots, chutes and a rock face with one bridge drop, too short in the air for a trick, so the
 * trickster has nothing to add to the player and scores the same, give or take the player's pump into that drop. The same for
 * `skills/tricks` against `skills/none` there: no air, nothing to do tricks in. And `skills/pop` against `skills/none`: its one lip is a
 * bridge's drop, which the expert does not pop (popping it crashed), so a pop changes nothing.
 */
export const EXEMPT: ReadonlySet<string> = new Set(['duffman:trickster>player', 'duffman:skills/tricks>skills/none', 'duffman:skills/pop>skills/none']);

export interface LadderResult {
  /** Rungs broken that are not in `KNOWN_BREAKS`. */
  broken: string[];
  /** `KNOWN_BREAKS` entries that hold now (or whose trail did not run). */
  stale: string[];
  /** Known breaks still broken, for the record. */
  known: string[];
}

export function ladder(s: Summary, knownBreaks: ReadonlySet<string> = KNOWN_BREAKS): LadderResult {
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
      (knownBreaks.has(id) ? known : broken).push(line);
    }
  }
  const stale = [...knownBreaks].filter((id) => seen.has(id) && !known.some((l) => l.startsWith(`${id}:`)));
  return { broken, stale, known };
}
