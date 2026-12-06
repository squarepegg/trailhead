# Trailhead roadmap: from low-poly diorama to a polished living dashboard

Target: **stylised-realistic** (soft PBR, rich light, painterly detail), not photoreal. It stays a **living dashboard** of repos (no player-steered game). Read `docs/HANDOFF.md` first for architecture; this file is what is left.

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
