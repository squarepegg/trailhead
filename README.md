# Trailhead

![Trailhead: projects as mountain bikers on a low-poly hill](docs/screenshot.png)

![Close-up of riders at the summit](docs/closeup.png)

**[Live demo](https://squarepegg.github.io/trailhead/)**: the real public GitHub repos of `squarepegg`, refreshed every 5 minutes. Add `?user=<github-name>` to see someone else's. Click a rider to ride its repo's run in the bike game (Shift-click opens the repo on GitHub); drag to orbit, scroll to zoom. The game itself is at [`/ride/`](https://squarepegg.github.io/trailhead/ride/), linked from the panel, and links back to the mountain.

Your projects as mountain bikers on a low-poly hill. Instead of a Kanban board, every repo is a rider in a Whistler-style bike park:
up by pedalling the fire road or by one of two gondolas, a stop at the summit viewpoint, then down either the gentle flow trail (berms, small rolls) or the jump line (three dirt jumps with ramp, gap and landing). The pub is at the bottom. Riders hold a gap to the rider ahead on the same trail, and park on a grid so they never overlap.
What a rider *does* on the loop tells you its state:

- **Newest repos** (under 10 days old) take the jump line and send the big stuff off the jumps: spins, tabletops, backflips, whips, side flips, corks. They ride downhill rigs with a triple-crown fork and a race number plate. Everyone else mostly rides the flow trail (or pops over the jumps) on trail, enduro, hardtail, e-bike or BMX bikes.
- Every rider that reaches the pub rolls the bike into a free slot in the yard, leans it over, walks to the bar for a beer, then walks back, mounts and rolls out to the lift. At the summit they park at the viewpoint and look around. Busy repos linger longer.
- **Dormant repos** ride slower, and busy ones faster.
- A rider starts the page where its data puts it in the park (new ones climbing, idle ones at the pub), then keeps going.

### Downhill bike park

Run `pnpm --filter @viz/ride dev` and open `http://localhost:5200`. Start with **Meadow Run** for pumping, **Crank It Up** for small tables or **B-Line** for corners. Try **A-Line Rush** for a black-diamond race, **Dirt Merchant** for gaps, **Deadfall** for roots and rock, or **The Gauntlet** for the pro line. All seven are open from day one.

Pick a trail with **1–7**, then **Enter** for the lift or **Space** to drop straight in. **Esc** returns to the village. In **Ride setup**, switch on steering, brake or landing help independently. **Practice** removes rivals and life limits, retries immediately at checkpoints and lets you rewind three seconds with **Backspace**. Choose **Conditions** for anything from dry hardpack to slick roots after rain or a descent by handlebar light.

Race a personal ghost with the same bike build, conditions and assists. Finish to earn bronze, go crash-free for silver, and complete the trail's skill challenge on a crash-free run for gold. Check **Medals and goals** for hints to secret lines. Practice, mid-trail starts and modified physics don't count. Progress stays in this browser. **V** cycles unlocked rider kits. Garage paint and clothing are cosmetic; bike shop builds change handling.

**A/D** carves left/right on dirt. Brake early with **S** or **↓**, steer through the turn and countersteer to catch a slide. Ride high on the outside bank and hold **Space** to grip harder through the turn, then release as it opens up for speed. In the air, A/D swings the rear wheel out. Release before touchdown to straighten up or lose your drive. **←/→** pitch the bike. **F** swaps chase and helmet cameras.

Hold **Space** to crouch. The blue bar under DRIVE shows how low you are. Release on a roller’s backside, a berm exit or the **gold stripes** in a trough to pump for speed. Stay low past the stripes and release up the ramp to jump instead. Hold over the crest to scrub. On flat dirt, release for a bunny hop. **W / ↑** work the same way on dirt.

On **A-Line Rush** (`?trail=a-line-rush`), pop up the face to clear the tall-flag jumps. Match the downslope for extra drive; coming up short or landing too deep costs speed and breaks the chain. Tap Z, X or C in the air for extra points and speed, but an unfinished trick costs momentum. Space tucks in the air. **R** restarts. Race position is by distance, not points.

### Mountain village

Open **Mountain village** on the trail board. All seven regular races stay open. Finish a full race and use **Copy ghost link** to challenge a friend on the same bike and settings. The link carries controls, not account or repository data.

- **Ride from summit** opens the continuous mountain. Steer off the marked trail, cross to another line, or push back up. **WASD / arrows** ride, **Shift** pushes, **Space** jumps, **P** pins a spot, **R** retries and **M** opens your map. At the bottom, **E** boards the chair. Start there with **Explore the village** to session the pump track, skatepark, dirt jumps and practice landings.
- **Marked routes** keeps the original downhill handling and rewind. Steer through forks to pick the next trail. Look for tyre tracks without signs. **Enter** stops and resumes, **K** pins the current instant, **R** returns to it, **Shift+K** clears it. **Backspace** rewinds three seconds. Restart without a pin to ride the leg again with its braking ruts.
- **Signature trails** takes you across the hanging bridges of The Cathedral, the industrial Quarry, Avalanche’s snowy ridges, The Waterworks, Last Light and The Underground.
- **Riding school** lets you watch a local, then try the same exercise. **Line analysis** shows where you braked, compressed and released, with slow-motion mistakes and a distance-matched ghost when available.
- **Race series** adds mass starts, dual slalom, eliminator, enduro, pursuit, teams and knockout brackets. The field adapts to your results. These events have their own standings, separate from the seven regular races.
- **GitHub mountain** surveys a public repository. Commits extend the track, recent merged PRs add tables, contributors ride with you and a release opens a cup. Refresh a saved survey to update it. Old recordings keep the course they were ridden on, including public project and rider names.
- **Bike shop** has downhill, enduro, dirt jumper, hardtail and freeride frames. Adjust suspension, tyres, brakes and geometry. Service your parts at the **Repair stand**, or use the always-serviced stock loaner.
- **Race office** runs three-stage championships (resets Monday UTC), seasonal races and single-life hardcore descents. See your rivals, stamps and sponsor equipment challenges at the **Clubhouse**.
- **Freestyle** offers five Best Trick attempts, judged Slopestyle, untimed Style Jam and Game of BIKE. Land different moves for originality. Approach rails and skinnies straight, then tap A/D to balance.
- **Trail builder** lets you sculpt dirt, set jumps and turns, add wooden features, rails and scenery, and test from a selected feature. **Esc** returns to the draft. Save versions locally or share a playable link. **Community trails** opens received designs without auto-saving them. Use **Submit for public review on GitHub** for a public listing. The curated collection changes only with a reviewed site update.
- **Photo & film** keeps a local photo roll and lets you trim, preview and export a silent replay clip in browsers with canvas recording support. **P** saves a recording during a ride; **Shift+P** saves it at the finish, where **P** practises a section.

**I** freezes a downhill ride outside live rooms for a free-camera photo. Change the lens, focus, exposure and time of day. Visit the **Newsstand** after a personal best or a close finish to save a print before you reload.

On downhill rides, **U/N** shifts weight forward/back and **H/J** left/right. Tap **G** for a power stroke; watch the pedals on rough ground. With a standard gamepad use the left stick to steer and pitch, right stick to shift weight, triggers for individual brakes, A to pump and B to brake. LB spins, RB whips, X/Y barspin and kick. D-pad up/down/right holds a pose, left powers a stroke. Vibration depends on controller and browser support.

**E / B** work the front and rear brakes separately. Feather the rear to balance a manual. In flight they move the bike under the rider. Lean forward and release just before a crest to pre-jump. Countersteer and compress for a foot save.

In the air, hold **Z** with **A/D** for a progressive whip, then countersteer to catch it. **C + A/D** picks a foot; **C + S** lifts both. Hold **W / T / Y** for a no-hander, tabletop or superman, tweak with A/D and release early. Tap **Q** for a 180 into fakie (reversed steering) or twice for a 360.

Combine a bank with **Q** for a cork, steer while flipping for an off-axis rotation or change directly between held poses. Land into a manual to connect jumps. Open the **Trick book** to name landed combinations.

### Invite-only multiplayer

Build and run the game and its room server together (Node 24):

```sh
pnpm --filter @viz/ride build
pnpm --filter @viz/ride rooms
```

Open `http://127.0.0.1:5201/` → **Mountain village → Ride together**. Create a room and share its private invite with up to seven other people. Open the link in another browser to join as a rider or watch trackside. Ride party laps, follow the leader, match tricks, play BIKE, build a trail together or run a race weekend. Results are self-reported. Rooms live in memory until everyone leaves. Keep invite links private.

The default server is loopback only. For friends on a trusted LAN, set `ROOMS_HOST=0.0.0.0` and `ROOMS_ORIGIN=http://<your-LAN-IP>:5201` and open that exact address. For remote use, put the service behind HTTPS, set `ROOMS_ORIGIN` to the public origin, and disable proxy buffering on `/rooms/join` so live updates arrive immediately. The static site and Vite alone don't host rooms. The room server serves only the ride build, not the repository dashboard or collector.

## Run

```sh
pnpm install
pnpm dev    # starts SpacetimeDB (if not running), publishes the module, then the collector and web on :5173
```

Ctrl-C stops everything `pnpm dev` started. `pnpm stdb:start` / `pnpm stdb:publish` run those steps on their own.

Open the web URL. (`?demo` is also the fallback when the database isn't running),
`?hour=21` forces the time of day. Click a rider to ride its repo's run in the game (Cmd-click, or Ctrl-click on Windows and Linux, for a new tab; Shift-click for its GitHub page; on a touch screen a tap offers both). A repo the game cannot build (no GitHub remote) opens its remote, or does nothing if it has none; hover a dot for its name. `?demo` shows simulated projects, `?cam=summit|descent|lift|climb|pub` jumps to a close-up, and `?follow=<repo>` tracks one rider (add `&start=0.6` to drop it mid-route).

**Performance.** `?perf` shows an overlay (fps, 99th-percentile frame time, CPU and GPU ms, draw calls). The scene picks a quality tier from a short GPU benchmark at startup; `?q=low|med|high` forces one. A tier sets pixel ratio, shadow size, tree and grass counts, vegetation detail, MSAA, bloom, tilt-shift and grade, valley mist, ride-cam depth of field, and terrain detail. Any of them can be overridden, e.g. `?q=med&trees=0&bloom=1&shadow=0` (`dpr`, `samples`, `shadow`, `trees`, `cover`, `detail`, `octaves`, `bloom`, `tilt`, `grade`, `mist`, `dof`).

**Sound.** Ambient sound (wind, birds, cable hum near the lifts, pub murmur, tyres on the ride cam) is synthesised in the browser and starts at your first click or key press. `M` or the button in the panel mutes it.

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
