import type { SectionKind } from './course.ts';
import type { Trail, TrailBuilder } from './park.ts';
import { TROUGH } from './rush.ts';
import type { Natural } from './tread.ts';
import type { Wild, WildObstacle, WildSpan } from './wild.ts';

/** Survey each descent once, in the same profile metres as buildTrail's gate.
 * The board, scenery and riders can read every station before building any
 * ground. Only the returned profile commands run again on a restart. */
type Profile = (t: TrailBuilder) => void;
export type Leg = (s: Survey) => Profile;
export type Side = -1 | 1;

class Survey {
  x = 20;
  readonly obstacles: WildObstacle[] = [];
  readonly path: NonNullable<Wild['path']> = [];
  readonly roots: { x: number; skew: number }[] = [];
  readonly slabs: { x0: number; x1: number }[] = [];
  readonly rollers: number[] = [];
  readonly lineOffset: number;

  constructor(lineOffset: number) {
    this.lineOffset = lineOffset;
  }

  tree(x: number, d: number, radius: number): void {
    this.obstacles.push({ kind: 'tree', x, d, radius });
  }

  /** Where the dirt stays clear, not where the player has to ride. */
  bypass(x0: number, x1: number, blocked: Side, wood?: number): void {
    this.path.push({ x0, x1, d: -this.lineOffset * blocked, wood });
  }
}

type Sign = Pick<Trail, 'id' | 'name' | 'grade' | 'hue' | 'about'> & {
  minutes: string; style: string; width: number; swing: number; natural?: Natural;
};

export function ride({ minutes, style, width, swing, natural, ...sign }: Sign, ...parts: [SectionKind, string, ...Leg[]][]): Trail {
  const s = new Survey(natural ? .52 : 1.65);
  const sections = parts.map(([kind, label, ...legs]) => ({ kind, label, profiles: legs.map(leg => leg(s)) }));
  s.obstacles.sort((a, b) => (a.kind === 'tree' ? a.x : a.x0) - (b.kind === 'tree' ? b.x : b.x0));
  return {
    ...sign, downhill: true, real: null, line: {}, brake: sign.grade !== 'green',
    track: { width, shoulder: natural ? .85 : 6.5, swing, natural, roots: s.roots, slabs: s.slabs, rollers: s.rollers },
    wild: { minutes, style, obstacles: s.obstacles, path: s.path },
    build(t) {
      for (const { kind, label, profiles } of sections) t.section(kind, label, () => {
        for (const profile of profiles) profile(t);
      });
    },
  };
}

/** Grades below are positive downhill. Keep transitions inside the surveyed
 * length so that the next station never depends on the preceding slope. */
export function pitch(t: TrailBuilder, end: number, grade: number, blend = 14): void {
  const p = t.p;
  if (t.m !== -grade) p.blendTo(Math.min(end - p.x, blend), -grade, t.m);
  p.line(end, p.y - (end - p.x) * grade);
  t.m = -grade;
}

export function glide(length: number, grade: number, mark?: (s: Survey, start: number) => void): Leg {
  return s => {
    mark?.(s, s.x);
    s.x += length;
    const end = s.x;
    return t => pitch(t, end, grade);
  };
}

/** Leave a clean braking strip between alternating banks. Both the restart
 * 12 m before each bank and the one on its exit are on unobstructed dirt. */
function bends(...lengths: number[]): Leg {
  return s => {
    for (const length of lengths) s.x += 20 + length;
    return t => {
      for (const length of lengths) {
        const x0 = t.p.x + 20;
        pitch(t, x0, .085);
        pitch(t, x0 + length, .085);
        t.p.features.push({ kind: 'berm', x0, x1: t.p.x });
      }
    };
  };
}

function sweep(length: number, grade: number): Leg {
  return s => {
    const x0 = s.x + 20, x1 = x0 + length;
    s.x = x1;
    return t => {
      pitch(t, x1, grade);
      t.p.features.push({ kind: 'berm', x0, x1 });
    };
  };
}

