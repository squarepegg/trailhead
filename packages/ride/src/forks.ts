import type { Course } from './course.ts';
import { atan2, cos, hypot, sin } from './fmath.ts';
import { Ground, PathBuilder } from './ground.ts';
import { Plan, type Turn } from './plan.ts';

// Station, displacement to the right of the main line, transverse slope.
// The first and last tangents coincide with the main route, including on
// the switchback where the main route itself changes direction.
type Key = [number, number, number];
interface Fork {
  x0: number; x1: number; name: string; direct: string;
  path: Key[]; along?: Key[]; wood?: boolean;
}
export const FORKS: Fork[] = [
  { x0: 45, x1: 232, name: 'Shelf', direct: 'Granite',
    path: [[45, 0, 0], [86, 23, .65], [110, 30, 0], [162, 18, -.15], [232, 0, 0]] },
  { x0: 850, x1: 1100, name: 'Low turns', direct: 'Wall + table',
    path: [[850, 0, 0], [890, 16, .4], [917, 21, 0], [947, 14, 0], [1022, 62, 0], [1100, 0, 0]],
    along: [[850, 0, 0], [938, 0, 0], [965, 14, 0], [1002, -14, 0], [1030, 0, 0], [1100, 0, 0]] },
  { x0: 1670, x1: 1980, name: 'Timber', direct: 'Ravine', wood: true,
    path: [[1670, 0, 0], [1738, 26, .45], [1795, 49, 0], [1876, 26, -.08], [1915, 23, -.23], [1980, 0, 0]] },
];

// Sample once per course. X remains a common race station for checkpoints,
// ghosts and splits, while a metre of tyre travel advances less on a detour.
class ForkPlan extends Plan {
  override readonly turns: Turn[] = [];
  readonly #metric = new Float64Array(Math.ceil(this.length * 2) + 1);
  constructor(main: Plan) {
    super(main.length, [], 0, undefined, 0, main.turns);
    const turns: Turn[] = main.turns.filter(t => !FORKS.some(f => t.x0 >= f.x0 && t.x1 <= f.x1));
    for (const fork of FORKS) {
      const offset = new PathBuilder(0);
      offset.xs[0] = fork.x0;
      offset.spline(fork.path, .5);
      const along = new PathBuilder(0);
      along.xs[0] = fork.x0;
      if (fork.along) along.spline(fork.along, .5);
      const n = offset.xs.length - 1;
      const points = offset.xs.map((x, i) => {
        const p = main.at(x + (along.ys[i] ?? 0)), d = offset.ys[i]!;
        return { x: p.x - sin(p.h) * d, z: p.z + cos(p.h) * d };
      });
      let from = main.at(fork.x0).h, prev = from, sign = 0, x0 = fork.x0;
      for (let i = 0; i <= n; i++) {
        const a = points[Math.max(0, i - 1)]!, b = points[Math.min(n, i + 1)]!;
        const dx = b.x - a.x, dz = b.z - a.z, x = offset.xs[i]!;
        const h = i === 0 || i === n ? main.at(x).h : atan2(dz, dx);
        this.#metric[2 * x] = i === 0 || i === n ? 1 : hypot(dx, dz);
        this.setPose(2 * x, points[i]!, h);
        const next = Math.sign(h - prev);
        if (sign && next !== sign) {
          turns.push({ x0, x1: x - .5, from, to: prev });
          x0 = x - .5;
          from = prev;
        }
        sign = next;
        prev = h;
      }
      turns.push({ x0, x1: fork.x1, from, to: prev });
    }
    this.turns = turns.sort((a, b) => a.x0 - b.x0);
  }

  override scale(x: number): number { return this.#metric[Math.round(x * 2)] || 1; }
}

export function forkCourse(main: Course): Course {
  const g = main.ground, trail = main.trail!, track = trail.track!;
  const inside = (x: number) => FORKS.some(f => x >= f.x0 && x <= f.x1);
  const p = new PathBuilder(0);
  p.xs[0] = g.xs[0]!;
  p.ys[0] = g.ys[0]!;
  let i = 1;
  for (const { x0, x1 } of FORKS) {
    while (g.xs[i]! < x0) p.line(g.xs[i]!, g.ys[i++]!);
    p.line(x0, g.height(x0));
    // Trade the lip and compression for a continuous grade. Stay tangent
    // through the fork mouth and blend back to dirt before the merge.
    const a = x0 + 16, b = x1 - 16;
    p.spline([[x0, p.y, g.slope(x0)], [a, g.height(a), g.slope(a)],
      [b, g.height(b), g.slope(b)], [x1, g.height(x1), g.slope(x1)]]);
    while (g.xs[i]! <= x1) i++;
  }
  while (i < g.xs.length) p.line(g.xs[i]!, g.ys[i++]!);
  const ground = new Ground(p.xs, p.ys, [], [], g.rocks.filter(r => !inside(r.x0)), g.cases.filter(r => !inside(r.x0)));
  const plan = new ForkPlan(main.plan);
  const natural = { ...track.natural!, turns: plan.turns, banks: undefined, walls: undefined,
    traverses: [], widthAt: (x: number) => x >= 1670 ? 1.36 : 1.75 };
  return { ...main, ground, plan, features: main.features.filter(f => !inside(f.x0)),
    trail: { ...trail, track: { ...track, timber: FORKS.find(f => f.wood), shoulder: .27, natural, slabs: [] } } };
}
