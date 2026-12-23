# Daily ride (spec)

Not built. Open questions at the end, each with a suggested answer.

## Goal

One new downhill a day, the same for everyone, about a minute long. You get one scored run. Then you share a card that says how it
went without showing the course, and your friends ride the same hill against your ghost. A reason to open the game every day for
a minute, and a reason to tell someone.

What makes it different from other daily games: you steer a bike down physics you can feel, and every course is new. Wordle has
words; this has dirt.

## What exists today

The game already has most of the parts. This spec mostly joins them up.

| Part | Where | What it does now |
| --- | --- | --- |
| Daily trail | `agenda.ts` `ticket('daily')`, lodge page "Today at the park" | Rotates the seven short laps by UTC day, with a weather and a pass/fail goal (no crash, podium, secret line). Unranked, no ghost, no card |
| Trail builder | `blueprint.ts` `Blueprint`, `customCourse` | A validated list of up to 18 pieces (table, gap, berm, bridge, rail, skinny, wallride, fork, logs, sculpted dirt) built into a course with no rivals. Rooms already ride these |
| Determinism | `fmath.ts`, fixed 120 Hz step | Chrome, Firefox, WebKit and Node replay bit for bit |
| Replay check | `replay.ts`, `digest.ts` | A recording of button presses replays to the same outcome. `Digest` hashes sim state to find where two runs split |
| Ghost links | `challenge.ts` | Packs a finished park race (trail, weather, assists, setup, inputs) into a URL fragment. The receiver replays it to check the finish |
| Section splits | `passport.ts` `Lap` | Splits and trouble per section |
| Storage | `passport.ts`, localStorage | Records, editions and accepted races, shared with the dashboard on the same origin |

The bot sweep matters for the headline number. On the classic park, bots that finish are within 2 to 12% of each other on time, but
5 to 20 times apart on score (`sweep/baseline.json`). HANDOFF says the same: the course governs speed, so skill shows up as score.
A daily time trial would put nearly everyone on the same second until earnable speed (ROADMAP, Feel) is solved.

## The course

### Day number and seed

- Day 1 is launch day. The day number comes from the player's **local** calendar date (decision 2), so a new ride is there every
  morning in every time zone.
- The day number is the only input. No `Math.random`, no clock beyond the date, no rider history, no GitHub data.
- `/ride/?daily` opens today. `/ride/?daily=12` opens day 12. Any day other than today is practice.

### Generating it

`dailyBlueprint(day)` in a new `daily.ts` returns a `Blueprint`; `customCourse` builds it. A small integer PRNG (for example
mulberry32) seeded with the day number picks pieces from a grammar:

- Start on sculpted dirt for a roll-in, end on a run-out.
- Alternate rhythm (dirt, berms) with features (tables, gaps, skinny, bridge, logs, wallride), never two big gaps in a row.
- Piece sizes stay inside `LIMITS` and inside a band per grade. Grade follows the weekday (decision 6): green Monday and Tuesday,
  blue Wednesday to Friday, black Saturday, and Sunday a flow day with no gaps.
- Add pieces until the reference bot's time reaches about 55 s, capped at `PIECES` (18). Whether 18 pieces is enough for a minute
  is not measured yet; the first slice measures it, and the cap can rise for daily courses only.
- Weather is picked from `CONDITIONS` by the same seed.

No bot runs in the browser to accept or reject a course. A rideable course has to come from the grammar. CI checks it instead:
a test generates the next 400 days and rides each with the `expert` and `player` bots. Expert must finish with 0 crashes, player
must finish, and the expert's time must sit between 45 and 75 s. A failing day is a grammar bug to fix, not a seed to skip.

### Never changing a published day

A fix to the grammar must not change today's course under someone mid-run, or break yesterday's ghost links. So generators are
versioned by the day they start:

```ts
// packages/ride/src/daily.ts
export const GENERATORS: readonly { from: number; make: (day: number) => Blueprint }[] = [{ from: 1, make: grammarV1 }];
export function dailyBlueprint(day: number): Blueprint;   // the last generator whose `from` is at or before `day`
export function dailyCourse(day: number): Course;          // customCourse(dailyBlueprint(day)) plus the day's weather
export function dayNumber(now: Date): number;              // local calendar date, day 1 at launch
```

A new generator starts at a future day number. A test pins a `Digest` of the built course for a handful of fixed days, so any
change to old days shows up in review.

