import { expect, it } from 'vitest';
import { assist } from './assist.ts';
import { NO_INPUT, STEP, TUNING } from './bike.ts';
import { DEFAULT_RIDE, type RideOptions } from './mountain.ts';
import { buildTrail, trailById } from './park.ts';
import { Lap, Passport } from './passport.ts';
import { check, differences, Recorder, replay } from './replay.ts';
import { Run } from './run.ts';
import { A_LINE_RUSH, rushBot } from './rush.ts';

const hill = buildTrail(A_LINE_RUSH);
const record = (at = 2, trail = A_LINE_RUSH.id) => new Recorder({ build: 'test', rider: 'test', source: 'park', at,
  course: { now: 0, tune: {}, views: [], trail } });
const guided = { ...DEFAULT_RIDE, line: true, brake: true, landing: true };
const pedal = { ...NO_INPUT, pedal: true };

function storage() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v) };
}

it('catches the first exposed turn with steering and early braking but honours manual steering', () => {
  const run = Run.solo(hill);
  const first = hill.plan.turns[0]!;
  let braked = false, steered = false;
  while (run.bike.x < first.x1 + 5 && run.bike.time < 15 && !run.crashes) {
    const c = assist(run, { ...pedal }, guided);
    if (c.brake && run.bike.x < first.x0) braked = true;
    if (c.steer) {
      steered = true;
      const steer = c.steer === 1 ? -1 : 1;
      expect(assist(run, { ...pedal, steer }, guided).steer).toBe(steer);
    }
    run.step(c);
  }
  expect(braked && steered).toBe(true);
  expect(run.crashes).toBe(0);
  expect(run.bike.x).toBeGreaterThan(first.x1);
});

it('pitches down for a real catch without taking over when the rider pulls back', () => {
  const rider = rushBot(15);
  const run = Run.solo(hill);
  let corrected = false;
  while (!run.bike.landings && !run.crashes && run.bike.time < 18) {
    const c = rider(run);
    if (!run.bike.grounded) {
      c.lean = 0;
      assist(run, c, guided);
      if (c.lean) {
        corrected = true;
        expect(assist(run, { ...pedal, lean: -1 }, guided).lean).toBe(-1);
      }
    }
    run.step(c);
  }
  expect(corrected).toBe(true);
  expect(run.bike.clean).toBeGreaterThan(0);
});

it('practice remounts immediately beyond three crashes and rewinds across crashes into a replayable new line', () => {
  const run = new Run(hill, TUNING, 2, 12, true, { condition: 'rain', practice: true });
  const rec = record();
  const history: string[] = [];
  while (run.crashes < 5 && rec.ticks < 2400 && !run.over) {
    const n = run.crashes;
    rec.step(run, { ...pedal, steer: 1 });
    history.push(rec.hash);
    if (run.crashes > n) {
      expect(run.bike.x).toBe(hill.checkpoints[0]);
      expect(run.rush!.wipeout).toBe(0);
    }
  }
  expect(run.rivals).toHaveLength(0);
  expect(run.crashes).toBe(5);
  const { run: branch, recorder } = rec.rewind(run, 360, () => {});
  expect(recorder.hash).toBe(history[rec.ticks - 361]);
  expect(branch.crashes).toBeLessThan(run.crashes);
  for (let i = 0; i < 240; i++) recorder.step(branch, assist(branch, { ...pedal }, guided));
  const tape = recorder.recording(branch);
  expect(differences(replay(tape).outcome, tape)).toEqual([]);
  expect(tape.run.condition).toBe('rain');
  expect(() => check({ ...tape, run: { ...tape.run, condition: 'bogus' } })).toThrow(/condition/);
  const back = recorder.rewind(branch, 9999, () => {});
  expect(back.recorder.ticks).toBe(0);
  expect(back.run.bike.x).toBe(2);
  expect(back.run.crashes).toBe(0);
});

