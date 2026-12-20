# Trailhead roadmap

Updated 2026-12-19, at `b8e5848`. Read `docs/HANDOFF.md` first for how things work today.

## Where it stands

Trailhead is two apps on one site. The mountain (`/`) is a living dashboard of repos as riders. The ride (`/ride/`) is a
player-steered downhill game with a trail board, a mountain village, multiplayer rooms and a GitHub trail survey. They share the repo
data but meet only at links: a click on a rider opens a lap built from the repos, and nothing you do in the game shows on the
mountain.

## Direction: one bike park

The mountain is the overview and the trails are the detail. A repo's health should read at a glance on the hill and be something you
can ride. Proposed steps, in order. Each is a play stop: Nic tries it and decides before the next.

1. **Trail conditions.** Repo health as each trail's condition, on the hill and in the game: a failing build closes the trail, open
   PRs are features under construction, a quiet repo gets overgrown, a release is race day. Spec: `docs/TRAIL-CONDITIONS.md`. This is
   the only step that makes the overview more useful to someone who never rides, so it goes first. The first slice is built (hosted
   page and `?demo`, decoration only). Left: the collector (with the `gh` token) and SpacetimeDB columns, and the GitHub mountain
   switching to `conditionOf`.
2. **Riding is reading.** Each feature knows what made it ("PR 31, merged Tuesday"), so a ride is a way to look through a repo.
3. **Rivals are contributors.** Contributors ride with you, paced by what they've shipped lately. The GitHub mountain survey already
   puts up to five contributors in the field.
4. **The loop back.** Your best time and ghost show on the hill as a rider, so the game feeds the dashboard too.

Groundwork these need:

- **One repo-to-course path.** Today `course.ts` (the lap the dashboard links to) and `living.ts` (the GitHub mountain) each turn a
  repo into a course with their own rules and thresholds. Pick one, or make one feed the other, before conditions land in both.
- **One idea of "quiet".** Done: the pub, dormant and overgrown are all 60 days.

## Game

- **Feel.** Unjudged by anyone but Nic. Speed is governed by the course, so skill shows up as score, not time (see HANDOFF). Earnable
  speed needs a new energy source decided on feel, not another line tweak.
- **Tests for the trail board.** The sweep and the browser playtests cover the classic park and the repo course only. Add the long
  rides, singletrack and short laps, and a playtest for the board and village.
- **Perf soak.** On CI it checks only page errors, that frames were drawn, and heap growth, because a runner draws the 3D view in
  software. Frame, long-task and pace limits are checked only locally (`local` budget). A GPU runner would let CI check them too.
- **Ladder questions.** Dirt Merchant's slow gap, Schleyer's `player` against `expert`, Crabapple's `expert` against `steady`.

## Dashboard

The visual pass (lighting, terrain detail, vegetation, village, riders in gondolas, suspension and landing spray, sound, ride cam,
quality tiers) is done. What is left:

- **Frame rate on ordinary hardware.** Measured on an M3 Max only. The target is 60 fps at 1080p on an integrated GPU in `med`, and
  it is not demonstrated. Remaining levers: one draw call per rider part near the camera, shadow cost, MSAA, near-camera trees.
- **Looks.** The early-morning forest (`?hour=7.2&cam=descent`) is dark under the pines. No impostors for the far forest. No trailside
  detail (logs, stumps, fences, signs, lamp posts), trail signs per route, summit lodge or better lift stations. Trees don't sway. No
  tyre ruts.
- **Checked only by eye or not at all.** Sound levels (nobody has listened), cabin head clearance across rider sizes, the summit
  viewpoint after the stop rework, the pub crowd with every spot used.

## Rules of the repo

- `pnpm typecheck && pnpm test && pnpm build` after changes. Check the dashboard visually at `?hour=7`, `12`, `16.9`, `21` and the
  `?cam=` views, with no new console errors.
- Gate anything expensive on the dashboard behind a quality tier.
- The repo is public. Prefer CC0 assets and credit anything else (`packages/web/public/models/CREDITS.md`,
  `packages/ride/public/audio/credits.txt`).
- Terse code, no TODOs or stubs, clean cutovers (migrate callers, delete old code). Update README, HANDOFF and this file for
  user-visible changes.
