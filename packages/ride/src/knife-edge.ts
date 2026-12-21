import { pitch, ride, type Leg } from './long-rides.ts';
import type { Natural } from './tread.ts';

// All marks are metres from the gate, shared by the profile, wheel contacts,
// trees and sightlines. The cut narrows independently of the gradient.
const widths: [number, number][] = [
  [0, 1.55], [32, 1.25], [54, .86], [84, 1.06], [112, 1.45], [163, 1.12],
  [188, .65], [215, .84], [239, .58], [263, .94], [290, .7], [321, .61],
  [358, .88], [386, 1.46], [425, 1.25], [461, .83], [504, 1.53], [546, 1.18],
  [571, .76], [604, 1.24], [646, 1.51], [675, .92], [707, 1.44], [735, 1.15],
  [765, 1.55], [990, 1.55], [1023, .94], [1060, .7], [1102, 1.04], [1135, .74],
  [1164, .93], [1190, 1.55],
];

function widthAt(x: number): number {
  let lo = 0, hi = widths.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (widths[mid]![0] <= x) lo = mid;
    else hi = mid;
  }
  const [a, left] = widths[lo]!, [b, right] = widths[hi]!;
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return left + (right - left) * t * t * (3 - 2 * t);
}

const natural: Natural = {
  terrain: 'forest', widthAt, banks: { x0: 740, x1: 1010 },
  ruts: [{ x0: 408, x1: 421 }, { x0: 1083, x1: 1098 }],
  turns: [], traverses: [{ x0: 26, x1: 96, side: 1 }, { x0: 448, x1: 482, side: -1 }, { x0: 555, x1: 585, side: 1 }],
  gravel: [{ x0: 106, x1: 122 }, { x0: 425, x1: 447 }, { x0: 1110, x1: 1119 }],
  loose: [{ x0: 217, x1: 229 }, { x0: 566, x1: 585 }, { x0: 1151, x1: 1165 }],
};

// Different entry and exit bearings make the two forest traverses wrap
// back around the same spur. Only the big hooks get a braking board.
let bearing = -.48;
for (const [x0, x1, to] of [
  [137, 169, .84], [191, 214, .17], [235, 263, -.75], [286, 314, .42], [337, 366, -.3],
  [403, 438, 1.23], [487, 523, -1.12], [589, 622, 1.04], [680, 713, -.45],
  [794, 841, 1.07], [904, 943, -.7], [1026, 1054, -.04], [1078, 1105, .78], [1130, 1160, -.35],
] as const) {
  natural.turns.push({ x0, x1, from: bearing, to });
  bearing = to;
}

// Positive grades descend. Each transition starts at the preceding station;
// a negative grade is a real uphill catch, not an automatic speed limit.
type Pitch = [end: number, grade: number, transition: number];
function cut(profile: Pitch[], mark?: (survey: Parameters<Leg>[0]) => void): Leg {
  return s => {
    const start = s.x, end = profile[profile.length - 1]![0];
    mark?.(s);
    s.x = end;
    const features = [
      ...s.slabs.map(({ x0, x1 }) => ({ kind: 'chute' as const, x0, x1 })),
      ...natural.turns.map(({ x0, x1 }) => ({ kind: 'berm' as const, x0, x1 })),
    ].filter(f => f.x0 >= start && f.x0 < end).sort((a, b) => a.x0 - b.x0);
    return t => {
      for (const [x, grade, blend] of profile) pitch(t, x, grade, blend);
      for (const f of features) t.p.features.push({ ...f });
    };
  };
}

// A backed takeoff: rolling short is possible, but pop too late and the
// deck costs the speed needed for the next transition.
function hip(rise: number, face: number, deck: number, fall: number): Leg {
  return s => {
    const x0 = s.x, bottom = x0 + 7, lip = bottom + face;
    const landing = lip + deck, x1 = landing + 19;
    s.x = x1;
    return t => {
      const p = t.p, low = p.y + 3.5 * t.m, top = low + rise;
      p.spline([[x0, p.y, t.m], [bottom, low, 0], [lip, top, 2 * rise / face],
        [lip + 1.6, top + .35, 0], [landing, top, -.22],
        [landing + 8, top - fall, -.53], [x1, top - fall - 4, -.21]]);
      p.cases.push({ x0: lip + 1, x1: landing });
      p.features.push({ kind: 'table', x0, lip, x1, zone: { x0: landing, x1 } });
      t.m = -.21;
    };
  };
}

