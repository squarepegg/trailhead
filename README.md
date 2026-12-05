# Trailhead

![Trailhead: projects as mountain bikers on a low-poly hill](docs/screenshot.png)

![Close-up of riders at the summit](docs/closeup.png)

**[Live demo](https://squarepegg.github.io/trailhead/)**: the real public GitHub repos of `squarepegg`, refreshed every 5 minutes. Add `?user=<github-name>` to see someone else's. Click a rider to open its repo; drag to orbit, scroll to zoom.

Your projects as mountain bikers on a low-poly hill. Instead of a Kanban board:

- **Climbing** the fire road (left): new projects.
- **Summit**: the few busy ones, admiring the view (capacity 5).
- **Descending** the singletrack: idle time moves a project down the trail.
- **At the pub** (right): untouched for 45+ days. Touch one and it pushes its bike back up the hill.

## Run

```sh
pnpm install
pnpm dev    # starts SpacetimeDB (if not running), publishes the module, then the collector and web on :5173
```

Ctrl-C stops everything `pnpm dev` started. `pnpm stdb:start` / `pnpm stdb:publish` run those steps on their own.

Open the web URL. (`?demo` is also the fallback when the database isn't running),
`?hour=21` forces the time of day. Click a rider to open its repo on GitHub (riders for repos without a remote don't click); hover a dot for its name. `?demo` shows simulated projects, `?cam=summit|descent|climb|pub` jumps to a close-up.

Needs the `spacetime` CLI (`curl -sSf https://install.spacetimedb.com | sh`).
The server must listen on `127.0.0.1` only (`pnpm dev` and `stdb:start` do); the CLI default listens on every interface.

`pnpm --filter @viz/collector once` prints the current placement as JSON without touching the database.

## How it fits together

```mermaid
flowchart LR
  git[git repos] --> C[collector]
  cl[~/.claude sessions] --> C
  C -- ingestProject / keepProjects --> DB[(SpacetimeDB module)]
  DB -- subscription: project table --> W[three.js scene]
```

- **What it can see is decided by GitHub, not your disk.** The projects are exactly the public repos github.com lists for your
  account (unauthenticated API, so private repos can't appear; archived repos and forks you never pushed to are skipped).
  Set `VIZ_GITHUB_USER`, or it uses whoever `gh` is logged in as. If GitHub can't be reached it shows nothing rather than guessing.
- Local clones (found under `~/projects`, `VIZ_ROOTS=a:b`, matched by their `origin`) and Claude prompts in `~/.claude/projects`
  (`VIZ_CLAUDE_DIR`) only add activity to those repos. Everything else on the laptop is ignored and never sent to the database.
  Repos not cloned here still appear, positioned by their last push.
- Activity is folded into hourly buckets and only changed projects are sent. Env: `VIZ_STDB_URI`, `VIZ_STDB_DB`.
- A project's identity (`path` column) is its GitHub URL, so it's the same on every machine.
- The module stores buckets, computes placement with `@viz/core` (so all clients agree), and re-places every project each minute
  so heat keeps decaying while the collector is quiet.
- Only the first identity to write may write again. The collector keeps its token in `~/.config/trailhead/token`;
  if you reset the database, delete that file.

## Layout

- `packages/core`: pure placement logic (heat decay, stages, summit capacity, hourly buckets) and tests. Tune `DEFAULTS` in `trail.ts`.
- `packages/server`: the SpacetimeDB TypeScript module (`project`, `activity_bucket`, reducers, a one-minute scheduler) and tests.
- `packages/bindings`: generated client bindings. After changing the module, run `pnpm stdb:publish && pnpm stdb:generate`.
- `packages/collector`: Node (native TS) scanner and uplink.
- `packages/web`: Vite + three.js: smooth terrain, procedural bikes and riders, shadows, bloom and a tilt-shift pass. Climbers and descenders keep lapping their stretch of trail.

`pnpm typecheck`, `pnpm test`, `pnpm build`.
