# Testing the ride game

Everything here runs from the repo root. Use Node 24 (what CI uses). The headless replay command needs at least Node 22.18, since it
runs the TypeScript directly.

## 1. Install

```sh
pnpm install
```

## 2. The automated checks

```sh
pnpm typecheck
pnpm test                          # every package; the ride tests take a minute or two
pnpm --filter @viz/ride build
```

`pnpm --filter @viz/ride test` runs only the ride tests. The recordings in `src/replays/` run as part of them and must replay bit for
bit.

CI on pull requests: Unit tests (`pnpm test`), Ride sweep (the bot ladder, a required check) and Ride playtest. The playtest
workflow runs only a quick set (`playtest:pr`: engine and a few park checks in Chromium, `engine.pw.ts` in Firefox and WebKit) on pull
requests that touch `packages/ride`, `packages/core` or the lockfile; run it by hand with `full` ticked for the whole suite. On every
push to main the Pages deploy runs `pnpm test` and `pnpm build` and publishes the dashboard at `/` and the game at `/ride/`. The perf
soak runs nightly (see below).

## 3. Play it

```sh
pnpm --filter @viz/ride dev        # http://localhost:5200
```

- `/` opens **Your Mountain**: Meadow, A-Line, and the trailhead, event-flow and streaming-ops repo descents. Tap a card, then **Drop in**. A repo’s included or saved survey is
  playable while GitHub refreshes; the edition displayed when you drop in stays fixed for retries. The finish card offers **Ride
  again**, **Retry section** and the next ride, with film and analysis under **More**.
- Finish `trailhead` or A-Line to arrive at **Lift Plaza**. **Take the lift** gives a ten-second view of both trails on the way
  to **Summit**. Try **Skip to Summit** immediately, or **Back to Lift Plaza** without losing the original result.
  Check that the same orange station is visible just before both finishes and that **Merge Flags** and **Big Table** match the
  Summit exits. Neither chair arrival nor skipping drops you in. Practice and crashed-out runs don't arrive at the plaza.
- After the `event-flow` riverside return or either park finish, tap **Roll into the Village** and hold **Ride** down Main Street.
  Tap **Read Today on the Mountain** beside the board. Try the exact advertised line and report, then check that **Back to Lift
  Plaza** restores your previous result. Check portrait and landscape, with GitHub live and blocked.
- Choose **Ride this line** from the Village board, then look for the matching gold diamond before the advertised landmark.
  At the finish, retry that feature; the practice uses the same edition and must not overwrite the lap or ghost.
- On **Ride what changed**, try the current and old sections from the same jump slot. Check that a mere merge/label change
  does not claim new terrain, and that the old button needs a ridden edition. On a quiet day, take Dirt roll and Broken timber
  from the same bridge run-in. Compare clean speed at the shared exit; a crash or uncleared timber does not produce a reading.
- Finish `streaming-ops`, choose **Retry Sluice gate**, then return to Lift Plaza. Compare Bypass channel and Service catwalk
  at the same exit; verify that the ranked result survives. Open **Trail map** at Plaza, Summit and Village and check that
  closing it restores the same pose. On the joined site, block GitHub and check that the homepage and repo report open the
  same broken-bridge notice as the Village board.
- On a phone, choose **Display → Low power**, reload, and check that the setting sticks and signs and controls stay readable.
  Try portrait and landscape; fullscreen should only start when requested.
- **More trails** opens the authored trail board. It has **Long rides**, **Mountain singletrack** and **Short laps**. Number keys pick
  a trail in the group shown, Enter takes the lift and Space drops straight in. Conditions, assists and every control are under
  Ride setup. Section practice is unranked and Backspace rewinds three seconds.
- Downhill: hold Shift, the right stick button (R3), or Sprint on touch. The amber meter covers about six seconds of
  pedalling hard. Ease off to recover, or hold Space to tuck and cut drag on descents. Linking Flow also restores energy.
  Times, ghosts and recordings from before sprint are separate; medals, kit and frozen surveys carry over.
- Direct links use `?trail=<id>`. Long rides: `fern-gully`, `airtime`, `split-cedar`, `high-wire`, `talus-falls`, `skyline`.
  Mountain singletrack: `switchback`, `ridgeline`, `the-descent`, `knife-edge`, `afterburn` (big air), `sawtooth` (bridges and timber walls),
  `riot` (summit to village). Stay centred for granite, the wall and the ravine gap, or ride the turquoise right lane at each fork.
  To practise the forks, start with `&at=12`, `&at=810` or `&at=1635`. The creek crossing requires the curved bridge.
  Short laps: `meadow-run`, `crank-it-up-rush`, `b-line-rush`, `a-line-rush`,
  `dirt-merchant-rush`, `deadfall`, `the-gauntlet`. `&at=<metres>` or `&tune` skips the board.
