import type { Activity, Desk } from './activity.ts';
import { wallride } from './chunks.ts';
import { RATING_NAME, type Course } from './course.ts';
import type { District } from './landscape.ts';
import type { Condition } from './mountain.ts';
import { buildTrail, type Trail, type TrailBuilder } from './park.ts';
import { hit } from './rush.ts';

/** Profile metres shared by the bike, camera, scenery and sound. */
export const WATER_CROSSINGS = [{ x0: 44, x1: 51 }, { x0: 195, x1: 201 }, { x0: 400, x1: 406 }] as const;
export const WATERFALL = 270;
export const MINE_EXIT = 386;
export const FIREWORKS = 89; // metres to the finish banner, starting on the final lip

export function wetCrossing(trailId: string | undefined, x: number, airborne = false): boolean {
  return trailId === 'waterworks' && (Math.abs(x - WATERFALL) <= 1 || !airborne && WATER_CROSSINGS.some(s => x >= s.x0 && x < s.x1));
}

// Stations stay fixed when changing grade, so the tyre hits a slab exactly
// where the stream crosses it. Use the start of each straight to blend in.
function to(t: TrailBuilder, end: number, slope: number, ease = 14) {
  const length = end - t.p.x;
  t.go(slope, length - (t.m === slope ? 0 : Math.min(length, ease)), Math.min(length, ease));
}

function bank(t: TrailBuilder, x0: number, length: number) {
  to(t, x0, -.12, 18);
  t.go(-.12, length);
  t.p.features.push({ kind: 'berm', x0, x1: t.p.x });
}

/** A suspended span, flush at both anchors. Wheels follow the slightly
 * bowed deck; the ground drops into a ravine beneath it. */
function span(t: TrailBuilder, x0: number, length: number, depth: number) {
  to(t, x0, -.1);
  const p = t.p, y = p.y, x1 = x0 + length;
  const xs: number[] = [], ys: number[] = [];
  for (let i = 0; i <= 2 * length; i++) {
    const u = i / (2 * length);
    xs.push(x0 + i / 2);
    ys.push(y + i / 2 * t.m - 6 * u * u * (1 - u) ** 2);
  }
  p.decks.push({ xs, ys });
  p.spline([[x0, y, t.m], [x0 + length / 2, y + length / 2 * t.m - depth, t.m], [x1, y + length * t.m, t.m]]);
  p.features.push({ kind: 'bridge', x0, x1 });
}

function send(t: TrailBuilder, start: number, rise: number, gap = 0) {
  to(t, start, -1, 26);
  t.chunk(p => hit(p, gap ? 1.45 : 1.4, gap > 0, rise, gap));
}

type Signature = Pick<Trail, 'id' | 'name' | 'about' | 'grade' | 'hue' | 'build'> & {
  track: NonNullable<Trail['track']>;
  condition: Condition;
  palette: District;
  setting: string;
};