A physics change (`DOWNHILL_PHYSICS`) changes how every course rides. Old ghost links are refused with the existing "incompatible
physics" message, as park ghost links are today. Your log keeps the score you got.

## The run

- **One scored run a day:** the first time you drop in on today's course. Crashes cost time and a life as usual (3 lives); running
  out ends the run with a DNF card.
- **Then practice, as much as you like:** restarts, section practice and your own ghost. Practice never changes the card.
- **No rivals on the course.** `customCourse` already sets an empty field. You race ghosts, not bots.
- **Same bike for everyone** (decision 5): stock setup and the day's weather. Assists are allowed and shown on the card.
- **Headline number is score** (decision 1), with time beside it. A finish ranks above a DNF; two DNFs rank by distance.
- The scored run is saved as a recording with `course.daily = day` so `replay.ts` can rebuild it with `dailyCourse(day)`.

The scored run is captured at drop-in, like today's ticket: a run started before midnight counts for the day it started.

## The card

Spoiler-free text, copied to the clipboard (or `navigator.share` on a phone):

```text
Trailhead daily #12 · Thursday blue
🟩🟩🟨🟩🟥🟩
Score 14,320 · 58.4 s
🔥 5 days
squarepegg.github.io/trailhead/ride/?daily=12
```

- **Six squares, one per sector.** Sectors are six stretches of equal length over the course's sections, so the squares say where it
  went well without saying what is there. 🟩 clean, 🟨 sketchy (a cased or sketchy landing, from `Lap` trouble), 🟥 a crash,
  ⬛ not reached.
- A DNF card replaces the score line with `DNF · sector 4`.
- An assisted run adds `· assists` to the first line.
- The link is short and opens the day. Your ghost goes in a second button, **Send my ghost**, because the input data likely makes the
  link 1 KB or more (not measured yet) and would spoil a group chat (decision 4).

## Ghosts and friends

- **Your ghost:** the scored run. It rides with you in practice, as the personal-best ghost does now.
- **Friends' ghosts:** a ghost link is `#daily=<physics>.<day>.<flags>.<inputs>`, reusing `packInputs` and `unpackInputs`. Opening one
  rebuilds that day's course, replays the inputs and stores the ghost with the **replayed** score and time, never a claimed one.
  Up to 8 friends' ghosts per day, kept 7 days.
- On today's course, friends' ghosts ride beside you on the scored run too if you have them. Seeing their line first is part of the
  fun, and the card still only counts your first run.
- A friend's ghost on a past day is a race against them, unscored.
- The finish screen lists your run against the ghosts you hold, by score. This is the only board in the first version.

These are the first real other players on the hosted site. The ROADMAP's "contributor riders are simulated opponents" stays true for
the repo lap and the mountain.

## Streaks and the reason to come back

- **Streak:** consecutive local days with a scored run, finished or not (decision 3). Shown on the card, the lodge and the dashboard.
- **Best streak** and a short history (last 30 days: score, time, squares) on the daily page.
- **A new course every day,** with a weekly shape: easy start, Saturday hardest, Sunday a flow day.
- **Friends' cards in the group chat.** The card is the marketing.

No reminders or notifications. A static page has no way to send them, and the habit should come from the course, not a nag.

## Where state lives

The hosted site is static (GitHub Pages). SpacetimeDB only runs on a dev machine with the collector, and the rooms server is local
only, so neither can hold a shared board today.

