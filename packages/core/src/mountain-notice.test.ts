import { expect, it } from 'vitest';
import { memoryStorage } from './health.ts';
import { LIVING_SURVEY_KEY, type LivingTrail } from './living-snapshot.ts';
import {
  isMountainNoticeRoute, mountainNoticeReportQuery, mountainNoticeRideQuery, readMountainNotice, selectMountainNotice, TRAILHEAD_SURVEY_ID,
} from './mountain-notice.ts';
import { DAY_MS } from './trail.ts';

const now = Date.UTC(2026, 11, 25);
const baseline = {
  id: TRAILHEAD_SURVEY_ID, owner: 'squarepegg', repo: 'trailhead', created: Date.UTC(2026, 11, 5),
  pushed: now - DAY_MS, surveyed: now, restored: false, commits: 120, merges: 1, contributors: ['squarepegg'],
  release: null, race: false, descent: 'lines', prs: [{ number: 46, merged: now - DAY_MS }],
} satisfies LivingTrail;

it('pins the selected observation and jump across ride and report URLs after a later survey', () => {
  const store = memoryStorage();
  for (const number of [1, 44, 46, 950, 12345, Number.MAX_SAFE_INTEGER]) {
    const observed: LivingTrail = { ...baseline, prs: [{ number, merged: baseline.pushed }], release: { id: 70, tag: 'été-𝟚' } };
    const later = { ...observed, surveyed: now + DAY_MS, prs: [{ number: number === 46 ? 47 : 46, merged: now }] };
    store.setItem(LIVING_SURVEY_KEY, JSON.stringify([{ trail: later, best: null }, { trail: observed, best: null }]));
    const selected = selectMountainNotice(store, now);
    expect(selected).toMatchObject({ kind: 'merge', trail: observed, pr: number, landmark: expect.stringMatching(`^PR #${number} · `) });
    const ride = new URLSearchParams(mountainNoticeRideQuery(selected));
    const report = new URLSearchParams(mountainNoticeReportQuery(selected));
    report.set('from', 'board');
    report.set('embed', 'village');
    expect(selectMountainNotice(store, later.surveyed).token).not.toBe(selected.token);
    expect(readMountainNotice(report, now + 30 * DAY_MS)).toEqual(selected);
    expect(readMountainNotice(ride, now)).toEqual(selected);
    expect(readMountainNotice(ride, now - 1)).toBeUndefined();
  }
});

it('uses the same bundled quiet line when local observation is unusable', () => {
  const quiet = selectMountainNotice(undefined, now);
  expect(quiet).toMatchObject({ kind: 'bridge', landmark: 'The broken bridge', trail: { repo: 'event-flow' } });
  const store = memoryStorage();
  for (const raw of ['not-json', '[null]', 'x'.repeat(32_769), ...[
    { ...baseline, prs: [{ number: 46, merged: now + 10 }] },
    { ...baseline, prs: [{ number: 46, merged: now - 8 * DAY_MS }] },
    { ...baseline, id: baseline.id + 1 },
    { ...baseline, owner: 'attacker' },
  ].map(trail => JSON.stringify([{ trail, best: null }]))]) {
    store.setItem(LIVING_SURVEY_KEY, raw);
    expect(selectMountainNotice(store, now)).toEqual(quiet);
  }
  expect(selectMountainNotice({ ...store, getItem: () => { throw new Error('access denied'); } }, now)).toEqual(quiet);
  expect(readMountainNotice(new URLSearchParams(mountainNoticeRideQuery(quiet)))).toEqual(quiet);
});

it('does not interpret a corrupt, ambiguous or scoped-away token as another notice', () => {
  const quiet = selectMountainNotice(undefined, now);
  const query = mountainNoticeReportQuery(quiet);
  const forged = new URLSearchParams({
    user: 'squarepegg', repo: 'trailhead',
    notice: 'v1.' + btoa(JSON.stringify({ ...baseline, descent: 'spillway' })).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, ''),
  });
  expect(isMountainNoticeRoute(new URLSearchParams('?user=squarepegg&repo=other&repo=trailhead&notice=invalid'))).toBe(true);
  for (const params of [forged, ...[
    query + '&demo', query + '&notice=invalid', query + '&user=squarepegg', query + '&repo=event-flow',
    query.replace('user=squarepegg', 'user=other'), query.replace('repo=event-flow', 'repo=trailhead'),
    query.replace('repo=event-flow', 'repo=streaming-ops'), '?user=squarepegg&repo=trailhead&notice=v1.____',
    '?user=squarepegg&repo=trailhead&notice=v1.' + 'a'.repeat(6145),
  ].map(search => new URLSearchParams(search))]) expect(readMountainNotice(params)).toBeUndefined();
});