it('keeps earned kits across reloads and races the actual best line only in its own category', () => {
  const store = storage();
  const profile = new Passport(store);
  const lap = new Lap(hill);
  const run = Run.solo(hill);
  const rec = record();
  const ride = rushBot(17);
  const positions: number[] = [];
  while (!run.over && rec.ticks < 12000) {
    rec.step(run, ride(run));
    lap.tick(run);
    positions.push(run.bike.x);
  }
  const tape = rec.recording(run);
  const result = profile.finish(run, lap, tape, DEFAULT_RIDE);
  expect(result.medal).toBe('gold');
  expect(result.unlocked).toEqual(['pine']);
  expect(result.splits).toHaveLength(hill.stretches[0]!.sections.length);
  expect(result.splits.reduce((sum, s) => sum + s.time, 0)).toBeCloseTo(result.time, 9);
  expect(result.theoretical).toBeCloseTo(result.time, 9);
  expect(result.coaching).toContain(result.splits[result.focus!]!.name);
  expect(result.splits.every(s => s.speed! > 0 && s.speedDelta === undefined)).toBe(true);
  const saved = new Passport(store);
  expect(saved.kits()).toContain('pine');
  expect(saved.ghost(hill, { ...DEFAULT_RIDE, ghost: false })).toBeUndefined();
  expect(saved.ghost(hill, guided)).toBeUndefined();
  expect(saved.ghost(hill, { ...DEFAULT_RIDE, condition: 'dusk' })).toBeUndefined();
  const ghost = saved.ghost(hill, DEFAULT_RIDE)!;
  for (const [n, x] of positions.entries()) {
    ghost.step();
    if (n % 120 === 0) expect(ghost.run.bike.x).toBe(x);
  }
  expect(ghost.run.bike.time).toBe(run.bike.time);
  const tie = saved.finish(run, lap, tape, DEFAULT_RIDE);
  expect(tie.splits.every(s => s.delta === 0 && s.speedDelta === 0)).toBe(true);
  expect(tie.personalBest).toBe(false);
  expect(tie.unlocked).toEqual([]);
  for (const [id, kit] of [['crank-it-up-rush', 'sunset'], ['dirt-merchant-rush', 'glacier']] as const) {
    const other = Run.solo(buildTrail(trailById(id)!));
    const lap = new Lap(other.course), rec = record(2, id), rider = rushBot(15);
    while (!other.over && rec.ticks < 12000) {
      rec.step(other, rider(other));
      lap.tick(other);
    }
    expect(saved.finish(other, lap, rec.recording(other), DEFAULT_RIDE).unlocked).toEqual([kit]);
  }
  expect(new Passport(store).kits()).toContain('glacier');
});

it('never replaces a time or grants unlocks for practice, mid-trail starts or a tuned run', () => {
  const profile = new Passport(storage());
  for (const mode of ['practice', 'partial', 'tune']) {
    const at = mode === 'partial' ? hill.ground.length - 8 : 2;
    const run = new Run(hill, TUNING, at, 12, false, { practice: mode === 'practice' });
    const lap = new Lap(hill, at), rec = record(at), ride = rushBot(17);
    if (mode === 'tune') rec.tune('RUSH', 'grip', 20);
    while (!run.over && rec.ticks < 12000) {
      rec.step(run, ride(run));
      lap.tick(run);
    }
    expect(run.over && !run.dead).toBe(true);
    const result = profile.finish(run, lap, rec.recording(run), DEFAULT_RIDE);
    expect(result.exhibition).toBe(true);
    if (mode === 'partial') {
      expect(result.splits.map(s => s.time)).toEqual([result.time]);
      expect(result.splits[0]?.partial).toBe(true);
      expect(result.focus).toBe(hill.stretches[0]!.sections.length - 1);
    }
    expect(result.medal).toBeUndefined();
    expect(profile.ghost(hill, DEFAULT_RIDE)).toBeUndefined();
    expect(profile.kits()).toEqual(['local', 'night']);
  }
});

const sections = hill.stretches[0]!.sections;

// Feed measured gate samples directly so the ordering of sector records
// doesn't depend on the current bot's route or on how the trails are tuned.
function gates(profile: Passport, times: number[], speed = 10, options: RideOptions = DEFAULT_RIDE,
  run = new Run(hill, TUNING, 2, 12, false, options)) {
  const lap = new Lap(run.course);
  for (const [i, s] of run.course.stretches[0]!.sections.entries()) {
    run.bike.time += times[i]!;
    run.bike.x = Math.min(run.finishX, s.x1);
    run.bike.vx = speed + i;
    run.bike.vy = 0;
    run.over = run.bike.x >= run.finishX;
    lap.tick(run);
    if (run.over) break;
  }
  return profile.finish(run, lap, record(2, run.course.trail!.id).recording(run), options);
}

