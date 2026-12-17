import { DAY_MS, hash32, type ProjectView } from '@viz/core';
import { describe, expect, it } from 'vitest';
import { LINE, LINE_JUMPS } from './aline.ts';
import { buildCourse, GRADE, gradeAt, kickersFor, lapWith, MAP, pitchFor, rollsFor, sectionAt, SET_KIND, setsFor, STYLES, stretchOf, TECH, type Course, type Stretch } from './course.ts';
import { skillOf, skillsFor } from './rivals.ts';
import { Run } from './run.ts';
import { NO_INPUT } from './bike.ts';

const now = 1_800_000_000_000;
const view = (name: string, ageDays: number, idleDays: number, heat: number, events = 5): ProjectView => ({
  path: `/${name}`, name, url: '', stage: 'climb', progress: 0, heat,
  firstSeen: now - ageDays * DAY_MS, lastTouched: now - idleDays * DAY_MS, hue: 100, size: 1, events,
});

describe('repos to course', () => {
  it('orders stretches oldest to newest, contiguous, one per repo', () => {
    const c = buildCourse([view('new', 5, 0, 8), view('old', 300, 100, 0), view('mid', 100, 10, 3)], now);
    expect(c.stretches.map((s) => s.view.name)).toEqual(['old', 'mid', 'new']);
    for (let i = 1; i < c.stretches.length; i++) expect(c.stretches[i]!.x0).toBe(c.stretches[i - 1]!.x1);
    expect(c.checkpoints).toHaveLength(c.stretches.length);
  });

  it('more events means more jumps, capped; more age span means more rollers', () => {
    const ks = [0, 3, 15, 5000].map((e) => kickersFor(view('a', 10, 0, 1, e)));
    expect(ks).toEqual([...ks].sort((a, b) => a - b));
    expect(ks[0]).toBe(1);
    expect(ks[3]).toBe(MAP.maxKickers);
    const rs = [1, 50, 400, 2000].map((d) => rollsFor(view('a', d, 0, 1)));
    expect(rs).toEqual([...rs].sort((a, b) => a - b));
    expect(rs[3]).toBe(MAP.maxRolls);
  });

  it('fresh repos get a gap jump; dormant repos get only the mellow stretch', () => {
    const c = buildCourse([view('fresh', 30, 1, 5), view('dormant', 400, 200, 0, 50)], now);
    const [d, f] = c.stretches;
    expect(f!.fresh).toBe(true);
    expect(c.features.some((x) => x.kind === 'gap' && x.x0 >= f!.x0 && x.x1 <= f!.x1)).toBe(true);
    expect(d!.dormant).toBe(true);
    expect(d!.kickers).toBe(1);
    // A dormant run is its rollers, then one table between berms: no drops, step-downs, gaps or whoops.
    expect(d!.extras.filter((e) => e !== 'berm')).toEqual(['table']);
    expect(d!.sections.map((k) => k.kind)).toEqual(['drop-in', 'pump', 'flow', 'finish']);
    expect(d!.rating).toBe('green');
    expect(f!.rating).toBe('black');
    expect(c.features.some((x) => x.kind === 'gap' && x.x0 >= d!.x0 && x.x1 <= d!.x1)).toBe(false);
  });

  it('a hotter repo makes a bolder rival', () => {
    const nerve = [0, 2, 8, 30].map((h) => skillsFor(skillOf(h, [0, 30])).nerve!);
    expect(nerve).toEqual([...nerve].sort((a, b) => a - b));
    expect(new Set(nerve).size).toBe(4);
  });
});

