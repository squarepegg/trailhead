import { DAY_MS } from '@viz/core';
import { expect, it, vi } from 'vitest';
import { choiceSection, runIn } from './agenda.ts';
import { assist } from './assist.ts';
import { NO_INPUT, TUNING } from './bike.ts';
import { shippedSurvey } from './descent-pair.ts';
import { surveyByName, type LivingTrail } from './living-data.ts';
import { livingCourse, trailVersion } from './living.ts';
import { DEFAULT_RIDE } from './mountain.ts';
import { Recorder, replay } from './replay.ts';
import { Run } from './run.ts';
import { rushBot } from './rush.ts';
import { treadAt } from './tread.ts';
import { wildControls, wildLift, type WildSpan } from './wild.ts';

const survey = shippedSurvey('SquarePegg', 'Streaming-Ops')!;
const active = (merges: number): LivingTrail => ({ ...survey, pushed: survey.surveyed, merges,
  prs: Array.from({ length: Math.min(6, merges) }, (_, i) => ({ number: 101 + i, merged: survey.surveyed - 1000 })) });
const course = (living: LivingTrail) => livingCourse({ kind: 'living', trail: 'living', living });
const HELP = { ...DEFAULT_RIDE, landing: true };
const landmarks = ['Intake', 'Sluice gate', 'Tailrace', 'Stillwater', 'Spillway apron', 'Run-out'];

it('keeps the pacing landmarks and bends while only the Tailrace changes shape', () => {
  const routes = [...Array.from({ length: 3 }, (_, i) => ({ ...survey, surveyed: survey.surveyed + i * 28 * DAY_MS })),
    ...Array.from({ length: 6 }, (_, i) => active(i + 5))];
  const editions = new Set<string>(), profiles = new Set<string>();
  const first = course(survey);
  const { x0, x1 } = first.stretches[0]!.sections[2]!;
  for (const t of routes) {
    const c = course(t);
    expect(c.stretches[0]!.sections.map(s => s.label)).toEqual(landmarks);
    expect(c.trail?.choice).toEqual(first.trail?.choice);
    expect(c.plan.turns).toEqual(first.plan.turns);
    expect(c.ground.pits).toEqual([]);
    expect(c.stretches[0]!.sections[2]!.x1).toBeCloseTo(x1);
    for (let x = 0; x < x0; x += 5) expect(c.ground.height(x)).toBe(first.ground.height(x));
    profiles.add(Array.from({ length: 75 }, (_, i) => c.ground.height(x0 + i * 2).toFixed(2)).join(','));
    editions.add(trailVersion(t));
  }
  expect(editions.size).toBe(routes.length);
  expect(profiles.size).toBe(routes.length);
  const nextDay = { ...survey, commits: 123, surveyed: survey.surveyed + 1,
    health: { pushedAt: survey.pushed, openPrs: 3 } };
  expect(trailVersion(nextDay)).toBe(trailVersion(survey));
  expect(course(nextDay).ground.ys).toEqual(first.ground.ys);
  const head = active(5);
  expect(trailVersion({ ...head, prs: head.prs!.map(p => ({ ...p, number: p.number + 7 })) })).toBe(trailVersion(head));
});

