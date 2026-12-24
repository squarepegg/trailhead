# Trailhead

![Trailhead: projects as mountain bikers on a low-poly hill](docs/screenshot.png)

![Close-up of riders at the summit](docs/closeup.png)

Your GitHub repos as a bike park. **Your Mountain** (`/`) opens the trail report or the game. **Mountain overlook** (`/?overlook`) shows public repos as riders on a low-poly hill and their placement shows how active they are. **Ride** (`/ride/`) drops into the hand-drawn downhill park.

**[Live demo](https://squarepegg.github.io/trailhead/)** shows the public repos of `squarepegg`, refreshed every 5 minutes. Add `?user=<github-name>` for someone else's mountain.

## Try one trail

1. From **Your Mountain**, choose **See what changed**. Open the `trailhead` report to see activity, checks, open PRs and releases. Calendar shows release dates. Unknown is not a passing check.
2. Tap **Ride this trail** to reach Summit. Drop into `trailhead` or switch to **A-Line** before riding. Up to six recent merged PRs shape jumps on `trailhead`; if GitHub is slow, a saved or included survey is playable immediately. The edition stays fixed once you drop.
3. Use the stick and **Crouch** on a phone, or A/D, S and Space on a keyboard. Release on a downslope to pump or on a lip to jump. **BIG SEND** means you went long and landed clean; a hard flat hit costs speed. Practice a problem section or ride again against your best.
4. Look across the valley for A-Line’s **Big Table** or `trailhead`’s **Merge Flags**. Both trails finish at **Lift Plaza**, where the chair takes you back to Summit. **event-flow** finishes at **Canyon Outpost**; choose **Ride to Lift Plaza** for a short, untimed riverside ride. You can still retry the canyon or return to its repo report with the original lap.

**Share challenge** sends the survey, your rider name and your button presses in a link. The game checks the finish by replaying the run; neither the identity nor the GitHub data in the link is authenticated. Accept a race to add it to your local board. Shared races, practice and playback don't earn personal records. The report also offers a playable README badge.

Pins, records and rivals live in this browser on this origin. Use `pnpm dev` or the combined production build to try the trip on one origin. The logbook keeps 36 best times across course versions, 96 survey editions and 16 accepted races. The landing update starts a new set of downhill times and ghosts; archived repo surveys are still rideable. A failed survey offers a saved copy when available, never a different repo.

## Mountain overlook

Every repo is a rider in a Whistler-style park: up by the fire road or one of two gondolas, a stop at the summit viewpoint, then down the flow trail (berms, small rolls) or the jump line (three dirt jumps). The pub is at the bottom. What a rider does tells you its state:

- **New repos** (under 10 days old) climb, take the jump line and throw tricks on downhill rigs with a triple-crown fork.
- **Hot repos** hold one of five spots at the summit. Busy ones ride faster and linger longer.
- **Idle repos** (60 days without a push) end up at the pub. Dormant ones ride slower.
- **Trail conditions** show each repo's health on its label: ⛔ closed (the default branch's push CI failed, and the rider walks the bike down), 🏁 race day (a release in the last 7 days), 🚧 under construction (open PRs, with the count), 🌿 overgrown (no push for 60 days). The panel counts them. The game dresses the same repo's run to match. See `docs/TRAIL-CONDITIONS.md`.
- Every rider stops at the pub for a beer, then walks back and rides out to the lift.

Drag to orbit, scroll to zoom. Useful URLs:

