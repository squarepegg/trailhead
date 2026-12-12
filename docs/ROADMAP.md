# Trailhead roadmap: from low-poly diorama to a polished living dashboard

**Direction changed 2026-12-10: the 3D scene is frozen; the next work is a 2D momentum rider (see "Direction" below).** Everything under "State at hand-off" and "Work, in order" describes the frozen 3D scene and stays as a record. Read `docs/HANDOFF.md` first for architecture and the next-session prompt.

## State at hand-off (last commit `0e8d55a543` on `main`, not pushed)

Done and visually checked in headless WebKit (never on a real GPU):
- Whistler-style park: routes `pedal | gondola | express` up, `flow | jump` down (`course.ts`, pure), dirt jumps and berms (`dirt.ts`), gondola stations/towers/cabins (`lift.ts`), parking grids, per-route gaps, six bike kinds, six characters, ride cam.
- Lighting pass: sky dome PMREM-filtered into `scene.environment` (re-baked when sun moves, `World.updateEnvironment`), custom aerial-perspective fog patched into every material (`atmosphere.ts`, `FogExp2` + `Material.prototype.onBeforeCompile`; custom `onBeforeCompile` materials must call `patchFog`), colour grade + vignette pass, softer tilt-shift, 4096 shadow map.
- Terrain/dirt detail: procedural grass/dirt/rock + bump in the shader (`terrain-material.ts`, `withGroundDetail`), per-vertex `splat` weights.
- Contact shadows: instanced blobs under trees/rocks/buildings/stations and every rider (`contact.ts`, `World.contact`, fed in `main.ts`).

Known gaps / caveats:
- **Frame rate is heavy.** Measured only on an Apple M3 Max: 1080p DPR 1 overview GPU 11-27 ms in `high`, ~8 `med`, ~3 `low`. The perf pass cut `high` overview from 2954 calls / 6.4M triangles to 2106 / 2.8M (descent 1419 / 5.5M to 1266 / 3.6M) with distance LOD for scattered props and riders (`lod.ts`, `Scatter`, `Rider.setDistance`); GPU ms did not visibly move on the M3 Max. Integrated GPUs unmeasured, so the 60 fps budget there is unproven. Remaining levers: one draw call per rider part near the camera (merge or share materials), shadow cost, MSAA, near-camera tree triangles.
- Cabin riders are seated by IK (`Rider.#sitInCabin`); checked by screenshot on one rider only, not across rider sizes (head clearance under the cabin roof is unverified).
- Recording (`● rec`) works in headless Chromium only (see HANDOFF). Pedalling legs checked only visually from two frames.
- Foliage cards are still alpha-cut Quaternius cards (now the full-detail MegaKit trees); no impostors.
- Village is the Inn, a bell tower, two houses, a stable, two market stands and a well; summit has only flag, cairn, FLOW/A-LINE signs.
- Early-morning forest (`?hour=7.2&cam=descent`) is still dark under the pines; the overview horizon is less milky but still hazy.
- The built-in GTAO/SSAO passes were rejected: their normal pass renders cut-out foliage as solid cards.

## Rules of the repo (keep)
- `pnpm typecheck && pnpm test && pnpm build` after changes; verify visually with the dev server (`cd packages/web && pnpm exec vite --port 5199 --strictPort --host 127.0.0.1`) and the headless browser. Useful URLs: `?demo&hour=14`, `?cam=overview|summit|descent|lift|climb|pub`, `?follow=<repo>&start=0.5` (+ `tab.wheel` to zoom), `?ride=<repo>&start=0.6&shot=pov|chase`. Demo repos include `brain`, `otel-kotlin` (newest, does tricks), `trailhead`.
- Licences: repo is public. Prefer CC0; vinish bikes are CC BY 4.0 (credited in `public/models/CREDITS.md` and the footer). Add credits for anything new.
- Style: terse, no TODOs/stubs, clean cutover (migrate callers, delete old code), docs only for user-visible changes. Commit with the eval `commit` helper, never `git add`.
- Gate everything expensive behind a quality tier (see step 0).

## Direction: a 2D momentum rider over your repos (decided 2026-12-10)

Why the change: the 3D play mode (P0, tried 2026-12-06 to 12-07) was on rails (a distance along a fixed curve plus a lane offset, with a scripted jump arc), and the free low-poly assets cap how good the scene can look for one person. The owner's verdict was "lame". The data-to-world mapping (heat, age, stage) is the good part; the game layer was the weak part and cannot be rescued by polish.

