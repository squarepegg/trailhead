# Trailhead handoff

Repo: `~/projects/me/viz` (github.com/squarepegg/trailhead, public). Live demo: https://squarepegg.github.io/trailhead/. Last commit at handoff: `95005c5`, tree clean, Pages deploy green.

## What it is
Projects shown as mountain bikers on a low-poly hill instead of a Kanban board. Every repo rides routes through a bike park: up (pedal fire road, `gondola`, `express`) to the summit stop, down (`flow` gentle with berms, `jump` three jumps), then the village/pub and up again. Behaviour encodes state: newest (<10d, stage `climb`) do tricks, busy (stage `summit`) stand with a beer at the pub, dormant ride slower.

## Architecture
pnpm workspace, TypeScript, Node 26 native TS (no bun).
- `packages/core`: pure logic. Heat decay (4d half-life), stages, summit cap 5, hourly buckets, `listPublicRepos` (GitHub). Vitest.
- `packages/collector`: Node. Projects = exactly the user's PUBLIC GitHub repos (unauthenticated API; fails closed). Local clones (matched by `origin`) and Claude prompts (`~/.claude/projects`) only add activity. Pushes via reducers to SpacetimeDB. `node:test`.
- `packages/server`: SpacetimeDB TS module (`project`, `activity_bucket`, `owner`, 1-min scheduler). First writer owns it; token in `~/.config/trailhead/token`. Vitest harness.
- `packages/bindings`: generated client bindings (`pnpm stdb:generate` after module changes; commit output).
- `packages/web`: Vite + three.js. `terrain.ts` (pure maths: `COURSE` scale, `groundTop`, village/yard positions, parking grid), `course.ts` (pure: `Route`s with `at/legAt/lift/cableHeight`, `JUMP` geometry shared by dirt mesh and rider height), `dirt.ts` (jump + berm meshes lofted along routes), `lift.ts` (gondola stations, towers, cabins), `world.ts` (terrain mesh, scenery, sky; `focus()` follows the camera with the shadow box), `rider.ts` (bike + cast of characters, two-bone IK, grip hands, state machine), `triple-crown.ts` (downhill fork parts and number plate), `stage.ts` (camera/orbit, `drive`/`release` for the ride cam, bloom, tilt-shift), `ride-cam.ts` (the ride-cam director: helmet/chase/trick/orbit shots), `assets.ts` (meshopt + KTX2; `Assets.bikes`/`people`), `github.ts`/`demo.ts`/`live.ts` (data sources), `main.ts` (ride mode: `?ride`, `R`, arrows, `V`, rec; per-frame gaps between riders on the same route and parking-slot allocation for the pub/summit).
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
- Headless WebKit screenshots are the only visual proof so far; no real-GPU perf measured.

## Known issues / next ideas
- Ride cam is only checked in headless WebKit screenshots. Not verified: the `● rec` recording (MediaRecorder), real-GPU frame rate with the close camera, and crashes (no CI/failure signal yet, so no wipeouts).
- No real DH/triple-crown bike model exists under a usable licence (checked tevy, poly.pizza, Kenney, Quaternius, vinish, grab3d, mint); the downhill bike is the enduro with procedural crowns. Other bikes on tevy (road, dirt, city) and vinish (road...) would need a spec entry and a check of their node names.
- The course is `COURSE` = 1.8 times the first layout; the terrain is 87k vertices and the scene about 700 trees and 2.6k grass tufts, so real-GPU frame rate is the thing to measure first. Startup cost: terrain colouring does a brute-force nearest-trail search per vertex.
- Position in the park no longer encodes state after riders loop; consider a state badge in labels.
- Lift riders hang their bike on the cabin rack with the person hidden; riders spawn at the same progress can overlap until the gap logic separates them. Lift towers cross the jump line's east end. Village houses/signs beyond the summit trail signs are not done.
- Not every trick type was seen in screenshots; pub beer pose only checked at a few angles.
- Pub bike lean and pub yard crowding with many repos untested at scale.
- Perf on real hardware (shadows 2048, MSAA 4x, bloom, tilt-shift) unmeasured; add a quality toggle if heavy.
- Collector/Pages workflow uses Node-20 actions (deprecation warning).
- Optional: launchd agent for login start; richer activity signals.
