import { Budget, conditionOf, DAY_MS, durable, hash32, mergeHealth, releaseFrom, type FetchLike, type Health, type ProjectView } from '@viz/core';
import { MAP } from './course.ts';
import { shippedSurvey } from './descent-pair.ts';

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
  /** Built by `descent.ts`. Older surveys keep the ground they were recorded on. */
  descent?: true | 'lines';
}
export type Repository = Pick<LivingTrail, 'id' | 'owner' | 'repo' | 'created' | 'pushed'>;

const IDLE = MAP.dormantDays * DAY_MS;
const LOGIN = /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i;
const RIDER = /^[a-z\d][a-z\d_-]{0,99}(?:\[bot\])?$/i;
const REPO = /^(?!\.{1,2}$)[a-z\d._-]{1,100}$/i;
const TAG = /^[\p{L}\p{M}\p{N}._+@#/-]{1,48}$/u;
const COUNT = 1_000_000_000;
const PAGE_SIZE = 30;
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
function recordedHealth(h: Health): Health {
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
  if ('descent' in x && ((x.descent !== true && x.descent !== 'lines') || !x.prs)) return false;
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

const STATE = { closed: 'Closed', race: 'Race day', building: 'Under construction', overgrown: 'Overgrown', open: 'Open' } as const;

export function trailState(t: LivingTrail) {
  if (t.health || t.prs) return STATE[conditionOf(t.health ?? { pushedAt: t.pushed }, t.surveyed)];
  // Original recordings used the condition to change the physical line.
  if (t.surveyed - t.pushed >= IDLE) return 'Overgrown';
  if (t.restored) return 'Restored';
  return !t.commits || t.surveyed - t.created < 7 * DAY_MS ? 'Under construction' : 'Open';
}

/** No event-to-commit conversion: a view is not a default-branch history.
 * Demo projects have no remote; a local path must never become a public recording. */
export function fromView(v: ProjectView, now: number): LivingTrail {
  const demo = !v.url && v.path === `/demo/${v.name}`;
  const match = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/?$/i.exec(v.url);
  if (!demo && !match) throw new Error('Not a public GitHub trail.');
  const owner = demo ? 'demo' : match![1]!, repo = demo ? v.name : match![2]!;
  const key = demo ? `/demo/${repo}` : `${owner}/${repo}`.toLowerCase();
  const health = recordedHealth(v.health ?? { pushedAt: null });
  const created = Math.trunc(v.firstSeen);
  const t: LivingTrail = {
    id: Number.MAX_SAFE_INTEGER - hash32(key), owner, repo, created, pushed: health.pushedAt ?? created, surveyed: now,
    edition: 'preview', ...(demo ? { demo: true } : {}), health, restored: false, commits: 0, merges: 0, contributors: [],
    release: health.release ? { id: hash32(health.release.tag) + 1, tag: health.release.tag } : null, race: false,
  };
  if (!validSnapshot(t)) throw new Error('Invalid public project view.');
  return t;
}

const badData = () => new Error('GitHub returned incomplete data. Try surveying this trail again later.');
let budget: Budget | undefined;
async function request(path: string, signal: AbortSignal, emptyRepo = false) {
  let send: FetchLike = url => fetch(url, {
    signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', redirect: 'error',
    headers: { accept: 'application/vnd.github+json' },
  });
  if (typeof window !== 'undefined') {
    if (!budget) {
      let storage;
      try { storage = window.localStorage; } catch { /* private browsing */ }
      budget = new Budget(durable(storage));
    }
    if (!budget.allows(1, Date.now())) throw new Error('GitHub public request limit. Retry later.');
    send = budget.wrap(send, Date.now);
  }
  const res = await send(`https://api.github.com/${path}`);
  if (res.status === 403 || res.status === 429) {
    const reset = Number(res.headers?.get('x-ratelimit-reset')) * 1000;
    const when = reset > Date.now() ? ` after ${new Date(reset).toLocaleTimeString()}` : ' later';
    throw new Error(`GitHub limited public requests. Try again${when}.`);
  }
  if (res.status === 404) throw new Error('Not found on public GitHub. Check the username or look for a renamed trail.');
  if (res.status === 204) return { data: [], link: null };
  if (emptyRepo && res.status === 409) {
    const conflict: unknown = await res.json();
    if (object(conflict) && conflict.message === 'Git Repository is empty.') return { data: [], link: null };
  }
  if (!res.ok) throw new Error(`GitHub returned ${res.status}. Could not complete this survey.`);
  const data: unknown = await res.json();
  return { data, link: res.headers?.get('link') ?? null };
}

function repository(x: unknown, owner: string): Repository {
  if (!object(x) || x.private !== false || !id(x.id) || !text(x.name, REPO) || !object(x.owner)
    || !text(x.owner.login, LOGIN) || x.owner.login.toLowerCase() !== owner.toLowerCase()
    || typeof x.created_at !== 'string' || !(x.pushed_at === null || typeof x.pushed_at === 'string')) throw badData();
  const created = Date.parse(x.created_at);
  // A fork can carry an upstream push older than the fork itself.
  const pushed = x.pushed_at === null ? created : Math.max(created, Date.parse(x.pushed_at));
  if (!timestamp(created) || !timestamp(pushed)) throw badData();
  return { owner: x.owner.login, repo: x.name, id: x.id, created, pushed };
}

/** Page on demand: no unbounded owner crawl, and no per-repo calls until selected. */
export async function discover(owner: string, page: number, signal: AbortSignal) {
  if (!LOGIN.test(owner)) throw new Error('Enter a GitHub username, not a URL or token.');
  const { data, link } = await request(`users/${owner}/repos?type=owner&sort=pushed&direction=desc&per_page=${PAGE_SIZE}&page=${page}`, signal);
  if (!Array.isArray(data) || data.length > PAGE_SIZE) throw badData();
  return { repos: data.map(x => repository(x, owner)), more: !!link?.includes('rel="next"') };
}

/** GitHub's last page at one result per page is the default branch commit count. */
function history(data: unknown, link: string | null) {
  if (!Array.isArray(data) || data.length > 1) throw badData();
  if (!data.length) return { commits: 0 };
  const last = link?.match(/<([^>]+)>;\s*rel="last"/);
  const commits = last ? Number(new URL(last[1]!).searchParams.get('page')) : 1;
  const head: unknown = data[0];
  if (!number(commits, 1) || !object(head) || !last && (link || Array.isArray(head.parents) && head.parents.length)) throw badData();
  const author = object(head.author) ? head.author.login : undefined;
  return { commits, author: text(author, RIDER) ? author : undefined };
}

function release(data: unknown) {
  if (!Array.isArray(data) || data.length > 1) throw badData();
  if (!data.length) return null;
  const r: unknown = data[0];
  if (!object(r) || !id(r.id) || r.draft !== false || typeof r.tag_name !== 'string') throw badData();
  // Display a release number if a Git tag cannot safely be used as a trail label.
  return { id: r.id, tag: text(r.tag_name, TAG) ? r.tag_name : `#${r.id}` };
}

/** Search sorts by update, not merge. A late comment can push an old PR to
 * the front. Once the sixth merge is newer than the last update, unseen PRs
 * can't displace it. Otherwise narrow the second (and final) query to contenders. */
async function recentMerges(repo: Repository, signal: AbortSignal) {
  const fullName = `${repo.owner}/${repo.repo}`;
  const query = `repo:${fullName} is:pr is:merged`;
  let merges = 0, since = '';
  for (const size of [PAGE_SIZE, 100]) {
    const { data } = await request(`search/issues?q=${encodeURIComponent(query + since)}&sort=updated&order=desc&per_page=${size}`, signal);
    if (!object(data) || data.incomplete_results !== false || !number(data.total_count)
      || !Array.isArray(data.items) || data.items.length !== Math.min(size, data.total_count)) throw badData();
    if (!since) merges = data.total_count;
    const seen = new Set<number>();
    const candidates = data.items.map((pr: unknown) => {
      if (!object(pr) || !id(pr.number) || seen.has(pr.number) || !object(pr.pull_request) || typeof pr.pull_request.merged_at !== 'string'
        || 'repository_url' in pr && (typeof pr.repository_url !== 'string'
          || pr.repository_url.toLowerCase() !== `https://api.github.com/repos/${fullName}`.toLowerCase())) throw badData();
      const merged = Date.parse(pr.pull_request.merged_at);
      if (!timestamp(merged)) throw badData();
      seen.add(pr.number);
      return { number: pr.number, merged };
    });
    const prs = candidates.sort((a, b) => a.merged - b.merged || a.number - b.number).slice(-TABLES);
    if (data.total_count <= size) return { merges, prs };
    const last: unknown = data.items.at(-1);
    if (!object(last) || typeof last.updated_at !== 'string' || !timestamp(Date.parse(last.updated_at))) throw badData();
    const threshold = prs[0]!.merged;
    if (threshold > Date.parse(last.updated_at)) return { merges, prs };
    since = ` merged:>=${new Date(threshold).toISOString().replace('.000Z', 'Z')}`;
  }
  throw badData();
}

export function survey(selected: Repository, prior: LivingTrail | undefined, signal: AbortSignal, health?: Health): Promise<LivingTrail> {
  return readSurvey(selected.owner, selected.repo, prior, signal, health, selected.id);
}

export function surveyByName(owner: string, repo: string, prior: LivingTrail | undefined, signal: AbortSignal, health?: Health): Promise<LivingTrail> {
  return readSurvey(owner, repo, prior, signal, health);
}

/** A failed endpoint must not turn a working line into an empty one. Resolve
 * all counters before replacing the previous survey, keyed by GitHub repo ID. */
async function readSurvey(owner: string, name: string, prior: LivingTrail | undefined, signal: AbortSignal, health?: Health, expectedId?: number): Promise<LivingTrail> {
  if (!text(owner, LOGIN) || !text(name, REPO)) throw new Error('Enter a public GitHub owner and repository name.');
  const path = `repos/${owner}/${name}`;
  const { data } = await request(path, signal);
  const repo = repository(data, owner);
  if (repo.repo.toLowerCase() !== name.toLowerCase() || expectedId !== undefined && repo.id !== expectedId)
    throw new Error('This repository was replaced. Find trails again for the new project.');
  const [log, people, tags, search] = await Promise.all([
    request(`${path}/commits?per_page=1`, signal, true), request(`${path}/contributors?per_page=${GRID}`, signal, true),
    request(`${path}/releases?per_page=1`, signal), recentMerges(repo, signal),
  ]);
  const { commits, author } = history(log.data, log.link);
  if (!Array.isArray(people.data) || people.data.length > GRID) throw badData();
  const contributors: string[] = people.data.map((p: unknown) => {
    if (!object(p) || !text(p.login, RIDER)) throw badData();
    return p.login;
  });
  // Reserve the last slot for a new commit author, even on a crowded grid or
  // while GitHub's contributor leaderboard is catching up.
  if (author && !contributors.includes(author)) {
    if (contributors.length === GRID) contributors.pop();
    contributors.push(author);
  }
  const surveyed = Date.now();
  const previous = prior?.id === repo.id ? prior : undefined;
  const restored = !!previous && surveyed - repo.pushed < IDLE
    && (previous.restored && previous.pushed === repo.pushed || repo.pushed - previous.pushed >= IDLE);
  const latest = release(tags.data), published = releaseFrom(tags.data);
  const observed = mergeHealth(health ?? previous?.health, {
    pushedAt: object(data) && typeof data.pushed_at === 'string' ? Date.parse(data.pushed_at) : null,
    latestRelease: latest ? published ? { tag: latest.tag, at: published.at } : undefined : null,
    releaseCheckedAt: surveyed,
  }, surveyed);
  const snapshot = { ...repo, surveyed, restored, commits, ...search, contributors,
    release: latest, health: recordedHealth(observed), race: false,
    ...(shippedSurvey(repo.owner, repo.repo)?.id === repo.id ? { descent: 'lines' as const } : {}) };
  if (!validSnapshot(snapshot)) throw badData();
  return snapshot;
}
