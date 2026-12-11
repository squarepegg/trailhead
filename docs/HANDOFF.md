# Trailhead handoff

Repo: `~/projects/me/viz` (github.com/squarepegg/trailhead, public). Live demo: https://squarepegg.github.io/trailhead/. Ride work is committed through `f352fb6`. `packages/web` has uncommitted 3D play-mode work (frozen, not part of the ride game).

## Ride (packages/ride), state at 2026-12-10

A 2D bike-park game over your repos. `pnpm --filter @viz/ride dev` (port 5200): the game at `/` (`?demo` = simulated repos, `?at=<x>` starts mid-course, `?tune` sliders), the pump-track sandbox at `/sandbox.html`. Checks: `pnpm typecheck && pnpm test && pnpm --filter @viz/ride build` (111 ride tests at last run). Commits so far: `0e7a4fa` S0 juice, `f048076` pump/consequences/doubles, `72b7261` sandbox, `866483c` lives + auto-pedal + flat sandbox, `f352fb6` air tricks. Feel is unjudged by any agent; headless runs prove mechanics, not fun.

### How it plays now

- **Controls.** Pedalling is automatic (manual pedalling was tiring and competed with pumping). Space: hold to load, let go to push (pump on terrain, bunny hop on flat); in the air Space is superman. ↓ brake. ← → flip in the air. Z whip, X barspin, C can-can (taps); ↑ no-hander, ↓ tabletop, Space superman (holds). R or Enter restarts, M mutes, ↑/Space/Enter starts.
- **Lives.** 3 per run (`RUN.lives`). A crash (head, hard landing, trick botch, fell into a pit, stalled) costs a life and respawns at the last billboard; the third ends the run (`Run.dead`, "Game over"), score lost, best kept in localStorage `trailhead.ride2.best`.
- **Consequences, not rails.** A touchdown over `bailImpact` (12.5 m/s into the surface) is a crash: flat landings, casing a gap, hitting a wall. `gap` and `double` are not fair to a do-nothing rider; the other chunks still are (`chunks.test.ts`). `airDrag` 0.6, so coasting tops out near 13 m/s; speed is built by pumping. Kickers and big drops are windowed about 12 to 17 m/s.
- **Pump** (`bike.ts`, TUNING `pumpDepth/Reach/In/Out`): `ext` moves the wheel offset and wheel-contact velocity, so the push goes through the tyres, no fake impulse. Measured on 14 m rollers: pedalling alone 12.0 m/s, well-timed pump 14.7, mistimed 9 or a crash. Logs: rolling drops 14 to about 7 m/s, a hop released about 3 m before each crest keeps about 12.
- **Tricks** (`tricks.ts`, `TRICK`; not yet on the `?tune` panel): tap tricks must finish before touchdown (unfinished = sketchy landing, combo lost); holds must be released 0.3 s before touchdown (else crash `trick`). Hold pay per second: hands 120, tabletop 220, superman 260; taps: whip 140, barspin 90, can-can 70. Different tricks in one jump multiply by 1 + 0.5 per extra distinct trick; added before the combo multiplier. HUD shows LET GO / FINISH IT near touchdown (`Bike.timeToLand`). Poses are drawn in `render.ts`.
- **Juice** (S0): `feel.ts` `FEEL` (on the `?tune` panel), `camera.ts` (bike about 120 px at 14 m/s, look-ahead, trauma shake), `fx.ts` (dust, chips, scrub smoke, landing squash, speed lines), `audio.ts` (Web Audio, no assets, `M` mutes).
- **Course** (`course.ts`, `MAP`): the 6 most recently touched repos become stretches; events -> jumps, age span -> rollers, heat -> drop-in steepness, touched in 7 d -> gap, dormant -> mellow, a hash picks a style and two or three man-made features from it (see "More down, more features"). Rivals (`rivals.ts`) are still ghosts on the design line paced by heat (9 + 8(1 - e^(-heat/6)) m/s times a slope factor), with no physics, pits or crashes, so hot ones are faster than a human can be. Known mismatch, fix not built.

### Skill ladder (`bots.ts`, `skill.test.ts`, demo course, 200 s)

coast and pedal-only do not finish (pedal-only dies in lives and scores about 6.9k); a rider who only brakes before jumps finishes with 0 crashes (11.3k); plus terrain pumping 15.0k; plus popping lips and hopping logs 22.8k (over 3x pedal-only); plus whip/barspin in the air scores over 1.15x that again, still 0 crashes.

### Pump-track sandbox (`sandbox.html`, `sandbox.ts`, `sandbox-main.ts`)

