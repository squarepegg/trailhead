import { glide, pitch, ride, type Leg } from './long-rides.ts';
import type { ReliefFeature } from './relief.ts';
import type { Natural } from './tread.ts';

/** Two real banks, then a rock garden you have to crawl and weave through. Everything new
 * is on this trail alone: `relief` switches on the low stance, wheels that
 * climb the berms, and ground that differs from side to side. */
const relief: ReliefFeature[] = [
  { kind: 'berm', x0: 74, x1: 124, side: -1, foot: .1, top: 3, rise: 2 },
  { kind: 'berm', x0: 142, x1: 192, side: 1, foot: .1, top: 3, rise: 2 },
  { kind: 'rock', x0: 222, x1: 264 },
  // Boulders block one side and the middle in turn: left gap, right, left, right.
  { kind: 'boulder', x0: 229, x1: 231.2, d: 1.45, half: 1.7, rise: .85 },
  { kind: 'boulder', x0: 238, x1: 240.2, d: -1.45, half: 1.7, rise: .85 },
  { kind: 'boulder', x0: 247, x1: 249.2, d: 1.45, half: 1.7, rise: .85 },
  { kind: 'boulder', x0: 256, x1: 258.2, d: -1.45, half: 1.7, rise: .85 },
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
  s.x = 282;
  return t => {
    // A level bench to scrub speed and look, then over the edge.
    pitch(t, 218, .01, 10);
    // Steep enough to run away from you, shallow enough for the brakes to hold.
    pitch(t, 264, .2, 9);
    t.p.features.push({ kind: 'chute', x0: 222, x1: 264 });
    pitch(t, 282, .06, 14);
  };
};

export const ROCK_LAB = ride({
  id: 'rock-lab', name: 'Rock Lab', grade: 'black', hue: 205,
  style: 'Test trail · Crawl and weave', minutes: '1', width: 1.6, swing: 0, natural,
  about: 'Rail two banks, then brake to a crawl and weave the boulders. No pedalling or assists in the rocks.',
},
['drop-in', 'Roll in', glide(34, .2)],
['flow', 'The banks', banks],
['tech', 'Boulder weave', roll],
['flow', 'Run it out', glide(30, .12)]);
