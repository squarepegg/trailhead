import {
  Budget, conditionOf, DAY_MS, durable, hash32, mergeHealth, recordedHealth, releaseFrom, surveyInput, TABLES,
  validSnapshot, type FetchLike, type Health, type LivingTrail, type ProjectView,
} from '@viz/core';
import { MAP } from './course.ts';
import { shippedSurvey } from './descent-pair.ts';

export { TABLES, validSnapshot, type LivingTrail } from '@viz/core';
export type Repository = Pick<LivingTrail, 'id' | 'owner' | 'repo' | 'created' | 'pushed'>;

const { number, id, text, object, timestamp, LOGIN, RIDER, REPO, TAG, GRID } = surveyInput;
const IDLE = MAP.dormantDays * DAY_MS;
const PAGE_SIZE = 30;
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
  const shipped = shippedSurvey(repo.owner, repo.repo);
  const snapshot = { ...repo, surveyed, restored, commits, ...search, contributors,
    release: latest, health: recordedHealth(observed), race: false,
    ...(shipped?.id === repo.id && shipped.descent ? { descent: shipped.descent } : {}) };
  if (!validSnapshot(snapshot)) throw badData();
  return snapshot;
}
