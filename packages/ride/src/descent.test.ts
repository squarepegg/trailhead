import { DAY_MS } from '@viz/core';
import { expect, it } from 'vitest';
import { choiceSection, runIn } from './agenda.ts';
import { assist } from './assist.ts';
import { NO_INPUT, TUNING } from './bike.ts';
import { canyonWidth, descentShape, idleDays, isQuiet } from './descent.ts';
import { shippedSurvey } from './descent-pair.ts';
import { raceGoal } from './dispatch.ts';
import { validSnapshot, type LivingTrail } from './living-data.ts';
import { livingCourse, trailVersion } from './living.ts';
import { DEFAULT_RIDE } from './mountain.ts';
import { buildTrail } from './park.ts';
import { Recorder, replay } from './replay.ts';
import { Run } from './run.ts';
import { A_LINE_RUSH, rushBot } from './rush.ts';
import { HABITS, Thumb, type Habit } from './thumb.ts';
import type { Course } from './course.ts';
import type { Bot } from './bots.ts';
import { wildControls } from './wild.ts';

const now = Date.UTC(2026, 11, 23);
const HELP = { ...DEFAULT_RIDE, landing: true };
function repo(name: string, idle: number, merges: number): LivingTrail {
  const pushed = now - idle * DAY_MS, n = Math.min(6, merges);
  return { id: 77, owner: 'ada', repo: name, created: pushed - 30 * DAY_MS, pushed, surveyed: now, restored: false, commits: 3, merges,
    contributors: [], release: null, race: false, health: { pushedAt: pushed }, descent: 'lines',
    prs: Array.from({ length: n }, (_, i) => ({ number: merges - n + i + 1, merged: pushed - (n - i) * 1000 })) };
}
const course = (living: LivingTrail) => livingCourse({ kind: 'living', trail: 'living', living });
function lap(c: Course, bot: Bot) {
  const r = Run.solo(c);
  const airs: number[] = [];
  let air = 0, top = 0;
  while (!r.over && r.bike.time < 200) {
    r.step(assist(r, bot(r), HELP));
    top = Math.max(top, r.bike.speed);
    if (r.bike.airTime > air) air = r.bike.airTime;
    else if (r.bike.grounded && air) {
      if (air > .4) airs.push(air);
      air = 0;
    }
  }
  return { r, airs, top, finished: r.over && !r.dead };
}
const thumb = (habit: Habit, seed: number): Bot => {
  const t = new Thumb(habit, seed);
  return run => t.step(run);
};
/** Samples across stages of wear, bank directions and merge counts (including none). */
const quiet = [60, 75, 100, 130, 200, 365, 800, 2204, 6000].map((days, i) => repo(`quiet-${i}`, days, i % 3));
const busy = Array.from({ length: 14 }, (_, i) => repo(`busy-${i}`, i % 5, i < 6 ? i : i * 9));

it('gives even sparse repos sustained speed, descent and airtime', () => {
  const authored = lap(buildTrail(A_LINE_RUSH), rushBot(15));
  for (const t of [shippedSurvey('squarepegg', 'event-flow')!, repo('empty', 90, 0), repo('new', 0, 0), shippedSurvey('squarepegg', 'trailhead')!]) {
    const { r, airs, top } = lap(course(t), rushBot(15));
    expect(r.crashes, t.repo).toBe(0);
    expect(r.bike.ground.height(2) - r.bike.ground.height(r.finishX), t.repo).toBeGreaterThan(225);
    expect(top, t.repo).toBeGreaterThan(.9 * authored.top);
    expect(Math.max(...airs), t.repo).toBeGreaterThan(1.3);
    expect(airs.reduce((a, b) => a + b, 0), t.repo).toBeGreaterThan(8);
  }
});

it.each(HABITS)('is finishable by a thumb whose habit is %s', habit => {
  for (const [i, t] of [...quiet, ...busy].entries()) {
    // The widest canyons are the one place that asks something of you: stay off the brakes.
    if ((habit === 'brake' || habit === 'panic') && isQuiet(t)) continue;
    const { r, finished } = lap(course(t), thumb(habit, i + 1));
    expect(finished, `${t.repo}: ${r.crashes} crashes, last ${r.lastCrash} at ${r.bike.x.toFixed(0)}`).toBe(true);
  }
}, 60_000);