// Keep the crest clear, then hold the fall line until the catch slope.
// A broad counter-slope trades speed for height before the next feature.
function plunge(length: number, grade: number, exit: number): Leg {
  return s => {
    const x0 = s.x, x1 = x0 + length - 24, bottom = x0 + length;
    const rock = grade > .5;
    if (rock) s.slabs.push({ x0: x0 + 10, x1 });
    s.x = bottom + exit;
    return t => {
      pitch(t, x1, grade, 20);
      t.p.features.push({ kind: 'chute', x0, x1 });
      pitch(t, bottom, .06, 24);
      pitch(t, bottom + exit * .48, rock ? -.13 : -.09, 22);
      pitch(t, bottom + exit, .12, 26);
    };
  };
}

/** Each pump mark denotes the start of two six-metre rollers, as in Rush. */
export function pump(...heights: number[]): Leg {
  return s => {
    const first = s.rollers.length;
    for (let i = 0; i < heights.length; i++) s.rollers.push(s.x + 18 + 20 * i);
    s.x += 20 + 20 * heights.length;
    const end = s.x;
    return t => {
      const p = t.p;
      for (let i = 0; i < heights.length; i++) {
        const h = heights[i]!, x0 = s.rollers[first + i]!;
        pitch(t, x0, .13);
        const y = p.y, m = t.m;
        p.spline([
          [x0, y, m], [x0 + 3, y + 3 * m + h, m], [x0 + 6, y + 6 * m, m],
          [x0 + 9, y + 9 * m + .8 * h, m], [x0 + 12, y + 12 * m, m],
        ], .15);
        p.features.push({ kind: 'swell', x0, x1: p.x });
      }
      pitch(t, end, .13);
    };
  };
}

/** Solid tabletops. A short landing rolls across the deck; more speed or a
 * well-timed pop reaches the downslope and feeds the following compression. */
function tables(...rises: number[]): Leg {
  return s => {
    const start = s.x + 30;
    s.x = start + 40 * rises.length;
    return t => {
      const p = t.p;
      pitch(t, start, .29, 18);
      for (const rise of rises) {
        const x0 = p.x, bottom = x0 + TROUGH, lip = bottom + 6;
        const low = p.y + t.m * TROUGH / 2, top = low + rise;
        p.spline([
          [x0, p.y, t.m], [bottom, low, 0], [lip, top, rise / 3],
          [lip + 1.6, top + rise * .2, 0], [lip + 4.5, top, -.24],
          [lip + 11, top - 2.5, -.48], [lip + 21, top - 6.6, t.m],
        ]);
        p.cases.push({ x0: lip + 1, x1: lip + 4.5 });
        p.features.push({ kind: 'table', x0, lip, x1: p.x, zone: { x0: lip + 4.5, x1: p.x } });
        pitch(t, x0 + 40, .29);
      }
    };
  };
}

/** 0 is a gap down the middle. A signed pair blocks the centre and that
 * side, with a narrow inside slot and a much wider passage around the tree. */
function trees(...sides: (Side | 0)[]): Leg {
  return glide(44 * sides.length, .12, (s, start) => {
    for (let i = 0; i < sides.length; i++) {
      const side = sides[i]!, x = start + 22 + 44 * i;
      if (side === 0) {
        s.tree(x, -1.85, .36);
        s.tree(x + 1.8, 1.9, .32);
      } else {
        s.tree(x, .12 * side, .33);
        s.tree(x + 1, 1.88 * side, .36);
        s.tree(x + 2, -3.05 * side, .29);
        s.bypass(x - 2, x + 3, side);
      }
    }
  });
}

export function roots(...skews: number[]): Leg {
  return glide(50, .17, (s, start) => {
    for (let i = 0; i < skews.length; i++) s.roots.push({ x: start + 15 + i * 4.5, skew: skews[i]! });
  });
}

