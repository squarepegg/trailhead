import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Activity } from './activity.ts';
import { TUNING } from './bike.ts';
import { customStart, type Blueprint } from './blueprint.ts';
import { activityCourse } from './drop.ts';
import { REVIEWED } from './gallery.ts';
import { journeyName, journeyWelcome, rememberJourney, seasonCalendar } from './journey.ts';
import { loadJourney, nextGoal, rivalry, saveName, stage } from './journey-data.ts';
import { buildTrail, trailById } from './park.ts';
import { Recorder } from './replay.ts';
import { CREW } from './rivals.ts';
import { Run } from './run.ts';

const store = new Map<string, string>();
let serial = 0;
beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
});
afterEach(() => { vi.unstubAllGlobals(); });

function finish(activity?: Activity, options = {}) {
  const course = activity ? activityCourse(activity) : buildTrail(trailById('meadow-run')!);
  const at = activity?.kind === 'custom' ? customStart(course) : 2;
  const run = new Run(course, TUNING, at, 12, true, { activity, ...options });
  run.over = true;
  run.bike.x = run.finishX;
  run.bike.time = 28;
  const recorder = new Recorder({ build: '', rider: 'not a nickname', source: 'local', at,
    course: { now: 0, trail: course.trail!.id, views: [], tune: {} } });
  const rec = recorder.recording(run);
  rec.recordedAt = new Date(Date.UTC(2027, 0, 1) + serial++ * 1000).toISOString();
  return { run, rec, save: () => rememberJourney(run, rec, 'night') };
}

it('uses the actual finish order for each local; a first place can earn every racer stage in one descent', () => {
  for (let place = 6; place >= 1; place--) {
    const { run, save } = finish();
    for (const rival of run.rivals.slice(0, place - 1)) rival.run.over = true;
    save();
    const data = loadJourney();
    expect(stage(data, 'racer')).toBe(place === 1 ? 3 : place <= 3 ? 2 : 1);
    for (const [i, c] of CREW.entries()) {
      const result = rivalry(data, c.name);
      expect(result.latest?.won).toBe(i >= place - 1);
      expect(result.latest?.trail).toBe('meadow-run');
      expect(result.comeback).toBe(i === place - 1 && place < 6);
    }
  }
  expect(journeyWelcome()).toContain('Inez');
  expect(nextGoal(loadJourney(), 'racer')).toBeUndefined();
  expect(loadJourney().awards.map(a => a.level)).toEqual([3, 2, 1]);
});

it('credits an eliminated rival as beaten, never the earlier finisher; retries do not rewrite history', () => {
  const first = finish();
  first.run.rivals[0]!.run.over = true;
  first.run.rivals[1]!.run.lives = 0;
  first.run.rivals[1]!.run.over = true;
  first.save();
  expect(rivalry(loadJourney(), 'Local').latest?.won).toBe(true);
  const second = finish({ kind: 'season', season: 'winter', trail: 'meadow-run', condition: 'overcast' });
  const message = second.save();
  expect(message).toContain('Inez');
  const snapshot = loadJourney();
  expect(rivalry(snapshot, 'Racer').latest?.season).toBe('winter');
  expect(second.save()).toBe('');
  expect(rememberJourney(first.run, structuredClone(first.rec), 'pine')).toBe('');
  expect(loadJourney()).toEqual(snapshot);
  const slower = finish();
  for (const c of slower.run.rivals) c.run.over = true;
  slower.save();
  expect(stage(loadJourney(), 'racer')).toBe(3);
  expect(rivalry(loadJourney(), 'Racer').comeback).toBe(false);
});

it('does not turn a DNF, unfinished ride, practice, party, partial start or custom physics into a trophy', () => {
  const failed = finish(); failed.run.lives = 0;
  const stopped = finish(); stopped.run.over = false;
  const partial = finish(); partial.rec.run.at = 42;
  const tuned = finish(); tuned.rec.tuneEvents = [{ t: 1, g: 'bike', k: 'speed', v: 99 }];
  const unrecorded = finish(); unrecorded.rec.expect!.finished = false;
  for (const f of [failed, stopped, partial, tuned, unrecorded, finish(undefined, { practice: true }), finish(undefined, { party: true })]) {
    f.run.freestyle.total = 900;
    expect(f.save()).toBe('');
  }
  expect(loadJourney().awards).toEqual([]);
  expect(loadJourney().races).toEqual([]);
  expect(journeyWelcome()).toBe('');
});

it('grades style by points in one completed lap, never additive laps or a race result for a jam', () => {
  let best = 0;
  for (const score of [0, 1, 120, 120, 199, 200, 499, 30, 500, 0, 700]) {
    const f = finish({ kind: 'jam', trail: 'jam' });
    f.run.freestyle.total = score;
    f.save();
    best = Math.max(best, score);
    const data = loadJourney();
    expect(stage(data, 'stylist')).toBe([1, 200, 500].filter(n => n <= best).length);
    expect(stage(data, 'racer')).toBe(0);
    expect(data.races).toEqual([]);
  }
  expect(loadJourney().awards.map(a => a.level)).toEqual([3, 2, 1]);
});

