# Trailhead handoff

Repo: `~/projects/me/viz` (github.com/squarepegg/trailhead, public). Live demo: https://squarepegg.github.io/trailhead/. Last commit at handoff: `95005c5`, tree clean, Pages deploy green.

## What it is
Projects shown as mountain bikers on a low-poly hill instead of a Kanban board. Every repo laps one loop (climb, summit viewpoint, descent over 3 kickers, pub, valley road back). Behaviour encodes state: newest (<10d, stage `climb`) do tricks, busy (stage `summit`) stand with a beer at the pub, dormant ride slower.

## Architecture
pnpm workspace, TypeScript, Node 26 native TS (no bun).
- `packages/core`: pure logic. Heat decay (4d half-life), stages, summit cap 5, hourly buckets, `listPublicRepos` (GitHub). Vitest.
- `packages/collector`: Node. Projects = exactly the user's PUBLIC GitHub repos (unauthenticated API; fails closed). Local clones (matched by `origin`) and Claude prompts (`~/.claude/projects`) only add activity. Pushes via reducers to SpacetimeDB. `node:test`.
- `packages/server`: SpacetimeDB TS module (`project`, `activity_bucket`, `owner`, 1-min scheduler). First writer owns it; token in `~/.config/trailhead/token`. Vitest harness.
- `packages/bindings`: generated client bindings (`pnpm stdb:generate` after module changes; commit output).
- `packages/web`: Vite + three.js. `world.ts` (terrain, `Circuit`, kickers, pub, sky), `rider.ts` (glTF bike + cyclist, two-bone IK, state machine), `stage.ts` (camera/orbit, bloom, tilt-shift), `assets.ts` (meshopt + KTX2), `github.ts`/`demo.ts`/`live.ts` (data sources), `main.ts`.
- `scripts/dev.mjs`: `pnpm dev` starts loopback-only SpacetimeDB (127.0.0.1:3000), publishes, runs collector + web.
- Hosted build: `VITE_DEMO=1` reads GitHub directly (no DB). `.github/workflows/pages.yml` tests, builds, deploys on push to main.
- Models: CC0 in `packages/web/public/models` (+ Basis transcoder in `public/basis`). Riders from tevy.dev; `scenery.glb` is a Quaternius bundle (nature + Fantasy Inn + props) built with glTF-Transform, looked up by mesh name in `assets.ts` and drawn by `scenery.ts` `instance()` via `World.dress()`.

## Verify
`pnpm typecheck && pnpm test && pnpm build`. Visual debug URLs: `?demo`, `?hour=21`, `?cam=summit|descent|climb|pub`, `?follow=<repo>&start=0.6`.

## Gotchas
- `spacetime start` must bind `--listen-addr 127.0.0.1:3000` (default is all interfaces; first writer owns DB). A stray `&` server survived once; check port 3000.
- Add new `project` columns last with `.default()` or publish needs a manual migration.
- Project key (`path`) is the GitHub URL. Collector hides local repos not on the public list.
- Commit with the eval `commit` helper, not git add.
- Headless WebKit screenshots are the only visual proof so far; no real-GPU perf measured.

## Known issues / next ideas
- All riders share one cyclist model/kit; only bike paint varies. Add per-project jersey tint.
- Position on the loop no longer encodes state after riders loop; consider a state badge in labels.
- Not every trick type was seen in screenshots; pub beer pose only checked at a few angles.
- Pub bike lean and pub yard crowding with many repos untested at scale.
- Perf on real hardware (shadows 2048, MSAA 4x, bloom, tilt-shift) unmeasured; add a quality toggle if heavy.
- Collector/Pages workflow uses Node-20 actions (deprecation warning).
- Optional: launchd agent for login start; richer activity signals.