Goal: **one 2D world that is both the living dashboard and a game that is fun on its own.** Audience: visitors to the live demo (desktop keyboard or mouse, one click to start, first ride within 5 s).

The game is Tiny Wings / Alto style: a rider on a heightfield, one button. Slopes give speed, holding dives (more downforce), releasing on an upslope launches, holding in the air spins, a landing aligned with the slope is clean and a bad one costs speed. Real physics, so skill matters; this is the thing the 3D version lacked. The terrain is built from the repos: **each repo is a hill**. Zoomed out the same world is a timeline landscape of the work (the dashboard); zoomed in it is the ride.

Bounds:
1. **Fun first, data second.** The core ride must pass its gate (R0) with a fake heightfield and no repo data before any data is mapped. This is the order that was wrong last time.
2. **Provenance rule.** Every hill, colour, label and ambient rider maps to a named repo field, or it is labelled decoration.
3. **Data in, play on top.** Repo data is read-only input. Skill decides the score; a repo's data never does. Play never writes to a repo or the database.
4. **Never punish a repo for being old.** An old repo is a wide, gentle, rolling hill (a mellow stretch), never a harder one.
5. **Art budget: flat vector.** Gradients, parallax layers, silhouettes and a palette per time of day. No sprite art, no 3D, no photoreal target.
6. **Cut list:** multiplayer, accounts, server-side scores (bests live in `localStorage`), private repos, a physics engine library, mobile polish (keyboard and mouse hold first; touch is the same one input, so it comes free), levels beyond the repo-built course.

Stack: raw Canvas 2D in a new package `packages/ride` (Vite, TypeScript, no three.js). The simulation is pure TypeScript with a fixed timestep (`sim.ts`, no DOM) so it is unit-testable and deterministic; rendering is separate. `packages/web` (3D) stays as it is, unmaintained, until the 2D build replaces it in the Pages workflow.

Reuse: `packages/core` (`buildViews`, heat, stages, `listPublicRepos`), `packages/web/src/github.ts` and `demo.ts` (data and simulated projects), `audio.ts` (synthesised ambience; needs new sounds for wheels and landings), `play.ts` scoring ideas (`Run`, trick grades), the run card, `.github/workflows/pages.yml`. The collector and SpacetimeDB only matter for local activity and are not needed for the hosted demo.