function camber(rise: number, length = 36): Leg {
  return glide(44 + length, .13, (s, start) => {
    s.obstacles.push({ kind: 'camber', x0: start + 22, x1: start + 22 + length, d: 0, half: 10, rise });
  });
}

/** Brake on the dirt above the roll. Carry the rock all the way to the
 * bottom of the steep pitch, with a long dirt compression before the turn. */
export function slab(grade: number): Leg {
  return s => {
    const crest = s.x + 20, x0 = crest + 10, x1 = crest + 30;
    const end = x1 + 38;
    s.x = end;
    s.slabs.push({ x0, x1 });
    return t => {
      pitch(t, crest, .16);
      pitch(t, x1, grade, 18);
      t.p.features.push({ kind: 'chute', x0: crest, x1 });
      pitch(t, end, .1, 22);
    };
  };
}

type Beam = [kind: Extract<WildSpan['kind'], 'bridge' | 'skinny' | 'seesaw' | 'drop'>,
  length: number, half: number, rise: number, bend?: number];
const bridge: Beam = ['bridge', 32, .87, .65];
const skinny: Beam = ['skinny', 28, .46, .48];
const bow: Beam = ['skinny', 36, .4, .62, 1.05];
const seesaw: Beam = ['seesaw', 16, .61, .64];
const drop = (rise: number): Beam => ['drop', 12, .75, rise];

/** Linked decks return to the same bearing. Keep the bypass on one side
 * for the entire chain so the rider needn't cut across a landing. */
function wood(side: Side, ...beams: Beam[]): Leg {
  let length = 44 + 12 * (beams.length - 1);
  for (const beam of beams) length += beam[1];
  return glide(length, .11, (s, start) => {
    let x0 = start + 22;
    for (const [kind, span, half, rise, bend = 0] of beams) {
      s.obstacles.push({ kind, x0, x1: x0 + span, d: side * .65, half, rise, bend: side * bend });
      x0 += span + 12;
    }
    const straight = beams.every(([kind, , , , bend]) => !bend && kind !== 'drop');
    s.bypass(start + 22, start + length - 22, side, straight ? side * .65 : undefined);
  });
}

/** The launch clears the low cluster behind it. In the three-way version,
 * two cedars divide the outside dirt from the rock spine. The skinny arcs
 * round its right edge and returns before all three lines enter a right bank. */
function garden(side: Side, split = false): Leg {
  return glide(84, .15, (s, start) => {
    const x0 = start + 22, x1 = x0 + 40;
    s.bypass(x0, x1, side);
    if (split) {
      s.obstacles.push({ kind: 'skinny', x0, x1, d: 1.34, half: .43, rise: .64, bend: .82 });
      s.tree(x0 + 9, -.87, .26);
      s.tree(x0 + 15, 3.32, .32);
      s.tree(x0 + 23, -3.1, .34);
      s.tree(x0 + 32, -.91, .27);
    }
    const rock = (at: number, d: number, span: number, half: number, rise: number) => {
      s.obstacles.push({ kind: 'rock', x0: x0 + at, x1: x0 + at + span, d: d * side, half, rise });
    };
    if (split) {
      rock(2, .04, 3.2, .7, .13);
      rock(7, .49, 2.6, .56, .16);
      rock(11, .08, 2.8, .66, .12);
      s.obstacles.push({ kind: 'launch', x0: x0 + 16, x1: x0 + 22, d: .1, half: .75, rise: .59 });
      rock(22.5, .12, 2.2, .55, .09);
      rock(27, .58, 3.8, .68, .2);
      rock(33, .01, 3.4, .62, .15);
      rock(37, .42, 2.4, .51, .11);
    } else if (side === 1) {
      rock(1, .16, 4.4, .81, .24);
      rock(8, 1.25, 3.7, .67, .18);
      rock(11, .05, 3.2, .49, .16);
      rock(16, .65, 4.9, .9, .21);
      rock(23, 1.45, 3.5, .61, .16);
      s.obstacles.push({ kind: 'launch', x0: x0 + 26, x1: x0 + 33, d: .2, half: .92, rise: .7 });
      rock(34, .3, 2.4, .71, .12);
    } else {
      s.obstacles.push({ kind: 'launch', x0, x1: x0 + 6, d: -.65, half: .82, rise: .51 });
      rock(7, .42, 2.4, .57, .1);
      rock(13, .12, 4.8, .8, .24);
      rock(19, 1.36, 4.3, .72, .19);
      rock(24, .18, 2.6, .66, .13);
      rock(29, .77, 3.4, .56, .18);
      rock(35, .1, 4.5, .89, .21);
    }
  });
}