Built to test whether the core loop is fun alone. Slope -0.03, 10 rollers of 12 m (0.8) then 8 of 9 m (0.55), starts at 6 m/s. Default mode `auto`; `hold`, `tap` (alternate ← →), `cadence` (alternate ← → at a 0.28 to 0.55 s rhythm) are kept for comparison via `?mode=` or Tab (the owner called tap tiring, so the game has none). A translucent coasting ghost and a "vs coasting" readout show what your pumping is worth; green and orange dots mark where to hold and let go (H hides); 1-5 rates the mode; E downloads the log (`telemetry.ts`: laps, pump cycles with release distance to the trough, summary and timing curve; also localStorage `trailhead.sandbox.log`). Bot lap times: coast 43 s, pedal only 25.8, pump only 30.1, pedal plus well-timed pump 22.6, mistimed pump 35.6. Caveat: a pumped lap is about 50% airborne, so it can read as hopping; lower `aAmp` or lengthen `aRoll` in `SANDBOX`. Per-cycle `gain` is a noisy energy measure (includes drag); read trends.

### Owner feedback so far

"It feels the same" (before S0); no pump, no gaps/doubles, "on rails"; pedalling sucks, tap especially tiring and in the way of pumping; wants a skill game you can hone like the snowboarding one (3 lives, score lost on game over, high score kept); spin in the air is weak, wants a range of tricks. The pump-track sandbox as first built was "useless" (coasting worked, pumping was a small bonus); it was rebuilt flat.

### Open items

1. Owner plays the game and the sandbox (`?mode=auto`) and says what is missing; judge feel only through that plus numbers.
2. Score system around skill: flow, trick chains, a multiplier you can lose, risk lines (greedy line per feature). Whoops pumping, manuals, earned landing assist are not built.
3. Rivals: either cap their pace to a human range or run them through the bike sim with bots (preferred: passing a repo then means riding better).
4. Goals and loop (par times and medals per repo, best-run ghost, sector splits, named rival); variety (stretch grammar, daily seed); live data as events (new push spawns a kicker with the commit message). Keep the provenance rule: every hill, colour, label and ghost maps to a named repo field or is labelled decoration; data never decides the score.
5. Put `TRICK` and `PEDAL` numbers on `?tune`; trick sounds and juice; more tricks.
6. Seen, not changed: a double or gap can crash a pedal-only rider repeatedly at the same spot (it dies in 3 lives), by design.

### 2.5D view (2026-12-10)

`?view=3d`, or V in the game, shows the same run in three.js (`render3d.ts`, loaded on demand, 497 kB chunk; the 2D page is unchanged). The sim is still the side profile and never reads the 3D scene, so both views play identically. The seam is `Course.plan` (`plan.ts`, pure, tested): `plan.at(x)` gives world X, Z and heading for profile distance x, so the profile winds down a hillside. Turns sit only in berm, swell, rollers, whoops and logs features (never in a jump) and alternate around the fall line; `hash32` of the repo paths seeds the jitter. `render3d.ts` builds the terrain by sweeping cross-sections along the plan (trail columns carry the sim heights exactly, so a gap is a slot; side terrain is a sidehill plus banking in turns), decks and posts, log cylinders, signs, billboards, instanced pines, rivals as translucent bikes, dust, a chase camera on the right (`?cam=back,side,up` to tune) that stays above the bank, and a low-poly rider with IK limbs posed for every trick. The 2D canvas stays on top as the HUD (`drawOverlay`). Headless WebKit: 60 fps at 1280x720; poses checked in screenshots (table, superman, no-hander, whip, barspin; can-can not seen). Not done: lip flags, bike/char models from `packages/web` (primitives only), sun and fog by time of day, camera collision beyond the bank clamp, mobile.

### Direction agreed with the owner (2026-12-10)