const signatures = [
  {
    id: 'cathedral', name: 'The Cathedral', hue: 143, grade: 'blue', condition: 'golden', setting: 'Old growth',
    about: 'Square up to the roots. Hold a straight line across three suspended bridges high in the cedars.',
    palette: { floor: 0x467341, shade: 0x122e2a, pine: 0x102f29, sun: 0x7caa54, dirt: 0xbf8144, brush: 0x477734, tips: 0xbad654, spacing: .8 },
    track: { width: 1.23, shoulder: .67, swing: .31, cuts: [82, 240, 364],
      roots: [{ x: 36, skew: .76 }, { x: 41, skew: -.9 }, { x: 178, skew: 1.05 }, { x: 181, skew: -.85 }, { x: 187, skew: -.54 }] },
    build(t) {
      t.section('drop-in', 'The nave', () => {
        to(t, 49, -.21);
        span(t, 66, 32, 7);
        bank(t, 123, 39);
      });
      t.section('tech', 'Hanging garden', () => {
        to(t, 204, -.25);
        span(t, 220, 40, 10);
        bank(t, 278, 42);
      });
      t.section('flow', 'The belfry', () => {
        span(t, 348, 32, 8);
        bank(t, 406, 37);
      });
    },
  },
  {
    id: 'quarry', name: 'The Quarry', hue: 28, grade: 'double-black', condition: 'overcast', setting: 'Open pit',
    about: 'Carry 10 m/s onto the walls. Pump the ramps to clear the two giant step-downs over the haul road.',
    palette: { floor: 0x945f46, shade: 0x423837, pine: 0x433c3a, sun: 0xb59053, dirt: 0xe39651, brush: 0x946637, tips: 0xffb337, spacing: 3 },
    track: { width: 1.46, shoulder: .64, swing: .43, cuts: [174, 389], slabs: [{ x0: 28, x1: 44 }, { x0: 259, x1: 271 }] },
    build(t) {
      t.section('drop-in', 'Conveyor wall', () => {
        to(t, 56, -.32);
        t.chunk(wallride);
        bank(t, 115, 37);
      });
      t.section('send', 'Haul road', () => {
        send(t, 184, 7, 9);
        to(t, 277, -.17, 22);
        t.chunk(wallride);
        bank(t, 332, 36);
      });
      t.section('send', 'Blast pit', () => {
        send(t, 401, 7, 10);
        to(t, 490, -.13, 24);
      });
    },
  },
  {
    id: 'avalanche', name: 'Avalanche', hue: 203, grade: 'black', condition: 'bluebird', setting: 'Snow line',
    about: 'Brake before the icy chutes. Stay off the loose scree on the outside of the knife-edge ridges.',
    palette: { floor: 0xb4cde4, shade: 0x385b79, pine: 0x425d77, sun: 0xa9daff, dirt: 0x9aabc0, brush: 0x809db9, tips: 0xeffaff, spacing: 3.5, alpine: true },
    track: { width: 1.13, shoulder: .62, swing: .38, cuts: [60, 82, 192, 214, 317, 339, 456, 478],
      slabs: [{ x0: 52, x1: 77 }, { x0: 180, x1: 208 }, { x0: 305, x1: 337 }, { x0: 443, x1: 470 }],
      blown: [{ x0: 105, x1: 125 }, { x0: 366, x1: 388 }] },
    build(t) {
      const ridge = (start: number, slope: number, turn: number) => {
        to(t, start, -.29);
        to(t, start + 28, slope, 20);
        t.p.features.push({ kind: 'chute', x0: start, x1: t.p.x });
        bank(t, turn, 40);
      };
      t.section('drop-in', 'Serac', () => ridge(49, -.79, 102));
      t.section('tech', 'Wind slab', () => ridge(178, -.94, 233));
      t.section('tech', 'Arête', () => ridge(304, -.86, 360));
      t.section('tech', 'Icefall', () => {
        ridge(439, -1.04, 502);
        to(t, 575, -.24);
      });
    },
  },
  {
    id: 'waterworks', name: 'The Waterworks', hue: 183, grade: 'black', condition: 'rain', setting: 'River gorge',
    about: 'Coast over slick stone fords, thread two timber spans and pop through the waterfall.',
    palette: { floor: 0x326968, shade: 0x132f43, pine: 0x13464c, sun: 0x54a998, dirt: 0xb48355, brush: 0x1d7967, tips: 0x8fe1c2, spacing: 1.1 },
    track: { width: 1.34, shoulder: .76, swing: .32, cuts: [132, 360], slabs: WATER_CROSSINGS },
    build(t) {
      t.section('drop-in', 'First ford', () => {
        to(t, 51, -.12);
        bank(t, 65, 36);
        span(t, 118, 28, 4);
      });
      t.section('flow', 'Mill stream', () => {
        bank(t, 165, 32);
        to(t, 217, -.12);
      });
      t.section('send', 'The curtain', () => {
        send(t, WATERFALL - 22, 7, 8);
        bank(t, 308, 32);
      });
      t.section('flow', 'Tailrace', () => {
        span(t, 346, 28, 5);
        to(t, 406, -.14);
        bank(t, 430, 39);
      });
    },
  },
  {
    id: 'last-light', name: 'Last Light', hue: 342, grade: 'double-black', condition: 'dusk', setting: 'Sunset ridge',
    about: 'Link the big tables. Save speed for the open gaps and send the last jump into the fireworks.',
    palette: { floor: 0xa05965, shade: 0x3f2f5d, pine: 0x422e52, sun: 0xff976e, dirt: 0xfda568, brush: 0x985065, tips: 0xffbb46, spacing: 1.9 },
    track: { width: 1.58, shoulder: .73, swing: .43, cuts: [47, 181, 353, 520] },
    build(t) {
      t.section('drop-in', 'Golden hour', () => {
        send(t, 58, 7);
        bank(t, 116, 36);
      });
      t.section('send', 'Skyline', () => {
        send(t, 190, 7, 9);
        t.chunk(p => hit(p, 1.4, false, 7));
        bank(t, 291, 37);
      });
      t.section('send', 'Afterglow', () => {
        send(t, 362, 8);
        t.chunk(p => hit(p, 1.45, true, 7, 9));
        bank(t, 460, 38);
      });
      t.section('send', 'Grand finale', () => {
        send(t, 531, 7, 10);
        to(t, 596, -.13, 22);
      });
    },
  },
  {
    id: 'underground', name: 'The Underground', hue: 46, grade: 'blue', condition: 'bluebird', setting: 'Floodlit mine',
    about: 'Track the rails between timber sets. Ride out of the mine into daylight for one last table.',
    palette: { floor: 0x524844, shade: 0x242333, pine: 0x394c50, sun: 0x98b282, dirt: 0x9f7960, brush: 0x65523a, tips: 0xd2bd64, spacing: 2.5 },
    track: { width: 1.62, shoulder: .69, swing: .35, ruts: [{ x0: 42, x1: 71 }, { x0: 251, x1: 289 }],
      slabs: [{ x0: 134, x1: 146 }, { x0: 347, x1: 371 }] },
    build(t) {
      t.section('drop-in', 'No. 6 shaft', () => {
        to(t, 72, -.24);
        bank(t, 90, 37);
      });
      t.section('flow', 'Shunting yard', () => {
        to(t, 177, -.31);
        bank(t, 200, 35);
      });
      t.section('tech', 'Black seam', () => {
        to(t, 293, -.2);
        bank(t, 311, 36);
        to(t, MINE_EXIT, -.15);
      });
      t.section('send', 'Daylight', () => {
        send(t, MINE_EXIT + 40, 6);
        to(t, 490, -.12, 23);
      });
    },
  },
] as const satisfies readonly Signature[];

