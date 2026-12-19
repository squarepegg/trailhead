import { DAY_MS } from '@viz/core';
import { MAP } from './course.ts';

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

function number(x: unknown, min = 0, max = COUNT): x is number {
  return typeof x === 'number' && Number.isSafeInteger(x) && x >= min && x <= max;
}
function id(x: unknown): x is number { return number(x, 1, Number.MAX_SAFE_INTEGER); }
function text(x: unknown, pattern: RegExp): x is string { return typeof x === 'string' && pattern.test(x); }
function object(x: unknown): x is Record<string, unknown> {
  return x !== null && typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype;
}
function timestamp(x: unknown): x is number { return number(x, 1, 8_640_000_000_000_000); }

export function validSnapshot(x: unknown): x is LivingTrail {
  if (!object(x) || Object.keys(x).length !== 12 || !id(x.id) || !text(x.owner, LOGIN) || !text(x.repo, REPO)
    || !timestamp(x.created) || !timestamp(x.pushed) || !timestamp(x.surveyed) || typeof x.restored !== 'boolean'
    || !number(x.commits) || !number(x.merges) || typeof x.race !== 'boolean') return false;
  const riders = x.contributors;
  if (!Array.isArray(riders) || riders.length > GRID || new Set(riders).size !== riders.length) return false;
  for (const name of riders) if (!text(name, RIDER)) return false;
  const r = x.release;
  return r === null ? !x.race : object(r) && Object.keys(r).length === 2 && id(r.id) && text(r.tag, TAG);
}

export function trailState(t: LivingTrail) {
  if (t.surveyed - t.pushed >= IDLE) return 'Overgrown';
  if (t.restored) return 'Restored';
  return !t.commits || t.surveyed - t.created < 7 * DAY_MS ? 'Under construction' : 'Open';
}

const badData = () => new Error('GitHub returned incomplete data. Try surveying this trail again later.');
async function request(path: string, signal: AbortSignal, emptyRepo = false) {
  const res = await fetch(`https://api.github.com/${path}`, {
    signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
    headers: { accept: 'application/vnd.github+json' },
  });
  if (res.status === 403 || res.status === 429) {
    const reset = Number(res.headers.get('x-ratelimit-reset')) * 1000;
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
  return { data, link: res.headers.get('link') };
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

/** A failed endpoint must not turn a working line into an empty one. Resolve
 * all counters before replacing the previous survey, keyed by GitHub repo ID. */
export async function survey(selected: Repository, prior: LivingTrail | undefined, signal: AbortSignal): Promise<LivingTrail> {
  const path = `repos/${selected.owner}/${selected.repo}`;
  const repo = repository((await request(path, signal)).data, selected.owner);
  if (repo.id !== selected.id) throw new Error('This repository was replaced. Find trails again for the new project.');
  const query = encodeURIComponent(`repo:${repo.owner}/${repo.repo} is:pr is:merged`);
  const [log, people, tags, search] = await Promise.all([
    request(`${path}/commits?per_page=1`, signal, true), request(`${path}/contributors?per_page=${GRID}`, signal),
    request(`${path}/releases?per_page=1`, signal), request(`search/issues?q=${query}&per_page=1`, signal),
  ]);
  const { commits, author } = history(log.data, log.link);
  if (!object(search.data) || search.data.incomplete_results !== false || !number(search.data.total_count)
    || !Array.isArray(people.data) || people.data.length > GRID) throw badData();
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
  const restored = !!prior && prior.id === repo.id && surveyed - repo.pushed < IDLE
    && (prior.restored || repo.pushed - prior.pushed >= IDLE);
  const snapshot = { ...repo, surveyed, restored, commits, merges: search.data.total_count,
    contributors, release: release(tags.data), race: false };
  if (!validSnapshot(snapshot)) throw badData();
  return snapshot;
}