it('does not replace a personal ghost with a faster rolling start or a worn trail', () => {
  const profile = new Passport(storage());
  const first = gates(profile, sections.map(() => 10));
  for (const run of [new Run(hill, TUNING, 2, 14), new Run(hill, TUNING, 2, 12, true, { initialRuts: [4, 0, 2] })]) {
    expect(gates(profile, sections.map(() => 5), 10, DEFAULT_RIDE, run)).toMatchObject({ exhibition: true, personalBest: false });
  }
  expect(gates(profile, sections.map(() => 11)).previous).toBe(first.time);
});

it('keeps legacy long ghosts in Simulation and isolates assisted bests, not short laps', () => {
  const store = storage(), trail = trailById('fern-gully')!;
  const legacy = { time: 123, inputs: [[1, 20]], splits: [] };
  store.setItem(`trailhead.downhill.v1.physics4.${trail.id}.bluebird.000`, JSON.stringify(legacy));
  const profile = new Passport(store);
  const best = (p: Passport, options: RideOptions) => p.cards(options).find(t => t.id === trail.id)!.best;
  const sim = { ...DEFAULT_RIDE, difficulty: 'simulation' } as const;
  const original = buildTrail(trail);
  expect(best(profile, sim)).toBe(legacy.time);
  expect(profile.ghost(original, sim)?.inputs).toEqual(legacy.inputs);
  for (const [difficulty, seconds] of [['casual', 4], ['sport', 6]] as const) {
    const options = { ...DEFAULT_RIDE, difficulty };
    const course = buildTrail(trail, undefined, difficulty);
    store.setItem(`trailhead.downhill.v1.physics4.${trail.id}.${difficulty}.bluebird.000`, JSON.stringify(legacy));
    expect(best(profile, options)).toBeUndefined();
    expect(profile.ghost(course, options)).toBeUndefined();
    const times = course.stretches[0]!.sections.map(() => seconds);
    const result = gates(profile, times, 10, options, Run.solo(course));
    expect(result.previous).toBeUndefined();
    expect(result.personalBest).toBe(true);
    expect(result.theoretical).toBe(result.time);
    const saved = new Passport(store);
    expect(best(saved, options)).toBe(times.length * seconds);
    expect(saved.ghost(course, options)).toBeDefined();
    expect(saved.ghost(original, sim)?.inputs).toEqual(legacy.inputs);
  }
  const times = sections.map(() => 10);
  const short = gates(profile, times, 10, sim);
  expect(gates(profile, times, 10, { ...DEFAULT_RIDE, difficulty: 'casual' }).previous).toBe(short.time);
});

it('keeps the PB comparison intact while merging sector minima from slower, tied and faster finishes', () => {
  const store = storage();
  const base = sections.map(() => 10);
  const times = (a: number, b: number, c: number) => [a, b, c, ...base.slice(3)];
  const history = [base, times(6, 11, 15), times(14, 7, 9), times(8, 10, 8), times(11, 14, 10)];
  let pb = base, speed = 12;
  for (const [n, ride] of history.entries()) {
    const result = gates(new Passport(store), ride, 12 + n / 8);
    const seen = history.slice(0, n + 1);
    const optimum = base.reduce((sum, _, i) => sum + Math.min(...seen.map(t => t[i]!)), 0);
    expect(result.theoretical).toBe(optimum);
    if (n) {
      expect(result.splits.map(s => s.delta)).toEqual(ride.map((t, i) => t - pb[i]!));
      for (const s of result.splits) expect(s.speedDelta).toBeCloseTo(12 + n / 8 - speed, 10);
      const deltas = ride.map((t, i) => t - pb[i]!);
      const loss = Math.max(...deltas);
      if (loss > 0) {
        expect(result.focus).toBe(deltas.indexOf(loss));
        expect(result.coaching).toContain(result.splits[result.focus!]!.name);
      }
    }
    if (result.time < pb.reduce((sum, t) => sum + t, 0)) {
      pb = ride;
      speed = 12 + n / 8;
    }
  }
});

