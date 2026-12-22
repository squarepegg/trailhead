import { glide, pitch, pump, ride, type Leg } from './long-rides.ts';
import { sender } from './extreme-rides.ts';
import type { Natural } from './tread.ts';
import { TROUGH } from './rush.ts';

// The stations below are shared by both lines. A turn can overlap a change
// in grade, roots, a landing's run-out or the entrance to the next cut.
function riot() {
  const natural: Natural = {
    terrain: 'summit', bigAir: true, turns: [],
    banks: { x0: 707, x1: 1098 }, walls: [{ x0: 890, x1: 955, side: -1 }],
    traverses: [{ x0: 57, x1: 219, side: 1 }, { x0: 479, x1: 528, side: -1 },
      { x0: 865, x1: 1086, side: 1 }, { x0: 1410, x1: 1614, side: -1 }, { x0: 1685, x1: 1963, side: 1 }],
    gravel: [{ x0: 257, x1: 269 }, { x0: 1292, x1: 1303 }, { x0: 2190, x1: 2205 }],
    loose: [{ x0: 402, x1: 417 }, { x0: 1347, x1: 1358 }, { x0: 2240, x1: 2252 }],
    ruts: [{ x0: 310, x1: 385 }, { x0: 1178, x1: 1227 }, { x0: 1390, x1: 1432 }],
    widthAt(x) {
      // Ease between trail cuts, never step the edge under a tyre.
      const band = (a: number, b: number) => Math.max(0, Math.min(1, (x - a) / 19, (b - x) / 19));
      return 1.97 + .13 * Math.sin(.091 * x) + .08 * Math.sin(.29 * x)
        - .74 * band(280, 559) - .65 * band(586, 695) - .46 * band(1160, 1447)
        - .75 * band(2010, 2294) + .92 * band(2288, 2580);
    },
  };
  let bearing = 0;
  function turn(x0: number, x1: number, to: number) {
    natural.turns.push({ x0, x1, from: bearing, to });
    bearing = to;
  }
  turn(242, 294, -.65); turn(305, 334, -.08); turn(346, 383, .79);
  turn(390, 422, .32); turn(448, 491, -.64); turn(506, 538, -.32);
  turn(560, 600, .27); turn(612, 650, .11); turn(703, 777, -1.09);
  turn(780, 814, -.4); turn(890, 955, .4); turn(1104, 1152, .94);
  turn(1161, 1203, .17); turn(1227, 1262, -.57); turn(1270, 1291, -.36);
  turn(1315, 1361, -1.36); turn(1373, 1422, -.15);
  // Fold back under the lookout: the opposite lip is across the gorge,
  // not hidden beyond another 400 metres of straight trail.
  turn(1430, 1496, 1.95); turn(1553, 1631, -1.12);
  turn(1988, 2044, -.15); turn(2052, 2092, -1.1); turn(2098, 2128, -.66);
  turn(2184, 2220, -.1); turn(2230, 2268, -.77); turn(2274, 2317, 0); turn(2440, 2492, .52);

  function to(end: number, grade: number, blend = 14): Leg {
    return s => {
      s.x = end;
      return t => pitch(t, end, grade, blend);
    };
  }
  const summit: Leg = s => {
    s.slabs.push({ x0: 64, x1: 169 });
    s.x = 232;
    return t => {
      pitch(t, 68, .19, 18);
      pitch(t, 149, 1.52, 39);
      t.p.features.push({ kind: 'chute', x0: 68, x1: 149 });
      pitch(t, 195, -.14, 45);
      pitch(t, 232, .085, 30);
    };
  };
  const cedars: Leg = s => {
    s.tree(307, -1.22, .42); s.tree(313, 1.33, .37); s.tree(357, .99, .34);
    s.tree(370, -1.2, .52); s.tree(414, -1.35, .49); s.tree(528, 1.08, .36);
    s.roots.push({ x: 327, skew: .88 }, { x: 329, skew: -.45 }, { x: 339, skew: .68 }, { x: 391, skew: -.93 });
    s.obstacles.push({ kind: 'camber', x0: 388, x1: 419, d: 0, half: 2.4, rise: .17 },
      { kind: 'log', x0: 434, x1: 434.8, d: -.87, half: 1.23, rise: .24 },
      { kind: 'launch', x0: 536, x1: 542, d: -.53, half: .72, rise: .62 });
    s.bypass(432, 437, -1); s.bypass(536, 542, -1);
    return glide(126, .15)(s);
  };
  const creek: Leg = s => {
    s.obstacles.push({ kind: 'bridge', x0: 620, x1: 656, d: 0, half: 1.04, rise: .32, bend: -.42, suspended: true });
    s.path.push({ x0: 616, x1: 656, d: -.21 });
    s.slabs.push({ x0: 656, x1: 696 });
    return glide(81, .10)(s);
  };
  const race: Leg = s => {
    for (const [x, d, half, rise] of [
      [1170, -1.1, .67, .35], [1175, .92, .61, .24], [1183, -.77, .59, .29],
      [1207, .55, .4, .18], [1211, -.85, .61, .4], [1218, 1.08, .7, .34],
      [1283, -.93, .66, .25], [1309, 1.1, .78, .29], [1382, -.81, .55, .26],
    ] as const) s.obstacles.push({ kind: 'rock', x0: x, x1: x + 2.8, d, half, rise });
    s.tree(1191, 1.37, .53); s.tree(1253, -1.24, .37); s.tree(1395, 1.22, .41);
    s.roots.push({ x: 1223, skew: -.62 }, { x: 1226, skew: .95 }, { x: 1275, skew: -.8 }, { x: 1277, skew: .5 });
    return glide(158, .16)(s);
  };
  const lower: Leg = s => {
    s.tree(2034, -1.18, .38); s.tree(2062, 1.37, .48); s.tree(2119, -1.23, .38);
    s.tree(2226, 1.2, .4); s.tree(2231, -1.38, .54); s.tree(2266, 1.22, .46);
    s.slabs.push({ x0: 2165, x1: 2202 });
    for (const x of [2169, 2174, 2181, 2190]) {
      s.obstacles.push({ kind: 'rock', x0: x, x1: x + 3.4, d: .32 * Math.sin(x), half: 1.58, rise: .18 });
    }
    return glide(105, .115)(s);
  };
  return ride({ id: 'riot', name: 'Riot', hue: 338, grade: 'double-black', style: 'Mountain freeride',
    minutes: '3–4', width: 1.9, swing: 0, natural,
    about: 'Ridge to village. Hold the centre for granite, wall and ravine. Take the turquoise right forks for the shelf, low turns or timber bypass.' },
  ['drop-in', 'Skyline', summit, to(295, .07)],
  ['tech', 'Old growth', cedars, to(512, .09), to(557, .54, 22), to(575, .14, 17)],
  ['tech', 'Whitewater', creek, to(681, .54), to(714, .08, 30), to(810, .135)],
  ['flow', 'Under the lift', pump(.23), to(955, .13), to(981, .39), sender(3.5, 12, 12, .53, 65), to(1150, .09)],
  ['tech', 'Race tape', race, to(1331, .38), to(1360, .08, 26), to(1450, .16)],
  ['flow', 'The lookout', to(1526, .045), to(1592, -.016), to(1660, .128)],
  ['send', 'The divide', to(1706, .22), to(1765, 1.34, 35), to(1830 - 12 - TROUGH, .33, 45),
    sender(4.3, 12, 31, .72, 89, true), to(2020, .09)],
  ['tech', 'The cut', lower, pump(.31), to(2214, .23), to(2290, .115)],
  ['send', 'Village show', to(2336, .47, 30), sender(3.9, 12, 13, .56, 67), to(2500, .055)]);
}

export const RIOT = riot();