export const KNIFE_EDGE = ride({
  id: 'knife-edge', name: 'Knife Edge', grade: 'double-black', hue: 26,
  style: 'Experimental · Tech & air', minutes: '2–3', width: 1.55, swing: 0, natural,
  about: 'Roll the exposed granite, thread the cedars and race the switchbacks. Take the rock spine or stay low. F for helmet view.',
},
['drop-in', 'No horizon', cut([[36, -.045, 11], [83, 1.02, 19], [103, .38, 18], [125, -.24, 18], [171, .11, 15]], s => {
  s.slabs.push({ x0: 42, x1: 94 });
  s.obstacles.push({ kind: 'rock', x0: 57, x1: 68, d: -.88, half: .63, rise: .41 });
})],
['tech', 'Cedar keyhole', cut([[211, .23, 14], [234, .095, 11], [270, .17, 16], [287, .38, 10], [320, .09, 13], [371, .21, 21]], s => {
  for (const [x, d, r] of [[181, -1.05, .31], [187, .9, .23], [215, 1.03, .35], [239, -.93, .27],
    [268, 1.24, .42], [279, -1.13, .23], [319, 1, .34], [323, -.95, .26], [350, 1.19, .31]] as const) s.tree(x, d, r);
  for (const [x, skew] of [[192, -.8], [193.4, -.55], [214, .97], [230, -.6], [231.6, .7], [274, -.8], [277, -1.3], [330, .56]] as const) s.roots.push({ x, skew });
  // Hold the right of the root fan: the diagonal hits tug the bike left.
  s.bypass(274, 280, -1);
  s.obstacles.push({ kind: 'camber', x0: 246, x1: 270, d: 0, half: 2, rise: -.115 },
    { kind: 'rock', x0: 326, x1: 331, d: .48, half: .54, rise: .16 });
})],
['tech', 'Race tape', cut([[393, .54, 14], [440, .12, 19], [465, .35, 14], [531, .075, 17], [558, .67, 17], [581, .18, 19], [623, .07, 11]], s => {
  s.slabs.push({ x0: 542, x1: 565 });
  s.obstacles.push(
    { kind: 'rock', x0: 375, x1: 381, d: .47, half: .75, rise: .29 },
    { kind: 'rock', x0: 382, x1: 386, d: .16, half: .54, rise: .21 },
    { kind: 'rock', x0: 387, x1: 392, d: .73, half: .56, rise: .38 },
    { kind: 'camber', x0: 441, x1: 469, d: 0, half: 2.5, rise: .18 },
    { kind: 'rock', x0: 533, x1: 542, d: -.59, half: .64, rise: .38 },
    { kind: 'rock', x0: 548, x1: 553, d: -.28, half: .55, rise: .23 });
  s.bypass(375, 392, 1);
  s.bypass(533, 553, -1);
})],
['send', 'Split granite', cut([[650, .28, 15], [663, .62, 10], [684, -.12, 16], [714, .1, 12], [744, .43, 19]], s => {
  // The right spine launches over the second ledge. The left chute stays on dirt.
  s.obstacles.push({ kind: 'launch', x0: 639, x1: 647, d: .58, half: .67, rise: .94 },
    { kind: 'rock', x0: 648, x1: 653, d: .56, half: .7, rise: .22 },
    { kind: 'rock', x0: 656, x1: 660, d: 1, half: .43, rise: .31 });
  s.bypass(639, 660, 1);
})],
['flow', 'High water', hip(2.35, 7, 5, 3.3), cut([[843, .135, 10], [856, .36, 11]]),
  hip(1.65, 5, 4, 2.7), cut([[945, .1, 12], [961, .4, 14]]), hip(2.65, 8, 6, 3.6)],
['tech', 'Last light', cut([[1021, .48, 14], [1059, .145, 16], [1080, .32, 12], [1112, .18, 14], [1165, .13, 11], [1198, .36, 20]], s => {
  s.tree(1020, -1.24, .38);
  s.tree(1059, .93, .25);
  s.tree(1095, -1.33, .39);
  s.tree(1166, 1.19, .31);
  s.roots.push({ x: 1064, skew: -.87 }, { x: 1067, skew: .64 }, { x: 1123, skew: 1.12 });
  s.obstacles.push({ kind: 'rock', x0: 1106, x1: 1113, d: -.43, half: .6, rise: .24 });
  s.bypass(1106, 1113, -1);
})]);
