import { readLivingSurveys, validSnapshot, type LivingTrail } from './living-snapshot.ts';
import type { StorageLike } from './health.ts';
import { repoReportQuery } from './links.ts';
import { DAY_MS } from './trail.ts';
import { hash32 } from './view.ts';

const OWNER = 'squarepegg';
export const TRAILHEAD_SURVEY_ID = 1484228853;
const RECENT_MERGE = 7 * DAY_MS;
const DATE = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
const MERGE_JUMPS = ['Moonshot', 'Crow Flight', 'Rake Face', 'Switch Lip', 'Pine Top', 'Snowcap', 'Skyhook', 'Longshore'];
export const QUIET_DAYS = 60;
export const BRIDGE_LANDMARK = 'The broken bridge';
const BRIDGE_DETAIL = 'Follow the dirt around the broken deck or ride out over the timber.';
export const MOUNTAIN_NOTICE_KIND = { merge: 'Observed merge', bridge: 'Suggested landmark' };
export const MOUNTAIN_NOTICE_REPORT = { merge: 'See the repo change', bridge: 'See the repo' };
const SURVEY_SOURCE = { included: 'Included GitHub survey', saved: 'Saved survey snapshot' };

export const idleDays = (t: LivingTrail) => Math.max(0, Math.floor((t.surveyed - t.pushed) / DAY_MS));
export const isQuiet = (t: LivingTrail) => idleDays(t) >= QUIET_DAYS;
export const descentSeed = (identity: string) => hash32(`descent:${identity}`);
export const descentMergeLabel = (pr: number, key: number) => `PR #${pr} · ${MERGE_JUMPS[key % MERGE_JUMPS.length]}`;

function mergeLandmark(trail: LivingTrail, observedAt: number) {
  const merge = trail.prs?.at(-1);
  if (!merge || isQuiet(trail) || merge.merged > trail.surveyed || observedAt - merge.merged > RECENT_MERGE) return;
  const seed = descentSeed(`${trail.owner}/${trail.repo}`.toLowerCase());
  return {
    pr: merge.number, landmark: descentMergeLabel(merge.number, hash32(`${seed}:${merge.number}`)),
    detail: `Merged ${DATE.format(merge.merged)} UTC`,
  };
}

// This snapshot is part of the quiet link format, even if a later build ships a newer survey.
const QUIET_TOKEN = 'event-flow-2026-12-23-v1';
export const EVENT_FLOW_NOTICE_V1_SURVEY: LivingTrail = {
  id: 320196204, owner: OWNER, repo: 'event-flow', created: Date.UTC(2020, 11, 10, 7, 40, 8), pushed: Date.UTC(2020, 11, 10, 7, 41, 16),
  surveyed: Date.UTC(2026, 11, 23, 17), restored: false, commits: 2, merges: 0, contributors: [], release: null, race: false,
  health: { pushedAt: Date.UTC(2020, 11, 10, 7, 41, 16) }, prs: [], descent: 'lines',
};

export type MountainNotice = { token: string; trail: LivingTrail; landmark: string; detail: string } & (
  { kind: 'merge'; source: 'saved'; pr: number } | { kind: 'bridge'; source: 'included'; pr?: never }
);

const quietNotice: MountainNotice = {
  token: QUIET_TOKEN, trail: EVENT_FLOW_NOTICE_V1_SURVEY, kind: 'bridge', source: 'included',
  landmark: BRIDGE_LANDMARK, detail: BRIDGE_DETAIL,
};
const SNAPSHOT_PREFIX = 'v1.';
const MAX_TOKEN = 6144;

function isTrailheadSurvey(trail: LivingTrail) {
  return trail.id === TRAILHEAD_SURVEY_ID && trail.owner.toLowerCase() === OWNER && trail.repo.toLowerCase() === 'trailhead' &&
    !trail.demo && !trail.edition && !trail.race && trail.created <= trail.pushed && trail.pushed <= trail.surveyed &&
    (trail.prs?.[0]?.merged ?? 0) >= trail.created;
}

/** No request on the landing page: prefer the latest locally observed featured survey,
 * otherwise use the included quiet line. A legacy cached descent is upgraded just as on the Village board. */
export function selectMountainNotice(store: StorageLike | undefined, now = Date.now()): MountainNotice {
  let latest: LivingTrail | undefined;
  for (const { trail } of readLivingSurveys(store)) {
    if ((trail.descent === 'lines' || trail.descent === true) && isTrailheadSurvey(trail) && trail.surveyed <= now &&
      (!latest || trail.surveyed > latest.surveyed)) latest = trail;
  }
  if (!latest) return quietNotice;
  const merge = mergeLandmark(latest, now);
  if (!merge) return quietNotice;
  const trail = latest.descent === 'lines' ? latest : { ...latest, descent: 'lines' as const };
  const bytes = new TextEncoder().encode(JSON.stringify(trail));
  const token = SNAPSHOT_PREFIX + btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  return token.length <= MAX_TOKEN ? { ...merge, token, trail, kind: 'merge', source: 'saved' } : quietNotice;
}

/** Only the two notice trails opt in. Old board/report deep links and other mountains retain their routes. */
export function isMountainNoticeRoute(params: URLSearchParams): boolean {
  if (!params.has('notice') || params.has('demo')) return false;
  const owner = params.get('user');
  return (!owner || owner.toLowerCase() === OWNER) && params.getAll('repo').some(value => {
    const repo = value.toLowerCase();
    return repo === 'trailhead' || repo === 'event-flow';
  });
}

/** Resolve the advertised survey itself, never whatever happens to be saved on the destination. */
export function readMountainNotice(params: URLSearchParams, now = Date.now()): MountainNotice | undefined {
  if (!isMountainNoticeRoute(params) || params.getAll('user').length > 1 ||
    ['repo', 'notice'].some(key => params.getAll(key).length !== 1)) return;
  const token = params.get('notice')!;
  const repo = params.get('repo')!.toLowerCase();
  if (repo === 'event-flow') return token === QUIET_TOKEN ? quietNotice : undefined;
  if (!token.startsWith(SNAPSHOT_PREFIX) || token.length > MAX_TOKEN) return;
  const encoded = token.slice(SNAPSHOT_PREFIX.length);
  if (!/^[a-z\d_-]+$/i.test(encoded)) return;
  try {
    const binary = atob(encoded.replaceAll('-', '+').replaceAll('_', '/'));
    const trail: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, c => c.charCodeAt(0))));
    if (!validSnapshot(trail) || trail.descent !== 'lines' || trail.surveyed > now || !isTrailheadSurvey(trail)) return;
    // Old links stay valid; a merge still has to have been recent when surveyed.
    const merge = mergeLandmark(trail, trail.surveyed);
    if (merge) return { ...merge, token, trail, kind: 'merge', source: 'saved' };
  } catch { /* Malformed or unrecognised snapshot. No other notice can substitute for it. */ }
}

export function mountainNoticeRideQuery(notice: MountainNotice): string {
  return '?' + new URLSearchParams({ user: OWNER, repo: notice.trail.repo.toLowerCase(), notice: notice.token });
}

export function mountainNoticeReportQuery(notice: MountainNotice): string {
  return repoReportQuery({ owner: OWNER, repo: notice.trail.repo.toLowerCase() }) + '&notice=' + encodeURIComponent(notice.token);
}

export function mountainNoticeSource(notice: MountainNotice): string {
  return `${SURVEY_SOURCE[notice.source]} · Surveyed ${DATE.format(notice.trail.surveyed)} UTC`;
}
