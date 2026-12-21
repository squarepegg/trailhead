# Trailhead handoff

For what to build next, read `docs/ROADMAP.md`. For how to test the game, read
`packages/ride/TESTING.md`. The dated working log this file used to hold (stages, experiments, measurements from 2026-12-10 to 12-16)
is in git history: `git show b8e5848:docs/HANDOFF.md`.

Repo: github.com/squarepegg/trailhead (public). Live: https://squarepegg.github.io/trailhead/ (dashboard) and `/ride/` (game). Nic
merges every PR.

## What it is

One site, two apps over the same repos:

- **The mountain** (`packages/web`): a living dashboard. Every public repo is a rider on a low-poly hill. Its stage (`climb`,
  `summit`, `descent`, `pub`) comes from `@viz/core` placement: heat with a 4-day half-life, five summit spots, new under 10 days, pub
  after 60 idle days.
- **The ride** (`packages/ride`): a downhill bike game. A deterministic side-profile sim, drawn as a hand-drawn 2.5D ink scene.

Inspect a rider or open Mountain report. `ride/?user=<owner>&repo=<name>` opens its surveyed trail. Both apps share local
editions, times and ghosts when served on the same origin. Owner-only and demo-only links still build the older aggregate tour.

## Dashboard (`packages/web`)

- Data: `pnpm dev` runs the collector into SpacetimeDB and the page subscribes. The hosted build has no database: it reads the GitHub
  API from the browser every 5 minutes (`fetchGithubProjects`, unauthenticated: the repo list and the last ~100 public events).
- `terrain.ts` (pure: `COURSE` scale, `groundTop`, village and yard positions), `course.ts` (pure: `Route`s up and down, `JUMP`
  geometry), `dirt.ts` (jump and berm meshes), `lift.ts` (gondolas), `world.ts` (terrain, scenery, sky), `rider.ts` (bike and
  character, two-bone IK, the ride and stop state machine), `stage.ts` (camera, post passes), `ride-cam.ts` (helmet, chase, trick and
  orbit shots), `assets.ts` (meshopt and KTX2 models), `main.ts` (data, spacing riders on a route, parking slots).
- Riders share two descent routes (`flow`, `jump`); a repo has no trail of its own on the hill.
- Quality tiers: `tiers.ts` (table and URL overrides), `quality.ts` (startup benchmark), `perf.ts` (`?perf`), `lod.ts`.
- Measured on an Apple M3 Max only. GPU ms at 1080p overview: `high` 11 to 27, `med` about 8, `low` about 3. Integrated GPUs are
  unmeasured, so the 60 fps target there is unproven.

## Game (`packages/ride`)

- **Sim.** `bike.ts` and `run.ts` are pure (no DOM): wheels on a side profile, pump through the tyres, tricks, crashes and lives.
  Fixed 120 Hz step. `fmath.ts` gives the sim its own `sin`, `cos`, `atan2`, `exp`, `log`, `hypot`, so Chrome, Firefox, WebKit and Node
  replay bit for bit. Record and replay: `replay.ts`, `src/replays/`.
- **View.** One view since #33: `render3d.ts` with `ink.ts`, the HUD drawn by `render.ts`. The 2D renderer and the pump-track sandbox
  are gone. `plan.ts` maps profile distance to world X, Z and heading, so the course winds down a hillside while the sim stays 2D.
- **Courses.** From trail recipes: the classic park (`park.ts` `TRAILS`, nine Whistler-style trails), short laps (`downhill.ts`,
  `rush.ts`), long rides (`long-rides.ts`, `wild.ts`: steering, handling modes) and mountain singletrack (`natural-rides.ts`). From
  repos, two separate paths: `course.ts` builds the lap the dashboard links to (six most recently touched repos, one run each down a
  fall line, `aline.ts` jumps sized for a reference rider), and `living.ts` builds the GitHub mountain trail from a survey
  (`living-data.ts`: commits, merged PRs, contributors, latest release, and a `trailState` of Open, Under construction, Overgrown or
  Restored).
- **Front end.** `/` opens the trail board (`lodge.ts`). The mountain village (`village.ts`) holds exploration (`open-range.ts`,
  `range-*.ts`), marked routes (`traverse.ts`), signature trails, riding school, race series, freestyle, race office, career, bike shop
  (`garage.ts`, `workshop.ts`), trail builder (`editor.ts`, `blueprint.ts`), photo and film (`lens-*.ts`, `film.ts`, `press.ts`) and
  rooms (`rooms.ts` client, `rooms/` server). Progress lives in localStorage (`passport.ts`).