- **Classic park** (button on the board) has the nine earlier trails modelled on Whistler lines: `crank-it-up`, `b-line` (blues),
  `a-line`, `freight-train`, `duffman` (blacks), `dirt-merchant`, `joyride`, `schleyer` (double blacks), `crabapple` (pro line). These
  open straight into a run, and keys 1 to 9 on the start and end cards switch trail. The browser playtests and the sweep ride these.
- `/?demo` and `?user=<name>` build aggregate tours. Add `&repo=<name>` to open a single surveyed trail, not a tour.
  `?demo&repo=brain` is a closed but rideable trail. `?demo&repo=laceup` also has a release Cup.
- The board features **event-flow** (a broken bridge and a canyon cut by silence) and **trailhead** (six rotating merge jumps).
  These two use real surveys with included fallbacks if GitHub is unavailable. After 60 days without a push the line goes wild.
  The canyon grows up to 28 m; every 28 days the middle section rotates. A fresh push reopens the jump line. Old editions still ride
  as surveyed. On a phone, steer with the stick, hold Crouch and release up a ramp to pop. No Draw gestures.
- Follow the main dirt on **event-flow**, or steer onto **Broken timber** and land its drop cleanly to keep speed. On **trailhead**,
  ride the **Wide berm**, or aim for the turquoise **Inside transfer** and clear its notch on the next jump. Use **Retry section**
  to start again before the choice without changing the survey or saving a ranked time.
- `?tune` adds the tuning sliders. F swaps helmet and chase cameras. M mutes, R restarts.

There is one view: the 2.5D ink scene (`render3d.ts`, `ink.ts`). It needs WebGL and says so if it can't start.

### Capture a hitch at the start

Open the game with `?traceStart=1` (or append `&traceStart=1` to an existing ride link). Drop into the trail that hitches,
keep the tab in front, then use **Download startup trace**. If retrying is smooth, retry once before saving so the file can
show both starts. Include the browser and whether the hitch was at page entry or **Drop in** when you share the JSON.
The trace stays in your browser until you download it. It records stage durations and gaps between visible frames,
not an exact GPU frame time. If the tab never responds again, record the start with the browser's Performance profiler
instead; the in-game button needs a responsive tab.

### One mountain

Run `pnpm build` and then `pnpm --filter @viz/ride playtest:joined`. The public journey starts at **Your Mountain**, opens a repo
change, checks that its merged PR shapes a jump, and returns to the same repo with the actual lap and frozen edition. It also
checks the offline drop on a small phone. The older report flow still pins a repo, finishes by keyboard, watches and drills a
section, and sends a ghost to another browser context. `pnpm --filter @viz/ride playtest mountain.pw.ts returns.pw.ts` checks
standalone links and touch controls. A bot finishing is evidence of reachability, not of fun.

With five first-time players, show only the dashboard. Ask which repository needs attention; record the time and reason.
Observe first ride, voluntary retries, what cost them time and whether they return another day without a reminder.
Pass separately: four identify the condition in ten seconds, four start unaided, three voluntarily try a third run,
three can explain a time loss, three return unprompted. Record device/input and any help given. Compare an early brake
against a late pivot, check legibility on a phone and ask about sound, rumble and pacing on hardware. After a `trailhead`
finish, ask where they arrived and how to get to A-Line without pointing at the map. Record whether they find the lift and drop
unaided. After both rides, ask what they recognized from the other trail. Don't name Big Table or Merge Flags before they answer.
After `event-flow`, see whether they find the riverside return, recognize the orange chair, and voluntarily drop into a park trail.
Check that the plaza still shows the canyon lap's time and receipt, not the connector's time.
For the green route, start five riders at the public home without naming the trail. Pass if four find **First ride · Meadow Run**,
finish it, and can choose the chair or Village from Lift Plaza without prompting. Watch whether they coast through the banner
without losing their bearings, then follow the mint trail marks left to Main Street or the orange ones right to the chair.
Stop at either bay. Both shortcuts should work before the coast ends, and
the lap clock, ghost and personal best must not change while riding in the plaza. Then take the chair, finish A-Line,
and ask the rider to find Main Street without naming either landmark. Repeat from a `trailhead` drop; a repo edition and
its report link must survive the arrival. Note voluntary retries separately.
On the Village board, open the repo report and ask the rider to get back to the notice without replaying Main Street. Check
that the next ride starts on the same survey and that opening the report between bridge attempts keeps the first exit speed.
On a second visit in the same phone browser, check that **Back to the Village** opens the board without starting a run.
If the rider already measured one bridge line, see whether they choose the other without prompting. A different layout
must not show those old speeds; the first-visit home should not show the return shortcut.
After Meadow Run and the chair, offer Upper table without naming the move. Ask what felt different between staying low and
popping. Note unaided recognition and voluntary retries separately. Check the two readings from the same start and exit, not
which button was tapped, and confirm that practice never changes the rider's ranked results.
For the Summit fork, ask riders to find either named start gate without pointing at the signs, then change their mind at the
gate. Check that they can stop, open the panel without leaving the terrace, and turn to find the other trail on their phone.
Check the matching sign and tread on either side of **Drop in**, and that the ranked clock stays stopped until that tap.
**Trail shortcuts** and **Skip to Summit** must still offer both direct drops.

