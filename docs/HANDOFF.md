# Trailhead handoff

Repo: `~/projects/me/viz` (github.com/squarepegg/trailhead, public). Live demo: https://squarepegg.github.io/trailhead/. Last commit: `411aa93`. **The working tree has uncommitted work** (the 3D play mode and the 2.5x hill; see below).

## R0 + R1 built (2026-12-10), awaiting the owner's replay gate

`packages/ride` (`pnpm --filter @viz/ride dev`, port 5200): pure `sim.ts` (one `TUNING` object, `?tune` sliders), `terrain.ts`, `hills.ts` (repo to hill: oldest left, width from age span, height from heat, hue from `hue`; `HILL.descent` is decoration), canvas `render.ts`, `main.ts`. URLs: default = live GitHub (`?user=`), `?demo` simulated repos, `?fake` the R0 sine toy, `?tune`. Hover a hill in the overview for its repo numbers; `O` toggles overview. `Demo` and `fetchGithubProjects` moved from `packages/web` into `packages/core`. Gate: the owner replays it 3 times in a row on fake and on real data; feel numbers (gravity, drag, hill sizes) are first guesses, tune with `?tune`.

### S0 status (juice and camera): built, awaiting owner replays (gate: 3 replays)

- `feel.ts` `FEEL`: every camera, effect and sound tunable, shown by `?tune` under TUNING. `camera.ts` (pure): bike about 120 px long at 14 m/s (900 px tall window), pulls back to 90 px at speed and in to 150 px when slow, 0.35 s look-ahead, trauma shake (landing impact, crash) plus a speed buzz. `fx.ts` (pure, seeded): dust at speed, wood chips on decks, tyre scrub smoke on brake, landing burst and squash scaled by impact, speed lines above 15 m/s. `audio.ts`: Web Audio, no assets: wind by speed, tyre voice per surface (dirt hiss, wood hum, brake squeal, silent in air), landing thud by impact, combo chime rising a pentatonic step per combo, crash. Starts on the first key; `M` mutes (localStorage `trailhead.ride2.mute`).
- Sim additions: `Bike.impact`/`impactSeq` (normal speed at each touchdown), `Bike.surface` (`air|dirt|wood`), `Ground.surfaceAt`.
- Restart: `R` (or `Enter`) restarts at any time with no menu; the finish card accepts ↑/Space/Enter/R after 350 ms. Crashes respawn at the last billboard as before.
- Evidence: 72 ride tests, workspace typecheck and tests green, build green; headless Chromium screenshots (1440x900, 1365x768) show the bike at about 125 px, dust, brake smoke and R restart; 0 page errors. Not measured: frame rate with the larger camera, and how any of it sounds or feels (headless cannot judge).
- Seen, not changed (older than S0): a pedal-only rider started at `?at=300` stopped dead in a gap pit at 0 m/s and never crashed (fallDepth 12 is deeper than the pit), so no respawn.

## What it is
Projects shown as mountain bikers on a low-poly hill instead of a Kanban board. Every repo rides routes through a bike park: up (pedal fire road, `gondola`, `express`) to the summit stop, down (`flow` gentle with berms, `jump` three jumps), then the village/pub and up again. Behaviour encodes state: newest (<10d, stage `climb`) do tricks, busy (stage `summit`) stand with a beer at the pub, dormant ride slower.

## Architecture
pnpm workspace, TypeScript, Node 26 native TS (no bun).
- `packages/core`: pure logic. Heat decay (4d half-life), stages, summit cap 5, hourly buckets, `listPublicRepos` (GitHub). Vitest.
- `packages/collector`: Node. Projects = exactly the user's PUBLIC GitHub repos (unauthenticated API; fails closed). Local clones (matched by `origin`) and Claude prompts (`~/.claude/projects`) only add activity. Pushes via reducers to SpacetimeDB. `node:test`.
- `packages/server`: SpacetimeDB TS module (`project`, `activity_bucket`, `owner`, 1-min scheduler). First writer owns it; token in `~/.config/trailhead/token`. Vitest harness.
- `packages/bindings`: generated client bindings (`pnpm stdb:generate` after module changes; commit output).
- `packages/web`: Vite + three.js. `terrain.ts` (pure maths: `COURSE` scale, `groundTop`, village/yard positions, parking grid), `course.ts` (pure: `Route`s with `at/legAt/lift/cableHeight`, `JUMP` geometry shared by dirt mesh and rider height), `dirt.ts` (jump + berm meshes lofted along routes), `lift.ts` (gondola stations, towers, cabins), `world.ts` (terrain mesh, scenery, sky; `focus()` follows the camera with the shadow box), `rider.ts` (bike + cast of characters, two-bone IK, grip hands, state machine), `triple-crown.ts` (downhill fork parts and number plate), `stage.ts` (camera/orbit, `drive`/`release` for the ride cam, bloom, tilt-shift), `ride-cam.ts` (the ride-cam director: helmet/chase/trick/orbit shots), `assets.ts` (meshopt + KTX2; `Assets.bikes`/`people`), `github.ts`/`demo.ts`/`live.ts` (data sources), `main.ts` (ride mode: `?ride`, `R`, arrows, `V`, rec; per-frame gaps between riders on the same route and parking-slot allocation for the pub/summit).
- `tiers.ts` (pure: tier table, `pickTier`, URL overrides), `quality.ts` (startup GPU benchmark, exports the resolved `quality` every expensive feature reads), `perf.ts` (`?perf` overlay: fps, p99, CPU ms, GPU timer, `renderer.info`), `lod.ts` (index-only mesh simplification with meshoptimizer, cached per geometry). Scattered props (trees, grass, bushes, flowers) are `Scatter`s in `scenery.ts`: a full and a light copy, re-sorted by camera distance (`World.lod`, radius `NEAR`), so each copy's bounds cull correctly. Riders swap to light geometry and hide parts smaller than `TINY` beyond `FAR_FROM` (`Rider.setDistance`).
- `scripts/dev.mjs`: `pnpm dev` starts loopback-only SpacetimeDB (127.0.0.1:3000), publishes, runs collector + web.
- Hosted build: `VITE_DEMO=1` reads GitHub directly (no DB). `.github/workflows/pages.yml` tests, builds, deploys on push to main.
- Models: `packages/web/public/models` (+ Basis transcoder in `public/basis`). Bike and six characters from tevy.dev (cyclist, casual-walker, dog-walker, hiker, road-worker, astronaut: they share one skeleton, so the bike poses fit all; `assets.people[].fit` matches leg length). Each repo is cast as one by hash. Bikes (`Assets.bikes`): tevy `trail`, vinish `enduro`, `hardtail`, `bmx`, `ebike` (CC BY 4.0, attribution in `CREDITS.md` and the page footer), and `downhill` = the enduro plus a triple crown for newest repos (the ones that do tricks). Each bike is described by node names and grip material in `assets.ts`; hips are placed relative to the bottom bracket and hands from the grip bounds, so adding a bike is a spec entry. `scenery.glb` is a Quaternius bundle (nature + Fantasy Inn + props) built with glTF-Transform, looked up by mesh name in `assets.ts` and drawn by `scenery.ts` `instance()` via `World.dress()`.