- **Scoring.** Landings pay air time, height and tricks, times a combo (up to 5) and a flow meter (charged by clean tricks and flips,
  drained by time, braking and bad landings). Root and rock-garden bounces pay nothing; each tech feature pays CLEAN LINE once if
  entered under its speed limit and ridden clean.
- **Rivals.** Bots on their own bikes (`rivals.ts`, `expertBot`), skill from repo heat relative to the field, ranked by score, not
  position. Every park trail is raced by the six most recently touched demo repos (`Course.field`).

## What the measurements say

Short version of the old log. Numbers are from headless bots, not people.

- **The course governs speed.** Lips are sized for one speed and drag caps coasting, so every bot that doesn't crash rides about
  13 m/s. Pumping adds under 1 m/s on these grades; the best pump timing saves about 1 s on a 72 m roller section. Skill moves finish
  time by a few percent at most. Score is the axis where skill separates today, which is why rivals rank by score.
- **Tricks dominate score.** The trickster scores about 7x the expert on the demo course. Whether flow plus combo over-pays tricks is
  a feel call.
- **Game trails fall 1.3 to 3x the real trails' average** (air drag is about twice a real rider's). The steepest 10 m on jump lines is
  the landing slope.
- **Fuzzing the expert** (`EXPERT` numbers scaled 0.7 to 1.3) found narrow tunings and drove the fixes in #24 to #31. About 4 in 150
  fuzzed experts still stall at Dirt Merchant's slow gap (x = 469, design 12.75 m/s) by over-braking.

## Open items

1. **Feel is unjudged.** No agent can say it is fun. Nic plays and decides. The phone playtests are still outstanding.
2. **Tie the two apps together.** See `docs/ROADMAP.md`. Trail conditions' first slice is built (`docs/TRAIL-CONDITIONS.md`); the
   collector, the database columns and the GitHub mountain are next.
3. **Perf soak on CI checks leaks and page errors only** since the 3D view renders in software on runners; frame and pace limits are local-only (details in `TESTING.md`).
4. **Test coverage lags the trail board.** The sweep and the browser playtests ride the classic park and the repo course only. The
   long rides, singletrack, short laps, village and rooms have unit tests only.
5. Dirt Merchant's slow gap: decide whether it is a tight gap to accept. Schleyer `player` below `expert`, and `expert` below
   `steady` on Crabapple: decide whether either is a bug.
6. The dashboard links to the repo course (`course.ts`), but the newer trail board and GitHub mountain don't use it. Two repo-to-course
   paths should become one.

## Gotchas

- `spacetime start` must bind `--listen-addr 127.0.0.1:3000` (the default listens on every interface, and the first writer owns the
  database).
- Add new `project` columns last with `.default()`, or publish needs a manual migration.
- A project's key (`path`) is its GitHub URL. The collector hides local repos that aren't on the public list.
- CI uses Node 24. The native `Math.sin` comparison in `fmath.test.ts` is architecture-sensitive; macOS ARM64 also differs on Node 24. The fixed-bit replay test checks the sim independently of native Math.
- Any change to physics, a bot or a course: run the sweep, read the diff, and `sweep:update` only when the change is deliberate.
  Replays need `UPDATE_REPLAYS=1` after a deliberate sim change.
- The playtest config runs 2 workers on CI and 3 locally: one 3D ride uses about six cores of software WebGL.
- In Nic's main checkout, commit with the eval `commit` helper; plain git in a worktree.
- GPU timings on the M3 Max vary 2x between identical runs. Repeat before trusting a difference.

## Prompt for the next session

```text
Work in the Trailhead repo (github.com/squarepegg/trailhead). Read docs/HANDOFF.md, docs/ROADMAP.md and packages/ride/TESTING.md.
Start from a clean branch off origin/main, run `pnpm install`, then `pnpm --filter @viz/ride sweep` to confirm the baseline.
Ask Nic what the latest play showed; do not guess feel. Then take the next ROADMAP item he picks.
Rules: pure sim in bike.ts and run.ts, tests for every mechanic, tunables on ?tune. Before each stop: pnpm typecheck && pnpm test &&
pnpm build. Branch per change, PR, Nic merges. Update this file and ROADMAP at each gate. Never claim it is fun.
```
