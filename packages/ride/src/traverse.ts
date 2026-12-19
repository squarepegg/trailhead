import type { Activity, Desk } from './activity.ts';
import * as C from './chunks.ts';
import type { Course } from './course.ts';
import { CRANK_IT_UP, MEADOW_RUN } from './downhill.ts';
import { buildTrail, type Trail, type TrailBuilder } from './park.ts';
import type { Run } from './run.ts';
import { hit } from './rush.ts';
import type { Track } from './tread.ts';

function bend(t: TrailBuilder, length = 36) {
  t.go(-.12, 8, 14);
  const x0 = t.p.x;
  t.go(-.12, length);
  t.p.features.push({ kind: 'berm', x0, x1: t.p.x });
}

// The upper park and meadow follow the same survey stations as their races.
// Below each line the normal run-out becomes a straight, steerable junction.
const mountain = {
  summit: {
    name: 'Summit lift', grade: 'green', hue: 155,
    track: { width: 2.75, shoulder: 1, swing: .2 },
    build(t) {
      t.section('drop-in', 'Lift apron', () => t.go(-.12, 25));
    },
  },
  'alpine-ridgeline': {
    name: 'Alpine Ridgeline', grade: 'blue', hue: 203,
    track: { width: 2, shoulder: .9, swing: .33, cuts: [69, 184], slabs: [{ x0: 63, x1: 83 }] },
    build(t) {
      t.section('drop-in', 'Skyline', () => {
        t.go(-.19, 29);
        t.chunk(C.rockRoll);
        bend(t);
      });
      t.section('tech', 'Glacier shelf', () => {
        t.go(-.2, 21, 12);
        t.chunk(C.slab);
      });
    },
  },
  'jump-park': {
    name: 'Jump Park', grade: 'blue', hue: 210,
    track: { ...CRANK_IT_UP.track!, width: 2 }, build: CRANK_IT_UP.build,
  },
  'technical-forest': {
    name: 'Technical Forest', grade: 'black', hue: 161,
    track: {
      width: 1.8, shoulder: .72, swing: .43, ruts: [{ x0: 120, x1: 142 }],
      roots: [{ x: 42, skew: 1.2 }, { x: 48, skew: -.8 }, { x: 52, skew: 1 }, { x: 148, skew: -1.2 }, { x: 153, skew: .8 }],
    },
    build(t) {
      t.section('tech', 'Windfall', () => {
        t.go(-.23, 32, 12);
        bend(t, 32);
      });
      t.section('tech', 'Root cellar', () => {
        t.go(-.24, 28, 10);
        t.chunk(p => C.logs(p, 2, 7, .18));
        t.chunk(C.rockRoll);
        bend(t, 32);
        t.go(-.12, 20);
      });
    },
  },
  flow: {
    name: 'Flow Meadows', grade: 'green', hue: 123,
    track: MEADOW_RUN.track!, build: MEADOW_RUN.build,
  },
  'hidden-cliffs': {
    name: 'Hidden Cliffs', grade: 'double-black', hue: 28,
    track: { width: 1.38, shoulder: .65, swing: .4, cuts: [63, 158, 208], slabs: [{ x0: 50, x1: 66 }, { x0: 148, x1: 162 }] },
    build(t) {
      t.section('send', 'The lip', () => {
        t.go(-.16, 28, 10);
        t.ledge(1.35, -.32, 16);
        bend(t);
      });
      t.section('send', 'Twin drops', () => {
        t.go(-.18, 10);
        t.ledge(1.6, -.38, 16);
        t.go(-.14, 14, 13);
        t.ledge(2, -.42, 19);
        t.go(-.1, 18, 16);
      });
    },
  },
  'fox-hollow': {
    name: 'Fox Hollow', grade: 'black', hue: 22,
    track: {
      width: 1.12, shoulder: .66, swing: .38,
      roots: [{ x: 47, skew: -.7 }, { x: 50, skew: 1.05 }, { x: 56, skew: -.8 }],
      ruts: [{ x0: 63, x1: 81 }],
    },
    build(t) {
      t.section('tech', 'Understory', () => {
        t.go(-.19, 50, 12);
        bend(t, 32);
      });
      t.section('tech', 'Over or under', () => {
        t.go(-.14, 25);
        t.chunk(C.fork);
        bend(t, 37);
      });
    },
  },
  slopestyle: {
    name: 'Slopestyle', grade: 'black', hue: 341,
    track: { width: 1.85, shoulder: 1, swing: .3 },
    build(t) {
      t.section('flow', 'Rail yard', () => {
        t.go(-.14, 40);
        t.chunk(C.wallride);
        bend(t);
      });
      t.section('send', 'Showtime', () => {
        t.go(-1, 5, 26);
        t.chunk(p => hit(p, 1.35, false, 6));
        t.chunk(p => hit(p, 1.4, false, 7));
        t.go(-.14, 18, 24);
      });
    },
  },
  'north-shore': {
    name: 'North Shore', grade: 'black', hue: 32,
    track: { width: 1.1, shoulder: .74, swing: .34 },
    build(t) {
      t.section('tech', 'Balance beam', () => {
        t.go(-.12, 43);
        t.chunk(p => C.skinny(p, 17, 1.35));
        bend(t);
      });
      t.section('tech', 'Tree house', () => {
        t.go(-.15, 23);
        t.chunk(C.wallride);
        t.go(-.12, 12);
        t.chunk(p => C.skinny(p, 14, 1.75));
      });
    },
  },
  'lower-mountain': {
    name: 'Lower Mountain', grade: 'green', hue: 122,
    track: { width: 2.4, shoulder: 1.2, swing: .22 },
    build(t) {
      t.section('pump', 'Home stretch', () => {
        t.go(-.12, 18);
        t.chunk(p => C.rollers(p, 3, 13, .34));
        bend(t, 42);
      });
      t.section('flow', 'Village green', () => {
        t.chunk(p => C.manualPad(p));
        bend(t, 42);
        t.go(-.08, 36, 12);
      });
    },
  },
} satisfies Record<string, Pick<Trail, 'name' | 'grade' | 'hue' | 'build'> & { track: Track }>;