it('preserves another tab’s faster ghost and combines sectors even if this board cached no record', () => {
  const store = storage(), here = new Passport(store), there = new Passport(store);
  const base = sections.map(() => 10);
  here.cards(DEFAULT_RIDE);
  const first = gates(there, base, 13);
  const second = gates(here, [7, 14, ...base.slice(2)], 9);
  expect(second).toMatchObject({ previous: first.time, personalBest: false, theoretical: first.time - 3 });
  const third = gates(there, [14, 8, ...base.slice(2)], 8);
  expect(third.theoretical).toBe(first.time - 5);
  const reloaded = gates(new Passport(store), base, 13);
  expect(reloaded.theoretical).toBe(first.time - 5);
  expect(reloaded.splits.every(s => s.speedDelta === 0 && s.delta === 0)).toBe(true);
});

it('keeps medals and discoveries but does not race old physics or cross weather, assists and unranked modes', () => {
  const store = storage(), id = A_LINE_RUSH.id;
  store.setItem('trailhead.downhill.v1', JSON.stringify({ [id]: { medal: 'gold', secret: true } }));
  store.setItem(`trailhead.downhill.v1.stroke.${id}.bluebird.000`, JSON.stringify({ time: 1, inputs: [], splits: [] }));
  const profile = new Passport(store);
  expect(profile.cards(DEFAULT_RIDE).find(t => t.id === id)).toMatchObject({ medal: 'gold', secret: true });
  expect(profile.ghost(hill, DEFAULT_RIDE)).toBeUndefined();
  const base = sections.map(() => 10);
  const first = gates(profile, base);
  expect(first.previous).toBeUndefined();
  for (const category of [{ line: true }, { brake: true }, { landing: true }, { condition: 'rain' }] as const) {
    const other = gates(profile, sections.map(() => 6), 11, { ...DEFAULT_RIDE, ...category });
    expect(other.previous).toBeUndefined();
    expect(other.theoretical).toBe(other.time);
  }
  for (const mode of [{ friend: true }, { daily: true }, { party: true }, { event: 'race' }, { event: 'storm' }, { event: 'jump' }, { practice: true }] as const) {
    const options = { ...DEFAULT_RIDE, ...mode };
    const unranked = gates(profile, sections.map(() => 2), 15, options, new Run(hill, TUNING, 2, 12, true, options));
    expect(unranked).toMatchObject({ exhibition: true, personalBest: false, crown: false });
    expect(unranked.medal).toBeUndefined();
    expect(unranked.theoretical).toBeUndefined();
    expect(unranked.splits.every(s => s.delta === undefined && s.speedDelta === undefined)).toBe(true);
    if (!options.practice) expect(profile.ghost(hill, options)).toBeUndefined();
  }
  const repeat = gates(new Passport(store), base);
  expect(repeat.previous).toBe(first.time);
  expect(repeat.theoretical).toBe(first.time);
});

it('measures speed at the gate, not beyond it, and charges recovery without comparing a respawn speed', () => {
  const run = Run.solo(hill), lap = new Lap(hill);
  const gate = sections[0]!.x1;
  run.bike.vy = 0;
  run.bike.vx = 12;
  run.bike.x = gate - 0.05;
  run.bike.time = 5;
  lap.tick(run);
  run.bike.vx = 14;
  run.bike.x = gate + 0.05;
  run.bike.time += STEP;
  lap.tick(run);
  run.bike.x = sections[1]!.x1;
  run.crashes++;
  run.lastCrash = 'washout';
  run.rush!.wipeout = 1;
  run.bike.time = 9;
  lap.tick(run);
  run.rush!.wipeout = 0;
  run.bike.time = 10;
  lap.tick(run);
  const result = new Passport(storage()).finish(run, lap, record().recording(run), DEFAULT_RIDE);
  expect(result.splits[0]!.time).toBeCloseTo(5 + STEP / 2, 10);
  expect(result.splits[0]!.speed).toBeCloseTo(13, 10);
  expect(result.splits[1]!.time).toBeCloseTo(5 - STEP / 2, 10);
  expect(result.splits[1]!.speed).toBeUndefined();
  expect(result.focus).toBe(1);
  expect(result.coaching).toMatch(/brake/i);
});