| What | Where |
| --- | --- |
| The course | Nowhere. Rebuilt from the day number |
| Your daily log (score, time, squares, assists, streak, the scored run's inputs) | localStorage `trailhead.daily`, last 30 days |
| Friends' ghosts | localStorage, from links, 7 days |
| A global or friends board | None in this version (decision 7) |

Clearing storage resets your streak and lets you score today again. That is accepted.

## Fairness and cheating

Enough for a hobby game, no more:

- The card is text. Anyone can type one. Like every daily word game, it is a brag, not proof.
- A ghost link is checked by replay, so a friend sees what the inputs actually do on that course, whatever the sender claims.
- Inputs made by a bot, or a second "first run" after clearing storage, can't be stopped without a server. Accepted.
- Links over `MAX_GHOST_TICKS` or with invalid masks are refused, as park links are now.

## The dashboard

The mountain and the game share storage on the same origin, so:

- A trailhead sign on the hosted mountain, "Daily ride #12", opens `/ride/?daily`. Once you've ridden, it shows your squares, score and
  streak.
- The daily course is the same on every mountain. It is not built from anyone's repos, so `?user=` doesn't change it.

The sign is not in the first slice.

## Replacing the Daily trail

The daily ride replaces `ticket('daily')` and its pass/fail goals on "Today at the park". The crew event stays. Clean cutover, as
the repo rules ask: remove the old ticket kind, its lodge copy and `trailhead.daily` key's old value (a date string). The new key holds
an object, so read the old string as "no log".

## Tests

- **daily, determinism:** `dayNumber` across midnight and DST changes in a few time zones. `dailyBlueprint` is a valid `Blueprint` for
  days 1 to 400. Pinned `Digest`s of built courses for fixed days. Same blueprint in Node, Chromium, Firefox and WebKit
  (`engine.pw.ts`).
- **daily, rideable:** the 400-day bot ride above, with the time distribution printed. Generator versioning: a new generator starting
  at day N leaves days before N unchanged.
- **run:** the first drop-in of the day is scored, later ones are practice; a run started at 23:59 counts for its own day; a DNF card;
  replay of a daily recording matches its outcome.
- **card:** sectors from sections for 6 to 18 pieces; square states from `Lap` trouble and crashes; text has no course detail.
- **links:** round trip through pack and unpack; a doctored score is replaced by the replayed one; wrong physics and wrong day are
  refused.
- **streak:** consecutive days, a gap, a scored DNF counts, storage from the old Daily trail reads as empty.

## How we'll know it's sticky

The static site has no analytics, and replays can't measure return. Use the playtest in `packages/ride/TESTING.md`, stretched over a
week: same five people, the daily link sent once, then nothing. Record who rides on days 2, 3 and 7 without a reminder, and whether
anyone forwards a card. Three of five on day 7 is a good sign. One is a feel problem, not a feature gap.

## First slice

Today's course, one scored run, the card, the streak. No ghosts beyond your own.

1. `daily.ts`: `dayNumber`, the PRNG, grammar v1, `dailyBlueprint`, `dailyCourse`, `GENERATORS`. The 400-day bot test and pinned
   digests.
2. `?daily` and the "Today at the park" entry open it. First drop-in scored, then practice with your own ghost.
3. Recordings carry `course.daily`; `replay.ts` rebuilds the course from it.
4. The finish card with copy and share, and `trailhead.daily` with the streak. The old Daily trail ticket removed.

Not in the first slice: friends' ghost links, the dashboard sign, weekday grades (every day is blue), the 30-day history.

Why this slice: it is the whole loop for one player (ride, card, come back tomorrow) and it can go to the week-long playtest the day
it merges. It touches no physics, no park trail and no sweep baseline. Ghost links are next because the hard part, replay checking,
already exists.

## Open questions

Each has a suggested answer and why.

1. **Headline number: score or time?** Suggest **score**, time shown beside it. Time barely separates riders today (2 to 12% on the
   sweep), so a time card would read the same for most people. Switch to time if earnable speed lands.
2. **Day boundary: local midnight or UTC?** Suggest **local**. A new ride each morning is the habit. UTC midnight is 4 p.m. in
   Victoria, so the course would change mid-afternoon. Links carry the day number, so a friend in another zone can still ride yours.
3. **Streak: days played or days finished?** Suggest **played**. A crash-out on a physics game is common, and losing a 20-day streak to
   one bad landing makes people quit. The squares already show how it went.
4. **One link or two?** Suggest **two**: a short day link in the card and a separate ghost button. The ghost link is likely 1 KB or more and
   would bury the card in a chat. Measure real sizes for keyboard and touch runs in the first slice; if they come in under about
   300 characters, put the ghost in the card.
5. **Same bike for everyone?** Suggest **yes**: stock setup and the day's weather, assists allowed and marked. Setup changes the
   physics, so a scored run on a tuned bike isn't the same contest.
6. **Grade by weekday?** Suggest **yes, after the first slice**: green early in the week, black on Saturday, flow on Sunday. It
   gives the week a shape for free. The first slice is blue every day so the grammar has one band to get right.
7. **A shared board?** Suggest **no, not yet**: friends' ghosts and cards are the board. A real one needs a hosted service (SpacetimeDB
   on Maincloud or a small worker) and sign-in, which is more than the loop needs to prove itself.
8. **Generated course or the seven short laps?** Suggest **generated**. Rotating hand-built laps repeats every week, and a new hill
   each day is the hook. The risk is a dull or broken course; the grammar and the 400-day bot ride are the guard, and the short laps
   stay on the board.
