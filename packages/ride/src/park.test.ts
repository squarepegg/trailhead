import { describe, expect, it } from 'vitest';
import { TUNING } from './bike.ts';
import { expertBot } from './bots.ts';
import { buildTrail, TRAILS, trailById, type Trail } from './park.ts';
import { numbers, ride } from './park-report.ts';
import { check, differences, Recorder, replay } from './replay.ts';
import { landingCrash, Run } from './run.ts';
import { recordBot } from './replay-cli.ts';
import { changed } from './tunables.ts';
import { DEMO_NOW } from './course.ts';

const built = new Map(TRAILS.map((t) => [t.id, buildTrail(t)]));
const course = (t: Trail) => built.get(t.id)!;
const of = (...grades: Trail['grade'][]) => TRAILS.filter((t) => grades.includes(t.grade));

describe('the bike park', () => {
  it('has blues, blacks, double blacks and a pro line, each trail with its own id', () => {
    expect(new Set(TRAILS.map((t) => t.id)).size).toBe(TRAILS.length);
    for (const g of ['blue', 'black', 'double-black', 'pro'] as const) expect(of(g).length).toBeGreaterThan(0);
    for (const t of TRAILS) expect(trailById(t.id)).toBe(t);
    expect(trailById('nope')).toBeUndefined();
  });

  it('builds each trail the same way every time', () => {
    for (const t of TRAILS) {
      const a = course(t);
      const b = buildTrail(t);
      expect(b.ground.ys).toEqual(a.ground.ys);
      expect(b.features).toEqual(a.features);
      expect(b.respawn).toEqual(a.respawn);
    }
  }, 60_000);

  it('keeps each trail near the length of the real one, and drops at least as steeply', () => {
    for (const t of TRAILS) {
      const n = numbers(course(t));
      expect(n.length / t.real.length, t.id).toBeGreaterThan(0.6);
      expect(n.length / t.real.length, t.id).toBeLessThan(1.5);
      // The game's air drag is about twice a rider's: a trail has to fall more to carry the same speed, but not without limit.
      expect(n.avg, t.id).toBeGreaterThanOrEqual(t.real.avg);
      expect(n.avg / t.real.avg, t.id).toBeLessThan(3);
    }
  });

  it('grades by steepness: every blue is gentler than every black, and the double blacks and pro line are the steepest', () => {
    const avg = (t: Trail) => numbers(course(t)).avg;
    const blues = of('blue').map(avg);
    const rest = of('black', 'double-black', 'pro').map(avg);
    expect(Math.max(...blues)).toBeLessThan(Math.min(...rest));
    for (const t of of('double-black', 'pro')) expect(avg(t), t.id).toBeGreaterThanOrEqual(0.25);
    for (const t of of('blue')) expect(numbers(course(t)).max, t.id).toBeLessThanOrEqual(0.5);
  });

  it('gives every tech feature a window of speeds it can be ridden at, and a limit inside it', () => {
    for (const t of TRAILS) {
      for (const f of course(t).features) {
        if (f.limit === undefined) continue;
        expect(f.window, `${t.id} ${f.kind}`).toBeDefined();
        expect(f.limit).toBeGreaterThanOrEqual(f.window![0]);
        expect(f.limit).toBeLessThanOrEqual(f.window![1]);
      }
    }
  });

  it('respawns at each checkpoint at the speed the line there was built for', () => {
    for (const t of TRAILS) {
      const c = course(t);
      expect(c.respawn?.length, t.id).toBe(c.checkpoints.length);
      for (const v of c.respawn!) expect(v).toBeGreaterThan(3);
    }
  });
});

