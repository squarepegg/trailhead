import { glide, pitch, ride, type Leg } from './long-rides.ts';
import type { ReliefFeature } from './relief.ts';
import type { Natural } from './tread.ts';

/** Two real banks, then one rock roll with three ways down. Everything new
 * is on this trail alone: `relief` switches on the low stance, wheels that
 * climb the berms, and ground that differs from side to side. */
const relief: ReliefFeature[] = [
  { kind: 'berm', x0: 74, x1: 124, side: -1, foot: .1, top: 3, rise: 2 },
  { kind: 'berm', x0: 142, x1: 192, side: 1, foot: .1, top: 3, rise: 2 },
  { kind: 'rock', x0: 222, x1: 264 },
  // Right: smooth, but you have to be past the boulder to get on it.
  { kind: 'slab', x0: 222, x1: 264, d0: 1.95, d1: 1.35, half: .52, rise: .1 },
  // Left: every shelf costs a hit, none of them can hold you.
  { kind: 'ledge', x0: 225, x1: 229, d: -1.75, half: .85, rise: .4 },
  { kind: 'ledge', x0: 232, x1: 236, d: -1.75, half: .85, rise: .46 },
  // Straight ahead: three hollows, each a little off the last.
  { kind: 'hole', x0: 233, x1: 235.4, d: .05, half: .75, depth: .4 },
  { kind: 'ledge', x0: 239, x1: 243, d: -1.75, half: .85, rise: .4 },
  { kind: 'hole', x0: 243, x1: 245.4, d: -.1, half: .72, depth: .44 },
  { kind: 'ledge', x0: 246, x1: 250, d: -1.75, half: .85, rise: .46 },
  { kind: 'hole', x0: 253, x1: 255.4, d: .1, half: .7, depth: .4 },
  { kind: 'ledge', x0: 253, x1: 257, d: -1.75, half: .85, rise: .4 },
];

const widths = [[0, 1.6], [62, 1.6], [76, 3.2], [190, 3.2], [204, 2.1], [218, 2.75], [266, 2.75], [282, 1.7]] as const;
function widthAt(x: number): number {
  let i = 1;
  while (i < widths.length - 1 && widths[i]![0] < x) i++;
  const [a, from] = widths[i - 1]!, [b, to] = widths[i]!;
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return from + (to - from) * t * t * (3 - 2 * t);
}

const natural: Natural = {
  terrain: 'forest', widthAt, relief, traverses: [], gravel: [], loose: [],
  turns: [{ x0: 78, x1: 120, from: -.85, to: .85 }, { x0: 146, x1: 188, from: .85, to: -.85 }],
};

const banks: Leg = s => {
  s.x = 196;
  return t => {
    pitch(t, 74, .2);
    pitch(t, 124, .1);
    pitch(t, 144, .14);
    pitch(t, 196, .1);
    for (const { x0, x1 } of natural.turns) t.p.features.push({ kind: 'berm', x0, x1 });
  };
};

const roll: Leg = s => {
  s.obstacles.push({ kind: 'rock', x0: 213, x1: 218, d: .62, half: .62, rise: .8 });
  s.path.push({ x0: 216, x1: 264, d: -1.75 });
  s.x = 282;
  return t => {
    // A level bench to scrub speed and look, then over the edge.
    pitch(t, 218, .01, 10);
    pitch(t, 264, .5, 9);
    t.p.features.push({ kind: 'chute', x0: 222, x1: 264 });
    pitch(t, 282, .06, 14);
  };
};

export const ROCK_LAB = ride({
  id: 'rock-lab', name: 'Rock Lab', grade: 'black', hue: 205,
  style: 'Test trail · Pick a line', minutes: '1', width: 1.6, swing: 0, natural,
  about: 'Rail two banks, then pick a way down the rock: smooth on the right, holes down the middle, ledges on the left.',
},
['drop-in', 'Roll in', glide(34, .2)],
['flow', 'The banks', banks],
['tech', 'Three ways down', roll],
['flow', 'Run it out', glide(30, .12)]);
