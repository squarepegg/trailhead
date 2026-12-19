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

CI: the Unit tests workflow runs `pnpm test` on every pull request. The Pages deploy runs `pnpm test` and the build on every push to
main, and stops the deploy if they fail. The playtest workflow runs the browser playtests on pull requests that touch `packages/ride`
or `packages/core`. The Pages site is the 3D repo view (`packages/web`); the ride game is not deployed, so play it locally.

## 3. Play it

```sh
pnpm --filter @viz/ride dev        # http://localhost:5200
```

- `/` opens the downhill village. Pick a trail with 1–7 and take the lift (Enter) or quick drop (Space). Direct links use `?trail=<id>`:
  `meadow-run`, `crank-it-up-rush`, `b-line-rush`, `a-line-rush`, `dirt-merchant-rush`, `deadfall`, `the-gauntlet`. Esc returns to the village.
  Choose conditions and assists before riding. Practice is unranked and Backspace rewinds three seconds. `&at=<metres>` skips the village.
- **Classic park** has nine trails modelled on Whistler Bike Park lines. `?trail=<id>` opens one directly;
  on the start and end cards, keys 1 to 9 pick a trail and the address follows. Ids: `crank-it-up`, `b-line` (blues), `a-line`,
  `freight-train`, `duffman` (blacks), `dirt-merchant`, `joyride`, `schleyer` (double blacks), `crabapple` (pro line).
- `/?demo` rides simulated repos, so the course is always the same. `?user=<name>` rides that GitHub user's public repos.
- Press F on a downhill trail to switch between helmet and chase cameras.
- `?tune` adds the tuning sliders.

Controls: M mutes, R restarts. The riding guide in Ride setup has the rest. On classic courses Space, W, Up or Enter starts a run.

### Course spots on the demo course

`?demo&at=<metres>` starts the rider at that point. These are where things are on the demo course as built today:

| Spot | URL |
| --- | --- |
| A-Line flow run from the top (drop-in, step-down, berms, tables) | `/?demo&at=40` |
| Step-down | `/?demo&at=290` |
| Rock roll | `/?demo&at=450` |
| Skinny deck | `/?demo&at=655` |
| Send run: kicker line, then gap, double and drop | `/?demo&at=1362` |
| Gap | `/?demo&at=1505` |
| Second A-Line flow run | `/?demo&at=1817` |
| Big drop | `/?demo&at=2945` |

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
  file bit for bit (`ride.pw.ts`);
- ride all nine bike park trails with the `player` bot's key presses (recorded in Node as the test starts): each lap must finish with
  no crash and no cased or sketchy landing, and match Node bit for bit; and coast into Crabapple Hits' first gap to check the game
  says the rider overshot, not that they cased it (`park.pw.ts`);
- ride the repo course as the demo repos stand now, 10 days on and 120 days on (three different courses) with the `player` bot: each
  must finish clean and match Node bit for bit (`repo.pw.ts`);
- ride with players who get it wrong (`sloppy.pw.ts`): on the blues, coasting, pumping late or early and never braking must not crash;
  late and early pumps must still clear the jump trails; never braking on Crabapple Hits and Freight Train must crash only by
  overshooting, and the game must say so after every crash, never CASED IT; and `keyboard-trickster` must land clean tricks on A-Line,
  Dirt Merchant and Crabapple Hits. Every ride must match Node bit for bit;
- click through P and O: ride 8 s, save, open the file, watch it play back (`save-open.pw.ts`);
- replay every recording inside the page with no game loop and compare the state hash with Node on every tick (`engine.pw.ts`).

Firefox and WebKit too: install them, then `PLAYTEST_ENGINES=all pnpm --filter @viz/ride playtest`. Add `engine.pw.ts` to run only
the engine check, which is all CI runs on Firefox and WebKit for a pull request: the whole suite takes about 30 minutes there, nearly
all of it WebKit drawing the 3D view. Run the playtest workflow by hand with `full` ticked to run all of it. Screenshots and the HTML
report land in `packages/ride/playwright-report/` and `test-results/` when `CI` is set.

## The bot ladder sweep

```sh
pnpm --filter @viz/ride sweep           # about 1 minute; prints one line if nothing changed from the baseline
pnpm --filter @viz/ride sweep:update    # after a deliberate physics or course change: store the new baseline
```

