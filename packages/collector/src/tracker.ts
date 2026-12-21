import { homedir } from 'node:os';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { memoryStorage, type Activity, type FetchLike, type Health, type ProjectInput, type PublicRepo } from '@viz/core';
import { publicHealth, type HealthStore } from './health.ts';
import { ClaudeTail } from './claude.ts';
import { findRepos, repoHistory, type RepoHistory } from './repos.ts';

const WINDOW_DAYS = 180;
const COMMIT_WEIGHT = 3;
const PROMPT_WEIGHT = 0.3;
const NOISE = ['/tmp', '/private/tmp', '/var/folders', '/private/var/folders'];

const isUnder = (path: string, dir: string): boolean => path === dir || path.startsWith(dir + '/');

/** Discovery stops at a checkout. A prompt below a nested checkout must not count toward its ancestor. */
export function checkoutContains(root: string, cwd: string): boolean {
  let dir = resolve(cwd);
  if (!isUnder(dir, root)) return false;
  while (dir !== root) {
    if (existsSync(join(dir, '.git'))) return false;
    dir = dirname(dir);
  }
  return true;
}

export interface TrackerOptions {
  roots: string[];
  claudeDir: string;
  health?: HealthStore;
  clock?: () => number;
  actions?: FetchLike;
}

/**
 * The projects are exactly the user's public GitHub repos. Local clones and Claude
 * sessions only add activity to them; anything not on that list never leaves the machine.
 */
export class Tracker {
  readonly #opts: TrackerOptions & { health: HealthStore };
  readonly #claude: ClaudeTail;
  #repos = new Map<string, RepoHistory>();
  #clones = new Map<string, RepoHistory>();
  #public: PublicRepo[] = [];
  #health = new Map<string, Health>();

  constructor(opts: TrackerOptions) {
    this.#opts = { ...opts, health: opts.health ?? memoryStorage() };
    this.#claude = new ClaudeTail(opts.claudeDir, WINDOW_DAYS);
  }

  /** Which repos may be shown. Throws if GitHub can't be reached, so a failure never widens the set. */
  async refreshPublic(user: string, fetchFn: FetchLike): Promise<void> {
    const { repos, health } = await publicHealth(user, fetchFn, this.#opts.health, this.#opts.clock, this.#opts.actions);
    this.#public = repos;
    this.#health = health;
  }

  /** Slow: shells out to git once per repo. */
  async refreshGit(): Promise<void> {
    const paths = (await Promise.all(this.#opts.roots.map((r) => findRepos(r)))).flat();
    const histories = await Promise.all(paths.map(async (p) => [p, await repoHistory(p, WINDOW_DAYS)] as const));
    this.#repos = new Map(histories.flatMap(([p, h]) => (h ? [[p, h] as const] : [])));
    this.#clones.clear();
    for (const h of this.#repos.values()) {
      if (!h.url) continue;
      const key = h.url.toLowerCase();
      const first = this.#clones.get(key);
      if (!first) this.#clones.set(key, h);
      else {
        first.firstSeen = Math.min(first.firstSeen, h.firstSeen);
        for (const [sha, ts] of h.commits) first.commits.set(sha, ts);
      }
    }
  }

  /** Cheap: reads only newly appended session bytes. */
  async refreshClaude(now: number): Promise<void> {
    await this.#claude.poll(now);
  }

  /** Local clones of public repos that are not shown: counted so the user can see what was left out. */
  hiddenLocalRepos(): number {
    const shown = new Set(this.#public.map((r) => r.url.toLowerCase()));
    return [...this.#repos.values()].filter((h) => !shown.has(h.url.toLowerCase())).length;
  }

  /** Every project worth showing, with its raw activity. Placement is the database's job. */
  inputs(now: number): ProjectInput[] {
    const cutoff = now - WINDOW_DAYS * 86_400_000;
    const home = homedir();

    const activity = new Map<string, Activity[]>();
    const urls = new Map(this.#public.map(r => [r.url.toLowerCase(), r.url]));
    const prompts = new Map<string, string | undefined>();
    for (const r of this.#public) {
      const clone = this.#clones.get(r.url.toLowerCase());
      const own: Activity[] = clone ? Array.from(clone.commits.values(), ts => ({ ts, weight: COMMIT_WEIGHT })) : [];
      // Not cloned, or quiet for the whole window: GitHub still knows when it was last pushed.
      if (own.length === 0 && r.pushedAt) own.push({ ts: r.pushedAt, weight: COMMIT_WEIGHT });
      activity.set(r.url, own);
    }

    for (const ev of this.#claude.events()) {
      if (ev.ts < cutoff || ev.cwd === home || NOISE.some((n) => isUnder(ev.cwd, n))) continue;
      if (!prompts.has(ev.cwd)) {
        let best: string | undefined;
        for (const path of this.#repos.keys()) if (isUnder(ev.cwd, path) && (!best || path.length > best.length)) best = path;
        const url = best && urls.get(this.#repos.get(best)!.url.toLowerCase());
        prompts.set(ev.cwd, best && url && checkoutContains(best, ev.cwd) ? url : undefined);
      }
      const url = prompts.get(ev.cwd);
      if (url) activity.get(url)!.push({ ts: ev.ts, weight: PROMPT_WEIGHT });
    }

    return this.#public.map((r) => {
      const first = this.#clones.get(r.url.toLowerCase())?.firstSeen ?? r.createdAt;
      return {
        path: r.url, name: r.name, url: r.url, firstSeen: Math.min(first, r.createdAt),
        activity: activity.get(r.url)!, health: this.#health.get(r.url.toLowerCase()),
      };
    });
  }
}
