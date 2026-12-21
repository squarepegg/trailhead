import { CONDITIONS, DAY_MS, hash32, prCount, rideQuery, type Condition, type ProjectView, type Stage, type StorageLike } from '@viz/core';

export function githubUser(input: string): string | null {
  const user = input.trim();
  return user.length <= 39 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(user) ? user : null;
}

export function favoriteUsers(input: unknown): string[] {
  const users = new Map<string, string>();
  if (Array.isArray(input)) for (const raw of input) {
    const name = typeof raw === 'string' && githubUser(raw);
    if (name && !users.has(name.toLowerCase())) users.set(name.toLowerCase(), name);
    if (users.size === 20) break;
  }
  return [...users.values()];
}

/** Only public GitHub-shaped destinations. A checkout's folder name need not match its remote. */
function repository(url: string): string | undefined {
  const m = /^https:\/\/github\.com\/([a-z0-9-]+)\/([a-z0-9_.-]+)\/?$/i.exec(url);
  if (!m || !githubUser(m[1]!) || m[2] === '.' || m[2] === '..') return;
  return `https://github.com/${m[1]}/${m[2]}`;
}

/** Keep personal filesystem paths out of persisted data. Demo keys match the game's snapshots. */
export function projectKey(v: ProjectView): string {
  const remote = repository(v.url);
  if (remote) return remote.toLowerCase();
  if (v.path.startsWith('/demo/')) return v.path.toLowerCase();
  return `local:${hash32(v.path)}:${hash32(`trail:${v.path}`)}`;
}

/** A local collector may see more than one checkout of the same public trail. */
export function reportProjects(views: readonly ProjectView[]) {
  const projects = new Map<string, ProjectView>();
  for (const view of views) {
    const id = projectKey(view);
    const previous = projects.get(id);
    if (!previous || previous.lastTouched < view.lastTouched) projects.set(id, view);
  }
  return projects.size === views.length ? views : [...projects.values()];
}

export function reportLinks(v: ProjectView, demo: boolean, base: string) {
  const repo = demo ? undefined : repository(v.url);
  const query = rideQuery({ url: repo ?? '', name: repo?.split('/').pop() ?? v.name }, demo);
  const ride = query === null ? undefined : base + query;
  const badge = ride ? `[![Ride this repository](${base}trailhead.svg)](${ride})` : undefined;
  return { repo, ride, badge };
}

const fresh = (at: number | undefined, now: number) => at !== undefined && at <= now && now - at <= CONDITIONS.staleMs;

export function ciKnown(v: ProjectView, now: number): boolean {
  return fresh(v.health?.ci?.at, now);
}

export function signalRows(v: ProjectView, now: number) {
  const h = v.health;
  const repo = repository(v.url);
  const ci = h?.ci;
  const sha = ci?.sha;
  const checks = sha && /^[a-f0-9]{7,64}$/i.test(sha) ? `/commit/${sha}/checks` : '/actions';
  const tag = h?.release?.tag;
  const releases = tag && tag !== '.' && tag !== '..' && !/[\uD800-\uDFFF]/u.test(tag) ? `/releases/tag/${encodeURIComponent(tag)}` : '/releases';
  return [
    { name: 'CI', value: ci && fresh(ci.at, now) ? (ci.state === 'none' ? 'No push runs' : [ci.state, ...ci.failed].join(' · ')) : 'Unknown',
      checked: ci?.at, href: repo && repo + checks, action: 'Check builds' },
    { name: 'Open PRs', value: h?.openPrs !== undefined && fresh(h.checkedAt, now) ? prCount(h.openPrs) : 'Unknown',
      checked: h?.checkedAt, href: repo && repo + '/pulls?q=is%3Apr+is%3Aopen+draft%3Afalse', action: 'Review PRs' },
    { name: 'Release', value: tag ?? (fresh(h?.releaseCheckedAt, now) ? 'None' : 'Unknown'),
      checked: h?.releaseCheckedAt, href: repo && repo + releases, action: tag ? 'Release notes' : 'Releases' },
  ];
}

