import { expect, it } from 'vitest';
import { APPROACH, customCourse, customStart, NODES, PIECES, PROPS, validateBlueprint, type Blueprint, type Piece } from './blueprint.ts';
import { decodeTrail, LINK_LIMIT, REVIEWED, trailHash } from './gallery.ts';

it('shares even a full design losslessly without publishing a private test position', () => {
  const full: Blueprint = {
    version: 1, name: 'Crête du vélo 北',
    pieces: Array.from({ length: PIECES }, (_, i) => ({
      kind: 'berm', length: 80, sweep: 48, apex: 65, grade: i, side: -1,
      decor: Array.from({ length: PROPS }, () => ({ kind: 'cairn', at: 100, distance: 9, side: -1 })),
    })),
  };
  for (const design of [...REVIEWED, full]) {
    const share = trailHash({ ...design, start: design.pieces.length - 1 });
    expect(share.length).toBeLessThanOrEqual(LINK_LIMIT);
    expect(decodeTrail(share)).toEqual(design);
    const fromLink = customCourse(decodeTrail(share));
    const original = customCourse(design);
    expect(fromLink.ground).toEqual(original.ground);
    expect(fromLink.plan.turns).toEqual(original.plan.turns);
    expect(customStart(fromLink)).toBe(0);
  }
});

it('rejects malformed links, injected fields, invalid geometry and out-of-range session starts', () => {
  const earth = { kind: 'earth', grade: 12, heights: [0], decor: [] };
  const design = { version: 1, name: 'Fir', pieces: [earth] };
  const prop = { kind: 'fir', at: 45, distance: 6, side: 1 };
  for (const obj of [null, {}, { ...design, name: '<img src=x>' }, { ...design, version: 2 },
    { ...design, start: 1 }, { ...design, pieces: [] }, { ...design, pieces: Array(PIECES + 1).fill(earth) },
    ...[{ ...earth, grade: -1 }, { ...earth, kind: 'constructor' }, { ...earth, height: 1 }, { ...earth, heights: [1.1] },
      { ...earth, heights: Array(NODES + 1).fill(0) }, { ...earth, decor: [{ ...prop, side: 0 }] },
      { ...earth, decor: [{ ...prop, at: 101 }] }, { ...earth, decor: [{ ...prop, kind: 'iframe' }] },
      { ...earth, decor: Array(PROPS + 1).fill(prop) }, { kind: 'rail', length: 0, grade: 5, offset: 0, decor: [] },
    ].map(piece => ({ ...design, pieces: [piece] }))]) {
    expect(() => validateBlueprint(obj)).toThrow();
    const hash = '#trail=' + btoa(JSON.stringify(obj)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
    expect(() => decodeTrail(hash)).toThrow();
  }
  for (const hash of ['#trail=', '#trail=???', '#trail=_w', '#trail=' + 'a'.repeat(LINK_LIMIT)]) expect(() => decodeTrail(hash)).toThrow();
  expect(() => validateBlueprint({ ...design, pieces: [{ ...earth, heights: [Infinity] }] })).toThrow();
});

it('snapshots a sculpt and starts each test on its own solid approach, not on the preceding pit', () => {
  const heights = [-12, 0, 12];
  const b: Blueprint = { version: 1, name: 'Test line', pieces: [
    { kind: 'gap', grade: 24, ramp: 8, rise: 21, span: 6, drop: 12, decor: [] },
    { kind: 'earth', grade: 0, heights, decor: [] },
    { kind: 'bridge', grade: 0, length: 20, depth: 45, decor: [] },
    { kind: 'rail', grade: 10, length: 18, offset: -8, decor: [] },
  ] };
  for (const start of b.pieces.keys()) {
    const course = customCourse({ ...b, start });
    const x = customStart(course);
    expect(x).toBe(course.stretches[0]!.sections[start]!.x0);
    expect(course.checkpoints).toContain(x);
    expect(course.ground.pits.some(p => p.x0 <= x && p.x1 >= x)).toBe(false);
  }
  const copy = validateBlueprint(b);
  heights.fill(0);
  const course = customCourse(copy), g = course.ground;
  const sections = course.stretches[0]!.sections;
  const earth = sections[1]!.x0 + APPROACH;
  expect(g.height(earth + 30) - g.height(earth + 10)).toBeCloseTo(2.4);
  const bridge = sections[2]!.x0 + APPROACH + 10;
  expect(g.top(bridge) - g.height(bridge)).toBeCloseTo(4.5);
  const rail = sections[3]!.x0 + APPROACH;
  expect(course.furniture).toEqual([{ kind: 'rail', x0: rail, x1: rail + 18, d: -.8 }]);
  expect(g.pits[0]!.x1 - g.pits[0]!.x0).toBe(6);
});

it('mirrors the physical bank for left and right and reaches the authored apex even on consecutive bends', () => {
  for (const side of [-1, 1] as const) for (const apex of [35, 50, 65]) {
    const turn: Piece = { kind: 'berm', length: 60, grade: 6, side, apex, sweep: 42, decor: [] };
    const course = customCourse({ version: 1, name: 'Bends', pieces: [turn, turn] });
    for (const section of course.stretches[0]!.sections.slice(0, 2)) {
      const x0 = section.x0 + APPROACH;
      const x = x0 + 60 * apex / 100;
      expect(course.plan.at(x).h).toBeCloseTo(side * 42 * Math.PI / 180, 8);
      expect(course.plan.turn(x0 + 4) * side).toBeGreaterThan(0);
      expect(course.plan.turn(section.x1 - 4) * side).toBeLessThan(0);
      expect(course.plan.at(section.x1).h).toBe(0);
    }
  }
});