- `?demo` shows simulated repos (also the fallback when the database isn't running locally).
- `?hour=21` forces the time of day.
- `?cam=summit|descent|lift|climb|pub|village` jumps to a close-up. `?follow=<repo>` tracks one rider (`&start=0.6` drops it mid-route).
- `?ride` or `?ride=<repo>`, or press `R`, rides along as one repo: helmet cam on the descent, chase cam elsewhere, a drone shot on tricks. `←` `→` switch rider, `V` locks the camera (`?shot=pov|chase`), `Esc` exits, `● rec` records a video.
- `?perf` shows fps, frame times and draw calls. `?q=low|med|high` forces a quality tier, and single settings can be overridden (`dpr`, `samples`, `shadow`, `trees`, `cover`, `detail`, `octaves`, `bloom`, `tilt`, `grade`, `mist`, `dof`).

The dashboard's sound is synthesised in the browser and starts on the first click or key. `M` or the panel button mutes it.

## The ride

`/ride/` opens **Your Mountain** with `event-flow`, `trailhead` and A-Line. **Bike Park** opens the full trail board, with three groups:

- **Long rides**: Fern Gully, Airtime, Split Cedar, High Wire, Talus Falls, Skyline. Casual, Sport or Simulation handling.
- **Mountain singletrack**: Switchback, Ridgeline, The Descent.
- **Short laps**: Meadow Run, Crank It Up, B-Line, A-Line Rush, Dirt Merchant, Deadfall, The Gauntlet.

Number keys pick a trail in the group shown. Enter takes the lift, Space drops straight in, Esc returns to the board. **Ride setup** has practice mode, party laps, assists and the riding guide with every control. **Conditions** sets the weather and light. Medals, a personal-best ghost and rider kits are kept in the browser. The game's sound mixes synthesised effects with CC0 field recordings (`packages/ride/public/audio/`). M mutes it.

**Classic park** is the earlier set of nine trails modelled on Whistler lines (`?trail=a-line`, `crank-it-up`, `b-line`, `freight-train`, `duffman`, `dirt-merchant`, `joyride`, `schleyer`, `crabapple`).

On high-resolution displays, rides limit the moving 3D view to 2.56 megapixels. The HUD and photo mode stay sharp. For lighter graphics use `/ride/?trail=a-line&q=low` (smaller shadows and up to 1.1 megapixels); `q=high` restores full resolution up to 2× pixel density.

On downhill runs, amber stakes close up ahead of hazards. Turquoise chevrons point out optional lines. Listen for a closing bike, the hush off a jump, and the music thinning as grip goes. Add `&feel=classic` to a ride URL for the previous presentation. The extra camera movement respects reduced motion.

Ghost splits compare the first time each rider reached the same point. A named sector compares just that stretch, even if you took different lines. Ride both routes without crashing on the same course and setup, and the next approach shows your best optional-line time **vs main** for that session. Negative means faster.

**Mountain village** (button on the board) holds the rest: ride from the summit or explore the base area, marked routes, signature trails, riding school, race series, freestyle, race office and clubhouse, a pub where you pull the pints and watch your last run, GitHub mountain, bike shop and repair stand, trick book, trail builder and community trails, line analysis, photo and film, and the newsstand.

### Multiplayer rooms

Invite-only rooms need the room server (Node 24):

```sh
pnpm --filter @viz/ride build
pnpm --filter @viz/ride rooms        # http://127.0.0.1:5201/
```

Open **Mountain village → Ride together**, create a room and share the invite (up to eight riders). Results are self-reported and rooms live in memory. The server listens on loopback only. For a trusted LAN set `ROOMS_HOST=0.0.0.0` and `ROOMS_ORIGIN=http://<your-LAN-IP>:5201`. For anything public, put it behind HTTPS, set `ROOMS_ORIGIN` and turn off proxy buffering on `/rooms/join`. The static site does not host rooms.

## Run

```sh
pnpm install
pnpm dev    # SpacetimeDB (if not running), publishes the module, then the collector, the dashboard (:5173) and the game (:5200)
```

Ctrl-C stops everything `pnpm dev` started. `pnpm stdb:start` and `pnpm stdb:publish` run those steps on their own. The game alone: `pnpm --filter @viz/ride dev`.

Needs the `spacetime` CLI (`curl -sSf https://install.spacetimedb.com | sh`). The server must listen on `127.0.0.1` only (`pnpm dev` and `stdb:start` do this; the CLI default listens on every interface).

`pnpm --filter @viz/collector once` prints the current placement as JSON without touching the database.

Checks: `pnpm typecheck`, `pnpm test`, `pnpm build`. Game testing (replays, browser playtests, the bot sweep, the perf soak) is in `packages/ride/TESTING.md`.

## How it fits together

```mermaid
flowchart LR
  gh[GitHub public API] --> C[collector]
  git[local clones] --> C
  cl[~/.claude sessions] --> C
  C -- ingestProject / keepProjects --> DB[(SpacetimeDB module)]
  DB -- subscription --> W[dashboard]
  gh -- hosted build --> W
  W -- inspect and ride --> R[ride game]
  R -- local records and editions --> W
  gh -- GitHub mountain survey --> R
```

- **GitHub decides what is shown, not your disk.** The projects are the public repos GitHub lists for the user (unauthenticated API, so private repos can't appear; archived repos and forks you never pushed to are skipped). Set `VIZ_GITHUB_USER`, or it uses whoever `gh` is logged in as. If GitHub can't be reached it shows nothing rather than guessing.
- Local clones (under `~/projects`, or `VIZ_ROOTS=a:b`, matched by `origin`) and Claude prompts in `~/.claude/projects` (`VIZ_CLAUDE_DIR`) only add activity to those repos. Nothing else on the laptop is read or sent.
- Activity is folded into hourly buckets and only changed projects are sent. Env: `VIZ_STDB_URI`, `VIZ_STDB_DB`.
- A project's identity (`path`) is its GitHub URL, so it is the same on every machine.
- The module computes placement with `@viz/core`, so all clients agree, and re-places every project each minute so heat keeps decaying.
- Only the first identity to write may write again. The collector keeps its token in `~/.config/trailhead/token`; delete it if you reset the database.
- The hosted build (GitHub Pages) has no database: the page reads the GitHub API directly.

## Layout

- `packages/core`: pure placement logic (heat decay, stages, summit capacity, hourly buckets), the GitHub repo list and the links between the two apps. Tune `DEFAULTS` in `trail.ts`.
- `packages/server`: the SpacetimeDB TypeScript module (`project`, `activity_bucket`, reducers, a one-minute scheduler).
- `packages/bindings`: generated client bindings. After changing the module, run `pnpm stdb:publish && pnpm stdb:generate`.
- `packages/collector`: the Node scanner and uplink.
- `packages/web`: the dashboard. Vite and three.js: terrain, routes, lifts, dirt jumps and berms, glTF riders posed with inverse kinematics, quality tiers.
- `packages/ride`: the game. A deterministic side-profile sim (`bike.ts`, `run.ts`) drawn by a three.js ink scene (`render3d.ts`, `ink.ts`), courses from trail recipes (`park.ts`, `downhill.ts`, `long-rides.ts`) or from repos (`course.ts`, `living.ts`), record and replay, bots, the village and the room server (`rooms/`).

`pnpm build` builds the dashboard, then the game into `packages/web/dist/ride/`, which is what Pages serves.

## Credits

The bike and rider are CC0 models from [tevy.dev](https://tevy.dev): [Mountain Bicycle](https://tevy.dev/models/mountain-bicycle) and [Cyclist](https://tevy.dev/models/cyclist). The trees, rocks, plants and the pub are CC0 models by [Quaternius](https://quaternius.com). The other bikes are CC BY 4.0 from vinish.dev. See `packages/web/public/models/CREDITS.md`. The game's field recordings are CC0 Freesound clips, listed in `packages/ride/public/audio/credits.txt`.