it('marks a live survey by shipped repo ID and shapes the same Tailrace from live merges', async () => {
  vi.useFakeTimers({ now: survey.surveyed });
  const repo = { id: survey.id, owner: { login: survey.owner }, name: survey.repo, private: false,
    created_at: new Date(survey.created).toISOString(), pushed_at: new Date(survey.surveyed).toISOString() };
  const path = `/repos/${repo.owner.login}/${repo.name}`;
  vi.stubGlobal('fetch', async (url: string) => {
    switch (new URL(url).pathname) {
      case path: return Response.json(repo);
      case `${path}/commits`: return Response.json([{ author: repo.owner }], { headers: { link: `<${url}&page=42>; rel="last"` } });
      case `${path}/contributors`: return Response.json([repo.owner]);
      case `${path}/releases`: return Response.json([]);
      case '/search/issues': return Response.json({ total_count: 1, incomplete_results: false,
        items: [{ number: 101, pull_request: { merged_at: repo.pushed_at } }] });
      default: throw new Error(url);
    }
  });
  try {
    const live = await surveyByName(survey.owner, survey.repo, survey, new AbortController().signal);
    expect(live).toMatchObject({ id: survey.id, descent: 'spillway', merges: 1, commits: 42 });
    const c = course(live), base = course(active(0));
    const table = c.features.find(f => f.zone)!;
    expect(table.lip).toBe(base.features.find(f => f.zone)!.lip);
    expect(table.zone!.x0 - table.lip!).toBeCloseTo(9.6);
    expect(base.features.find(f => f.zone)!.zone!.x0 - table.lip!).toBeCloseTo(8);
    const next = { ...live, merges: 2, prs: [...live.prs!, { number: 102, merged: live.pushed }] };
    expect(trailVersion(next)).not.toBe(trailVersion(live));
    expect(course(next).features.find(f => f.zone)!.zone!.x0).toBeGreaterThan(table.zone!.x0);
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});

it('lets the cruising bot ride each kit and brings both lines to the same apron', () => {
  for (const [t, fast] of [
    [survey, false], [survey, true],
    [{ ...survey, surveyed: survey.surveyed + 28 * DAY_MS }, false],
    [{ ...survey, surveyed: survey.surveyed + 56 * DAY_MS }, false],
    [active(0), false], [active(5), false],
  ] as const) {
    const c = course(t), r = Run.solo(c), bot = rushBot(15);
    const { approach, line } = c.trail!.choice!;
    while (!r.over && r.bike.time < 90) {
      const x = r.bike.x;
      const input = fast && approach - 10 < x && x < line.x1
        ? { ...NO_INPUT, pedal: true, steer: wildControls(r, 24, line.d, true).steer } : bot(r);
      r.step(assist(r, input, HELP));
    }
    expect(r.over && !r.dead, trailVersion(t)).toBe(true);
    expect(r.crashes, trailVersion(t)).toBe(0);
    expect(r.rush!.completedLine).toBe(fast ? line.name : null);
    expect(r.finishX).toBeGreaterThan(c.stretches[0]!.sections[4]!.x1);
    expect(Math.abs(c.ground.slope(r.finishX))).toBeLessThan(.06);
    expect(c.plan.turn(r.finishX)).toBe(0);
  }
});

it('pays the elevated catwalk catch, not an ordinary dirt roll or a late entry', () => {
  const c = course(survey), { choice, wild } = c.trail!;
  const { approach, safe, line } = choice!;
  const section = choiceSection(c)!, at = runIn(c, section);
  expect(c.stretches[0]!.sections[section]!.label).toBe('Sluice gate');
  expect(at).toBeLessThan(approach);
  expect(safe).toBe('Bypass channel');
  expect(line.name).toBe('Service catwalk');
  const deck = wild!.obstacles.find((o): o is WildSpan => o.kind === 'drop')!;
  expect(wildLift(deck, line.lip - 1, line.d)).toBeGreaterThan(2);
  expect(wildLift(deck, line.lip - 1, 0)).toBe(0);
  expect(treadAt(line.lip - 3, 0, 0, c.trail)).toBe('blown');

  function ride(lane: 'dirt' | 'catwalk' | 'late') {
    const run = new Run(c, TUNING, at, 12, false, { practice: true, section });
    const rec = new Recorder({ build: 'test', rider: 'bot', source: 'spillway', at,
      course: { now: survey.surveyed, views: [], tune: {}, trail: 'living' } });
    let activated = false, air = 0;
    while (!run.over && run.bike.time < 20) {
      const x = run.bike.x;
      const aim = lane === 'catwalk' || lane === 'late' && x > line.x0 + 4;
      const { steer } = wildControls(run, 24, aim ? line.d : 0, aim);
      rec.step(run, assist(run, { ...NO_INPUT, pedal: true, steer: steer ?? 0 }, HELP));
      activated ||= run.rush!.activeLine === line.name;
      air = Math.max(air, run.bike.airTime);
    }
    return { run, rec: rec.recording(run), activated, air };
  }

  const dirt = ride('dirt'), catwalk = ride('catwalk'), late = ride('late');
  for (const { run, rec } of [dirt, catwalk, late]) {
    expect(run.over && !run.dead).toBe(true);
    expect(run.crashes).toBe(0);
    expect(replay(rec).outcome).toEqual(rec.expect);
  }
  expect(dirt.activated).toBe(false);
  expect(late.activated).toBe(false);
  expect(catwalk.activated).toBe(true);
  expect(catwalk.run.rush!.completedLine).toBe(line.name);
  expect(catwalk.air).toBeGreaterThan(dirt.air + .25);
  expect(catwalk.run.bike.time).toBeLessThan(dirt.run.bike.time - .05);
});
