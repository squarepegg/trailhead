import { DAY_MS } from './trail.ts';

/**
 * How healthy a repo is, as the condition of its trail (docs/TRAIL-CONDITIONS.md). Stage says how active a repo is; this says how healthy.
 * The dashboard, the module and the game all call `conditionOf`, so they agree.
 */
export type Condition = 'closed' | 'race' | 'building' | 'overgrown' | 'open';

/** Most urgent first: the order `conditionOf` tests them in. */
export const CONDITION_ORDER: readonly Condition[] = ['closed', 'race', 'building', 'overgrown', 'open'];

/** What is known about a repo's health. Every field is optional except `pushedAt`: no data is Open, never Closed. */
export interface Health {
  /** The repo's `pushed_at`; null for an empty repo, which is never Overgrown. */
  pushedAt: number | null;
  /** The latest push-triggered Actions run of each workflow on the default branch's head commit, when last checked (`at`). */
  ci?: { state: 'passed' | 'failed' | 'pending' | 'none'; failed: string[]; sha: string; at: number };
  /** Open, non-draft PRs by people (not bots). 100 means 100 or more. As of `checkedAt`. */
  openPrs?: number;
  /** The newest release. */
  release?: { tag: string; at: number };
  /** When the PR count was last checked. */
  checkedAt?: number;
  /** When the releases list was last asked for, so it is asked at most once a day. */
  releaseCheckedAt?: number;
}

export interface ConditionConfig {
  /** A release this recent makes it race day. */
  raceDays: number;
  /** No push for this long and the trail is overgrown. The same 60 days as the pub and the game's `MAP.dormantDays`. */
  quietDays: number;
  /** A CI result or a PR count older than this is unknown, so it no longer counts. */
  staleMs: number;
}

export const CONDITIONS: ConditionConfig = { raceDays: 7, quietDays: 60, staleMs: DAY_MS };

/** The condition of a repo's trail at `now`. First match wins: closed, race day, under construction, overgrown, open. */
export function conditionOf(health: Health | undefined, now: number, cfg: ConditionConfig = CONDITIONS): Condition {
  if (!health) return 'open';
  const fresh = (at: number | undefined) => at !== undefined && now - at <= cfg.staleMs;
  if (health.ci?.state === 'failed' && fresh(health.ci.at)) return 'closed';
  if (health.release && now - health.release.at <= cfg.raceDays * DAY_MS) return 'race';
  if ((health.openPrs ?? 0) > 0 && fresh(health.checkedAt)) return 'building';
  if (health.pushedAt !== null && now - health.pushedAt >= cfg.quietDays * DAY_MS) return 'overgrown';
  return 'open';
}

/**
 * What one fetch learned. A field left out was not fetched (or the fetch failed). `release` is a release seen in the events feed: the
 * newer of it and the cached one wins. `latestRelease` is the releases list's answer, which is the truth and replaces the cached one:
 * null when the repo has none, an older tag when the newest was deleted.
 */
export type HealthUpdate = Partial<Health> & { latestRelease?: Health['release'] | null };

/**
 * Fold a fetch into what was known. A field the fetch didn't get keeps its previous value. A pending CI result keeps the previous one
 * (Closed stays Closed until a newer run passes), and so does an empty one after an earlier check found runs: the new head simply hasn't
 * started yet. An empty one with no earlier runs means the repo has no push CI. Results older than a day are dropped, which makes them
 * unknown, so the repo is Open.
 */
export function mergeHealth(previous: Health | undefined, fetched: HealthUpdate, now: number, cfg: ConditionConfig = CONDITIONS): Health {
  const out: Health = { pushedAt: fetched.pushedAt !== undefined ? fetched.pushedAt : (previous?.pushedAt ?? null) };
  let ci = fetched.ci ?? previous?.ci;
  if (fetched.ci?.state === 'pending' && previous?.ci) ci = previous.ci;
  if (fetched.ci?.state === 'none' && previous?.ci && previous.ci.state !== 'none') ci = previous.ci;
  if (ci) out.ci = ci;
  const openPrs = fetched.openPrs ?? previous?.openPrs;
  if (openPrs !== undefined) out.openPrs = openPrs;
  const checkedAt = fetched.checkedAt ?? previous?.checkedAt;
  if (checkedAt !== undefined) out.checkedAt = checkedAt;
  let release = fetched.latestRelease !== undefined ? (fetched.latestRelease ?? undefined) : previous?.release;
  if (fetched.release) release = newest(fetched.release, release);
  if (release) out.release = release;
  const releaseCheckedAt = fetched.releaseCheckedAt ?? previous?.releaseCheckedAt;
  if (releaseCheckedAt !== undefined) out.releaseCheckedAt = releaseCheckedAt;
  // Stale results are unknown.
  if (out.ci && now - out.ci.at > cfg.staleMs) delete out.ci;
  if (out.checkedAt !== undefined && now - out.checkedAt > cfg.staleMs) {
    delete out.openPrs;
    delete out.checkedAt;
  }
  return out;
}

function newest(a: NonNullable<Health['release']>, b: Health['release']): Health['release'] {
  return b && b.at > a.at ? b : a;
}

/** A condition in a few words, with its detail: "closed · CI: build", "race day · v1.2.0", "under construction · 3 PRs", "overgrown". '' when open. */
export function conditionText(condition: Condition | undefined, health: Health | undefined): string {
  switch (condition) {
    case 'closed': {
      const failed = health?.ci?.failed ?? [];
      return failed.length ? `closed · CI: ${failed.join(', ')}` : 'closed';
    }
    case 'race':
      return health?.release ? `race day · ${health.release.tag}` : 'race day';
    case 'building': {
      const n = health?.openPrs ?? 0;
      return `under construction · ${prCount(n)}`;
    }
    case 'overgrown':
      return 'overgrown';
    default:
      return '';
  }
}

/** "1 PR", "3 PRs", "100+ PRs". */
export function prCount(n: number): string {
  return n >= 100 ? '100+ PRs' : n === 1 ? '1 PR' : `${n} PRs`;
}