it('never compares an unfinished sector or banks a fast start from a DNF', () => {
  const profile = new Passport(storage()), run = Run.solo(hill), lap = new Lap(hill);
  const base = sections.map(() => 10);
  const first = gates(profile, base);
  run.bike.x = sections[0]!.x1;
  run.bike.time = 4;
  lap.tick(run);
  run.bike.time = 7;
  run.bike.x += 2;
  run.over = true;
  run.lives = 0;
  lap.tick(run);
  const result = profile.finish(run, lap, record().recording(run), DEFAULT_RIDE);
  expect(result.splits[0]!.delta).toBe(-6);
  expect(result.splits[1]).toMatchObject({ index: 1, time: 3, partial: true });
  expect(result.splits[1]!.delta).toBeUndefined();
  expect(result.splits[1]!.speedDelta).toBeUndefined();
  expect(gates(profile, base).theoretical).toBe(first.time);
});

it('times only the requested drill after the checkpoint run-in, including the first and last sections', () => {
  const profile = new Passport(storage());
  const times = sections.map((_, i) => i + 4);
  gates(profile, times);
  for (const section of [0, 2, sections.length - 1]) {
    const run = new Run(hill, TUNING, 2, 12, false, { practice: true, section });
    const faster = times.map(t => t - 1);
    const drill = gates(profile, faster, 12, { ...DEFAULT_RIDE, practice: true }, run);
    expect(drill).toMatchObject({ exhibition: true, focus: section, time: faster[section], personalBest: false });
    expect(drill.splits).toMatchObject([{ index: section, delta: -1, speedDelta: 2 }]);
    expect(drill.previous).toBe(times[section]);
    expect(drill.theoretical).toBeUndefined();
  }
});

it('awards the crown when the last rival ahead runs out of lives', () => {
  const run = new Run(hill);
  const leader = run.rivals.at(-1)!;
  run.bike.x = leader.x - 1;
  expect(run.rank).toBe(2);
  leader.run.lives = 0;
  leader.run.over = true;
  expect(run.rank).toBe(1);
  const finish = gates(new Passport(storage()), sections.map(() => 10), 10, DEFAULT_RIDE, run);
  expect(finish).toMatchObject({ rank: 1, crown: true });
});

it('keeps a race ghost in memory when storage is blocked or full', () => {
  for (const name of ['SecurityError', 'QuotaExceededError']) {
    const profile = new Passport({
      getItem() { if (name === 'SecurityError') throw new DOMException('', name); return null; },
      setItem() { throw new DOMException('', name); },
    });
    const first = gates(profile, sections.map(() => 10));
    expect(gates(profile, sections.map(() => 11)).previous).toBe(first.time);
    expect(profile.ghost(hill, DEFAULT_RIDE)).toBeDefined();
  }
});

it('reports actual Meadow pump progress rather than counting a decaying stroke twice', () => {
  const meadow = buildTrail(trailById('meadow-run')!);
  for (const count of [0, 1, 2]) {
    const run = Run.solo(meadow), lap = new Lap(meadow);
    for (let i = 0; i < count; i++) {
      for (const drive of [1, .8, .5, 0]) {
        run.rush!.drive = drive;
        lap.tick(run);
      }
    }
    expect(lap.report(run, null).lineReport).toContain(`${count}/2 pumps`);
  }
});

it('awards a trail crown once, only for beating the full field without help', () => {
  const store = storage(), profile = new Passport(store), times = sections.map(() => 10);
  const race = (run: Run, options = DEFAULT_RIDE) => gates(profile, times, 10, options, run);
  const otherTab = new Passport(store);
  const short = new Run(hill);
  short.rivals.pop();
  const behind = new Run(hill);
  behind.rivals[0]!.run.over = true;
  for (const run of [short, behind, Run.solo(hill)]) expect(race(run).crown).toBe(false);
  for (const assist of ['line', 'brake', 'landing']) {
    expect(race(new Run(hill), { ...DEFAULT_RIDE, [assist]: true }).crown).toBe(false);
  }
  expect(race(new Run(hill)).crown).toBe(true);
  gates(otherTab, times, 10, guided, new Run(hill));
  const saved = new Passport(store);
  expect(saved.cards(guided).filter(t => t.crown).map(t => t.id)).toEqual([A_LINE_RUSH.id]);
  expect(gates(saved, times, 10, DEFAULT_RIDE, new Run(hill)).crown).toBe(false);
});