describe('a lap with one repo in it', () => {
  const many = Array.from({ length: 9 }, (_, i) => view(`r${i}`, 100 + i, i, 1));

  it('keeps an old repo that the most recent ones would push out, plus the newest others', () => {
    const lap = lapWith(many, 'R8');
    expect(lap).toHaveLength(MAP.maxStretches);
    expect(lap[0]!.name).toBe('r8');
    expect(lap.slice(1).map((v) => v.name)).toEqual(['r0', 'r1', 'r2', 'r3', 'r4']);
    const c = buildCourse(lap, now);
    expect(stretchOf(c, 'r8')?.view.name).toBe('r8');
  });

  it('leaves the views alone when the name matches none', () => {
    expect(lapWith(many, 'nope').map((v) => v.name)).toEqual(many.map((v) => v.name));
    expect(stretchOf(buildCourse(many, now), 'nope')).toBeNull();
  });
});

describe('run', () => {
  const course = buildCourse([view('a', 60, 1, 4), view('b', 30, 0, 9, 40), view('c', 90, 3, 1)], now);

  it('a crash respawns at the last checkpoint passed, not the start', () => {
    const r = Run.solo(course);
    const cp = course.checkpoints[1]!;
    Object.assign(r.bike, { x: cp + 5 });
    r.step({ ...NO_INPUT, pedal: true });
    r.bike.crashed = true;
    r.step({ ...NO_INPUT, pedal: true });
    expect(r.crashes).toBe(1);
    expect(r.bike.x).toBeGreaterThanOrEqual(cp);
    expect(r.bike.x).toBeLessThan(cp + 5);
  });
});

describe('a stretch is more than rolling dirt', () => {
  const STYLE_ORDER = ['flow', 'tech', 'send', 'woods'];
  const named = (style: string): string => {
    for (let i = 0; ; i++) if (STYLE_ORDER[hash32(`/r${i}`) % 4] === style) return `r${i}`;
  };

  it('every stretch drops in on a pitch, and has at least four features that are not rollers', () => {
    const c = buildCourse([view('a', 60, 1, 4), view('b', 30, 0, 9, 40), view('c', 90, 3, 1)], now);
    for (const s of c.stretches) {
      const inside = c.features.filter((f) => f.x0 >= s.x0 && f.x1 <= s.x1);
      expect(inside.some((f) => f.kind === 'steep' || f.kind === 'slab')).toBe(true);
      expect(inside.filter((f) => f.kind !== 'rollers' && f.kind !== 'swell').length).toBeGreaterThanOrEqual(s.dormant ? 2 : 4);
    }
  });

  it('a hotter repo drops in steeper, a dormant one gently', () => {
    const slopes = [0, 2, 8, 30].map((heat) => pitchFor(view('a', 60, 1, heat)));
    expect(slopes).toEqual([...slopes].sort((a, b) => a - b));
    const c = buildCourse([view('hot', 60, 1, 30), view('quiet', 400, 200, 0)], now);
    const pitch = (n: string) => c.stretches.find((s) => s.view.name === n)!.pitch;
    expect(pitch('hot')).toBeGreaterThan(pitch('quiet'));
  });

  it('a tech repo drops in on a rock slab, and the ground there is rock', () => {
    const c = buildCourse([view(named('tech'), 60, 1, 4), view(named('flow'), 60, 2, 4)], now);
    const tech = c.stretches.find((s) => s.style === 'tech')!;
    const flow = c.stretches.find((s) => s.style === 'flow')!;
    expect(tech.dropIn).toBe('slab');
    expect(flow.dropIn).toBe('steep');
    const slab = c.features.find((f) => f.kind === 'slab' && f.x0 >= tech.x0)!;
    expect(c.ground.onRock((slab.x0 + slab.x1) / 2)).toBe(true);
    expect(c.ground.onRock(flow.x0 + 5)).toBe(false);
  });

  it('a style is the same every time for the same repo, and a style only uses its own features', () => {
    for (const style of STYLE_ORDER) {
      const v = view(named(style), 60, 1, 8);
      const a = buildCourse([v], now);
      expect(buildCourse([v], now).features).toEqual(a.features);
      expect(a.stretches[0]!.style).toBe(style);
    }
    const flow = buildCourse([view(named('flow'), 60, 1, 8)], now).stretches[0]!;
    expect(flow.extras.every((e) => STYLES.flow.includes(e))).toBe(true);
  });

  it('each run has its own fall line by style, a dormant run the mellowest, and drops at least that steeply from end to end', () => {
    const c = buildCourse([view(named('flow'), 90, 1, 4), view(named('send'), 80, 2, 4), view(named('tech'), 70, 3, 4), view(named('woods'), 60, 4, 4), view('quiet', 400, 200, 0)], now);
    for (const s of c.stretches) {
      expect(s.grade).toBe(s.dormant ? GRADE.dormant : GRADE[s.style]);
      expect(s.grade).toBeGreaterThanOrEqual(GRADE.dormant);
      // Landings fall steeper than the fall line, kick-ups climb off it: the run as a whole drops faster than its fall line.
      expect((c.ground.height(s.x0) - c.ground.height(s.x1)) / (s.x1 - s.x0)).toBeGreaterThan(s.grade);
      // The run-out at its end is the fall line itself.
      expect((c.ground.height(s.x1 - 20) - c.ground.height(s.x1)) / 20).toBeCloseTo(s.grade, 6);
      for (const k of s.sections) expect(gradeAt(c, (k.x0 + k.x1) / 2)).toBe(k.grade);
      // The drop-in is steeper than the run it opens.
      expect(s.pitch).toBeGreaterThan(s.grade);
    }
    expect(gradeAt(c, -10)).toBe(c.stretches[0]!.grade);
    expect(gradeAt(c, c.ground.length)).toBe(c.stretches[c.stretches.length - 1]!.grade);
  });
});