Runs, not one lap: each repo is its own fixed run down the mountain (like Whistler's trails), seeded by its path, with an archetype from its fields (flow, tech, send, woods, pump) that picks the feature mix; not random per play. New content (rock slab surface, rock roll, step-down, wallride as a wall-tagged surface that sticks above a speed and angle, A/B lines as `Deck`s over the ground, manuals) is added data-first as `Feature`s so both views draw it, and each feature offers one natural trick instead of a trick the player must discover. Order, with a play stop after each: 1 run per repo on the existing chunks, 2 surfaces and features, 3 feature-bound tricks, 4 forks, 5 polish the 2.5D view (it is a skin; do not fork the sim).

### More down, more features (2026-12-10, owner: "not just rolling dirt")

Each stretch now opens with a drop-in (`chunks.ts` `steep`: ease onto a pitch of 20 to 35 percent by heat, hold 30 m, ease onto a flat bench that sheds the speed it built). A repo whose hash says `tech` (not dormant) drops in on a rock `slab` instead (`Ground.rocks`, surface `rock`, `TUNING.rockGrip` 0.3: brakes and drive bite less, so braking on it barely holds speed). `buildCourse` picks a style per repo by hash (`flow`, `tech`, `send`, `woods`; decoration, shown on the sign) and two features (three when hot) from that style's pool, plus a new `table` chunk (ramp, flat top, drop-off). Run is about 2.6 km and 3 to 4 minutes on the demo. 3D: lip flags, boulders beside slabs, grey rock, camera on the right so travel reads left to right and the view pitches down steep faces. Fair-to-do-nothing tests cover `steep`, `slab`, `table`; the bot ladder still holds (`skill.test.ts` now 260 s). Tuning I had to do: a 14 m bench at -0.04 sent the popping bot into a big drop at 17 m/s, so the bench is 22 m at -0.02. Not built: wallride, manual, forks, `pump` style, rock roll, rivals that ride the new terrain. Difficulty is not retuned: steeps add speed that must be braked.

### Owner feedback, round 2 (2026-12-10)

- Nothing on screen said how to do the tricks. Done: `drawHud` has an always-on controls legend (ground, air, taps, holds, R/M/V), also over the 3D view.
- "The slopes are too gentle, I want a proper downhill bike course like Whistler, e.g. A-Line, and other fun tracks." Not done; plan below. Today the baseline is `S0` = -0.12 (about 7 degrees) with 20 to 35 percent drop-ins; coasting tops out near 13 m/s (`airDrag` 0.6) and jumps are drawn for `DESIGN_SPEED` 14 m/s.
- Earlier: each repo should be its own fixed run (like a named Whistler trail), different route, jumps, gaps, wall rides, slabs; tricks must be discoverable (done: legend; planned: one natural trick per feature).

### Plan: a proper downhill course (agreed direction, not built)

Facts about real parks are from general knowledge, not checked against sources here: Whistler's A-Line is a flow trail of linked tables, berms and step-ups at a steady fast grade; other trails there mix steeper tech (rock rolls, wood features, roots). Aim for that feel, not a replica.

1. **Make grade a parameter, not a constant.** `S0` is imported by every chunk. `PathBuilder` already carries `slope`: change chunks to read `p.slope`, and give each run a baseline grade (flow about -0.18 to -0.22, tech steeper and slower, send about -0.2). Chunks must still end on the baseline.
2. **Re-budget speed.** At -0.2 coasting terminal speed is about 17 m/s with the current drag (inference, from m g sin(theta) / drag; measure it). Retune `airDrag`, `DESIGN_SPEED` and the fair windows (`chunks.test.ts` `FAIR` speed lists, `bots.ts` `maxLipSpeed`) together so a do-nothing rider is still never hurt by a jump, and the brake and pump still matter. The bot ladder in `skill.test.ts` is the gate: safe rider finishes with 0 crashes, expert far ahead of pedal-only.
3. **Sections instead of a feature list.** A run is a sequence of named sections with a grade each: drop-in, flow rhythm (berm, table, berm, step-up, repeat; the A-Line section), steep tech (rock roll, slab, roots, wood), a send section (big gaps, doubles, step-downs), a pump section (whoops, rollers) and a finish jump line. Style picks the section mix; heat picks steepness; events pick jump count; the path hash picks the order and the details. Same repo gives the same run every time.
4. **Features still to build:** step-up, step-down, wallride (wall-tagged surface that sticks above a speed and angle, exits with a push-off), rock roll (steep rock with a commit line), manual on flats and slabs, A/B lines as decks over the ground (a fast risky high line, a slow safe low line), roots/chatter on tech sections. Each gets a natural trick and a legend line.
5. **3D to match:** steep faces need to look steep (camera pitch is in; consider a lower camera and wider FOV on descents), berms need real banked walls (banking exists, the wall does not), wood features with planks, switchback legs (the plan already alternates headings).
6. **Order, with a play stop after each:** (a) grade parameter plus speed re-budget on the current features, so existing runs simply feel steeper and faster; (b) the section grammar and a longer A-Line style run; (c) step-up/step-down/wallride/rock roll; (d) forks and manuals. The owner plays and decides at each stop.

### Prompt for the next session

```text
Work in ~/projects/me/viz (Trailhead). Read docs/HANDOFF.md "Ride" first, then personal-brain/workstreams/trailhead/STATE.md. Do not touch packages/web.

Current owner priority (2026-12-10): do "Plan: a proper downhill course" (above) before the score system and rivals.

Goal: a skill game you can hone (3 lives, high score kept, bike-park and pump-track skills). Mechanics exist: auto-pedal, pump, bail, gaps/doubles, tricks, lives. Start by asking the owner what the latest play showed; do not guess feel. Then, in gated steps, stop after each and ask the owner to play it:
1. Skill score: chain clean landings and tricks into a flow multiplier that is lost on a crash or sketchy landing; a greedy line per feature (higher, faster, riskier, better multiplier). Measure with the bot ladder first (extend skill.test.ts so the expert beats the safe rider by a wide margin and the do-nothing rider stays alive but slow where it can).
2. Rivals as bots through the real bike sim (skill from a repo field), so passing them is earned.
3. Goals and loop: par times and medals, best-run ghost, sector splits.

Rules: pure sim in bike.ts/run.ts (no DOM), tests for every mechanic, every tunable on ?tune, pnpm typecheck && pnpm test && pnpm --filter @viz/ride build before each stop, screenshots from headless Chromium, commit with the eval commit helper (never git add), update docs/HANDOFF.md at each gate. Never claim it is fun; fun is the owner's call.
```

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