### Model playtest: feel and replayability

```sh
pnpm --filter @viz/ride exec playwright install chromium
codex login
pnpm --filter @viz/ride playtest:feel --shots
```

Defaults to one rider persona on both featured descents, with A-Line Rush and the pre-descent `event-flow` as references. Supply
trail IDs to try other lines, `--players 3` for all three personas, `--extra 0` to limit the run to first laps, or `--model` to
choose a Codex model. With retries enabled, the model can opt to stop rather than ride again. A Codex login and connection are
required; this sends only the playtest instructions, ride notes and local game frames to the model. GitHub is blocked during play,
and the repo courses are frozen editions. Chromium sends real multi-touch events on an emulated landscape phone. The model
chooses the line, pace, jump intent and trick; the thumb driver supplies fine steering and timing between decisions.

Look in `packages/ride/feel/out/` for the report and per-ride JSON; `--shots` saves the frames used for decisions. The report
separates recorded time, airtime and crashes from the model's fun, wow and retry ratings, comments and optional return laps.
If a persona doesn't rate A-Line above the old quiet line for both fun and wanting another go, treat its notes as exploratory,
not a ranking. The references catch some bad evaluations; they do not validate the model as a human substitute. Use the notes
to decide where to watch an actual player, especially for frame pacing, touch comfort, sound and genuine replayability.

### Course spots on the demo course

`?demo&at=<metres>` starts the rider at that point. These are where things are on the demo course as built today:

| Spot | URL |
| --- | --- |
| First run (recipe-bot, flow): drop-in, rollers, tables | `/?demo&at=40` |
| Step-down | `/?demo&at=469` |
| Gap | `/?demo&at=594` |
| Rock roll | `/?demo&at=809` |
| Skinny | `/?demo&at=1130` |
| Second run (synth-lab, send) | `/?demo&at=1371` |
| Drop | `/?demo&at=1825` |

The demo course is 7003 m and six runs long (read 2026-12-19 on main at `b8e5848`).

If the course changes, list the sections and features again with the same `buildCourse(new Demo(DEMO_NOW).snapshot(DEMO_NOW),
DEMO_NOW)` call that `replay-cli.ts` uses.

## 4. Record and replay

In the game:

1. Ride a bit, then press **P**. The browser downloads the run as a small JSON file.
2. Press **O** and pick that file, or drop it on the page. It plays back. **Esc** stops watching.
3. `/?replay=<url>` opens a recording from a URL.

Headless, from the repo root:

```sh
pnpm --filter @viz/ride replay <file.json>                    # exit 1 if it does not replay as recorded
pnpm --filter @viz/ride replay --trace 120 <file.json>        # also print the bike every second
pnpm --filter @viz/ride replay --bot trickster <out.json>     # record a bot on the demo course
pnpm --filter @viz/ride replay --bot trickster --keys <out.json>   # the same, on a keyboard, so the playtests can ride it
pnpm --filter @viz/ride replay --bot player --keys --trail crabapple <out.json>   # a bike park trail instead of the demo course
```

Bots: `coast`, `pedal`, `steady`, `pump`, `expert`, `trickster`, `player`, and players who get it wrong: `late-pump` (still on Space
at the kick-up), `early-pump` (lets go before the compression) and `no-brake`. `keyboard-trickster` is the trickster as a person
plays it on a keyboard: it lets go of Space and Down in the air unless it means the superman or table they also are.