`sweep/run.ts` rides every bot in `BOTS`, and all eight skill sets of `expertBot` (`skills/pump+pop+tricks`, ...), down every park trail and the repo course as the demo repos stand now, 10 days on and 120 days on (`demo+0d`, `demo+10d`, `demo+120d`), plus 60 seeded random `playerBot` players per park trail and 12 per repo course (`--demo-n`) (how early they
brake, how much over-speed they accept, when they hold and release pump), and writes one JSON line per ride to `sweep/out/sweep.jsonl`
(git-ignored). It also rides 40 "fuzzed experts" per park trail and 4 per repo course (`--expert-n`): the `expertBot` with every number in `EXPERT` scaled by its own random factor (with every skill on, tricks included, so none is inert) in 0.7 to 1.3, to find a tuned value that only works in a narrow band. `report.md` blames the numbers whose factor differs most between the experts that failed and the ones that rode clean (reliable only with many failures: try `--expert-n 150`). `sweep/report.ts` summarises it and compares it with `sweep/baseline.json`, printing only what changed: a bot that now
crashes or no longer finishes, a time, top speed, airtime or score moved more than 2 %, a different best combo, sketchy count or set of clean trick landings, fuzzed players or experts that crash or finish less, or more of them
beating the `player` bot's time. Exit 1 on any difference. The full tables are in `sweep/out/report.md`, with the fastest clean fuzzed
player's settings per trail. `--n`, `--trail` and `--shard i/n` (then pass every shard's file to `report.ts`) are in the header of
`run.ts`. It runs the headless sim only, so it needs no browser and is not part of `pnpm test`. `sweep/ladder.ts` also asserts the skill ladder on every trail: `expert` must out-score `coast` and `trickster` out-score `player`, whatever the
baseline says. Breaks the game has today go in `KNOWN_BREAKS` (empty now); a new break fails, and a listed break that no longer breaks fails until it is
removed. The rungs also say a skill never costs points (`skills/tricks` and `skills/pop` against `skills/none`). `EXEMPT` lists rungs that do not apply on a trail, with the reason (Duffman has nothing to trick).

The Ride sweep workflow runs it on every
pull request and fails on any difference from the baseline; its artifact has the full tables.

## Real-time perf soak

```sh
pnpm --filter @viz/ride perf                     # builds, then rides every trail 30 s each (about 6 minutes)
SOAK_SECONDS=60 SOAK_TRAIL=crabapple pnpm --filter @viz/ride perf     # one trail ('demo' is the repo course), longer
```

`perf/soak.pw.ts` serves a production build (`vite preview`) and rides each park trail and the repo course in Chromium on the keyboard
with the expert's key plan, pressed by synthetic key events inside the page (`perf/hook.ts`, so no test round trips) and restarted
when a run ends. Unlike `playtest`, the clock is the real one. After a 5 s warm-up it measures for `SOAK_SECONDS`: the gaps between
animation frames, how long the game's own frame callback runs (the headroom, since a display caps the gaps at 16.7 ms), main-thread long
tasks, the sim's ticks per second against real time (a slow frame slows the sim), page errors, and the JS heap after a forced GC at
the start and the end (growth means a leak). It fails over `perf/budget.json`: `local` thresholds, or the `ci` ones when
`CI` is set (set from what the GitHub runner gives, which is as smooth as a laptop GPU for this game; loosen them if the runner pool gets noisier); any page error fails. Results go to `perf/out/perf.jsonl` and
`perf/out/perf.md` (git-ignored). The Ride perf soak workflow runs it nightly and on demand and uploads both, and shows the table on
the run's summary. It is not part of `pnpm test` or the PR checks.

## 6. The ink look

Open `/?demo&view=3d&look=ink`, or press **K** in the game to toggle it (it switches to the 2.5D view). Check the browser console for
shader errors first: it had not been checked in a browser when it merged. The numbers to tune are `INK` in `src/ink.ts` (hatch density, line
width, drawing rate).

## Bike park numbers

`node src/park-report.ts [id...]` (from `packages/ride`, through your TypeScript loader) prints each trail's length, descent,
average and steepest 10 m pitch beside the real trail's (Trailforks, read 2026-12-13), and how each bot rides it: crashes and where,
time, top speed, airtime. `park.test.ts` holds the trails to their grades: blues clean for a coasting rider, double blacks and the pro
line crash one, every trail clean for a rider who brakes to each lip's speed and for the keyboard `player` who pumps into every jump.

A landing crash says where the rider came down: short of the knuckle is **CASED IT**, past the end of the landing is **TOO FAST:
OVERSHOT THE LANDING** (`landingCrash` in `run.ts`). Each landing is built for its lip's speed (`LINE` in `aline.ts`): `short` m/s
slower still clears the knuckle, and the landing runs on for a rider up to `long` or `pump` m/s faster, so pumping a lip you came into
at the right speed lands on the slope. On the double blacks and the pro line you have to brake (Down or S) to that speed first.