it('rides clean for a rider who pops, and puts a braking rider in the widest canyon', () => {
  let clean = 0;
  for (const [i, t] of [...quiet, ...busy].entries()) clean += Number(!lap(course(t), thumb('pop', i + 1)).r.crashes);
  expect(clean).toBeGreaterThanOrEqual(quiet.length + busy.length - 3);
  const { r } = lap(course(repo('deep', 6000, 0)), thumb('brake', 1));
  expect(r.lastCrash).toBe('fell');
});

it('widens the canyon with silence, up to a limit, and closes it on a push', () => {
  const pit = (days: number) => {
    const [p] = course(repo('silent', days, 0)).ground.pits;
    return p ? p.x1 - p.x0 : 0;
  };
  expect(pit(59)).toBe(0);
  const widths = [60, 120, 240, 480, 960, 1920].map(pit);
  for (let i = 1; i < widths.length; i++) expect(widths[i]!).toBeGreaterThan(widths[i - 1]!);
  expect(pit(9000)).toBe(widths.at(-1));
  expect(canyonWidth(1920)).toBe(canyonWidth(9000));
});

it('keeps your best time until the dirt moves', () => {
  const t = repo('line', 100, 7);
  expect(trailVersion({ ...t, commits: 900 })).toBe(trailVersion(t));
  expect(trailVersion({ ...t, health: { pushedAt: t.pushed, openPrs: 4, checkedAt: now } })).toBe(trailVersion(t));
  // A month on, a different stretch has fallen apart.
  const later = { ...t, surveyed: now + 28 * DAY_MS };
  expect(trailVersion(later)).not.toBe(trailVersion(t));
  expect(course(later).stretches[0]!.sections[1]!.label).not.toBe(course(t).stretches[0]!.sections[1]!.label);
  // The same months later on the widest canyon still move the middle, or nothing would ever change again.
  const old = repo('old', 4000, 0);
  expect(descentShape({ ...old, surveyed: now + 28 * DAY_MS })).not.toBe(descentShape(old));
  // Older surveys of the same repo keep the ground they were recorded on.
  const { descent: _, ...before } = t;
  expect(course(before).ground.xs).not.toEqual(course(t).ground.xs);
});

it('rotates one merge into the lineup and keeps the order of the other five', () => {
  const before = repo('ship', 0, 12);
  const after = { ...before, merges: 13, prs: [...before.prs!.slice(1), { number: 13, merged: now }] };
  const names = (t: LivingTrail) => course(t).stretches[0]!.sections.filter(s => s.pullRequest).map(s => s.label);
  const a = names(before), b = names(after);
  expect(a).toHaveLength(6);
  expect(a.filter((label, i) => b[i] === label)).toHaveLength(5);
});

it('asks for a clean canyon lap, not PR landings, after a jump line goes quiet', () => {
  const t = repo('offline', 6000, 8);
  const { r } = lap(course(t), thumb('pop', 1));
  expect(r.finishX).toBeLessThanOrEqual(r.bike.x);
  expect(raceGoal(t).label).toMatch(/Gap/);
  expect(raceGoal(t).passed(r)).toBe(true);
});

it('pays the merge goal for clean catches, not merely staying upright', () => {
  const t = repo('goal', 0, 8), c = course(t);
  const rider = rushBot(15);
  const { r } = lap(c, rider);
  expect(r.crashes).toBe(0);
  expect([...r.cleanMerges!].sort((a, b) => a - b)).toEqual(t.prs!.map(p => p.number));
  expect(raceGoal(t).passed(r)).toBe(true);

  const section = c.stretches[0]!.sections.find(s => s.pullRequest === 8)!;
  const jump = c.features.find(f => f.lip !== undefined && f.lip >= section.x0 && f.lip < section.x1)!;
  const sketchy = lap(c, run => {
    const b = run.bike, input = rider(run);
    // Stay sideways through the catch on this merge, then finish the lap.
    if (b.x > jump.lip! && b.x < jump.x1 && b.airTime > .2) input.steer = 1;
    return input;
  }).r;
  expect(sketchy.over && !sketchy.dead).toBe(true);
  expect(sketchy.crashes).toBe(0);
  expect(sketchy.cleanMerges?.has(8)).toBe(false);
  expect(raceGoal(t).passed(sketchy)).toBe(false);
});