it('keeps contributor identities out of local rivalries, even for logins matching the entire crew', () => {
  const now = Date.UTC(2027, 2, 1);
  const ride = finish({ kind: 'living', trail: 'living', living: {
    owner: 'owner', repo: 'project', id: 2, created: now - 86400000, pushed: now, surveyed: now,
    commits: 5, merges: 0, contributors: CREW.map(c => c.name), release: null, race: false, restored: false,
  } });
  ride.run.freestyle.total = 500;
  ride.save();
  const data = loadJourney();
  expect(data.races).toEqual([]);
  expect(stage(data, 'racer')).toBe(0);
  expect(stage(data, 'freerider')).toBe(1);
  expect(stage(data, 'stylist')).toBe(3);
  expect(data.awards.every(a => a.trail === 'GitHub mountain')).toBe(true);
});

it('recognises real unmarked legs even when the chairlift transfers speed, not the lift apron', () => {
  for (const [trail, crashes, expected] of [['summit', 0, 0], ['flow', 0, 1], ['fox-hollow', 1, 2], ['hidden-cliffs', 0, 3]] as const) {
    const f = finish({ kind: 'freeride', trail });
    f.rec.run.speed = 19;
    f.run.crashes = crashes;
    f.save();
    expect(stage(loadJourney(), 'freerider')).toBe(expected);
  }
  expect(loadJourney().awards[0]?.trail).toBe('Hidden Cliffs');
});

it('distinguishes a full design test from a stock gallery ride, rename or partial test', () => {
  const draft: Blueprint = structuredClone(REVIEWED[0]!);
  const test = (blueprint: Blueprint, crashes = 0) => {
    const f = finish({ kind: 'custom', trail: 'custom', blueprint });
    f.run.crashes = crashes;
    f.save();
    return stage(loadJourney(), 'builder');
  };
  expect(test(draft)).toBe(0);
  draft.name = 'My ride';
  expect(test(draft)).toBe(0);
  draft.pieces[0]!.grade++;
  expect(test({ ...draft, start: 0 })).toBe(0);
  expect(test({ ...draft, pieces: draft.pieces.slice(0, 1) })).toBe(1);
  expect(test(draft, 1)).toBe(2);
  expect(test(draft)).toBe(3);
  expect(loadJourney().awards[0]?.trail).toBe('My ride');
});

it('keeps a nickname separate from kit changes, recording metadata and unsafe stored text', () => {
  expect(saveName('  Éli  ')).toBe('Saved on this device.');
  const ride = finish();
  ride.save();
  expect(journeyName()).toBe('Éli');
  expect(journeyWelcome()).toContain('Éli');
  expect(loadJourney().kit).toBe('night');
  saveName('<img src=x>');
  expect(journeyName()).toBe('Éli');
  expect([...store.values()].join('')).not.toContain('not a nickname');
  for (const [key, raw] of store) store.set(key, raw.replace('Éli', '<svg onload=alert(1)>'));
  expect(journeyWelcome()).not.toContain('<');
  for (const key of store.keys()) store.set(key, '{');
  expect(journeyWelcome()).toBe('');
});

it('keeps achievements and identity in memory on blocked or full storage and restores persistence on the next write', () => {
  const storage = globalThis.localStorage;
  vi.stubGlobal('localStorage', undefined);
  expect(saveName('Ada')).toContain('session');
  vi.stubGlobal('localStorage', { getItem: storage.getItem, setItem() { throw new DOMException('Full', 'QuotaExceededError'); } });
  expect(finish().save()).toContain('session');
  expect(journeyWelcome()).toContain('Ada');
  vi.stubGlobal('localStorage', storage);
  saveName('Ada');
  expect([...store.values()].join('')).toContain('Ada');
  expect(stage(loadJourney(), 'racer')).toBe(3);
});

it('rotates the calendar at UTC season boundaries without locking any of the four races', () => {
  for (const [month, season] of [[2, 'spring'], [5, 'summer'], [8, 'autumn'], [11, 'winter']] as const) {
    const start = Date.UTC(2027, month, 1);
    const cards = seasonCalendar(start);
    expect(cards[0]?.id).toBe(season);
    expect(seasonCalendar(start - 1)[0]?.id).not.toBe(season);
    expect(seasonCalendar(Date.UTC(2027, month + 3, 1) - 1)[0]?.id).toBe(season);
    expect(new Set(cards.map(c => c.id))).toEqual(new Set(['spring', 'summer', 'autumn', 'winter']));
    for (const c of cards) expect(trailById(c.activity.trail)?.downhill).toBe(true);
  }
});
