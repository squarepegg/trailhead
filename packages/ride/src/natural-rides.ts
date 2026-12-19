import { glide, pitch, pump, ride, roots, slab, type Leg, type Side } from './long-rides.ts';
import type { Trail } from './park.ts';
import type { Natural } from './tread.ts';

// Degrees either side of the fall line. Even the full reversals make progress
// down the mountain: only the straight traverses can run parallel to a contour.
type Bearing = 60 | 65 | 67.5 | 70 | 75 | 80 | 85 | 90;
const DEG = Math.PI / 180;

/** Bearings advance during the survey, never on a rebuild. Keep the braking
 * pitch, corner and clear exit together so adjacent legs can't intrude. */
function mountain(terrain: Natural['terrain'], entry: Bearing) {
  const natural: Natural = { terrain, turns: [], traverses: [], gravel: [], loose: [] };
  let heading = -entry * DEG;

  function pin(length: number, exit: Bearing, approach: number, grade = .08): Leg {
    return s => {
      const x0 = s.x + approach, x1 = x0 + length;
      const to = (heading > 0 ? -exit : exit) * DEG;
      natural.turns.push({ x0, x1, from: heading, to });
      heading = to;
      s.x = x1 + 16;
      return t => {
        pitch(t, x0 - 10, grade);
        pitch(t, x1, .07, 10);
        t.p.features.push({ kind: 'berm', x0, x1 });
        pitch(t, x1 + 16, .13);
      };
    };
  }

  // Leave both ends of a shelf or loose patch on firm ground. With +X
  // downhill, a rider travelling towards +Z has the drop on their left.
  function shelf(length: number, grade = .12): Leg {
    return glide(length, grade, (_, start) => {
      natural.traverses.push({ x0: start + 8, x1: start + length - 8, side: heading > 0 ? -1 : 1 });
    });
  }

  function band(surface: 'gravel' | 'loose', length: number, grade: number): Leg {
    return glide(length, grade, (_, start) => {
      natural[surface].push({ x0: start + 10, x1: start + length - 10 });
    });
  }

  return { natural, pin, shelf, band };
}

/** Bar-width slalom. Allow the rider to finish the previous dodge and
 * regain the centre before the next trunk comes into steering range. */
function weave(first: Side, ...gaps: number[]): Leg {
  const length = gaps.reduce((total, gap) => total + gap, 36);
  return glide(length, .115, (s, start) => {
    let x = start + 22, side = first;
    for (let i = 0; i <= gaps.length; i++) {
      if (i) x += gaps[i - 1]!;
      s.tree(x, side * (i % 2 ? .48 : .53), i % 2 ? .22 : .24);
      s.bypass(x - 1, x + 1, side);
      side = side === 1 ? -1 : 1;
    }
  });
}

/** Outcrops point into the line at different angles. One side stays dirt
 * for the whole staircase, even where the tallest stone crosses centre. */
function steps(side: Side, rise: number): Leg {
  return glide(56, .19, (s, start) => {
    const rock = (offset: number, length: number, d: number, half: number, height: number) => {
      const x0 = start + offset;
      s.obstacles.push({ kind: 'rock', x0, x1: x0 + length, d: side * d, half, rise: height });
    };
    rock(22, 3.4, .44, .34, rise * .55);
    rock(26, 2.2, .29, .37, rise * .7);
    rock(29, 4.6, .31, .42, rise);
    rock(34, 2.8, .48, .31, rise * .45);
    rock(38, 2, .36, .4, rise * .6);
    s.bypass(start + 22, start + 40, side);
  });
}

/** Pop over the low stone behind the lip, roll it, or take the dirt.
 * There is solid ground underneath and a long open landing either way. */
function kicker(side: Side, rise: number): Leg {
  return glide(52, .15, (s, start) => {
    const x0 = start + 22;
    s.obstacles.push(
      { kind: 'launch', x0, x1: x0 + 5, d: side * .36, half: .43, rise },
      { kind: 'rock', x0: x0 + 6, x1: x0 + 9, d: side * .41, half: .34, rise: rise * .2 },
    );
    s.bypass(x0, x0 + 9, side);
  });
}