describe('a run is a sequence of named sections', () => {
  const STYLE_ORDER = ['flow', 'tech', 'send', 'woods'];
  const named = (style: string, k = 0): string => {
    for (let i = 0, n = 0; ; i++) if (STYLE_ORDER[hash32(`/r${i}`) % 4] === style && n++ === k) return `r${i}`;
  };
  const all = buildCourse(
    [view(named('flow'), 90, 1, 9, 40), view(named('tech'), 80, 2, 4), view(named('send'), 70, 3, 1, 3), view(named('woods'), 60, 4, 4), view('quiet', 400, 200, 0)],
    now,
  );

  it('sections tile each run: a drop-in first, a finish line last, contiguous from start to end', () => {
    for (const s of all.stretches) {
      const ks = s.sections;
      expect(ks[0]!.kind).toBe('drop-in');
      expect(ks[ks.length - 1]!.kind).toBe('finish');
      expect(ks[0]!.x0).toBe(s.x0);
      expect(ks[ks.length - 1]!.x1).toBe(s.x1);
      for (let i = 1; i < ks.length; i++) expect(ks[i]!.x0).toBe(ks[i - 1]!.x1);
      expect(sectionAt(s, (ks[1]!.x0 + ks[1]!.x1) / 2)).toBe(ks[1]);
    }
  });

  it('every run is a drop-in, a pump section, its sets (named by style), and a finish', () => {
    for (const s of all.stretches) {
      const sets = s.dormant ? ['flow'] : [SET_KIND[s.style], SET_KIND[s.style]];
      expect(s.sections.map((k) => k.kind)).toEqual(['drop-in', 'pump', ...sets, 'finish']);
    }
  });

  it('every run is one line down its fall line: nothing longer than a kick-up is flat or climbing', () => {
    // Every 5 m window from top to bottom drops at least 4%, except where a kick-up rises to a lip: at most 2 maxRise / (lip + grade)
    // metres of curve, on the gentlest fall line, and a metre either side of it.
    const kick = (2 * LINE.maxRise) / (LINE.lip + GRADE.dormant) + 2;
    for (const c of [all, ...many]) {
      const g = c.ground;
      for (const s of c.stretches) {
        let start = -1;
        for (let x = s.x0; x < s.x1 - 5; x += 0.5) {
          const flat = (g.height(x) - g.height(x + 5)) / 5 < 0.04;
          if (flat && start < 0) start = x;
          if (!flat && start >= 0) {
            expect(x - start, `${s.view.name} ${s.style} at ${start.toFixed(0)}`).toBeLessThan(kick);
            start = -1;
          }
        }
      }
    }
  });
  it('a section boundary belongs to the section that starts there', () => {
    for (const s of all.stretches) for (let i = 1; i < s.sections.length; i++) expect(sectionAt(s, s.sections[i]!.x0)).toBe(s.sections[i]);
    const s = all.stretches[0]!;
    expect(sectionAt(s, s.x1)).toBeNull();
  });

  // Many repos of every style, hot and quiet, fresh and not, plus dormant ones: every way a run can be built.
  const many = STYLE_ORDER.flatMap((style) =>
    Array.from({ length: 12 }, (_, k) => {
      const v = view(named(style, k), 50 + k, k % 3 === 0 ? 2 : k % 3 === 1 ? 30 : 200, k % 2 ? 5 : 1, 1 + k);
      return buildCourse([v], now);
    }),
  );

  /** The jumps, built features and rollers a run's set sections and pump section hold, in order (speed berms left out). */
  const built = (c: Course, s: Stretch, kinds: string[]) =>
    c.features.filter((f) => f.x0 >= s.x0 && f.x0 < s.x1 && f.kind !== 'berm' && sectionAt(s, f.x0) && kinds.includes(sectionAt(s, f.x0)!.kind)).map((f) => f.kind);

  it('each set section builds its set, in order, with a berm before the second; the pump section its rollers and pump features', () => {
    for (const c of [all, ...many]) {
      for (const s of c.stretches) {
        const hot = s.view.heat >= MAP.threeFeatureHeat;
        const sets = setsFor(s.dormant ? 'dormant' : s.style, kickersFor(s.view), hot, s.fresh, (hash32(s.view.path) >>> 7) % TECH.length);
        const why = `${s.view.name} ${s.style}${s.dormant ? ' dormant' : ''}${hot ? ' hot' : ''}`;
        const setKinds = [...new Set(s.sections.slice(2, -1).map((k) => k.kind))];
        expect(built(c, s, setKinds), why).toEqual(sets.flat().filter((e) => e !== 'berm'));
        expect(s.kickers, why).toBe(sets.flat().filter((e) => (LINE_JUMPS as readonly string[]).includes(e)).length);
        if (sets.length > 1) {
          const second = s.sections[3]!;
          expect(c.features.find((f) => f.x0 >= second.x0 && f.x0 < second.x1)!.kind, why).toBe('berm');
        }
        const pump = built(c, s, ['pump']);
        const extra = s.style === 'tech' && !s.dormant ? ['manual', 'whoops'] : [];
        expect(pump, why).toEqual([...Array.from({ length: s.rolls }, () => 'rollers'), ...extra]);
        expect(built(c, s, ['drop-in', 'finish']), why).toEqual(s.dropIn === 'slab' ? ['slab'] : ['steep']);
      }
    }
  });

  it('a tech or woods run turns its built features with the hash: each of them leads off some run', () => {
    for (const style of ['tech', 'woods']) {
      const first = new Set(many.flatMap((c) => c.stretches).filter((s) => s.style === style && !s.dormant).map((s) => c0(s)));
      expect([...first].sort(), style).toEqual([...TECH].sort());
    }
  });
  const c0 = (s: Stretch): string => setsFor(s.style, kickersFor(s.view), false, false, (hash32(s.view.path) >>> 7) % TECH.length).flat().find((e) => TECH.includes(e as never))!;

  it('a style places every feature in its list and no other', () => {
    for (const style of STYLE_ORDER) {
      const placed = new Set(many.flatMap((c) => c.stretches).filter((s) => s.style === style && !s.dormant).flatMap((s) => s.extras));
      expect([...placed].sort(), style).toEqual([...STYLES[style as keyof typeof STYLES]].sort());
    }
  });
});