function rideChoice(c: Course, lane: 'safe' | 'fast' | 'brake' | 'late') {
  const section = choiceSection(c)!;
  const at = runIn(c, section), line = c.trail!.choice!.line;
  const r = new Run(c, TUNING, at, 12, false, { practice: true, section });
  const rec = new Recorder({ build: 'test', rider: 'test', source: 'choice', at,
    course: { now, views: [], tune: {}, trail: 'living' } });
  let tookLine = false;
  while (!r.over && r.bike.time < 25) {
    const b = r.bike, s = r.rush!;
    const fast = lane !== 'safe' && (lane !== 'late' || b.x > (line.commit ?? line.x0 + 2) + 2);
    const d = fast ? line.d : 0;
    const steer = s.wild ? wildControls(r, 24, d, fast).steer :
      Math.max(-1, Math.min(1, c.plan.turn(b.x + 2) * 18 - (s.offset - d) * 3 - s.heading * 7));
    rec.step(r, assist(r, { ...NO_INPUT, steer: b.grounded ? steer : 0,
      pedal: true, brake: lane === 'brake' && b.x >= line.lip - 27 && b.x < line.lip && b.speed > 7 }, HELP));
    tookLine ||= s.activeLine === line.name;
  }
  return { r, tookLine, rec: rec.recording(r) };
}

it.each(['event-flow', 'trailhead'])('lets a safe lap finish but rewards a clean chosen line on %s', name => {
  const snapshot = shippedSurvey('squarepegg', name)!;
  const c = course(snapshot);
  const { line, approach } = c.trail!.choice!;
  const safe = rideChoice(c, 'safe'), fast = rideChoice(c, 'fast');
  expect(runIn(c, fast.r.section!)).toBeLessThan(approach);
  for (const { r, rec } of [safe, fast]) {
    expect(r.over && !r.dead).toBe(true);
    expect(r.crashes).toBe(0);
    expect(replay(rec).outcome).toEqual(rec.expect);
  }
  expect(safe.tookLine).toBe(false);
  expect(fast.tookLine).toBe(true);
  expect(fast.r.rush!.completedLine).toBe(line.name);
  expect(fast.r.bike.time).toBeLessThan(safe.r.bike.time - .05);
  const late = rideChoice(c, 'late');
  expect(late.tookLine).toBe(false);
  expect(late.r.rush!.completedLine).not.toBe(line.name);

  const old = { ...snapshot, descent: true as const };
  expect(trailVersion(old)).not.toBe(trailVersion(snapshot));
  expect(course(old).trail?.choice).toBeUndefined();
});

it('does not reward braking through the inside transfer', () => {
  const c = course(shippedSurvey('squarepegg', 'trailhead')!);
  const { r, tookLine } = rideChoice(c, 'brake');
  expect(tookLine).toBe(true);
  expect(r.rush!.completedLine).not.toBe(c.trail!.choice!.line.name);
});

it('ships a valid survey of each half of the pair, one quiet and one busy', () => {
  const [flow, head] = ['event-flow', 'trailhead'].map(name => shippedSurvey('SquarePegg', name)!);
  for (const t of [flow!, head!]) expect(validSnapshot(JSON.parse(JSON.stringify(t)))).toBe(true);
  expect(idleDays(flow!)).toBe(2204);
  expect([isQuiet(flow!), isQuiet(head!)]).toEqual([true, false]);
  expect(shippedSurvey('ada', 'trailhead')).toBeUndefined();
  expect(validSnapshot({ ...flow, descent: 'yes' })).toBe(false);
  const { prs: _, ...incomplete } = flow!;
  expect(validSnapshot(incomplete)).toBe(false);
});
