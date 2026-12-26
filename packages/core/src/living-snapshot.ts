import type { Health } from './condition.ts';
import type { StorageLike } from './health.ts';

/** Only public counters and labels cross the recording boundary. Never store API
 * responses (commit bodies, emails, URLs) or fetch anything during playback. */
export interface LivingTrail {
  id: number;
  owner: string;
  repo: string;
  created: number;
  pushed: number;
  surveyed: number;
  restored: boolean;
  commits: number;
  merges: number;
  contributors: string[];
  release: { id: number; tag: string } | null;
  race: boolean;
  health?: Health;
  /** Oldest first. Absent on older recordings and dashboard previews. */
  prs?: { number: number; merged: number }[];
  edition?: 'preview';
  demo?: true;
  /** Built by the descent generator. Older surveys keep the ground they were recorded on. */
  descent?: true | 'lines' | 'spillway';
}

const LOGIN = /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i;
const RIDER = /^[a-z\d][a-z\d_-]{0,99}(?:\[bot\])?$/i;
const REPO = /^(?!\.{1,2}$)[a-z\d._-]{1,100}$/i;
const TAG = /^[\p{L}\p{M}\p{N}._+@#/-]{1,48}$/u;
const COUNT = 1_000_000_000;
const GRID = 5;
export const TABLES = 6;
const WORKFLOW = /^[\p{L}\p{M}\p{N} ._+@#/:(),-]{1,64}$/u;
const SHA = /^[a-z\d._-]{0,64}$/i;
const STATES = { passed: true, failed: true, pending: true, none: true };
const FIELDS: Record<keyof LivingTrail, true> = {
  id: true, owner: true, repo: true, created: true, pushed: true, surveyed: true, restored: true, commits: true,
  merges: true, contributors: true, release: true, race: true, health: true, prs: true, edition: true, demo: true, descent: true,
};
const HEALTH_FIELDS: Record<keyof Health, true> = {
  pushedAt: true, ci: true, release: true, checkedAt: true, releaseCheckedAt: true, openPrs: true,
};

function number(x: unknown, min = 0, max = COUNT): x is number {
  return typeof x === 'number' && Number.isSafeInteger(x) && x >= min && x <= max;
}
function id(x: unknown): x is number { return number(x, 1, Number.MAX_SAFE_INTEGER); }
function text(x: unknown, pattern: RegExp): x is string { return typeof x === 'string' && pattern.test(x); }
function object(x: unknown): x is Record<string, unknown> {
  return x !== null && typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype;
}
function timestamp(x: unknown): x is number { return number(x, 1, 8_640_000_000_000_000); }

/** Also used to validate fresh responses before they become playable observations. */
export const surveyInput = { number, id, text, object, timestamp, LOGIN, RIDER, REPO, TAG, GRID };

function validHealth(h: unknown): h is Health {
  if (!object(h) || Object.keys(h).some(k => !Object.hasOwn(HEALTH_FIELDS, k)) || !(h.pushedAt === null || timestamp(h.pushedAt))
    || 'openPrs' in h && !number(h.openPrs, 0, 100) || 'checkedAt' in h && !timestamp(h.checkedAt)
    || 'releaseCheckedAt' in h && !timestamp(h.releaseCheckedAt)) return false;
  const r = h.release;
  if ('release' in h && (!object(r) || Object.keys(r).length !== 2 || !text(r.tag, TAG) || !timestamp(r.at))) return false;
  if ('ci' in h) {
    const c = h.ci;
    if (!object(c) || Object.keys(c).length !== 4 || typeof c.state !== 'string' || !Object.hasOwn(STATES, c.state)
      || !timestamp(c.at) || !text(c.sha, SHA) || !Array.isArray(c.failed) || c.failed.length > GRID) return false;
    for (const name of c.failed) if (!text(name, WORKFLOW)) return false;
  }
  return true;
}

/** The cached input is not trusted, and demo times may have fractional milliseconds.
 * Keep only the bounded, public details needed for the sign and its condition. */
export function recordedHealth(h: Health): Health {
  const out: Health = { pushedAt: h.pushedAt === null ? null : Math.trunc(h.pushedAt) };
  const ci = h.ci;
  if (ci && typeof ci.state === 'string' && Object.hasOwn(STATES, ci.state) && timestamp(ci.at)) {
    const failed: string[] = [];
    if (Array.isArray(ci.failed)) for (const name of ci.failed) {
      if (text(name, WORKFLOW)) failed.push(name);
      if (failed.length === GRID) break;
    }
    out.ci = { state: ci.state, at: ci.at, sha: text(ci.sha, SHA) ? ci.sha : '', failed };
  }
  if (number(h.openPrs)) out.openPrs = Math.min(h.openPrs, 100);
  if (timestamp(h.checkedAt)) out.checkedAt = h.checkedAt;
  if (timestamp(h.releaseCheckedAt)) out.releaseCheckedAt = h.releaseCheckedAt;
  if (h.release && timestamp(h.release.at) && text(h.release.tag, TAG)) out.release = { tag: h.release.tag, at: h.release.at };
  return out;
}

export function validSnapshot(x: unknown): x is LivingTrail {
  if (!object(x) || Object.keys(x).some(k => !Object.hasOwn(FIELDS, k)) || !id(x.id) || !text(x.owner, LOGIN) || !text(x.repo, REPO)
    || !timestamp(x.created) || !timestamp(x.pushed) || !timestamp(x.surveyed) || typeof x.restored !== 'boolean'
    || !number(x.commits) || !number(x.merges) || typeof x.race !== 'boolean') return false;
  const riders = x.contributors;
  if (!Array.isArray(riders) || riders.length > GRID || new Set(riders).size !== riders.length) return false;
  for (const name of riders) if (!text(name, RIDER)) return false;
  if ('health' in x && !validHealth(x.health)) return false;
  if ('edition' in x && (x.edition !== 'preview' || !x.health || x.commits || x.merges || riders.length)) return false;
  if ('demo' in x && (x.demo !== true || x.owner !== 'demo' || x.edition !== 'preview')) return false;
  if ('descent' in x && ((x.descent !== true && x.descent !== 'lines' && x.descent !== 'spillway') || !x.prs)) return false;
  if ('prs' in x) {
    if (!Array.isArray(x.prs) || x.prs.length !== Math.min(x.merges, TABLES)) return false;
    const seen = new Set<number>();
    let last = 0;
    for (const pr of x.prs) {
      if (!object(pr) || Object.keys(pr).length !== 2 || !id(pr.number) || seen.has(pr.number)
        || !timestamp(pr.merged) || pr.merged < last) return false;
      seen.add(pr.number);
      last = pr.merged;
    }
  }
  const r = x.release;
  return r === null ? !x.race : object(r) && Object.keys(r).length === 2 && id(r.id) && text(r.tag, TAG);
}

export const LIVING_SURVEY_KEY = 'trailhead.living.v1';
export const LIVING_SURVEY_CAPACITY = 12;
export type LivingSurveyEntry = { trail: LivingTrail; best: number | null };

export function readLivingSurveys(store: StorageLike | undefined): LivingSurveyEntry[] {
  try {
    const raw = store?.getItem(LIVING_SURVEY_KEY);
    if (!raw || raw.length > 32_768) return [];
    const rows: unknown = JSON.parse(raw);
    if (!Array.isArray(rows) || rows.length > LIVING_SURVEY_CAPACITY) return [];
    return rows.filter((row): row is LivingSurveyEntry => object(row) && validSnapshot(row.trail) && !row.trail.race &&
      (row.best === null || typeof row.best === 'number' && Number.isFinite(row.best) && row.best > 0));
  } catch { return []; }
}
