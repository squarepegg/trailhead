# Trailhead roadmap

## One bike park

**Your Mountain** is the front door. **See what changed** opens the report, and the `trailhead`, `event-flow`, and `streaming-ops` reports link through
the shared drop preview and back to the same repo after the ride. The **Mountain overlook** remains available without being a
prerequisite for reading a report. Report history opens frozen editions and ghosts; public repo health stays separate from ride
results. A release Cup is the first observed survey, not a build of the release tag. Contributor riders are simulated opponents.

**First ride · Meadow Run** is a green quick drop from the front door, with no tutorial gate or required race time.
Meadow Run, A-Line and `trailhead` stop the lap clock at the banner and coast into the same untimed Lift Plaza. Follow the
orange chair on the right or the Village sign on the left, and stop to enter. **Ride again** and **Take the lift** are immediate
shortcuts. **Lap details** keeps the full result and map. **Trail map** shows where you are at Lift Plaza, Summit, and Village
without moving the rider. The Canyon Outpost receipt uses the same map.

`trailhead` and A-Line share a Summit hut and Lift Plaza. Choose either exit from Summit and look across the valley for the
other line’s landmark: Big Table or Merge Flags. From Lift Plaza, the chair rides above both courses before offering the Summit
exits. A full chair ride stops outside the hut at the untimed Summit fork. Follow Merge Flags left or Big Table right; you can
turn around before either start gate. Open a gate to see the drop panel over the terrace, with **Try Upper table** available at
A-Line. **Drop in** keeps the same sign beside the trail as the timed run begins. **Skip to Summit** and **Trail shortcuts**
keep the menu route. Repo updates can change the jumps but not the fork or the named places.
The `event-flow` descent finishes at Canyon Outpost. Take the optional untimed riverside trail to roll into the same plaza;
the time in the plaza and the full receipt are from the canyon lap, not the riverside ride.
`streaming-ops` starts on a separate blue bench below Summit and finishes directly at Lift Plaza. At Sluice gate, roll the
Bypass channel or commit to the Service catwalk. **Retry Sluice gate** starts untimed from the same approach and reports the
measured exit without replacing your ranked result.
**Today on the Mountain** appears on the homepage, on the Village board down Main Street, and in its repo report. All three
open the same survey and landmark. Without a recent observed merge, the notice suggests the included broken bridge instead.
On a drop from the board, a gold diamond links the notice to a sign on the approach. Retry the named feature from the finish
without changing the survey or the ranked result.
The board also offers short unranked comparisons: try a physically changed jump beside the archived section you last rode,
or compare clean exit speeds on both lines of the same quiet bridge. Neither comparison changes your time or ghost.
Read the repo report from the board and return to the same notice without riding down Main Street again. The report's ride
shortcut opens the same survey and landmark; comparisons keep their measured exits or completed sections during that visit.
After opening the Village board once, **Back to the Village** on the home page starts at the board on this device without
starting a lap. The board names the last ridden jump when there is a real terrain change. On quiet days it can pick up a bridge
comparison using clean exit speeds saved for that exact layout.
From the chair's A-Line preview, **Try Upper table** carries the Meadow Run crouch timing into an optional section.
Stay low or pop from the same start; compare actual airtime, landing, and speed at the shared exit without affecting ranked laps.
Groomed repo jumps show the same timing cue only where the built terrain supports it.

The ride catalog leads with Meadow and A-Line; **More trails** opens the broader authored catalog. **Display → Low power**
remembers your preference, and fullscreen is optional without a rotation lock.

The next decision needs people, not a feature count. Use the five-person playtest in `packages/ride/TESTING.md`.
Measure dashboard comprehension separately from retry and return behavior. Don't infer retention from passing replays.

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