/** Thirty UTC calendar days. An aggregate collector count cannot tell us which day it happened on. */
export function activityDays(v: ProjectView, now: number): number[] {
  if (!v.activity) return [];
  const today = Math.floor(now / DAY_MS);
  const days = new Array<number>(30).fill(0);
  for (const { ts } of v.activity) {
    const day = 29 + Math.floor(ts / DAY_MS) - today;
    if (day >= 0 && ts <= now) days[day]!++;
  }
  return days;
}

export function releaseCalendar(views: readonly ProjectView[], now: number) {
  const releases = new Map<string, { view: ProjectView; tag: string; at: number; active: boolean }>();
  for (const view of views) {
    const release = view.health?.release;
    if (!release || !Number.isFinite(release.at) || release.at > now) continue;
    const key = projectKey(view);
    if ((releases.get(key)?.at ?? -Infinity) < release.at) {
      releases.set(key, { view, ...release, active: now - release.at <= CONDITIONS.raceDays * DAY_MS });
    }
  }
  return [...releases.values()].sort((a, b) => b.at - a.at);
}

interface Snapshot {
  stage: Stage;
  touched?: number;
  ci?: string;
  prs?: number;
  release?: string;
  quiet: boolean;
}
interface Note { at: number; text: string }
interface Entry { state: Snapshot; notes: Note[] }

function snapshot(v: ProjectView, now: number, before?: Snapshot): Snapshot {
  const h = v.health;
  const ci = h?.ci;
  return {
    stage: v.stage,
    // The demo regenerates the same feed relative to page load. Only a poke adds events.
    touched: v.path.startsWith('/demo/') ? v.events :
      v.events && v.lastTouched <= now ? Math.max(v.lastTouched, before?.touched ?? 0) : before?.touched,
    ci: ci && fresh(ci.at, now) ? ci.state : before?.ci,
    prs: fresh(h?.checkedAt, now) ? h?.openPrs ?? before?.prs : before?.prs,
    release: h?.release?.tag ?? before?.release,
    quiet: v.stage === 'pub' || v.condition === 'overgrown',
  };
}

function changes(old: Snapshot | undefined, current: Snapshot): string[] {
  if (!old) return ['New trail'];
  const news: string[] = [];
  if (old.ci !== current.ci && current.ci) {
    if (old.ci === 'failed' && current.ci === 'passed') news.push('CI recovered');
    else news.push(`CI ${current.ci === 'none' ? 'has no push runs' : current.ci}`);
  }
  if (current.release && old.release !== current.release) news.push(`Latest release: ${current.release}`);
  if (current.prs !== undefined && old.prs !== current.prs) news.push(old.prs === undefined ? prCount(current.prs) : `Open PRs: ${old.prs} → ${current.prs}`);
  if (current.touched !== old.touched) news.push(old.quiet && !current.quiet ? 'Activity resumed' : 'New activity');
  if (old.stage !== current.stage) news.push(`${old.stage} → ${current.stage}`);
  else if (!old.quiet && current.quiet) news.push('Trail went quiet');
  return news;
}

/** One report per mountain. Keep the previous visit fixed while replacing the next visit's baseline. */
export class ReportHistory {
  private readonly storage?: StorageLike;
  private readonly key: string;
  private readonly pins = new Set<string>();
  private readonly baseline = new Map<string, Snapshot>();
  private readonly entries = new Map<string, Entry>();
  private started = false;
  temporary: boolean;
  lastVisit?: number;

