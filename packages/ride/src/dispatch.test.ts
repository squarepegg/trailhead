import { expect, it } from 'vitest';
import { archiveEdition, memoryStorage, readEditions, readStamps } from '@viz/core';
import { livingCourse, trailVersion, type LivingTrail } from './living.ts';
import { Run } from './run.ts';
import { Recorder } from './replay.ts';
import { rushBot } from './rush.ts';
import { acceptRace, archiveTrail, edition, friendBoard, invite, join, markFinish, personalGhost, raceGoal, trailUrl } from './dispatch.ts';

const at = Date.UTC(2026, 9, 1);
const trail: LivingTrail = { owner: 'rider', repo: 'line', id: 30, created: at - 90000000, pushed: at, surveyed: at,
  commits: 23, merges: 1, contributors: ['jay'], release: { id: 23, tag: 'v2' }, race: false, restored: false,
  prs: [{ number: 310, merged: at }], health: { pushedAt: at } };
function finish() {
  const r = new Run(livingCourse({kind:'living',trail:'living',living:trail}));
  const rec = new Recorder({ at: 2, rider:'browser-private', build:'test', source:'unrelated', course:{trail:'living', views:[], now:at, tune:{}} });
  const bot = rushBot(15);
  while (!r.over && rec.ticks < 15000) rec.step(r, bot(r));
  expect(r.over && !r.dead).toBe(true);
  return rec.recording(r);
}
it('imports a portable friend ghost without writing a personal record or sharing browser metadata', () => {
  const storage = memoryStorage(), tape = finish();
  const link = invite(tape, 'Élo');
  const match = join(link);
  expect(friendBoard(storage, trail)).toEqual([]);
  acceptRace(storage, match);
  expect(match.name).toBe('Élo');
  expect(match.trail).toEqual(trail);
  expect(match.ticks).toBe(tape.ticks);
  expect(match.inputs).toEqual(tape.inputs);
  expect(readStamps(storage)).toEqual([]);
  acceptRace(storage, join(link));
  expect(friendBoard(storage, trail)).toHaveLength(1);
  expect(friendBoard(storage, { ...trail, race:true })).toEqual([]);
  expect(() => join(link.slice(0, -4))).toThrow();
  expect(() => join(link + 'AAAA')).toThrow();
  expect(() => join(invite({ ...tape, ticks: 1, inputs: [[1,1]] }, 'J'))).toThrow();
  expect(friendBoard(storage, trail)[0]!.name).toBe('Élo');
  const alias = join(invite({ ...tape, run: { ...tape.run, activity: { ...tape.run.activity!, living: { ...trail, surveyed: at + 1 } } } }, 'Élo'));
  acceptRace(storage, alias);
  expect(friendBoard(storage, trail)).toHaveLength(2);
  const corrupt = { ...storage, getItem: (key: string) => storage.getItem(key)?.replace(`\"ticks\":${match.ticks}`, '\"ticks\":1') ?? null };
  expect(friendBoard(corrupt, trail)).toHaveLength(1);
});
it('awards only stock, complete rides and preserves a compatible ghost on retries', () => {
  const storage = memoryStorage(), tape = finish();
  for (const run of [{at: 40}, {practice:true}, {tune:{r:{a:1}}}, {speed:15}]) {
    expect(() => invite({...tape,run:{...tape.run,...run}}, 'J')).toThrow();
  }
  expect(markFinish(storage, tape, 'J').result).toBe('best');
  expect(markFinish(storage, tape, 'J').result).toBe('held');
  const [stamp] = readStamps(storage);
  expect(stamp!.version).toBe(trailVersion(trail));
  expect(stamp!.time).toBeCloseTo(tape.expect!.time);
  expect(join(stamp!.challenge).inputs).toEqual(tape.inputs);
  expect(personalGhost(storage, trail)?.ticks).toBe(tape.ticks);
  expect(personalGhost(storage, { ...trail, commits: 28 })).toBeUndefined();
});
it.each([7, 8])('keeps physics %s Cup geometry playable without carrying over its ghosts', physics => {
  const storage = memoryStorage(), url = trailUrl(trail);
  const cup = { ...trail, race: true };
  const version = trailVersion(cup).replace(/^l2-\d+-/, `l2-${physics}-`);
  archiveEdition(storage, { url, version, at, label: 'Cup', merges: cup.merges, snapshot: cup });
  expect(edition(storage, url, version)).toEqual(cup);
  expect(archiveTrail(storage, { ...trail, commits: 40 }).cup).toEqual(cup);
  expect(edition(storage, url, trailVersion(cup))).toEqual(cup);
  expect(personalGhost(storage, cup)).toBeUndefined();
});

it('only opens the exact archived observation, keeping the Cup stable through later merges', () => {
  const storage = memoryStorage(), url = trailUrl(trail);
  const cup = archiveTrail(storage, trail).cup!;
  const next = { ...trail, surveyed: at + 50000, commits: 50, merges: 2, prs: [...trail.prs!, {number:409, merged:at+5000}] };
  expect(archiveTrail(storage, next).cup).toEqual(cup);
  expect(readEditions(storage, url)).toHaveLength(3);
  expect(edition(storage,url,trailVersion(trail))).toEqual(trail);
  expect(edition(storage,url,trailVersion(next))).toEqual(next);
  expect(edition(storage,'/demo/line',trailVersion(trail))).toBeUndefined();
  expect(raceGoal(cup).label).toContain('v2');
  expect(raceGoal(trail).label).toContain('#310');
  const run = new Run(livingCourse({kind:'living',trail:'living',living:trail}));
  const goal = raceGoal(trail);
  run.bike.clean = 10;
  run.bike.landings = 10;
  expect(goal.passed(run)).toBe(false);
  run.cleanMerges = new Set([310]);
  expect(goal.passed(run)).toBe(true);
  expect(raceGoal(next).passed(run)).toBe(false);
});