type Leg = keyof typeof mountain;
type Side = -1 | 0 | 1;
export function freeTrail(id: unknown): id is Leg {
  return typeof id === 'string' && Object.hasOwn(mountain, id);
}

function unmarked(id: Leg) {
  return id === 'hidden-cliffs' || id === 'fox-hollow';
}

export interface Exit {
  id: Leg;
  name: string;
  grade: Trail['grade'];
  side: Side;
  hidden: boolean;
}

function exit(id: Leg, side: Side = 0): Exit {
  const { name, grade } = mountain[id];
  return { id, name, grade, side, hidden: unmarked(id) };
}

// The first exit is always the line under a centred bike. No mode flag,
// random pick, or previous discovery changes which way the tyre goes.
const lower = exit('lower-mountain');
const exits: Record<Leg, readonly Exit[]> = {
  summit: [exit('jump-park'), exit('alpine-ridgeline', -1), exit('technical-forest', 1)],
  'alpine-ridgeline': [exit('flow'), exit('hidden-cliffs', -1)],
  'jump-park': [exit('flow'), exit('slopestyle', 1)],
  'technical-forest': [exit('north-shore'), exit('hidden-cliffs', -1), exit('fox-hollow', 1)],
  flow: [lower, exit('fox-hollow', 1)],
  'fox-hollow': [exit('north-shore')],
  'hidden-cliffs': [lower],
  'north-shore': [lower],
  slopestyle: [lower],
  'lower-mountain': [],
};

/** Signed metres between tyre tracks at the split. The nearest lane wins. */
export const LANE = 1.6;
export function freeExits(id: Leg) { return exits[id]; }

function destination(id: Leg, offset: number) {
  const ways = exits[id];
  for (const way of ways) if (way.side * offset >= LANE / 2) return way;
  return ways[0];
}

export function freeCourse(activity: Activity): Course {
  const id = activity.trail;
  if (activity.kind !== 'freeride' || !freeTrail(id)) throw new Error('Unknown freeride line');
  const trail: Trail = { id, downhill: true, real: null, line: {}, brake: false, about: 'Freeride', ...mountain[id] };
  const course = buildTrail(trail);
  course.activity = activity;
  // Both pieces sit on uninterrupted dirt before the first deck or bend.
  if (id === 'slopestyle') course.furniture = [{ kind: 'rail', x0: 38, x1: 54, d: .85 }];
  if (id === 'north-shore') course.furniture = [{ kind: 'skinny', x0: 37, x1: 56, d: -.66 }];
  return course;
}

export function nextLeg(run: Run): Activity | undefined {
  const a = run.activity;
  if (a?.kind !== 'freeride' || !freeTrail(a.trail) || !run.over || run.dead) return;
  const way = destination(a.trail, run.rush!.offset);
  if (way) return { ...a, trail: way.id };
}

export function routeHint(run: Run): string {
  const a = run.activity;
  if (a?.kind !== 'freeride' || !freeTrail(a.trail)) return '';
  const id = a.trail, name = mountain[id].name;
  const left = Math.ceil(run.finishX - run.bike.x);
  if (left > 65) return unmarked(id) ? `Off map · ${name}` : name;
  const way = destination(id, run.rush!.offset);
  if (!way) return 'Village · Chairlift';
  if (exits[id].length === 1) return `${name} → ${way.name}`;
  const arrow = way.side < 0 ? '←' : way.side > 0 ? '→' : '↑';
  return `Fork ${Math.max(0, left)} m · ${arrow} ${way.hidden ? 'Unmarked tracks' : way.name}`;
}

export function freeridePanel(desk: Desk): HTMLElement {
  const panel = document.createElement('div');
  panel.innerHTML = `<h2>Mountain freeride</h2>
    <p>Ride the chair up. Pick your line on the way down. No clock, no lives, no required stops.</p>
    <button class="primary">Take the summit lift</button>
    <h3>Out of the lift station</h3>
    <p>Steer onto a set of tyre tracks. Hold that lane past the signs to the yellow posts. The fork indicator shows which exit you’ll take.</p>
    <div class="grid">
      <section><small>Left · Blue</small><h3>Alpine Ridgeline</h3><p>Ride the granite spine into Flow Meadows. Look for a worn rock lip off the main track.</p></section>
      <section><small>Straight · Blue</small><h3>Jump Park</h3><p>Five tables. Coast into the meadows or take the right fork for the Slopestyle rail and big air.</p></section>
      <section><small>Right · Black</small><h3>Technical Forest</h3><p>Roots and rock rolls lead to the North Shore skinnies. Not every trail through the trees has a sign.</p></section>
    </div>
    <p>All lines join Lower Mountain for the cruise back to the village.</p>`;
  panel.querySelector('button')!.onclick = () => desk.ride({ kind: 'freeride', trail: 'summit' });
  return panel;
}
