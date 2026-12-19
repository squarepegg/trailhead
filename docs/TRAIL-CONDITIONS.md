# Trail conditions (spec, proposed)

Status: proposed 2026-12-19, against `main` at `b8e5848`. Nothing here is built. Open questions for Nic are at the end.

## Goal

Show each repo's health as the condition of its trail, the same way on the mountain and in the game. Someone who never rides should
read the hill at a glance: which builds are red, what is being worked on, what has gone quiet, what just shipped. Someone who rides
should see the same thing on the repo's run.

Stage (climb, summit, descent, pub) already says how *active* a repo is. A condition says how *healthy* it is. They stay separate:
a hot repo can have a red build, and a quiet one can be green.

## Conditions

One condition per repo, picked in this order (first match wins):

| Condition | Signal | On the mountain | In the game |
| --- | --- | --- | --- |
| **Closed** | The latest push-triggered GitHub Actions run of any workflow on the default branch's newest commit failed or timed out | Rider walks the bike. Label gets a red tape glyph. Panel row "closed" | Tape across the run's drop-in, a CLOSED sign naming the workflow. Still rideable |
| **Race day** | A release published in the last 7 days | Number plate on the bike, takes the jump line. Banner at the summit | Start arch and banners on the run, crowd sound, release tag on the sign |
| **Under construction** | One or more open, non-draft pull requests | Label shows the count (for example "3 PRs"). Hi-vis stripe on the jersey | Stakes, string and fresh dirt on the first N jumps of the run (N = open PRs, capped at the run's jumps) |
| **Overgrown** | No push for 60 days | Ferns and moss on the rider's parked bike at the pub | Ferns and deadfall beside the line, narrower-looking trail |
| **Open** | None of the above, or no data | As today | As today |

Notes:

- **No data is Open, never Closed.** A rate limit, a network error or a repo with no Actions must not close a trail. Keep the last
  known condition and its timestamp, and treat anything older than a day as unknown.
- **Push runs only.** Scheduled runs attach to the same head commit. Trailhead's own nightly perf soak fails today, so counting it
  would close Trailhead the morning after this ships. Filter on `event=push` (see "Data").
- **Cancelled, skipped and neutral runs don't count.** A run still in progress keeps the previous condition.
- Overgrown at 60 days matches the game's `MAP.dormantDays` and the GitHub mountain's `IDLE`. The dashboard's pub is 45 days. See
  question 3.

## Data

### What each source has today

| Source | Has | Lacks |
| --- | --- | --- |
| Hosted page (`fetchGithubProjects`) | Repo list (`created_at`, `pushed_at`, `fork`, `archived`), the user's last ~100 public events | CI, open PR count, default branch |
| Collector | The same list, local git history, Claude prompts | CI, open PR count |
| SpacetimeDB `project` row | `path`, `name`, `url`, `firstSeen`, `lastTouched`, `heat`, `stage`, `progress`, `hue`, `size`, `events` | Any condition field |
| Game repo lap (`course.ts`) | `ProjectView` as above | Same as the row |
| GitHub mountain (`living-data.ts`) | Commits, merged PR count, up to 5 contributors, latest release, its own `trailState` | CI, open PR count |

The public events feed already carries `ReleaseEvent` and `PullRequestEvent`, so race day needs no new request. It cannot give a
reliable open PR count (a PR opened months ago is past the feed), and it never carries CI results.

### New requests, per repo

All unauthenticated and public-only, like the rest of the app. Checked by hand against `squarepegg/trailhead` on 2026-12-19:

1. CI: `GET /repos/{o}/{r}/actions/runs?branch={default}&event=push&per_page=10`. Take the newest `head_sha`, then the latest completed
   run per workflow on it. Closed if any concluded `failure` or `timed_out`. (The default branch comes from the repo list's
   `default_branch`, which `ApiRepo` doesn't read yet.) Don't use check suites: on Trailhead seven apps attach suites to every commit
   and five sit at `queued` forever.
2. Open PRs: `GET /repos/{o}/{r}/pulls?state=open&per_page=100`, count those with `draft: false`. Avoid the search API (10 requests a
   minute unauthenticated).

Two requests per repo. The release comes from events, or from `GET /releases?per_page=1` (one more) when the repo is outside the feed.

### Rate budget

Unauthenticated calls get 60 an hour per IP. The hosted page already spends about 24 an hour (repo list and events every 5 minutes).
Conditional requests (`If-None-Match`) answered with 304 did not count in my test, but that test went through an authenticated proxy,
and GitHub's docs tie the exemption to authorised requests. Don't count on it in the browser.

So the hosted page can't poll every repo:

- Skip repos idle 60 days or more: they are Overgrown from `pushed_at` alone, no request needed.
- Of the rest, the 8 most recently touched, every 30 minutes: 8 x 2 x 2 = 32 an hour, 56 with the existing calls.
- Cache results in `localStorage` with their time, so a reload doesn't spend the budget again.
- On a 403 or 429, stop until `x-ratelimit-reset` and keep showing the cached conditions.

The collector has more room but should stay unauthenticated, as it is now, so the privacy rule stays simple (question 4). It can poll
every 10 minutes alongside its repo list refresh.

### Where the condition is computed

The same way placement is: one pure function in `@viz/core`, so the dashboard, the module and the game agree.

```ts
// packages/core/src/condition.ts
export type Condition = 'closed' | 'race' | 'building' | 'overgrown' | 'open';
export interface Health {
  ci?: { failed: string[]; at: number };      // workflow names that failed on the newest push commit
  openPrs?: number;                           // non-draft
  release?: { tag: string; at: number };
  checkedAt?: number;
}
export function conditionOf(view: Pick<ProjectView, 'lastTouched'>, health: Health, now: number, cfg = CONDITIONS): Condition;
```

`ProjectView` gains an optional `health` and a `condition`. `buildViews` fills `condition`. The SpacetimeDB `project` table gains the
health fields as columns added last with `.default()` (so publish needs no migration), and the module re-computes `condition` in its
one-minute tick, because Race day and Overgrown change with time alone.

## In the dashboard (`packages/web`)

Riders share two descent routes, so a repo has no trail of its own on the hill. The condition goes on the rider, its label and the
panel:

- `rider.ts`: a decoration per condition, picked by a pure function (`decorationOf(condition)`) so it can be tested without WebGL.
  Closed riders use the existing walk-with-bike modes (`dismount`, `goto`) on the descent instead of riding it. Race-day riders get
  the number plate the downhill rig already has, and the jump line.
- Label: the state glyph stays, and a second glyph shows the condition (for example 🚧 with the PR count, ⛔ for closed, 🏁 for race
  day, 🌿 for overgrown).
- Panel: a conditions row under the stage rows, with counts.
- A summit banner on race day is the one piece of shared scenery. Everything else is per rider.

## In the game (`packages/ride`)

First, decoration only: nothing that changes the sim. The repo lap's `Stretch` carries its view, so `render3d.ts` reads
`stretch.view.condition` and dresses the run:

- Closed: tape and a sign at the drop-in, using the existing canvas sign.
- Race day: arch and banners over the drop-in, the release tag on the sign, `crowd.mp3` at the start.
- Under construction: stakes, string and darker fresh dirt on the first N jumps (features already have `x0`, `x1`).
- Overgrown: ferns and deadfall beside the line from the existing scenery.
- `signText` and the HUD section label add the condition, for example "closed · CI: build".

Because only drawing changes, every replay fixture and the sweep baseline stay exactly as they are. That is the check that the
slice didn't touch the sim.

Later, with Nic's say-so, conditions could change the ride: an overgrown run gets roots and a narrower line (`living.ts` already does
this), a building feature is rougher, a closed run is a timed "trail crew" run. Any of these changes the course, so it needs the
condition stored in recordings (it already would be, since recordings keep the views), old recordings treated as Open, and a sweep
baseline update.

The GitHub mountain (`living.ts`) should switch from its own `trailState` to `conditionOf`. Its "Under construction" means a repo under
7 days old or with no commits, which clashes with the meaning above; see question 2. Its survey would add the two requests above.

## Tests

- **core:** `conditionOf` order of precedence, every threshold and its edge (exactly 7 days, exactly 60), no data and stale data give
  Open, draft PRs don't count, in-progress CI keeps the previous result. Parsing the Actions and pulls responses: failure, timed out,
  cancelled, skipped, several workflows, a newer commit with no runs yet, malformed payloads (same style as `living-data.ts`).
- **core, budget:** a fake fetch counts requests over a simulated day of refreshes and asserts under 60 an hour, with backoff after a 403.
- **core, demo:** `Demo` gives at least one repo in each condition, on its fixed clock.
- **server:** new columns default correctly, the tick re-computes `condition` as time passes.
- **web:** `decorationOf` for each condition; a screenshot pass at `?demo` per condition with no new console errors.
- **ride:** the repo lap with each condition builds, its stretch carries the condition, and the sign text shows it. All replay fixtures
  and the sweep baseline unchanged. An old recording without `condition` still loads.

## First slice

Hosted page and `?demo` only, decoration only:

1. `conditionOf`, `Health`, and the two parsers in `@viz/core`, with tests. `Demo` covers every condition.
2. The hosted page fetches health within the budget above and caches it.
3. Dashboard: label glyph, panel row, and the closed rider walking.
4. Game: sign, tape, banners, stakes and ferns on the repo lap's runs. Fixtures and sweep unchanged.

Not in the first slice: the collector and SpacetimeDB columns, the GitHub mountain switch, anything that changes the sim.

Why this slice: it is visible on the live demo the day it merges, it touches no stored data and no physics, and it proves the shared
function before three callers depend on it.

## Open questions for Nic

1. **Should a closed trail be rideable?** This spec keeps it rideable with tape and a sign. Closing it outright would make the repo lap
   skip a run.
2. **What does "under construction" mean?** Open PRs (this spec) or a brand-new repo (the GitHub mountain today)? I suggest open PRs,
   and calling a new repo's trail "New".
3. **One idea of quiet.** Pub at 45 days, overgrown at 60. Line them up? Moving the game to 45 changes repo courses and needs a sweep
   and replay update.
4. **Authenticated requests in the collector?** A `gh` token gives 5000 an hour and 304s for free. The repo list would stay
   unauthenticated, so private repos still can't appear. Or keep everything unauthenticated for simplicity.
5. **Which CI counts?** Push runs on the default branch only (this spec), or scheduled runs too? Counting the nightly perf soak would
   close Trailhead today.
6. **Precedence.** Closed before race day: a release with a red build shows as closed. Agree?