describe('riding the park', () => {
  it('lets anyone down a blue: coasting or pedalling, no crashes', () => {
    for (const t of of('blue')) {
      for (const bot of ['coast', 'pedal']) {
        const r = ride(course(t), bot);
        expect(r.finished && r.crashes === 0, `${t.id} ${bot}: ${r.causes.join(', ')}`).toBe(true);
      }
    }
  });

  it('takes a rider who brakes for the lips down every trail clean, the double blacks and pro line included', () => {
    for (const t of TRAILS) {
      for (const bot of ['steady', 'expert']) {
        const r = ride(course(t), bot);
        expect(r.finished && r.crashes === 0, `${t.id} ${bot}: ${r.causes.join(', ')} at ${r.where.join(', ')}`).toBe(true);
      }
    }
  }, 60_000);

  it('crashes a rider who just lets it run on the double blacks and the pro line', () => {
    for (const t of of('double-black', 'pro')) {
      for (const bot of ['coast', 'pedal']) expect(ride(course(t), bot).crashes, `${t.id} ${bot}`).toBeGreaterThan(0);
    }
  });

  it('takes a player on the keyboard who brakes, then pumps into every jump, down every trail clean: no casing, no crashes', () => {
    for (const t of TRAILS) {
      // Recorded as key presses, as a person sends them (pump is also superman, brake also tabletop), and checked on playback.
      const rec = recordBot('player', 400, 2, 'test', 2, t.id);
      const bad: string[] = [];
      let seq = 0;
      let landings = 0;
      const { outcome } = replay(rec, (_, __, run) => {
        if (run.crashSeq !== seq) bad.push(`crash ${run.lastCrash} at ${run.bike.x.toFixed(0)} m`);
        seq = run.crashSeq;
        const b = run.bike;
        if (b.landings === landings) return;
        landings = b.landings;
        const l = b.last!;
        // Short of the knuckle is casing it, even on a gap's wall; past the landing's end onto the run-out is fine while it is clean.
        const cased = l.cased || landingCrash(run.course, l.x) === 'cased';
        if (cased || !l.clean) bad.push(`${cased ? 'cased' : 'sketchy'} landing at ${l.x.toFixed(0)} m`);
      });
      expect(bad, t.id).toEqual([]);
      expect(outcome.finished, t.id).toBe(true);
    }
  }, 60_000);

  it('calls a crash past the end of a landing an overshoot, not a case', () => {
    const t = trailById('crabapple')!;
    const c = buildTrail(t);
    const f = c.features.find((g) => g.speed !== undefined && g.zone)!;
    expect(landingCrash(c, f.zone!.x0 - 1)).toBe('cased');
    expect(landingCrash(c, (f.zone!.x0 + f.zone!.x1) / 2)).toBe('landing');
    expect(landingCrash(c, f.zone!.x1 + 1)).toBe('overshot');
    expect(ride(course(t), 'coast').causes).toContain('overshot');
    // On a table, a wheel on the deck cases it even with the bike's middle past the knuckle, as the landing itself is judged.
    const a = buildTrail(trailById('a-line')!);
    const table = a.features.find((g) => g.kind === 'table' && g.speed !== undefined && g.zone)!;
    const k = table.zone!.x0;
    expect(landingCrash(a, k + 0.5, [k + 1.2, k + 0.5])).toBe('landing');
    expect(landingCrash(a, k + 0.5, [k + 1.2, k - 0.5])).toBe('cased');
  }, 60_000);

  it('flies the pro line and the big black jump lines for well over a second and a half', () => {
    for (const id of ['a-line', 'freight-train', 'crabapple']) {
      expect(ride(course(trailById(id)!), 'expert').longestAir, id).toBeGreaterThan(1.6);
    }
  });

  it('records a trail run and plays it back bit for bit', () => {
    const t = trailById('dirt-merchant')!;
    const run = new Run(buildTrail(t), TUNING, 2);
    const rec = new Recorder({ build: 'test', rider: 'bot:expert', source: t.name, course: { now: DEMO_NOW, views: [], tune: changed(), trail: t.id }, at: 2 });
    const bot = expertBot({ pumpTerrain: true, pop: true });
    for (let i = 0; i < 120 * 30 && !run.over; i++) rec.step(run, bot(run));
    const r = rec.recording(run);
    expect(check(JSON.parse(JSON.stringify(r))).course.trail).toBe('dirt-merchant');
    expect(differences(replay(r).outcome, r)).toEqual([]);
    expect(() => check({ ...r, course: { ...r.course, trail: 'nope' } })).toThrow(/trail nope/);
  });
});
