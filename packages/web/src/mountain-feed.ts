import { Budget, buildViews, conditionOf, Demo, keptNote, loadGithub, readHealthCache, writeHealthCache, type ProjectInput, type ProjectView, type StorageLike } from '@viz/core';
import { ciKnown } from './report-data.ts';

/** The GitHub Pages build has no database; it shows a GitHub user's public repos instead. */
const HOSTED = import.meta.env.VITE_DEMO === '1';

/** `localStorage` where the browser allows it: shared with the game. */
export function storage(): StorageLike | undefined {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
}

/** Select and refresh the mountain's data for the lifetime of the page. */
export function startMountainFeed(params: URLSearchParams, publish: (views: ProjectView[], demo: boolean, status: string) => void): void {
  const github = !params.has('demo') && (HOSTED || params.has('user'));
  let lastViews: ProjectView[] = [];
  let status = 'connecting…';
  let demoMode = false;
  let demoTimers: number[] = [];

  function update(views: ProjectView[]): void {
    lastViews = views;
    const now = Date.now();
    const checked = views.reduce((n, v) => n + Number(ciKnown(v, now)), 0);
    const budget = github ? new Budget(storage()) : undefined;
    const limits = budget?.blocked(now) ? ' · GitHub rate limit' : budget && !budget.allows(3, now) ? ' · health checks paused for budget' : '';
    publish(views, demoMode, `${status} · CI checked ${checked}/${views.length}${limits}`);
  }

  function startDemo(): void {
    if (demoMode) return;
    demoMode = true;
    const demo = new Demo();
    status = 'simulated projects';
    update(demo.snapshot());
    demoTimers = [window.setInterval(() => update(demo.snapshot()), 5_000), window.setInterval(() => demo.poke(), 12_000)];
  }

  if (params.has('demo')) {
    startDemo();
    return;
  }

  // An explicit ?user= also works under `vite`. Never substitute demo for an unavailable owner.
  if (github) {
    const user = params.get('user') || 'squarepegg';
    let inputs: ProjectInput[] | undefined;
    const render = (): void => {
      if (inputs) update(buildViews(inputs, Date.now()));
    };
    const refresh = (): void => {
      loadGithub(user, { storage: storage(), everyMs: 5 * 60_000 }).then((next) => {
        inputs = next.inputs;
        status = next.keptAt !== undefined ? `${keptNote(next.keptAt, Date.now())} · github.com/${user}` :
          `${inputs.length ? 'live' : 'no public trails'} · github.com/${user}`;
        render();
      }, () => {
        status = inputs ? 'github unavailable, showing last data' : `github unavailable · ${user} · retrying`;
        update(lastViews);
      });
    };
    refresh();
    setInterval(refresh, 5 * 60_000);
    setInterval(render, 5_000);
    return;
  }

  update(lastViews);

  // Keep the database bindings out of the GitHub and demo paths.
  void import('./live.ts').then(({ connectLive }) => {
    connectLive({
      onViews: (views) => {
        if (demoMode) {
          demoTimers.forEach(clearInterval);
          demoTimers = [];
          demoMode = false;
          status = 'live · spacetimedb';
        }
        const store = storage();
        const cache = readHealthCache(store);
        for (const v of views) if (v.url && v.health) cache.set(v.url, v.health);
        writeHealthCache(store, cache);
        update(views);
      },
      onStatus: (text) => {
        // The live subscription reports status just before publishing its rows.
        if (demoMode && text === 'live · spacetimedb') return;
        status = text;
        update(lastViews);
      },
      onUnavailable: startDemo,
    });
  }, startDemo);
  // The server normally ages these rows. While disconnected, do not leave yesterday's CI failures on the hill.
  setInterval(() => {
    if (demoMode || !lastViews.length) return;
    const now = Date.now();
    update(lastViews.map(v => ({ ...v, condition: conditionOf(v.health, now) })));
  }, 60_000);
}