function switchback(): Trail {
  const { natural, pin, band } = mountain('forest', 67.5);
  return ride({
    id: 'switchback', name: 'Switchback', grade: 'blue', hue: 145,
    style: 'Forest hairpins', minutes: '3–5', width: .98, swing: 0, natural,
    about: 'Learn to brake before the turn, then flick the rear around. Weave through the firs on the way out.',
  },
  ['drop-in', 'First flick', pin(28, 67.5, 45), weave(1, 44), pin(36, 60, 33, .06), pump(.12, .14), pin(32, 60, 40)],
  ['tech', 'Needle alley', weave(-1, 40, 44), roots(.65, -.72, .6), pin(33, 70, 32), pin(31, 75, 44, .12)],
  ['flow', 'Sunlit rock', slab(.42), pin(30, 65, 38, .055), kicker(-1, .38), pump(.14, .17, .13), pin(36, 70, 32)],
  ['tech', 'Fir tunnel', weave(1, 39, 41, 38), pin(29, 80, 34), band('loose', 52, .13), pin(34, 65, 30, .06)],
  ['tech', 'The stone steps', steps(1, .16), roots(-.7, .82, -.9, .6), pin(30, 75, 39), band('gravel', 60, .11), slab(.48), pin(28, 70, 30)],
  ['flow', 'Out of the woods', kicker(1, .43), weave(-1, 43, 39), pin(32, 60, 33, .1), glide(67, .16)]);
}

function ridgeline(): Trail {
  const { natural, pin, shelf, band } = mountain('ridge', 75);
  return ride({
    id: 'ridgeline', name: 'Ridgeline', grade: 'black', hue: 195,
    style: 'Alpine traverses', minutes: '5–8', width: .83, swing: 0, natural,
    about: 'A ribbon of dirt between the rock wall and open sky. Brake before the slabs and look across the next shelf.',
  },
  ['drop-in', 'Sky ledge', pin(34, 85, 60, .14), shelf(94), pin(30, 70, 36), steps(-1, .21), pin(32, 80, 32, .06)],
  ['tech', 'Knife edge', shelf(128, .09), kicker(1, .5), pin(28, 90, 40), slab(.62), pin(31, 90, 42, .05)],
  ['tech', 'Scree crossing', steps(1, .26), band('gravel', 62, .18), pin(29, 70, 35), shelf(84, .15), pin(33, 65, 32, .13)],
  ['flow', 'High pasture', pump(.15, .17, .13), glide(75, .18), kicker(-1, .58), pin(35, 60, 42), shelf(114), pin(30, 75, 30)],
  ['tech', 'Folded rock', slab(.71), pin(24, 85, 31, .055), pin(25, 80, 38, .14), steps(1, .24), pin(26, 70, 32)],
  ['tech', 'The balcony', shelf(138, .1), pin(29, 85, 38), steps(-1, .28), slab(.55), pin(32, 75, 34, .065)],
  ['send', 'Wind gap', shelf(96, .16), band('loose', 60, .14), pin(30, 70, 36), kicker(1, .6), slab(.66), pin(27, 80, 33, .05)],
  ['tech', 'Dwarf pine', weave(-1, 41, 38), roots(.9, -.8, .72, 1.1), pin(30, 75, 40, .12), steps(1, .2), pin(28, 85, 35)],
  ['flow', 'Last lookout', shelf(112), pin(31, 65, 36, .1), kicker(-1, .54), pump(.16, .14), glide(50, .14)]);
}

