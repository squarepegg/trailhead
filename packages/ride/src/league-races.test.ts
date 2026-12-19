import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Activity, Desk } from './activity.ts';
import { NO_INPUT, STEP } from './bike.ts';
import { leagueCourse, leagueFinish, leagueHint, validHeat } from './league.ts';
import { gates } from './league-course.ts';
import { entry, newBoard, nextRound, scoreHeat, stagger, teams, validBoard, type Format } from './league-grid.ts';
import { enterHeat, loadBoard } from './league-office.ts';
import { Run } from './run.ts';
import { rushBot } from './rush.ts';

beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v) });
});
afterEach(() => { vi.unstubAllGlobals(); });

function start(format: Format): Run {
  let run: Run;
  const desk: Desk = { ride(a) { run = new Run(leagueCourse(a)); }, village: () => { throw Error('unexpected exit'); }, show: () => { throw Error('unexpected redraw'); } };
  enterHeat(desk, loadBoard(), format);
  return run!;
}

it('starts twelve separate bikes level on the bench and refuses forged recording grids', () => {
  const r = start('mass');
  const bikes = [r, ...r.rivals.map(s => s.run)];
  expect(new Set(bikes.map(s => s.bike.x)).size).toBe(1);
  expect(new Set(bikes.map(s => s.rush!.offset)).size).toBe(12);
  expect(bikes.every(s => Math.abs(s.rush!.offset) < s.course.trail!.track!.width)).toBe(true);
  const valid = r.activity!;
  const bad = [{ round: 1 }, { grid: [...valid.league!.grid, 13] }, { grid: Array(12).fill(0) }, { tactics: [0, 0, -5, 0, 0] }, { format: 'toString' }];
  for (const change of bad) expect(validHeat({ ...valid, league: { ...valid.league!, ...change } } as Activity)).toBe(false);
  expect(validHeat({ ...valid, season: 'winter' })).toBe(false);
});

it('holds a missed slalom rider, not the other lane, on the same race clock', () => {
  const r = start('dual'), other = r.rivals[0]!.run;
  while (r.bike.x < gates[0]!.x && r.bike.time < 6) r.step();
  const here = r.bike.x, there = other.bike.x;
  expect(leagueHint(r)).toContain('Missed gate');
  for (let i = 0; i < Math.round(1 / STEP); i++) r.step();
  expect(r.bike.x).toBe(here);
  expect(other.bike.x).toBeGreaterThan(there + 8);
  expect(other.bike.time).toBe(r.bike.time);
  r.step();
  expect(r.bike.x).toBeGreaterThan(here);
});

it('lets both riders weave through every mirrored gate on real steering inputs', () => {
  const r = start('dual');
  while (!r.over && r.bike.time < 45) {
    const target = gates.find(g => g.x > r.bike.x);
    const error = -(target?.d ?? 2.6) - r.rush!.offset - 4 * r.rush!.heading;
    r.step({ ...NO_INPUT, pedal: true, brake: r.bike.speed > 15, steer: error < -.05 ? -1 : error > .05 ? 1 : 0 });
  }
  expect(leagueFinish(r)).toContain('Blue 0 missed · Red 0 missed');
});

it('eliminates the last rider at the checkpoint, before the finish or a third crash', () => {
  const r = start('eliminator');
  while (!r.over && r.bike.time < 15) r.step({ ...NO_INPUT, brake: r.bike.speed > 6 });
  expect(r.rank).toBe(6);
  expect(r.dead).toBe(true);
  expect(r.crashes).toBeLessThan(3);
  expect(leagueFinish(r)).toContain('Eliminated at checkpoint 1');
});

it('runs only the advancing knockout field and rejects a resurrected entrant', () => {
  for (let place = 0; place < 12; place++) {
    const b = newBoard();
    const order = Array.from({ length: 11 }, (_, i) => i + 1);
    order.splice(place, 0, 0);
    for (const [round, size] of [12, 8, 4, 2].entries()) {
      const heat = entry(b, 'knockout').league!;
      if (place >= size) {
        expect(heat.round).toBe(0);
        break;
      }
      expect(heat.grid).toEqual(round ? order.slice(0, size) : Array.from({ length: 12 }, (_, i) => i));
      scoreHeat(b, heat, order.slice(0, size), 3000);
      expect(validBoard(b)).toBe(true);
    }
    if (b.knockout.length > 1) {
      b.knockout[1]![1] = 11;
      expect(validBoard(b)).toBe(false);
    }
    expect(nextRound(b, 'knockout')).toBe(0);
  }
});

it('replays staggered starts for the whole field without consulting current results', () => {
  const b = newBoard();
  scoreHeat(b, entry(b, 'pursuit').league!, [4, 3, 0, 1, 5, 2], 2800);
  const a = entry(b, 'pursuit');
  const r = new Run(leagueCourse(a));
  const replay = new Run(leagueCourse(JSON.parse(JSON.stringify(a))));
  const order = [r.rivals[0]!.run, r.rivals[1]!.run, r, ...r.rivals.slice(2).map(s => s.run)];
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < Math.round(stagger / STEP); j++) { r.step(); replay.step(); }
    for (let seed = 0; seed < order.length; seed++) {
      expect(order[seed]!.bike.x > 2).toBe(seed <= i);
      expect(order[seed]!.bike.time).toBe(r.bike.time);
    }
    expect(r.digest().hex()).toBe(replay.digest().hex());
  }
});

it('awards both jerseys, then changes a beaten rival’s actual braking decision', () => {
  const b = newBoard();
  b.mate = 3;
  const before = new Run(leagueCourse(entry(b, 'team')));
  scoreHeat(b, entry(b, 'team').league!, [0, 1, 2, 3, 4, 5], 3200);
  expect(teams(b).map(t => t.points)).toEqual([9, 9, 3]);
  expect(b.memory[2]!.wins).toBe(0);
  const after = new Run(leagueCourse(entry(b, 'mass')));
  const first = before.rivals[0]!, next = after.rivals[0]!;
  first.run.bike.x = 84;
  first.run.bike.vx = 13;
  first.run.bike.vy = 0;
  expect(first.bot(first.run).brake).toBe(true);
  expect(next.bot(first.run).brake).toBe(false);
});

it('credits exactly the live run, not a copied heat or a superseded ticket; ignores transfer clocks', () => {
  const abandoned = start('enduro');
  const live = start('enduro');
  const copy = new Run(leagueCourse(structuredClone(live.activity!)));
  const ride = rushBot(15);
  const finish = (r: Run) => {
    while (!r.over && r.bike.time < 80) r.step(ride(r));
    expect(r.over && !r.dead).toBe(true);
    return leagueFinish(r);
  };
  finish(abandoned);
  finish(copy);
  expect(loadBoard().enduro).toEqual([]);
  finish(live);
  leagueFinish(live);
  const first = Math.round(live.bike.time / STEP);
  expect(loadBoard().enduro).toEqual([first]);
  expect(finish(start('enduro'))).toContain('Untimed');
  expect(loadBoard().enduro).toEqual([first, 0]);
  for (const time of [4000, 7000, 15000]) {
    const b = loadBoard();
    for (const t of [4200, time, 4800]) scoreHeat(b, entry(b, 'enduro').league!, [0], t);
    expect(b.best).toBe(first + 9000);
  }
});