## Verify
`pnpm typecheck && pnpm test && pnpm build`. Visual debug URLs: `?demo`, `?hour=21`, `?cam=summit|descent|lift|climb|pub`, `?follow=<repo>&start=0.6`, `?ride=<repo>&start=0.6&shot=pov` (ride cam; `start` drops the rider mid-route; a repo with tricks is a newest one, e.g. a "today" label).

## Gotchas
- `spacetime start` must bind `--listen-addr 127.0.0.1:3000` (default is all interfaces; first writer owns DB). A stray `&` server survived once; check port 3000.
- Add new `project` columns last with `.default()` or publish needs a manual migration.
- Project key (`path`) is the GitHub URL. Collector hides local repos not on the public list.
- Commit with the eval `commit` helper, not git add.
- Visual proof: headless WebKit and headless Chromium (Apple M3 Max, ANGLE Metal). Performance: `?perf` overlay; GPU time needs Chromium (`EXT_disjoint_timer_query_webgl2`), WebKit shows fps only. M3 Max GPU timings vary 2x between identical runs (vsync-capped, clocks ramp), so repeat before trusting a difference.

## Known issues / next ideas
- Ride cam is checked in headless WebKit and Chromium screenshots. `● rec` works in headless Chromium (3 s gave a valid 960x540 VP9 webm, 2.5 MB, but no duration metadata, as MediaRecorder writes none); other browsers unchecked. Frame rate with the close camera is unmeasured on any GPU; no crash signal yet.
- No real DH/triple-crown bike model exists under a usable licence (checked tevy, poly.pizza, Kenney, Quaternius, vinish, grab3d, mint); the downhill bike is the enduro with procedural crowns. Other bikes on tevy (road, dirt, city) and vinish (road...) would need a spec entry and a check of their node names.
- The course is `COURSE` = 4.5 times the first layout (`SCALE` = 2.5 over the old 1.8; rider speeds use `RIDER_SCALE` = 1.8 so they do not grow with it); the terrain is ~195k vertices. Startup cost: terrain colouring does a brute-force nearest-trail search per vertex.
- Sound (`audio.ts`) is synthesised with Web Audio (no assets): wind, birds by day and crickets at night, cable hum and station clunks near the lifts, pub murmur, tyres for the ride cam. It starts on the first click or key, `M` or the HUD button toggles it, and the choice is stored in localStorage. Rider labels carry a state glyph.
- Lift riders sit on the cabin bench opposite the rack (`Rider.#sitInCabin`) with the bike on the rack. Riders carry a suspension spring (`#sag`) and kick up dirt on landings; new riders are spread by `spreadStart` in `main.ts`. Village houses are in; per-route signs beyond the summit trail signs are not done.
- Not every trick type was seen in screenshots; pub beer pose only checked at a few angles.
- Pub bike lean and pub yard crowding with many repos untested at scale.
- Quality tiers (`tiers.ts`: `low|med|high`, `?q=` forces one, `?trees=0&shadow=0&bloom=0&detail=1…` overrides single settings; `quality.ts`: startup benchmark picks one; `perf.ts`: `?perf`). Measured on M3 Max at 1920x1080, DPR 1, overview camera, GPU ms per frame (2x run-to-run noise, unchanged by the LOD pass within it): `high` 11-27 (median ~15), `med` ~8, `low` ~3; 4K (DPR 2) `high` was 139 ms (overview). Draw calls and triangles per frame, overview/descent camera: before the LOD pass `high` 2954 calls 6.4M tris / 1419 calls 5.5M tris; after 2106 calls 2.8M / 1266 calls 3.6M (`low`: 2087 calls 1.9M / 1250 calls 1.8M). What is left: one draw call per rider part (~1000 near the camera) and near-camera trees. Weak/integrated GPUs and Windows/Linux are unmeasured; the tier `cost` constants extrapolate from the M3 Max.
- Collector/Pages workflow uses Node-20 actions (deprecation warning).
- Optional: launchd agent for login start; richer activity signals.