  constructor(storage: StorageLike | undefined, scope: string) {
    this.storage = storage;
    this.key = `trailhead.report.v1:${scope.toLowerCase()}`;
    this.temporary = !storage;
    let raw: unknown;
    try { raw = JSON.parse(storage?.getItem(this.key) ?? 'null'); } catch { return; }
    if (!raw || typeof raw !== 'object') return;
    const { pins, entries, at } = raw as Record<string, unknown>;
    if (Array.isArray(pins)) for (const id of pins) if (typeof id === 'string') this.pins.add(id);
    if (!Array.isArray(entries)) return;
    for (const pair of entries) {
      if (!Array.isArray(pair) || typeof pair[0] !== 'string') continue;
      const [id, item] = pair;
      const s = item?.state;
      if (!s || !['summit', 'climb', 'pub', 'descent'].includes(s.stage) || typeof s.quiet !== 'boolean') continue;
      if (s.touched !== undefined && !Number.isFinite(s.touched) || s.prs !== undefined && !Number.isFinite(s.prs)) continue;
      if (s.ci !== undefined && typeof s.ci !== 'string' || s.release !== undefined && typeof s.release !== 'string') continue;
      const notes = Array.isArray(item.notes) ? item.notes.filter((n: Note) => Number.isFinite(n?.at) && typeof n.text === 'string').slice(0, 12) : [];
      this.entries.set(id, { state: s, notes });
      this.baseline.set(id, s);
    }
    if (this.entries.size && typeof at === 'number' && Number.isFinite(at)) this.lastVisit = at;
  }

  observe(views: readonly ProjectView[], now: number): void {
    if (!views.length) return;
    let dirty = !this.started;
    const initial = !this.started && !this.baseline.size;
    const current = new Set(views.map(projectKey));
    for (const id of this.entries.keys()) if (!current.has(id)) {
      this.entries.delete(id);
      this.pins.delete(id);
      this.baseline.delete(id);
      dirty = true;
    }
    for (const v of views) {
      const id = projectKey(v);
      const previous = this.entries.get(id);
      const state = snapshot(v, now, previous?.state);
      if (initial) this.baseline.set(id, state);
      const news = initial ? [] : changes(previous?.state, state);
      if (!news.length && previous && previous.state.quiet === state.quiet) continue;
      const notes = previous?.notes ?? [];
      if (news.length) {
        notes.unshift({ at: now, text: news.join(' · ') });
        if (notes.length > 12) notes.pop();
      }
      this.entries.set(id, { state, notes });
      dirty = true;
    }
    this.started = true;
    if (dirty) this.save(now);
  }

  changes(v: ProjectView): string[] {
    const id = projectKey(v);
    const entry = this.entries.get(id);
    return entry ? changes(this.baseline.get(id), entry.state) : [];
  }

  timeline(v: ProjectView): readonly Note[] { return this.entries.get(projectKey(v))?.notes ?? []; }
  pinned(v: ProjectView): boolean { return this.pins.has(projectKey(v)); }
  togglePin(v: ProjectView): void {
    const id = projectKey(v);
    if (!this.pins.delete(id)) this.pins.add(id);
    this.save(Date.now());
  }

  private save(at: number): void {
    if (this.temporary) return;
    try {
      this.storage!.setItem(this.key, JSON.stringify({ at, entries: [...this.entries], pins: [...this.pins] }));
    } catch { this.temporary = true; }
  }
}

export type Filter = 'all' | 'pinned' | 'changed' | 'prs' | 'unchecked' | Stage | Condition;

export function filterProjects(views: readonly ProjectView[], query: string, filter: Filter, history: ReportHistory, now: number) {
  const needle = query.trim().toLowerCase();
  return views.filter(v => {
    if (needle && !v.name.toLowerCase().includes(needle) && !repository(v.url)?.toLowerCase().includes(needle)) return false;
    switch (filter) {
      case 'all': return true;
      case 'pinned': return history.pinned(v);
      case 'changed': return history.changes(v).length > 0;
      case 'prs': return !!v.health?.openPrs && fresh(v.health.checkedAt, now);
      case 'unchecked': return !ciKnown(v, now);
      default: return v.stage === filter || (v.condition ?? 'open') === filter;
    }
  }).sort((a, b) => Number(history.pinned(b)) - Number(history.pinned(a)) || b.lastTouched - a.lastTouched || a.name.localeCompare(b.name));
}
