# Adversarial review: squarepegg/trailhead PR #17 and PR #12 (2026-12-15)

Repo: github.com/squarepegg/trailhead. Local checkout may be `~/projects/me/viz`. Nothing was posted to GitHub.
Environment note: local Node was 26; CI uses 24. `packages/ride/src/fmath.test.ts` fails locally on main too (pre-existing, not a finding).

## Verdicts
- **#17 (web/one-site, draft):** no blocking defects. Two medium UX regressions, a few lows.
- **#12 (ride/steep-flow):** do not merge as is. Stale vs main, won't compile after merge, headline claim only holds on the demo lap.
- **Merge order:** #17 first (based on current main), then rebase #12.

## #17 findings

### Confirmed
1. **Medium - touch loses GitHub link.** `packages/web/src/main.ts` `openRun` reaches GitHub only on `e.shiftKey`. Tap now navigates to the game; no touch route to the repo page. Fix: e.g. a "GitHub" link in the ride-cam bar / a long-press or visible link.
2. **Medium - local-only repo rides wrong course.** `packages/core/src/links.ts` `rideQuery` sends repos with `url === ''` (collector sets this for repos with no remote) to `?demo=&repo=<name>`. Game builds the simulated lap, shows "no repo called X", or silently shows a same-named demo repo. `links.test.ts` pins `rideQuery({name:'brain',url:''})` -> `?demo=&repo=brain`. Fix: no ride link when no GitHub URL (outside demo mode), or only use demo fallback when the dashboard itself is in demo mode; update the test.
3. **Low - Ctrl-click on macOS** is a context menu, no `click` event; README says "Cmd or Ctrl-click". Needs browser confirm; adjust README.
4. **Low - rate limit.** Each rider click makes the game refetch `api.github.com/users/<owner>/repos` unauthenticated (60/h). `load()` in `packages/ride/src/main.ts` catches and shows demo lap; status says "github unavailable" but not that the clicked repo was not loaded.
5. **Low - dev links** hardcode ports 5173/5200 (`DEV_PORT`), no `strictPort`; `pnpm --filter @viz/web dev` alone gives a dead "ride the park" link.
6. **Low - `#home` anchor** in `packages/ride/index.html` has no href until script runs.

### Verified
- `pnpm typecheck` ok; tests core 17, web 21, server 4, ride 470/471 (the 1 = fmath, env). `VITE_DEMO=1 pnpm build` ok; `dist/ride` uses relative `./assets` paths. CI: chromium + test pass.
- Browser (vite preview of built site): `/ride/?demo&repo=...` starts at that stretch; `#home` href `/?demo=` or `/?user=`; plain click navigates, Cmd-click new tab; no page errors.
### Rejected
- `lapWith` target dropped by `buildCourse` top-6 cut (list is exactly 6). innerHTML/query injection (encoded/constant).

## #12 findings

### Confirmed, blocking
1. **Stale + conflicting.** Base `088ddc5`; main moved 5 PRs (#11, #13-#16). Merging main conflicts in `aline.ts`, `course.ts`, `replays/trickster-keys-demo-lap.json`. Semantic breakage beyond text conflicts:
   - PR changes `LineBuilder` constructor 5th arg to `grade: number`; main's `packages/ride/src/park.ts:67` calls `new LineBuilder(p, GATE_SPEED, undefined, line, { brake })` -> type error.
   - Main already added its own `gap`/`drop` jumps (`LINE.pit`, `ledge`, `dropFace`, `climb`, `pump`, brake zones, `speedsAt`). PR adds different `gap`/`drop` (`pitDepth`, `dropDepth`, `dropLip`). Reconcile into one design.
   - PR retunes shared `LINE` (`lipSpeed` 13->15, `tableDrop` 0.5->2, bermGrade, ...) which the bike-park trails also use -> all park trails/replays/playtests shift and need re-validation.
   - No CI unit-test run on this branch; "379 pass" is author-local only.
2. **"Coasting and pedal-only finish clean" holds only on the demo lap** (`flow,send,flow,send,flow,send`, no tech run). Fuzz of random repo sets (1-6 repos; first 25 run through bots): coast and pedal-only die in 6/25 on #12 vs 1/25 on main; all 6 contain a tech run. Crashes: `landing` at the tech slab roll-in (twice at same x: respawn re-hits it) and at `logs` (pedal-only never hops). Expert bot finishes 25/25 on both. `skill.test.ts` only covers the demo lap for coast/pedal. Fix: make tech slab roll-in/logs survivable for a pedal-only reference rider, or narrow the claim and add a tech-run test; add a multi-style course test.

### Needs validation
- **Skill no longer pays:** new tests assert `pump.score > steady.score*0.95`, `expert.score > steady.score*0.9`, pinning "pumping/popping worth ~nothing" which the PR calls open work. Product decision; don't lock it in with tests.
- **Loosened bounds:** landing impact 5->7, avg grade <0.3 -> <0.45; replays re-recorded so "bit for bit" is only self-consistent. Needs a human playtest in a browser.
- **Build time:** random sets avg 235 ms (max 520) vs 63 ms (max 320) on main (~3.7x); demo 1.2 s per PR; main thread at load/rebuild.

### Low
- `course.ts:28` `MAP.threeFeatureHeat` comment stale (Vortex bot finding, still valid): `setsFor` adds one jump to the second set only.
- Dead code: `regrade`, `SLAB_OVER` (chunks.ts) have no callers; `bigDrop`, `stepUp` only used in tests.
- Dormant described as "gentlest fall line, 10%" in docs/test titles; fuzz average dormant stretch grade is 22% (normal 38%).
- PR body's 38% average omits the 124% steepest 5 m recorded in HANDOFF.

## Cross-PR
#17 imports/uses `SECTION_GRADE`, `FLOW_REPS`, `SEND` in `packages/ride/src/main.ts` and `course.test.ts`; #12 removes them -> conflict on those lines for whichever lands second.

## Not reviewed
Physics/geometry of #12 `aline.ts` beyond sampled claims; contents of re-recorded replays; 3D/ink render; `other-engines` CI; real GitHub-user click-through.

## Repro (fuzz)
Script generated random `ProjectView[]` (LCG seed 12345, 1-6 views, heat 0-13, idle 0-40d or 70-370d), `buildCourse`, then `Run` with `coastBot`/`pedalBot`/`expertBot()` up to 900 s sim, counting `over && !dead && crashes===0`. Recreate in `packages/ride/` and run with `node fuzz.ts`.
