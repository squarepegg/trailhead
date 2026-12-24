import type { LivingTrail } from './living-data.ts';

/** The two repos on `descent.ts` so far: one that ships daily and one untouched since 2020. Add a repo here to give it a descent. */
const SURVEYED = Date.UTC(2026, 11, 23, 17);
const PAIR: LivingTrail[] = [
  { id: 320196204, owner: 'squarepegg', repo: 'event-flow', created: Date.UTC(2020, 11, 10, 7, 40, 8), pushed: Date.UTC(2020, 11, 10, 7, 41, 16),
    surveyed: SURVEYED, restored: false, commits: 2, merges: 0, contributors: [], release: null, race: false,
    health: { pushedAt: Date.UTC(2020, 11, 10, 7, 41, 16) }, prs: [], descent: 'lines' },
  { id: 1484228853, owner: 'squarepegg', repo: 'trailhead', created: Date.UTC(2026, 11, 5, 2, 40, 32), pushed: Date.UTC(2026, 11, 23, 16, 5, 41),
    surveyed: SURVEYED, restored: false, commits: 113, merges: 43, contributors: ['squarepegg'], release: null, race: false,
    health: { pushedAt: Date.UTC(2026, 11, 23, 16, 5, 41) }, descent: 'lines',
    prs: [[38, Date.UTC(2026, 11, 20, 4, 26, 52)], [39, Date.UTC(2026, 11, 22, 20, 56, 20)], [40, Date.UTC(2026, 11, 22, 22, 47, 14)],
      [41, Date.UTC(2026, 11, 22, 23, 35, 36)], [42, Date.UTC(2026, 11, 23, 2, 31, 25)], [44, Date.UTC(2026, 11, 23, 16, 5, 41)]]
      .map(([number, merged]) => ({ number: number!, merged: merged! })) },
];

/** The survey shipped with the game: what a phone rides when GitHub is out of reach, and the mark of a repo that gets a descent. */
export function shippedSurvey(owner: string, repo: string): LivingTrail | undefined {
  const key = `${owner}/${repo}`.toLowerCase();
  return PAIR.find(t => `${t.owner}/${t.repo}` === key);
}