The `player` bot rides like a person on the keyboard: it brakes before a lip it would reach too fast (on the ground only), then holds
Space through the compression and lets go on the kick-up. On the keyboard Space is also superman and Down also tabletop; a key already
held when the wheels leave the lip starts no trick until it is let go.

Paths are relative to where you run the command. To keep a run as a test, drop its file in `packages/ride/src/replays/`. After a
deliberate physics change, `UPDATE_REPLAYS=1 pnpm --filter @viz/ride test` (or `replay --update`) stores the new outcomes.

## 5. Browser playtests (Playwright)

```sh
pnpm --filter @viz/ride exec playwright install chromium      # once
pnpm --filter @viz/ride playtest
```

They start their own dev server on port 5210 and:

- ride every keyboard recording in `src/replays/` with real key presses, tick for tick, and check the browser's recording matches the
  file bit for bit (`ride.pw.ts`; long recordings for their first 90 s, since a whole lap through the 3D view takes minutes);
- ride all nine bike park trails with the `player` bot's key presses (recorded in Node as the test starts): each lap must finish with
  no crash and no cased or sketchy landing, and match Node bit for bit; and coast into Crabapple Hits' first gap to check the game
  says the rider overshot, not that they cased it (`park.pw.ts`);
- ride the repo course as the demo repos stand now, 10 days on and 120 days on (three different courses) with the `player` bot: Node
  rides each lap to a clean finish, the browser rides the first 90 s and must match it bit for bit (`repo.pw.ts`);
- ride with players who get it wrong (`sloppy.pw.ts`): on the blues, coasting, pumping late or early and never braking must not crash;
  late and early pumps must still clear the jump trails; never braking on Crabapple Hits and Freight Train must crash only by
  overshooting, and the game must say so after every crash, never CASED IT; and `keyboard-trickster` must land clean tricks on A-Line,
  Dirt Merchant and Crabapple Hits. Every ride must match Node bit for bit;
- click through P and O: ride 8 s, save, open the file, watch it play back (`save-open.pw.ts`);
- replay every recording inside the page with no game loop and compare the state hash with Node on every tick (`engine.pw.ts`);
- explore the mountain on the keyboard with gamepads denied and storage full, pin a spot, retry and leave (`exploration.pw.ts`,
  Chromium only).

The playtests cover the classic park and the repo course. The trail board's long rides, singletrack and short laps, the village and the
rooms have unit tests but no browser playtest yet.

Firefox and WebKit too: install them, then `PLAYTEST_ENGINES=all pnpm --filter @viz/ride playtest`. Add `engine.pw.ts` to run only
the engine check, which is all CI runs on Firefox and WebKit for a pull request: the whole suite takes hours there, since the runners
draw the 3D view in software. Run the playtest workflow by hand with `full` ticked to run all of it. Screenshots and the HTML
report land in `packages/ride/playwright-report/` and `test-results/` when `CI` is set.

## The bot ladder sweep

```sh
pnpm --filter @viz/ride sweep           # about 1 minute; prints one line if nothing changed from the baseline
pnpm --filter @viz/ride sweep:update    # after a deliberate physics or course change: store the new baseline
```

`sweep/run.ts` rides the headless sim only, so it needs no browser and is not part of `pnpm test`. On every classic park trail and on
the repo course (the demo repos now, 10 days on and 120 days on: `demo+0d`, `demo+10d`, `demo+120d`) it rides:

- every bot in `BOTS`, and all eight skill sets of `expertBot` (`skills/pump+pop+tricks`, ...);
- 60 seeded random `playerBot` players per park trail and 12 per repo course (`--demo-n`), varying how early they brake, how much
  over-speed they accept and when they hold and release the pump;
- 40 fuzzed experts per park trail and 4 per repo course (`--expert-n`): `expertBot` with every number in `EXPERT` scaled by its own
  factor in 0.7 to 1.3, to find a tuned value that only works in a narrow band.

It writes one JSON line per ride to `sweep/out/sweep.jsonl` (git-ignored). `sweep/report.ts` compares it with `sweep/baseline.json`
and prints only what changed: a bot that now crashes or no longer finishes, a time, top speed, airtime or score moved more than 2 %, a
different best combo, sketchy count or set of clean trick landings, or fuzzed players or experts that crash or finish less. Exit 1 on
any difference. The full tables are in `sweep/out/report.md`, which also blames the `EXPERT` numbers whose factor differs most between
failed and clean experts (reliable only with many failures: try `--expert-n 150`). `--n`, `--trail` and `--shard i/n` are described
in the header of `run.ts`.

