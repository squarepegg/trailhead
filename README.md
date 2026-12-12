# Trailhead

![Trailhead: projects as mountain bikers on a low-poly hill](docs/screenshot.png)

![Close-up of riders at the summit](docs/closeup.png)

**[Live demo](https://squarepegg.github.io/trailhead/)**: the real public GitHub repos of `squarepegg`, refreshed every 5 minutes. Add `?user=<github-name>` to see someone else's. Click a rider to open its repo; drag to orbit, scroll to zoom.

Your projects as mountain bikers on a low-poly hill. Instead of a Kanban board, every repo is a rider in a Whistler-style bike park:
up by pedalling the fire road or by one of two gondolas, a stop at the summit viewpoint, then down either the gentle flow trail (berms, small rolls) or the jump line (a long spiral with a dozen dirt jumps, each with ramp, gap and landing). The pub is at the bottom. Riders hold a gap to the rider ahead on the same trail, and park on a grid so they never overlap.
What a rider *does* on the loop tells you its state:

- **Newest repos** (under 10 days old) take the jump line and send the big stuff off the jumps: spins, tabletops, backflips, whips, side flips, corks. They ride downhill rigs with a triple-crown fork and a race number plate. Everyone else mostly rides the flow trail (or pops over the jumps) on trail, enduro, hardtail, e-bike or BMX bikes.
- Every rider that reaches the pub rolls the bike into a free slot in the yard, leans it over, walks to the bar for a beer, then walks back, mounts and rolls out to the lift. At the summit they park at the viewpoint and look around. Busy repos linger longer.
- **Dormant repos** ride slower, and busy ones faster.
- A rider starts the page where its data puts it in the park (new ones climbing, idle ones at the pub), then keeps going.

## Run

```sh
pnpm install
pnpm dev    # starts SpacetimeDB (if not running), publishes the module, then the collector and web on :5173
```

Ctrl-C stops everything `pnpm dev` started. `pnpm stdb:start` / `pnpm stdb:publish` run those steps on their own.

Open the web URL. (`?demo` is also the fallback when the database isn't running),
`?hour=21` forces the time of day. Click a rider to open its repo on GitHub (riders for repos without a remote don't click); hover a dot for its name. `?demo` shows simulated projects, `?cam=summit|descent|lift|climb|pub` jumps to a close-up, and `?follow=<repo>` tracks one rider (add `&start=0.6` to drop it mid-route).

**Performance.** `?perf` shows an overlay (fps, 99th-percentile frame time, CPU and GPU ms, draw calls). The scene picks a quality tier from a short GPU benchmark at startup; `?q=low|med|high` forces one. A tier sets pixel ratio, shadow size, tree and grass counts, vegetation detail, MSAA, bloom, tilt-shift and grade, valley mist, ride-cam depth of field, and terrain detail. Any of them can be overridden, e.g. `?q=med&trees=0&bloom=1&shadow=0` (`dpr`, `samples`, `shadow`, `trees`, `cover`, `detail`, `octaves`, `bloom`, `tilt`, `grade`, `mist`, `dof`).

**Sound.** Ambient sound (wind, birds, cable hum near the lifts, pub murmur, tyres on the ride cam) is synthesised in the browser and starts at your first click or key press. `M` or the button in the panel mutes it.

**Play.** Press `P` (or the `▶ play a run` button) to ride a repo down the jump line yourself (a spiral round the hill, about a minute, a dozen jumps). `A`/`D` steer (stay near the middle at the lip), `W` boost, `S` brake, `Space` pops off each lip (press it just before the front wheel leaves the ramp), and the arrow keys held at the pop pick the trick: `↑` backflip, `↓` tabletop, `←` whip, `→` spin, `↑←` sideflip, `↑→` cork, none a hop. A weak pop cases the trick. Repeating a trick halves it. The run card shows the score, your best (kept in this browser) and the repo's last push, age and event count. `Enter` rides again, `←`/`→` pick another repo, `Esc` exits. `?play` or `?play=<repo>` starts straight away.

**Ride cam.** Press `R` (or open `?ride` / `?ride=<repo>`) to ride along as one repo, Red Bull Rampage style:
a helmet cam down the descent, a chase cam elsewhere, a drone shot from above the trees when the rider throws a trick, and a slow orbit when they park.
`←` `→` switch rider, `V` locks the helmet or chase cam (`?shot=pov|chase` starts locked), `Esc` exits, and `● rec` records the canvas to a video file.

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
- `packages/web`: Vite + three.js: smooth terrain, routes (pedal climb, two gondolas, flow trail, jump line), dirt jumps and berms, glTF bike and rider posed with inverse kinematics, shadows, bloom and a tilt-shift pass.

`pnpm typecheck`, `pnpm test`, `pnpm build`.

## Credits

The bike and rider are CC0 models from [tevy.dev](https://tevy.dev): [Mountain Bicycle](https://tevy.dev/models/mountain-bicycle) and [Cyclist](https://tevy.dev/models/cyclist). The trees, rocks, plants and the pub are CC0 models by [Quaternius](https://quaternius.com). See `packages/web/public/models/CREDITS.md`.
