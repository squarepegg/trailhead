import { DAY_MS, hash32, type ProjectView } from '@viz/core';
import { describe, expect, it } from 'vitest';
import { aLineSets } from './aline.ts';
import { buildCourse, FLOW_REPS, GRADE, gradeAt, kickersFor, lapWith, MAP, pitchFor, rollsFor, SECTION_GRADE, sectionAt, SEND, STYLES, stretchOf, TECH, type Section } from './course.ts';
import { paceFor } from './rivals.ts';
import { Run } from './run.ts';
import { NO_INPUT } from './bike.ts';
import { rollStretch } from './chunks.ts';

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
    // A dormant run is a pump section, a berm-roller-berm flow section and one small kicker: no drops, doubles, gaps or whoops.
    expect(d!.extras.every((e) => e === 'berm')).toBe(true);
    expect(d!.sections.map((k) => k.kind)).toEqual(['drop-in', 'pump', 'flow', 'finish']);
    expect(d!.rating).toBe('green');
    expect(f!.rating).toBe('black');
    expect(c.features.some((x) => x.kind === 'gap' && x.x0 >= d!.x0 && x.x1 <= d!.x1)).toBe(false);
  });

  it('a hotter repo makes a faster rival', () => {
    const paces = [0, 2, 8, 30].map(paceFor);
    expect(paces).toEqual([...paces].sort((a, b) => a - b));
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
    const r = new Run(course);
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
    expect(c.ground.onRock((slab.x0 + slab.x1) / 2 - 8)).toBe(true);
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

  it('each run has its own baseline grade by style, steeper than the old fixed 12%, and a dormant run is the mellowest', () => {
    const c = buildCourse([view(named('flow'), 90, 1, 4), view(named('send'), 80, 2, 4), view(named('tech'), 70, 3, 4), view(named('woods'), 60, 4, 4), view('quiet', 400, 200, 0)], now);
    for (const s of c.stretches) {
      expect(s.grade).toBe(s.dormant ? GRADE.dormant : GRADE[s.style]);
      expect(s.grade).toBeGreaterThan(0.12);
      expect(s.grade).toBeGreaterThanOrEqual(GRADE.dormant);
      // Every stretch ends with a 12 m roller (stretched for the grade) whose two troughs sit on the run's baseline, so they are one grade apart.
      const last = 12 * rollStretch(-s.grade);
      expect((c.ground.height(s.x1) - c.ground.height(s.x1 - last)) / last).toBeCloseTo(-s.grade, 6);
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

  it('the style picks the mix of sections; the hash only picks their order', () => {
    const mix: Record<string, string[]> = { flow: ['flow'], tech: ['pump', 'tech'], send: ['flow', 'send'], woods: ['flow', 'tech'] };
    for (const s of all.stretches.filter((x) => !x.dormant)) {
      expect(s.sections.slice(1, -1).map((k) => k.kind).sort()).toEqual(mix[s.style]);
    }
  });

  /** A flow run that is not dormant is an A-Line: a real line, not sections on offsets of a baseline. */
  const aLine = (s: { style: string; dormant: boolean }) => s.style === 'flow' && !s.dormant;

  it('each section sits on the run grade plus its own offset: pump flatter, tech steeper, and the ground there follows it', () => {
    expect(SECTION_GRADE.pump).toBeLessThan(0);
    expect(SECTION_GRADE.tech).toBeGreaterThan(0);
    for (const s of all.stretches.filter((x) => !aLine(x))) {
      s.sections.slice(1).forEach((k, i) => {
        expect(k.grade).toBeCloseTo(s.grade + SECTION_GRADE[k.kind as keyof typeof SECTION_GRADE], 9);
        // The 10 m join arrives tangent to the section's baseline (a section on the same grade as the one before has no join).
        if (Math.abs(k.grade - s.sections[i]!.grade) > 1e-9) expect(all.ground.slope(k.x0 + 9.95)).toBeCloseTo(-k.grade, 2);
      });
    }
  });

  it('a flow run is an A-Line: a roll-in, then its jump sets in one flow section with berms between, then a finish on its grade', () => {
    const flow = all.stretches.find(aLine)!;
    expect(flow.sections.map((k) => k.kind)).toEqual(['drop-in', 'flow', 'finish']);
    const [dropIn, sec, finish] = flow.sections as [Section, Section, Section];
    const drop = (k: Section) => (all.ground.height(k.x0) - all.ground.height(k.x1)) / (k.x1 - k.x0);
    // The drop-in and flow section grades are what the ground really drops; the finish is on the run's grade.
    expect(dropIn.grade).toBeCloseTo(drop(dropIn), 9);
    expect(sec.grade).toBeCloseTo(drop(sec), 9);
    expect(finish.grade).toBe(flow.grade);
    // The repo is hot (three sets) and fresh (a skinny in the second set).
    const inside = all.features.filter((f) => f.x0 >= sec.x0 && f.x0 < sec.x1).map((f) => f.kind);
    const sets = aLineSets(kickersFor(flow.view), true, true);
    expect(sets).toHaveLength(3);
    expect(sets[1]).toContain('skinny');
    expect(inside).toEqual(sets.flatMap((set, i) => (i > 0 ? ['berm', ...set] : set)));
    expect(flow.kickers).toBe(sets.flat().length);
    for (const s of all.stretches.filter((x) => x !== flow)) expect(flow.x1 - flow.x0).toBeGreaterThan(s.x1 - s.x0);
  });

  it('the jump line (events to kickers) goes in the send section when there is one, else in the finish line, and a fresh gap with it', () => {
    for (const s of all.stretches.filter((x) => !aLine(x))) {
      const line = s.sections.find((k) => k.kind === 'send') ?? s.sections[s.sections.length - 1]!;
      const inside = all.features.filter((f) => f.x0 >= line.x0 && f.x1 <= line.x1);
      expect(inside.filter((f) => f.kind === 'kicker').length).toBe(s.kickers);
      expect(inside.some((f) => f.kind === 'gap')).toBe(s.fresh);
    }
  });

  it('a section boundary belongs to the section that starts there', () => {
    for (const s of all.stretches) for (let i = 1; i < s.sections.length; i++) expect(sectionAt(s, s.sections[i]!.x0)).toBe(s.sections[i]);
    const s = all.stretches[0]!;
    expect(sectionAt(s, s.x1)).toBeNull();
  });

  // Many repos of every style, hot and quiet, fresh and not, plus dormant ones: every way a run can be built.
  const EXTRA = new Set<string>(['berm', 'skinny', 'logs', 'whoops', 'bigdrop', 'bridge', 'drop', 'double', 'table', 'stepup', 'stepdown', 'rockroll', 'wallride', 'manual', 'fork']);
  const many = STYLE_ORDER.flatMap((style) =>
    Array.from({ length: 12 }, (_, k) => {
      const v = view(named(style, k), 50 + k, k % 3 === 0 ? 2 : k % 3 === 1 ? 30 : 200, k % 2 ? 5 : 1, 1 + k);
      return buildCourse([v], now);
    }),
  );

  it('each section builds exactly its own features', () => {
    const rotating = (got: string[], ring: readonly string[]) => got.every((e, i) => i === 0 || ring.indexOf(e) === (ring.indexOf(got[i - 1]!) + 1) % ring.length);
    for (const c of [all, ...many]) {
      for (const s of c.stretches) {
        const hot = s.view.heat >= MAP.threeFeatureHeat;
        const table = STYLES[s.style].includes('table') && !s.dormant;
        for (const k of s.sections) {
          const got = c.features.filter((f) => EXTRA.has(f.kind) && f.x0 >= k.x0 && f.x0 < k.x1).map((f) => f.kind);
          const why = `${s.view.name} ${s.style}${s.dormant ? ' dormant' : ''}${hot ? ' hot' : ''} ${k.kind}`;
          switch (k.kind) {
            case 'drop-in':
              expect(got, why).toEqual([]);
              break;
            case 'flow': {
              if (aLine(s)) {
                const fresh = (now - s.view.lastTouched) / DAY_MS <= MAP.freshDays;
                expect(got, why).toEqual(aLineSets(kickersFor(s.view), hot, fresh).flatMap((set, i) => (i > 0 ? ['berm', ...set] : set)));
                break;
              }
              const reps = s.dormant ? 1 : FLOW_REPS.short;
              const wall = STYLES[s.style].includes('wallride') && !s.dormant;
              const want = table
                ? Array.from({ length: reps }, () => ['berm', 'table']).flat()
                : wall
                  ? [...Array.from({ length: reps }, () => ['berm', 'wallride']).flat(), 'berm']
                  : Array.from({ length: reps + 1 }, () => 'berm');
              expect(got, why).toEqual(want);
              break;
            }
            case 'tech':
              expect(got.length, why).toBe(hot ? 3 : 2);
              expect(got.every((e) => TECH.includes(e as never)) && rotating(got, TECH), why).toBe(true);
              break;
            case 'send': {
              const sends = got;
              expect(sends.length, why).toBe(hot ? 2 : 1);
              expect(sends.every((e) => SEND.includes(e as never)) && rotating(sends, SEND), why).toBe(true);
              break;
            }
            case 'pump':
              expect(got, why).toEqual(s.dormant ? [] : STYLES[s.style].includes('manual') ? ['manual', 'whoops'] : ['whoops']);
              break;
            case 'finish':
              expect(got, why).toEqual(table && !aLine(s) ? ['table'] : []);
              break;
          }
        }
      }
    }
  });

  it('every run carries its age rollers: at the start of the pump section, or of the finish line on a run without one', () => {
    for (const c of [all, ...many]) {
      for (const s of c.stretches) {
        const k = s.sections.find((x) => x.kind === 'pump') ?? s.sections[s.sections.length - 1]!;
        const first = c.features.find((f) => f.x0 >= k.x0 && f.x0 < k.x1)!;
        expect(first.kind, `${s.view.name} ${s.style} ${k.kind}`).toBe('rollers');
        expect(first.x1 - first.x0).toBeCloseTo(14 * s.rolls * rollStretch(-k.grade), 6);
      }
    }
  });

  it('the hash rotates the order of the middle sections: both orders turn up for every style with two', () => {
    for (const style of STYLE_ORDER.filter((x) => x !== 'flow')) {
      const orders = new Set(many.flatMap((c) => c.stretches).filter((s) => s.style === style && !s.dormant).map((s) => s.sections.slice(1, -1).map((k) => k.kind).join(' ')));
      expect(orders.size, style).toBe(2);
    }
  });

  it('a style places every feature in its list and no other', () => {
    for (const style of STYLE_ORDER) {
      const placed = new Set(many.flatMap((c) => c.stretches).filter((s) => s.style === style && !s.dormant).flatMap((s) => s.extras));
      expect([...placed].sort(), style).toEqual([...STYLES[style as keyof typeof STYLES]].sort());
    }
  });
});