`sweep/ladder.ts` asserts the skill ladder on every trail whatever the baseline says: `expert` out-scores `coast`, `trickster`
out-scores `player`, and a skill never costs points (`skills/tricks` and `skills/pop` against `skills/none`). Breaks the game has today
go in `KNOWN_BREAKS` (empty now). `EXEMPT` lists rungs that do not apply on a trail, with the reason (Duffman has nothing to trick).

The Ride sweep workflow runs it on every pull request and fails on any difference from the baseline; its artifact has the full tables.
The sweep does not ride the trail board's trails or the GitHub mountain survey.

## Real-time perf soak

```sh
pnpm --filter @viz/ride perf                     # builds, then rides every trail 30 s each (about 6 minutes)
SOAK_SECONDS=60 SOAK_TRAIL=crabapple pnpm --filter @viz/ride perf     # one trail ('demo' is the repo course), longer
SOAK_SECONDS=10 SOAK_TRAIL=meadow-run pnpm --filter @viz/ride perf   # downhill with steering; repeat with SOAK_FEEL=classic for comparison
```

Select a short downhill trail by ID for a real-time steering run. For an exact input comparison run
`pnpm --filter @viz/ride playtest pressure.pw.ts`. For a blind feel check, alternate `/ride/?trail=meadow-run&at=2`
and the same URL with `&feel=classic`, in either order. Ask riders whether they could see the catch, when they felt
close to losing control, whether they chose the Timber drop, and whether they wanted to retry. Compare headphones
and muted play separately. A passing timing check cannot establish any of those answers.

`perf/soak.pw.ts` serves a production build (`vite preview`) and rides each classic park trail and the repo course in Chromium with
the expert's key plan, pressed by synthetic key events inside the page (`perf/hook.ts`). Unlike `playtest`, the clock is the real
one. After a 5 s warm-up it measures for `SOAK_SECONDS`: frame gaps, how long the game's frame callback runs, main-thread long tasks,
the sim's pace against real time, page errors, and the JS heap after a forced GC at the start and the end. It fails over
`perf/budget.json`: `local`, or `ci` when `CI` is set (`ci` sets only a heap limit; see below) (a shell with `CI` set uses the `ci` budget locally; use `env -u CI`). Results go
to `perf/out/perf.jsonl` and `perf/out/perf.md` (git-ignored).

The Ride perf soak workflow runs it nightly and on demand, and on pull requests that change `packages/ride/perf/**` or
`.github/workflows/perf.yml`. It is not part of `pnpm test` or the other PR checks.

**What the `ci` budget checks.** Since #33 the page always draws the 3D ink view, which a GitHub runner renders in software (about
1.5 fps, p95 frame near 670 ms, the sim at 0.15x real time). Frame gaps, long tasks and the sim's pace on a runner measure its software
GL, not the game, so the `ci` budget checks only page errors, that frames were drawn, and heap growth. Every other number is still
measured and written to the job summary. The frame, long-task and pace limits are enforced by the `local` budget on a machine with a GPU.

## Bike park numbers

`node src/park-report.ts [id...]` (from `packages/ride`, through your TypeScript loader) prints each trail's length, descent,
average and steepest 10 m pitch beside the real trail's (Trailforks, read 2026-12-13), and how each bot rides it: crashes and where,
time, top speed, airtime. `park.test.ts` holds the trails to their grades: blues clean for a coasting rider, double blacks and the pro
line crash one, every trail clean for a rider who brakes to each lip's speed and for the keyboard `player` who pumps into every jump.

A landing crash says where the rider came down: short of the knuckle is **CASED IT**, past the end of the landing is **TOO FAST:
OVERSHOT THE LANDING** (`landingCrash` in `run.ts`). Each landing is built for its lip's speed (`LINE` in `aline.ts`): `short` m/s
slower still clears the knuckle, and the landing runs on for a rider up to `long` or `pump` m/s faster, so pumping a lip you came into
at the right speed lands on the slope. On the double blacks and the pro line you have to brake (Down or S) to that speed first.
On downhill rides, a controlled touchdown past the marked landing earns **BIG SEND**. A heavy flat hit shows
**LANDED FLAT · SPEED LOST**. Compare both on a phone: can you read the result and carry into the next lip without looking away?