export type SignatureId = typeof signatures[number]['id'];

export function isSignatureId(id: string): id is SignatureId {
  return signatures.some(s => s.id === id);
}

export function signaturePalette(course: Course): District | undefined {
  if (course.activity?.kind === 'signature') return signatures.find(s => s.id === course.trail?.id)?.palette;
}

export function validSignature(a: Activity): boolean {
  return a.kind === 'signature' && isSignatureId(a.trail);
}

export function signatureCourse(a: Activity): Course {
  const s = signatures.find(s => s.id === a.trail);
  if (a.kind !== 'signature' || !s) throw new Error('Unknown signature trail');
  const course = buildTrail({ ...s, downhill: true, real: null, line: {}, brake: true });
  course.activity = a;
  return course;
}

export function signaturesPanel(desk: Desk): HTMLElement {
  const panel = document.createElement('div');
  panel.innerHTML = '<h2>Signature trails</h2><p>Six downhill lines. Pick a landscape, then ride from the gate to the finish.</p><div class="grid"></div>';
  const grid = panel.querySelector('.grid')!;
  for (const s of signatures) {
    const card = document.createElement('button');
    card.style.cssText = `text-align:left;padding:16px;border-top:7px solid #${s.palette.floor.toString(16)};display:grid;align-content:start;gap:8px`;
    card.innerHTML = `<small>${s.setting} · ${RATING_NAME[s.grade]}</small><strong style="font:italic 1000 22px/1 var(--title);text-transform:uppercase">${s.name}</strong><span style="font-weight:500">${s.about}</span>`;
    card.onclick = () => desk.ride({ kind: 'signature', trail: s.id, condition: s.condition, ...(s.id === 'avalanche' ? { season: 'winter' } : {}) });
    grid.append(card);
  }
  return panel;
}
