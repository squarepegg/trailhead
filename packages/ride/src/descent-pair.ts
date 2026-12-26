import { EVENT_FLOW_NOTICE_V1_SURVEY, TRAILHEAD_SURVEY_ID, type LivingTrail } from '@viz/core';

/** The featured repos that have their own descent. */
const SURVEYED = Date.UTC(2026, 11, 23, 17);
const SURVEYS: LivingTrail[] = [
  EVENT_FLOW_NOTICE_V1_SURVEY,
  { id: TRAILHEAD_SURVEY_ID, owner: 'squarepegg', repo: 'trailhead', created: Date.UTC(2026, 11, 5, 2, 40, 32), pushed: Date.UTC(2026, 11, 23, 16, 5, 41),
    surveyed: SURVEYED, restored: false, commits: 113, merges: 43, contributors: ['squarepegg'], release: null, race: false,
    health: { pushedAt: Date.UTC(2026, 11, 23, 16, 5, 41) }, descent: 'lines',
    prs: [[38, Date.UTC(2026, 11, 20, 4, 26, 52)], [39, Date.UTC(2026, 11, 22, 20, 56, 20)], [40, Date.UTC(2026, 11, 22, 22, 47, 14)],
      [41, Date.UTC(2026, 11, 22, 23, 35, 36)], [42, Date.UTC(2026, 11, 23, 2, 31, 25)], [44, Date.UTC(2026, 11, 23, 16, 5, 41)]]
      .map(([number, merged]) => ({ number: number!, merged: merged! })) },
  { id: 421642414, owner: 'squarepegg', repo: 'streaming-ops', created: Date.UTC(2021, 9, 27, 1, 49, 52), pushed: Date.UTC(2021, 10, 3, 21, 13, 19),
    surveyed: SURVEYED, restored: false, commits: 42, merges: 0, contributors: ['squarepegg'], release: null, race: false,
    health: { pushedAt: Date.UTC(2021, 10, 3, 21, 13, 19) }, prs: [], descent: 'spillway' },
];

/** The survey shipped with the game: what a phone rides when GitHub is out of reach, and the mark of a repo that gets a descent. */
export function shippedSurvey(owner: string, repo: string): LivingTrail | undefined {
  const key = `${owner}/${repo}`.toLowerCase();
  return SURVEYS.find(t => `${t.owner}/${t.repo}` === key);
}
