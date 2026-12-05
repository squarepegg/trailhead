import { homedir } from 'node:os';
import type { Activity, FetchLike, ProjectInput, PublicRepo } from '@viz/core';
import { listPublicRepos } from '@viz/core';
import { ClaudeTail } from './claude.ts';
import { findRepos, repoHistory, type RepoHistory } from './repos.ts';

const WINDOW_DAYS = 180;
const COMMIT_WEIGHT = 3;
const PROMPT_WEIGHT = 0.3;
const NOISE = ['/tmp', '/private/tmp', '/var/folders', '/private/var/folders'];

const isUnder = (path: string, dir: string): boolean => path === dir || path.startsWith(dir + '/');

export interface TrackerOptions {
  roots: string[];
  claudeDir: string;
}

/**
 * The projects are exactly the user's public GitHub repos. Local clones and Claude
 * sessions only add activity to them; anything not on that list never leaves the machine.
 */
export class Tracker {
  readonly #opts: TrackerOptions;
  readonly #claude: ClaudeTail;
  #repos = new Map<string, RepoHistory>();
  #public: PublicRepo[] = [];

  constructor(opts: TrackerOptions) {
    this.#opts = opts;
    this.#claude = new ClaudeTail(opts.claudeDir, WINDOW_DAYS);
  }

  /** Which repos may be shown. Throws if GitHub can't be reached, so a failure never widens the set. */
  async refreshPublic(user: string, fetchFn: FetchLike): Promise<void> {
    this.#public = await listPublicRepos(user, fetchFn);
  }

  /** Slow: shells out to git once per repo. */
  async refreshGit(): Promise<void> {
    const paths = (await Promise.all(this.#opts.roots.map((r) => findRepos(r)))).flat();
    const histories = await Promise.all(paths.map(async (p) => [p, await repoHistory(p, WINDOW_DAYS)] as const));
    this.#repos = new Map(histories.flatMap(([p, h]) => (h ? [[p, h] as const] : [])));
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

    // repo url -> its local clone, if any. Matching is by `origin`, never by folder name.
    const clones = new Map<string, string>();
    for (const [path, h] of this.#repos) if (h.url) clones.set(h.url.toLowerCase(), path);

    const activity = new Map<string, Activity[]>();
    const repoAt = new Map<string, string>(); // local path -> repo url
    for (const r of this.#public) {
      const path = clones.get(r.url.toLowerCase());
      const own: Activity[] = path ? this.#repos.get(path)!.commits.map((ts) => ({ ts, weight: COMMIT_WEIGHT })) : [];
      // Not cloned, or quiet for the whole window: GitHub still knows when it was last pushed.
      if (own.length === 0 && r.pushedAt) own.push({ ts: r.pushedAt, weight: COMMIT_WEIGHT });
      activity.set(r.url, own);
      if (path) repoAt.set(path, r.url);
    }

    for (const ev of this.#claude.events()) {
      if (ev.ts < cutoff || ev.cwd === home || NOISE.some((n) => isUnder(ev.cwd, n))) continue;
      let best: string | undefined;
      for (const path of repoAt.keys()) if (isUnder(ev.cwd, path) && (!best || path.length > best.length)) best = path;
      if (best) activity.get(repoAt.get(best)!)!.push({ ts: ev.ts, weight: PROMPT_WEIGHT });
    }

    return this.#public.map((r) => {
      const local = clones.get(r.url.toLowerCase());
      const first = local ? this.#repos.get(local)!.firstSeen : r.createdAt;
      return { path: r.url, name: r.name, url: r.url, firstSeen: Math.min(first, r.createdAt), activity: activity.get(r.url)! };
    });
  }
}