export const LONG_RIDES: readonly Trail[] = [
  ride({
    id: 'fern-gully', name: 'Fern Gully', grade: 'green', hue: 130,
    style: 'Flow', minutes: '2–3', width: 2.9, swing: .32,
    about: 'Coast over three wooded crests. Carry speed up the far bank and through wide sweeping turns.',
  },
  ['drop-in', 'Fern ridge', glide(50, .08), plunge(100, .34, 85), sweep(80, .12), trees(0)],
  ['flow', 'Willow flats', pump(.22, .28), sweep(62, .14), glide(96, .19), sweep(75, .08)],
  ['flow', 'Cedar hollow', glide(52, .06), plunge(130, .38, 100), trees(0), sweep(68, .1)],
  ['pump', 'Mossy knolls', sweep(82, .16), pump(.26, .2, .3), glide(110, .18), trees(0)],
  ['flow', 'Otter creek', plunge(105, .32, 75), sweep(90, .09), pump(.24, .18), glide(85, .14)]),

  ride({
    id: 'airtime', name: 'Airtime', grade: 'blue', hue: 211,
    style: 'Jump line', minutes: '3–5', width: 2.6, swing: .46,
    about: 'Roll the small tables or pop to the downslope. Carry speed through the triples.',
  },
  ['drop-in', 'Test flight', pump(.16), bends(42), tables(1.45), trees(0), bends(38), tables(1.55, 1.85)],
  ['flow', 'Wing tips', glide(66, .115), bends(34, 37), pump(.16, .18), tables(1.9), bends(35), wood(1, drop(.55))],
  ['send', 'Three in a row', tables(1.6, 1.85, 1.95), bends(42), trees(0, 0), pump(.19, .15), bends(32)],
  ['send', 'Launch pad', glide(52, .13), tables(1.9, 2.15), bends(40, 34), trees(1, 0), wood(-1, drop(.75))],
  ['send', 'Hang time', bends(44), tables(2.15), pump(.17, .19), bends(36), tables(1.5, 1.95, 2.1)],
  ['flow', 'The crossing', trees(0), glide(58, .09), bends(46), pump(.14, .15), wood(1, bridge), bends(37, 36)],
  ['send', 'Final approach', tables(1.7, 2.15), bends(37), glide(44, .16), tables(2.2, 2.3), pump(.18), bends(44)]),

  ride({
    id: 'split-cedar', name: 'Split Cedar', grade: 'black', hue: 165,
    style: 'Technical singletrack', minutes: '4–7', width: 2.8, swing: .56,
    about: 'Dirt left, rocks down the middle, skinny right. Pick a line before the next turn.',
  },
  ['drop-in', 'Three ways', roots(.65, -.8, .9), bends(39), trees(-1, 0), garden(1, true), bends(34)],
  ['tech', 'Root cellar', trees(1, -1), roots(-.8, .9, 1.1, -.7), camber(.09), bends(29, 31), wood(-1, skinny)],
  ['tech', 'Creek bed', garden(-1), bends(32), slab(.54), trees(0, 1), roots(1.1, .75, -.8), bends(28)],
  ['flow', 'Sun break', glide(72, .11), pump(.15, .17), bends(45, 39), tables(1.65, 1.8), trees(0)],
  ['tech', 'Side hill', camber(-.12), trees(-1, 1, -1), bends(30), wood(1, bridge, bow), roots(-.95, 1.2, -.8, .9)],
  ['tech', 'Granite bench', slab(.69), bends(28, 29, 35), garden(1), wood(-1, drop(.92)), bends(36)],
  ['tech', 'Scissors', trees(1, 0, -1), roots(.85, -.95, .72, -1.1, .9), bends(27, 31), camber(.13, 30), garden(-1)],
  ['flow', 'Twin falls', bends(42), wood(1, skinny, seesaw), glide(58, .12), slab(.58), bends(38), pump(.16)],
  ['tech', 'Last cedar', trees(-1, 1), wood(-1, bow), roots(-1.1, .85, .7), bends(30, 34), pump(.17, .14)]),

  ride({
    id: 'high-wire', name: 'High Wire', grade: 'black', hue: 38,
    style: 'North Shore', minutes: '3–5', width: 2.55, swing: .48,
    about: 'Balance on raised planks and let the seesaws tip. Dirt runs beside every deck.',
  },
  ['drop-in', 'First span', trees(0), wood(1, bridge), bends(42), wood(-1, skinny), pump(.14), bends(38)],
  ['tech', 'Pivot point', wood(1, bridge, seesaw), roots(.7, -.92, .8), bends(33), wood(-1, seesaw, skinny), trees(1)],
  ['tech', 'The boardwalk', bends(37), wood(1, bow, skinny, bridge), trees(0, -1), bends(35, 38)],
  ['flow', 'Clear cut', glide(67, .11), pump(.16, .17), bends(46), wood(-1, drop(.78)), tables(1.7), trees(0)],
  ['tech', 'Double hinge', wood(-1, seesaw, bridge, seesaw), bends(32), trees(-1, 1), wood(1, bow), bends(35)],
  ['tech', 'Log jam', roots(-.72, 1, -.9, .66), wood(-1, skinny, bow), bends(30, 36), wood(1, bridge, drop(.96))],
  ['tech', 'Flying squirrel', trees(0, 1), wood(1, bow, seesaw, skinny), bends(41), pump(.14, .16)]),

  ride({
    id: 'talus-falls', name: 'Talus Falls', grade: 'black', hue: 10,
    style: 'Downhill', minutes: '5–8', width: 2.5, swing: .61,
    about: 'Six long granite faces above the ravine. Brake before the skyline disappears and climb out of each bowl.',
  },
  ['drop-in', 'Loose change', pump(.17), trees(1), bends(36), plunge(105, .55, 95), bends(31, 29), wood(-1, drop(.84))],
  ['tech', 'Broken teeth', garden(1), trees(-1, 1), bends(27), roots(1, -.8, 1.2, -.9), plunge(95, .65, 90), bends(33)],
  ['send', 'The spillway', glide(51, .19), tables(1.8, 2.2), bends(37), wood(1, drop(1.05)), camber(-.12), bends(28, 30)],
  ['tech', 'Hairpins', trees(0, 1), plunge(115, .52, 100), sweep(44, .14), sweep(32, .08), sweep(52, .16), roots(-1.1, .8, -.72, 1.15), trees(-1)],
  ['flow', 'High speed ferry', pump(.16, .19), bends(42), wood(-1, bridge), glide(125, .24), tables(1.7, 2, 2.2)],
  ['tech', 'The boulder field', bends(37), garden(-1), camber(.14, 32), trees(1, -1, 1), bends(27, 29)],
  ['tech', 'Sheer face', plunge(120, .72, 110), bends(32), roots(.94, -1.1, .8), garden(1), slab(.64), bends(28, 32)],
  ['send', 'Flight of stairs', wood(-1, drop(1.12)), bends(36), tables(2.05), pump(.19, .17), wood(1, skinny, drop(.95)), bends(34)],
  ['flow', 'The saddle', trees(0), glide(104, .07), bends(44, 38), pump(.16, .2, .16), trees(-1, 0)],
  ['tech', 'Chimney chute', roots(-.76, .81, -1.15, 1, -.9), plunge(96, .64, 105), bends(27, 27, 30), garden(-1), camber(-.13)],
  ['send', 'The plunge', trees(1, -1), bends(32), plunge(102, .6, 95), wood(1, drop(1.2)), tables(1.9, 2.2), bends(39)]),

  ride({
    id: 'skyline', name: 'Skyline', grade: 'double-black', hue: 280,
    style: 'Top-to-bottom epic', minutes: '10–15', width: 2.85, swing: .56,
    about: 'From open alpine slabs to deep cedar switchbacks, high bridges and the valley jump line.',
  },
  ['drop-in', 'Above the clouds', glide(55, .14), bends(44), pump(.15, .18), camber(.08), bends(39), slab(.53), trees(0)],
  ['tech', 'The cirque', garden(1, true), bends(34), roots(.8, -1, .71), slab(.64), bends(30, 32), wood(-1, drop(.84))],
  ['flow', 'Marmot flats', pump(.16, .14, .19), glide(71, .1), bends(44, 38), tables(1.6, 1.9), trees(0, -1)],
  ['tech', 'The old moraine', garden(-1), slab(.72), bends(29, 27, 33), camber(-.11), trees(1, -1)],
  ['send', 'Ski jump', glide(54, .17), tables(1.8, 2.1, 2.25), bends(41), wood(1, drop(1)), pump(.17, .18), bends(40)],
  ['tech', 'Tree line', trees(-1, 0, 1), roots(-.75, 1.1, -.94, .7), bends(32), wood(-1, skinny, bridge), trees(1, -1)],
  ['tech', 'Raven ledges', slab(.76), bends(31, 28), garden(1), wood(-1, drop(1.07)), camber(.12), bends(34)],
  ['flow', 'The long traverse', glide(88, .09), pump(.14, .15), bends(48), trees(0, 0), wood(1, bridge), bends(41, 39)],
  ['tech', 'Upper trestles', wood(-1, skinny, bow), roots(1, .7, -.8), bends(30), wood(1, bridge, seesaw), trees(-1, 1), bends(37)],
  ['send', 'Lift line', tables(1.75, 2.05), bends(42), pump(.17, .16, .2), tables(2.15), bends(36), glide(68, .13)],
  ['tech', 'The ravine', camber(-.13, 32), trees(1, 0, -1), bends(29, 27), roots(.76, -.95, 1.15, -.73), slab(.69), bends(34)],
  ['tech', 'Lower trestles', wood(1, seesaw, skinny, bridge), bends(39), wood(-1, bow, drop(.86)), trees(-1, 1), pump(.16)],
  ['flow', 'Picnic rock', glide(75, .1), bends(41, 46), pump(.16, .14), trees(0), tables(1.65, 1.9), bends(37)],
  ['tech', 'Old growth', roots(-1.1, .85, -.72, 1, -.9), trees(-1, 1, -1), camber(.11), bends(29, 31), wood(1, skinny, seesaw)],
  ['tech', 'The gorge', garden(-1), slab(.8), bends(27, 28, 30), wood(1, drop(1.15)), trees(0, 1)],
  ['send', 'Fire road', glide(61, .14), tables(1.7, 2.05, 2.3), bends(37), pump(.16, .19), wood(-1, bridge), bends(38)],
  ['tech', 'Twisted sister', trees(1, -1), roots(1, -.74, .86), slab(.65), bends(28, 29), garden(1), camber(-.1)],
  ['flow', 'The floodplain', bends(45), pump(.15, .16, .18), trees(0), glide(77, .12), wood(-1, bow, bridge), bends(39)],
  ['send', 'Valley floor', tables(1.8, 2.1), bends(38, 41), pump(.17), tables(1.6, 1.95, 2.25), bends(46)]),
];