| Phase | Scope | Gate (must pass to continue) |
|---|---|---|
| **R0 toy** | `packages/ride`: pure `sim.ts` (rider on a heightfield, gravity along the slope, hold-to-dive, launch off upslopes, hold-to-spin in the air, clean-landing check, speed loss on a bad one), a canvas renderer with grey shapes, a fake heightfield of sines and bumps, score from distance, air time and clean landings. Unit tests on the sim: never below the ground, speed gained going down, a landing aligned with the slope is clean and a flat-on-your-back landing is not. | **You replay it 3 times in a row, voluntarily, with no repo data and no art.** If not, tune the physics for at most one more day; if still not, stop the 2D build and keep the 3D dashboard (option A). |
| **R1 repos as hills** | Replace the fake heightfield with one built from `ProjectView`s: order oldest to newest left to right, width from age span (`firstSeen` to `lastTouched`), height from heat, hue from `hue`, name label on each hill, valleys between. Simulated projects (`demo.ts`) and live GitHub data both feed it. Run card shows the repos you rode. | A stranger can say which hill is which repo and why one is taller. The ride is still fun on real data (replay gate again). |
| **R2 living dashboard** | The title screen is the dashboard: the whole course zoomed out, ambient riders on it (one per repo, pace from heat, the repo's stage decides where it rests), refreshed from GitHub every 5 min, with a new push visibly raising its hill. Press a key or click to drop in as one repo and ride. | The page is worth leaving open without playing it, and playing it is one click. |
| **R3 look and sound** | Parallax layers, a palette per time of day (reuse the hour logic), dust and trail particles, wheel, landing and trick sounds, a ghost of your best run, the daily stale-repo pick. | Looks cohesive in a screenshot at 1080p; holds 60 fps on the M3 Max and an integrated GPU if one is reachable. |

Known risks (state them at each gate):
- **No commit history on the hosted demo.** GitHub unauthenticated allows about 60 requests an hour, so per-repo commit history is out of reach there. The mapping uses only `created_at`, `pushed_at`, size and the existing heat. Whether that is "meaningful" enough is untested; if it is not, the collector path (local activity) can feed a richer version for the owner only.
- **The feel is the product.** Tiny Wings feel depends on slope-to-speed and dive tuning; expect several tuning passes. Put every tunable in one `TUNING` object and show it with `?tune`.
- **One input can run out of depth.** If R0 passes but feels thin, the cheapest extra verbs are a second button (brake or pump) and trick chains, not more terrain types.

## Work, in order

### 0. Measure and set quality tiers: done (see below), but the budget is not met
- Done: `?perf` overlay (`perf.ts`), `?q=low|med|high` + per-setting overrides (`tiers.ts`), auto-pick from a startup benchmark (`quality.ts`), tiers gate DPR cap, shadow map size (or off), tree/cover counts, MSAA, bloom, tilt-shift, grade, terrain octaves and env re-bake rate.
- Measured on a real GPU (M3 Max) only. Weak GPU: unmeasured. Tier `cost` constants and `BUDGET_MS` are extrapolations; recalibrate with `?perf` on other hardware (benchmark ms/layer is shown in the overlay).
- Budget: 60 fps at 1080p on integrated GPU in `med`. Not demonstrated. Profile before adding anything below.

### 1. Lighting follow-ups: partly done
- Done: dawn/dusk sky fill (hemisphere + IBL intensity rise with a low sun, neutral ground bounce), thinner fog (0.0026) and a bluer sky gradient for the milky overview, brighter moonlight and night ambient, round stars and a moon disc in the sky shader, valley mist plane (`mist` tier setting, med/high). Checked at `?hour=6, 7.2, 12, 16.9, 21, 23`. Sunrise/sunset colours were not retuned.
- Not done: the early-morning forest (`?hour=7.2&cam=descent`) is only slightly brighter and still dark under the pines; light shafts; cascaded shadows (kept one map with `World.focus`); sun glow/bloom threshold tuning. The moon disc has not been seen in any view (the overview and ride cams never look at it).
- The overview camera never sees the sky (the horizon is above the frame), so sky changes only show from the ride cam or low orbits.

### 2. Terrain and ground: partly done
- Done: far ground uses `withGroundDetail` with grass weights, plus large-scale (`macro`, ~160 m) dry/lush patches on all ground; wet/dry patches (~15 m) in the dirt shader; wind sway on grass, flowers and ferns (`swayInWind` in `scenery.ts`, bends from the feet, `World.update` advances `wind`). Checked by screenshot diff that the tufts move, and 0 console errors.
- Not done: tyre ruts/decals from rider traffic and berm lips; macro height detail in `groundTop` (skipped: it is shared by course, dirt, contact and riders, so it needs a route re-plot); denser undergrowth with an LOD ring; stream/lake.
- Trees do not sway.

### 3. Vegetation and props
- Done: the earlier trees were decimated copies of the MegaKit models. Now `nature.glb` holds the full-detail originals (5 pines, 5 broadleaf, 2 dead trees, CC0), each at its own height; dead trees are about 4% of the forest. Tier `detail` thins them at load (`lod.ts`) and the `Scatter` far copy thins them further, so tris stay near the previous level (overview high 2.8M to 3.1M, descent high 3.6M to 4.3M).
- Not done: impostors for the far forest, trailside detail (logs, stumps, mossy boulders, fences, signs, lanterns), aspens (the pack has none). Contact blobs follow trees automatically.

### 4. Whistler village and park buildings: partly done
- Done: `village.glb` (CC0 Medieval Village Pack by Quaternius via poly.pizza: bell tower, 2 houses, stable, 2 market stands, well, flat-colour materials, 598 KB) placed on the meadow south of the pub by `World.#addVillage` (pub coordinates, `#keepClear` circle added). Windows share the pub's `#windows` material so they glow at night; roofs share one terracotta material. `?cam=village` views it. Lift towers now slide along their line to stay 5 units off the jump and flow trails (`avoid` in `Route`, covered by `course.test.ts`).
- Not done: better lift station architecture and banners, a summit lodge, trail signage per route with difficulty colours, lamp posts. The third house (House_4) is a roofless 1 m shed and was left out.

### 5. Characters, bikes and motion: done as far as the assets allow
- Done: riders sit in the gondola cabins (IK on the bench opposite the rack); suspension and landing as one damped spring per rider (`#sag`: legs extend at the lip, take the landing, and squash where the trail flattens out of a steep; it lowers the hips and tips the spine); a ring of dirt (14 puffs flying sideways) at every landing, with `puff` drifting; two more tricks (`sideflip`, `cork`; the six are blended by the existing eased attitude, back to level at touchdown); cornering lean scales with speed; new riders are spread out (`spreadStart` in `main.ts`: down-route starters at least 10 units past the summit stop and 5 apart on a route).
- Not verified: the landing squash and spray were not isolated in a screenshot (only that the code runs with 0 errors and a trick frame renders); the spawn spread was not compared with the old spacing (on a flow trail the 25 demo riders were at least 5 apart after 3.5 s, which also includes the existing gap logic).
- Not possible with the assets: hair and cloth motion (the rig has no hair or cloth bones, only head, jaw, eyes, spine, limbs and fingers); a real downhill bike (none under a usable licence; downhill = enduro + `triple-crown.ts`); extra wheel, chain and disc detail (the bikes already show spokes and disc brakes and have rotating cranks and wheels; rear-shock travel would need per-bike node rigging).

### 6. Sound and UI polish: done, sound unheard
- Done: synthesised ambient sound with a mute toggle (`audio.ts`; wind, birds/crickets, cable hum and clunks, pub murmur, ride-cam tyres, distance-faded) and `M` key plus HUD button; designed HUD (stage rows with colour dots and counts, status chip, sound button); state glyphs in rider labels; loading screen that fades when the first frame renders; `● rec` verified in Chromium.
- Not verified: nobody has listened to the sound (it measured non-silent in each layer and silent when muted, through an analyser tap); levels and the clunk are guesses. No tyre/dirt variation by ground type. Loading screen has no real progress, only an animated bar.

### 7. Camera: done
- Done: speed FOV and landing shake already existed (FOV widens with speed, a landing thump shakes chase and helmet cams); added a FOV punch on landing, and shots now fly into each other over 0.8 s instead of cutting (`RideCam`, covered by `ride-cam.test.ts`: biggest per-frame jump 8.3 units without the blend, under 0.5 with it). Depth of field (`BokehPass`, tier setting `dof`, `high` only) is on only while the ride cam drives, focused on what the cam looks at; tilt-shift stays the overview look and is off in the ride cam. Verified in the ride cam on the M3 Max: background blurs, riders stay sharp, 0 console errors.
- Cost: the Bokeh depth pass draws the scene again (1174 to 2332 calls, 3.6M to 7.2M triangles in the ride cam); GPU time 8.7 to 10.0 ms on the M3 Max (within the noise). The depth pass ignores alpha cut-outs, so foliage cards blur as solid cards; not examined in a forest shot. Not verified: transitions by eye in motion (only by the unit test and per-frame distance).

### 8. Fixes after review: lifts, smooth riding, real stops
- Done: the 45-unit gondola had only two end towers, so the cable cut through the hill (cabin floor 1.07 below ground); there are now at least three towers and 7 units of clearance, with `course.test.ts` checking every cabin position against the terrain. Riding: heading from a chord across the path (not the segment), eased lane and speed, and on the flow/jump berms the rider climbs the wall (`bermAt`, `BERM_RIDE`) and banks into it. Stops: `Rider` modes are now `ride`, `arrive`, `dismount`, `goto`, `stand`, `return`, `mount`, `depart`; the bike rolls along a Bezier into a yard slot and leans, the rider walks to a spot in front of the pub (`pubSpot`) facing the door with a beer, walks back, and rolls out. Everyone drinks at the pub (before, only summit repos did).
- Verified by eye (M3 Max, headless): pub cam over ~30 s shows bikes lined up and leaning, riders walking to the bar and holding beers, then walking back; chase cam shows banking in a berm on the flow trail; lift cam and overview show the towers above ground and the cable clear of the slope. Not verified: stations up close, riders at the summit viewpoint after the change, smoothness by a number (only by eye), crowd at the bar with all 40 spots used.

## Verification checklist per step
1. `pnpm typecheck && pnpm test && pnpm build`.
2. Screenshots at `?hour=7`, `12`, `16.9`, `21` and `?cam=` views; check no new console errors (the console buffer keeps old entries: compare timestamps).
3. FPS delta recorded in the commit body.
4. Update `README.md`, `docs/HANDOFF.md`, `CREDITS.md` for user-visible changes; commit.