function descent(): Trail {
  const { natural, pin, shelf, band } = mountain('summit', 80);
  return ride({
    id: 'the-descent', name: 'The Descent', grade: 'double-black', hue: 18,
    style: 'Summit to valley', minutes: '12–18', width: .76, swing: 0, natural,
    about: 'Cross the high cirque, drop through the tree line and chase the creek home. Save your hands for the last hairpins.',
  },
  ['drop-in', 'Summit cairn', band('gravel', 70, .14), pin(30, 75, 46, .11), shelf(112), steps(1, .22), pin(29, 85, 38)],
  ['tech', 'The couloir', slab(.74), pin(25, 90, 30, .055), shelf(89, .1), pin(27, 90, 38), steps(-1, .29), pin(32, 65, 36)],
  ['tech', 'Cirque rim', shelf(132, .16), pin(26, 80, 30, .05), steps(1, .25), slab(.68), pin(28, 85, 35)],
  ['flow', 'Snowmelt', glide(62, .18), pump(.15, .19, .14), kicker(-1, .57), pin(36, 60, 48, .13), shelf(96), pin(30, 70, 33)],
  ['tech', 'Cracked granite', slab(.82), pin(23, 85, 31, .045), pin(26, 80, 35, .13), band('gravel', 82, .16), pin(27, 75, 40)],
  ['send', 'Boulder hop', steps(-1, .26), glide(54, .15), kicker(1, .66), pin(30, 70, 39), shelf(124, .15), pin(29, 85, 32, .06)],
  ['tech', 'The chimney', shelf(90), slab(.69), pin(24, 80, 35), steps(1, .31), pin(27, 75, 38, .11), slab(.78), pin(28, 90, 32, .05)],
  ['flow', 'Marmot run', kicker(-1, .55), pump(.16, .18, .13), glide(84, .16), pin(32, 65, 41), kicker(1, .62), pump(.15, .17), pin(35, 60, 42, .12)],
  ['tech', 'Last snow fence', shelf(134, .1), pin(27, 80, 39), steps(-1, .24), roots(.68, -.84, 1.15), pin(30, 75, 32)],
  ['tech', 'Tree line', weave(1, 39, 43), roots(-1, .9, .85, -.75, 1.1), pin(29, 85, 37, .12), slab(.61), pin(28, 70, 35)],
  ['tech', 'The notch', band('loose', 84, .18), pin(24, 80, 32, .055), weave(-1, 38, 42, 38), pin(27, 85, 35), steps(1, .27), pin(30, 65, 30)],
  ['flow', 'Light shafts', roots(-.7, .92, -.78), kicker(-1, .52), glide(72, .17), pin(32, 70, 41, .11), pump(.17, .14), weave(-1, 45), pin(31, 75, 32)],
  ['tech', 'Waterfall stairs', slab(.72), roots(1, -.82, .75, -1.15, .82), pin(26, 85, 35), steps(-1, .28), pin(25, 90, 31), slab(.77), pin(24, 80, 38, .05)],
  ['tech', 'Gorge wall', shelf(120), pin(28, 75, 35, .1), kicker(1, .59), weave(-1, 38, 39), pin(30, 70, 34)],
  ['flow', 'Creek race', pump(.14, .17, .19), glide(68, .19), kicker(-1, .63), pin(35, 65, 42), band('loose', 80, .14), pin(33, 60, 32, .06)],
  ['tech', 'Cedar tangle', weave(1, 38, 39, 43), roots(.82, -1.1, .95, .72, -.9), pin(27, 80, 36), steps(1, .23), roots(-.7, .95, -1.1, .82), pin(26, 85, 32)],
  ['tech', 'Triple knot', slab(.67), pin(23, 80, 32, .05), pin(25, 85, 30, .14), pin(28, 70, 35), weave(1, 40, 39), kicker(-1, .55)],
  ['send', 'Valley floor', roots(-.75, .86, -.9), steps(-1, .24), pin(30, 75, 42, .1), kicker(1, .58), pump(.14, .17), pin(28, 65, 30), glide(90, .15)]);
}

export const NATURAL_RIDES: readonly Trail[] = [switchback(), ridgeline(), descent()];
