import * as THREE from 'three';
import type { Course } from './course.ts';
import { FORKS } from './forks.ts';
import { hash01, type Surface } from './ink.ts';
import { alpineCover, district, type District, type MountainBounds } from './landscape.ts';
import { hasCanyonOutpost } from './lift-scenery.ts';
import { isHairpin } from './plan.ts';
import { riotLandmarks } from './riot-landmarks.ts';
import { cliffSide, treadAt } from './tread.ts';
import type { Run } from './run.ts';
import { ridingWidth } from './rush.ts';
import { rockWidth, wildCenter, wildLift, type WildSpan } from './wild.ts';

// Four sections each way cover even the clear-day fog, including the view
// back up a switchback. Keep the meshes (and their ink materials) mounted:
// a rewind, a restart and a long seek just replace their geometry.
const SECTION = 96, REACH = 4;
type Point = [number, number, number];
type Rocker = {
  board: WildSpan;
  tilt: number;
  rows: { x: number; first: number; base: number[] }[];
};

// Reserve the right bench through each split and 20 m past both ends.
// Allow another 4 m for the crown and deadfall placed downstream of a tree.
function riotCover(x: number, side: number) {
  if (side > 0 && (x >= 21 && x <= 256 || x >= 826 && x <= 1124 || x >= 1646 && x <= 2004)) return 0;
  if (x < 295) return 0;
  if (x < 575) return .55 + .45 * THREE.MathUtils.smoothstep(x, 295, 318);
  if (x < 810) return x >= 621 && x <= 655 ? 0 : .46;
  if (x < 1150) return 0; // chairlift clearing
  if (x < 1450) return .82 + .14 * Math.sin(x * .069);
  if (x < 1660) return .24;
  if (x < 2020) return x >= 1821 && x <= 1872 ? 0 : .35;
  if (x < 2290) return 1 - THREE.MathUtils.smoothstep(x, 2260, 2290);
  return 0; // village and run-out
}

/** One indexed batch per section, not a draw per plank, prop or stone. */
class Features {
  readonly #at: Surface;
  readonly #pos: number[] = [];
  readonly #color: number[] = [];
  readonly #index: number[] = [];
  readonly #paint = new THREE.Color();
  readonly rockers: Rocker[] = [];

  constructor(at: Surface) {
    this.#at = at;
  }

  #point(p: Point, lift: number, color: number, shade = 1) {
    this.#pos.push(p[0], p[1] + lift, p[2]);
    const c = this.#paint.setHex(color);
    this.#color.push(c.r * shade, c.g * shade, c.b * shade);
  }

  // Join matching intervals on successive cross-sections.
  #strip(a: number, b: number, count: number) {
    for (let i = 0; i < count; i++, a++, b++) this.#index.push(a, a + 1, b, b, a + 1, b + 1);
  }

  // Painted approach arrows lie flat on the actual dirt. Follow the entry
  // tangent of a curved skinny, rather than aiming at its midpoint.
  approach(o: WildSpan) {
    const slope = (wildCenter(o, o.x0 + .5) - o.d) * 2;
    const paint = o.kind === 'launch' || o.kind === 'drop' ? 0xffbc28 : 0xa5fff1;
    const w = Math.min(.45, o.half);
    for (const x of [o.x0 - 3, o.x0 - 1.6]) {
      const a = this.#pos.length / 3;
      for (const dx of [0, .16]) for (let j = -1; j <= 1; j++) {
        const station = x + dx - Math.abs(j) * .34;
        this.#point(this.#at(station, o.d + slope * (station - o.x0) + w * j), .024, paint);
      }
      this.#strip(a, a + 3, 2);
    }
  }

  // A pair of chevrons on the outside dirt can be seen before the rider
  // gets close enough to read the board beyond the wide rough shoulder.
  corner(x: number, dir: number, width: number) {
    const d = -dir * (width - .62);
    for (const dx of [-14, -10]) {
      const a = this.#pos.length / 3;
      for (const offset of [-.12, .12]) for (let j = -1; j <= 1; j++) {
        this.#point(this.#at(x + dx + j * .54, d + dir * (offset + (j ? -.21 : .21))), .022, 0xffd84a);
      }
      this.#strip(a, a + 3, 2);
    }
  }

  // A whitewater ribbon down the far side of the cut, well off the tread.
  cascade(x0: number, x1: number, d: number) {
    const start = this.#pos.length / 3;
    for (let x = x0; x <= x1; x++) {
      const centre = d + .6 * Math.sin(x * .17);
      const foam = hash01(x) > .76;
      for (let j = -2; j <= 2; j++) {
        const edge = Math.abs(j) === 2;
        this.#point(this.#at(x, centre + j * .52), edge ? .08 : .32,
          edge || foam ? 0xd4f5ef : j === 0 ? 0x408ea4 : 0x71ced4);
      }
      const row = this.#pos.length / 3 - 5;
      if (row > start) this.#strip(row - 5, row, 4);
    }
  }

  // Pebbles break up the tread in relief without disguising obstacles.
  // Only the full-size boulders and roots have a rideable collision profile.
  scree(course: Course, start: number, end: number) {
    const { trail, plan } = course;
    const { width } = trail!.track!;
    for (let i = start; i < end; i++) {
      const tread = treadAt(i, 0, plan.turn(i), trail, course.event);
      const gravel = tread === 'marbles', loose = tread === 'blown';
      const count = gravel ? 16 : loose ? 9 : 3;
      for (let j = 0; j < count; j++) {
        const seed = i * 23 + j;
        const x = i + hash01(seed + .3);
        if (x >= end) continue;
        const side = j % 2 ? -1 : 1;
        const d = side * (gravel || loose ? width * hash01(seed) : width + .1 + .22 * hash01(seed));
        const size = .017 + .058 * hash01(seed + .5) ** 2;
        const color = loose ? 0xa7663d : hash01(seed + .6) > .45 ? 0xcac3b1 : 0x58616a;
        const a = this.#pos.length / 3;
        this.#point(this.#at(x + size, d), -.009, color, .73);
        this.#point(this.#at(x, d - size * .88), -.009, color, .46);
        this.#point(this.#at(x - size, d + size * .34), -.009, color, .84);
        this.#point(this.#at(x + size * .32, d + size), -.009, color, .67);
        this.#point(this.#at(x, d), .009 + size * .39, color, 1.17);
        for (let k = 0; k < 4; k++) this.#index.push(a + k, a + (k + 1) % 4, a + 4);
      }
    }
  }

  // A moss-covered cobble or a snapped, partly buried log. Keep both ends
  // in the owning section and on the same bench as the neighbouring fir.
  deadfall(course: Course, x: number, d: number, seed: number, end: number, reach: MountainBounds) {
    const { plan, trail } = course;
    const side = Math.sign(d);
    const log = hash01(seed + .36) < .32;
    const length = log ? 1.2 + 1.3 * hash01(seed + .41) : .5 + .6 * hash01(seed + .41);
    const radius = log ? .14 : length * .37;
    x += .8;
    if (x + length >= end) return;
    const drift = side * hash01(seed + .48) * (log ? .9 : .2);
    for (let j = 0; j <= 4; j++) {
      const station = x + length * j / 4;
      const offset = Math.abs(d + drift * j / 4);
      if (cliffSide(station, trail) === side || offset + radius + .35 > reach(station, side)) return;
      if (offset - radius < ridingWidth(plan.turn(station), side, station, trail) + trail!.track!.shoulder + .95) return;
    }
    if (!log) {
      const a = this.#pos.length / 3;
      for (let j = 0; j < 6; j++) {
        const angle = j * Math.PI / 3;
        const u = .5 + .5 * Math.cos(angle);
        this.#point(this.#at(x + length * u, d + drift * u + radius * Math.sin(angle)), -.06, 0x484d46);
      }
      this.#point(this.#at(x + length * .43, d + drift * .5), radius * .94, 0x87944b);
      for (let j = 0; j < 6; j++) this.#index.push(a + j, a + (j + 1) % 6, a + 6);
      return;
    }
    // Ragged end grain facing uphill; the bark follows the fall of the ground.
    const first = this.#pos.length / 3;
    for (let j = 0; j <= 2; j++) {
      for (let k = 0; k <= 6; k++) {
        const angle = k * Math.PI / 3;
        const u = j ? j / 2 : .12 * hash01(seed + k % 6 + .66);
        const p = this.#at(x + length * u, d + drift * u + radius * Math.cos(angle));
        this.#point(p, radius * (.6 + Math.sin(angle)), k === 2 ? 0x687337 : 0x583925, k % 2 ? .78 : 1);
      }
      if (j) this.#strip(first + 7 * (j - 1), first + 7 * j, 6);
    }
    this.#point(this.#at(x, d), radius * .6, 0xe2ad70);
    for (let k = 0; k < 6; k++) this.#index.push(first + k, first + k + 1, first + 21);
  }

  log(o: WildSpan) {
    for (let j = 0; j <= 12; j++) {
      const x = o.x0 + j * (o.x1 - o.x0) / 12;
      const first = this.#pos.length / 3;
      for (const sign of [-1, 1]) {
        const d = o.d + sign * o.half;
        const p = this.#at(x, d);
        const lift = wildLift(o, x, d);
        this.#point(p, sign < 0 ? -.03 : lift, 0xedb978);
        this.#point(p, lift, j % 4 === 0 ? 0x47332a : 0x83523b);
        this.#point(p, sign > 0 ? -.03 : lift, 0xedb978);
      }
      if (j) this.#strip(first - 6, first, 5);
    }
  }

  // Cut a second shelf out of the valley. At the mouths only draw the
  // exposed part of the shelf so the main line stays readable on approach.
  forks(course: Course, start: number, end: number) {
    const { plan, ground, trail } = course.detour!;
    for (const f of FORKS) {
      const lo = Math.max(start, f.x0), hi = Math.min(end, f.x1);
      if (lo >= hi) continue;
      const step = f.wood ? .25 : .5;
      for (let x = lo; x < hi; x += step) {
        const a = this.#pos.length / 3;
        const grain = .79 + .36 * hash01(17 * x);
        const soil = f.wood ? x % 1 === 0 ? 0x804c31 : 0xc18b51 : 0xa77854;
        for (const s of [x, x + step]) {
          const p = plan.at(s), main = course.plan.at(s);
          const sep = Math.hypot(p.x - main.x, p.z - main.z);
          const h = ground.height(s) + .035;
          const left = Math.max(-ridingWidth(plan.turn(s), -1, s, trail) - .27, .62 - sep);
          const right = ridingWidth(plan.turn(s), 1, s, trail) + .27;
          const at = (d: number): Point => [p.x - Math.sin(p.h) * d, h, p.z + Math.cos(p.h) * d];
          // Break the shelf into a weathered lip, talus slope and deep
          // apron, keeping the inside toe clear of the other riding line.
          const shoulder = (side: number, bottom: boolean) => {
            const d = side < 0 ? left : right;
            const rock = .5 + .28 * Math.sin(s * .74) + .22 * Math.cos(s * 2.3);
            const room = side > 0 ? 1 : Math.min(1, Math.max(0, (sep - 5) / 11));
            const wide = f.wood ? 0 : room * side;
            const near = at(d + wide * (.74 + rock));
            const mid = at(d + wide * (3.1 + 1.7 * rock));
            const foot = at(d + wide * (7 + rock));
            if (bottom) {
              this.#point(foot, f.wood ? -.27 : -Math.min(65, sep * 5), 0x344551);
              this.#point(mid, f.wood ? -.18 : -8 - 3 * rock, 0x74655d);
              this.#point(near, f.wood ? -.1 : -.5 - rock, 0x978873);
              this.#point(at(d), 0, 0x59412e);
            } else {
              this.#point(at(d), 0, 0x59412e);
              this.#point(near, f.wood ? -.1 : -.5 - rock, 0x978873);
              this.#point(mid, f.wood ? -.18 : -8 - 3 * rock, 0x74655d);
              this.#point(foot, f.wood ? -.27 : -Math.min(65, sep * 5), 0x344551);
            }
          };
          shoulder(-1, true);
          this.#point(at(left), 0, 0x53eee1);
          this.#point(at(left + .078), 0, 0x53eee1);
          this.#point(at(left + .078), 0, soil, grain);
          this.#point(at(right - .078), 0, soil, grain);
          this.#point(at(right - .078), 0, 0x53eee1);
          this.#point(at(right), 0, 0x53eee1);
          shoulder(1, false);
        }
        this.#strip(a, a + 14, 3);
        for (let k = 4; k < 10; k += 2) this.#strip(a + k, a + 14 + k, 1);
        this.#strip(a + 10, a + 24, 3);
        if (f.wood && x % 5 === 0) {
          const bent = (s: number, d: number, drop: number): Point => {
            const p = plan.at(s);
            return [p.x - Math.sin(p.h) * d, ground.height(s) - drop, p.z + Math.cos(p.h) * d];
          };
          for (const d of [-1, 1]) {
            this.#timber(bent(x, d, 80), bent(x, d, .04), .16, 0x593a2d);
            this.#timber(bent(x, d, .21), bent(x + 5, d, 4.6), .09, 0x83543d);
            this.#timber(bent(x, d, 5), bent(x + 5, d, .21), .09, 0x83543d);
          }
        }
      }
    }
  }

  rock(o: WildSpan, natural: boolean) {
    const launch = o.kind === 'launch';
    // Concentrate vertices at the near-vertical sides of the rounded stones.
    // The kicker has a full-width takeoff, crest at 3/4 and steep back face.
    const sides = launch ? [-1, -.86, -.72, 0, .72, .86, 1] : [-1, -.96, -.78, -.45, 0, .45, .78, .96, 1];
    const steps = launch ? 16 : 8;
    const width = sides.length + (launch ? 2 : 0);
    for (let i = 0; i <= steps; i++) {
      const u = i / steps, x = THREE.MathUtils.lerp(o.x0, o.x1, u);
      const center = wildCenter(o, x);
      const a = this.#pos.length / 3;
      if (launch) this.#point(this.#at(x, center - o.half), -.05, 0x232a35);
      const half = launch ? o.half : rockWidth(o, u);
      for (const side of sides) {
        const d = center + half * side;
        const edge = Math.abs(side);
        const vein = !launch && Math.abs(side + .6 - u) < .11;
        const gold = !natural && launch && (u === .75 || (edge === .86 && u < .75));
        const paint = gold ? 0xffbd29 : vein ? 0xe0ebea : edge > .9 || u > .75 ? 0x344353 : 0x92a5ae;
        this.#point(this.#at(x, d), wildLift(o, x, d), paint, .69 + .51 * hash01(x * 37 + side));
      }
      if (launch) this.#point(this.#at(x, center + o.half), -.05, 0x232a35);
      if (i) this.#strip(a - width, a, width - 1);
    }
  }

  // The two ends of a square timber can have different offsets; this also
  // makes the diagonals under a bridge and the A frames under the pivot.
  #timber(foot: Point, top: Point, size: number, color: number) {
    const a = this.#pos.length / 3;
    for (const p of [foot, top]) {
      for (let j = 0; j <= 4; j++) {
        const dx = j === 1 || j === 2 ? size : -size;
        const dz = j === 2 || j === 3 ? size : -size;
        this.#point([p[0] + dx, p[1], p[2] + dz], 0, color, j % 2 ? .64 : 1);
      }
    }
    this.#strip(a, a + 5, 4);
  }

  deck(o: WildSpan) {
    const length = o.x1 - o.x0;
    const count = 2 * Math.ceil(length / .53);
    const saw = o.kind === 'seesaw';
    const rocker: Rocker | undefined = saw ? { board: o, tilt: 0, rows: [] } : undefined;
    if (rocker) this.rockers.push(rocker);
    const edge = saw ? 0x49d5d3 : o.kind === 'drop' ? 0xf77a24 : 0xffdf91;
    for (let i = 0; i < count; i++) {
      const pivot = saw && Math.abs(i + .5 - count / 2) < 1;
      const end = i < 2 || i >= count - 2;
      const wood = pivot ? 0x20333e : end ? 0xffb131 : i % 4 === 0 ? 0x976344 : 0xcf8850;
      const grain = .78 + .43 * hash01(o.x0 + i * 3.1);
      const a = this.#pos.length / 3;
      for (let j = i; j <= i + 1; j++) {
        const x = THREE.MathUtils.lerp(o.x0, o.x1, j / count);
        const d = wildCenter(o, x);
        const y = wildLift(o, x, d);
        const first = this.#pos.length / 3;
        // Duplicate each edge so the painted guide, timber and dark vertical
        // fascia meet crisply, including through a bend or a moving ramp.
        for (const sign of [-1, 1]) {
          const outer = this.#at(x, d + sign * o.half);
          const inner = this.#at(x, d + sign * (o.half - .055));
          if (sign < 0) {
            this.#point(outer, y - .135, 0x342531);
            this.#point(outer, y, 0x784429);
            this.#point(outer, y, edge);
            this.#point(inner, y, edge);
            this.#point(inner, y, wood, grain);
          } else {
            this.#point(inner, y, wood, grain);
            this.#point(inner, y, edge);
            this.#point(outer, y, edge);
            this.#point(outer, y, 0x784429);
            this.#point(outer, y - .135, 0x342531);
          }
        }
        if (rocker) {
          const base: number[] = [];
          for (let v = first; v < first + 10; v++) base.push(this.#pos[v * 3 + 1]! - y);
          rocker.rows.push({ x, first, base });
        }
      }
      for (let k = 0; k < 10; k += 2) this.#strip(a + k, a + 10 + k, 1);
      this.#index.push(a, a + 10, a + 9, a + 9, a + 10, a + 19);
      if (i === count - 1 && o.kind === 'drop') this.#index.push(a + 10, a + 11, a + 19, a + 19, a + 11, a + 18);
    }

    const bents = saw ? 1 : Math.ceil(length / 2.3);
    for (let j = 0; j < bents; j++) {
      const x = o.x0 + length * (j + .5) / bents;
      const center = wildCenter(o, x);
      const height = wildLift(o, x, center);
      if (height < .18) continue;
      for (const sign of [-1, 1]) {
        const d = center + sign * o.half * .69;
        const top = this.#at(x, d);
        top[1] += height - .08;
        if (saw) {
          this.#timber(this.#at(x - .55, d), top, .075, 0x375365);
          this.#timber(this.#at(x + .55, d), top, .075, 0x375365);
        } else {
          const foot = this.#at(x, d);
          if (o.suspended) foot[1] -= 3.3;
          this.#timber(foot, top, .071, 0x71432a);
          if (height > .36) this.#timber(this.#at(x, 2 * center - d), top, .038, 0xa77745);
        }
      }
    }
  }

  wall(x0: number, x1: number, side: number) {
    const count = Math.ceil((x1 - x0) / .4);
    // Twelve facets, with narrow painted edges and a racing line at 2.75 m.
    const offsets = [.62, .72, 1, 1.28, 1.56, 1.84, 2.12, 2.4, 2.68, 2.82, 3.16, 3.5, 3.6];
    for (let i = 0; i < count; i++) {
      const wood = i % 2 ? 0xb76a39 : 0xdc9356;
      const grain = .84 + .3 * hash01(x0 + i * 3.1);
      const a = this.#pos.length / 3;
      for (let j = i; j <= i + 1; j++) {
        const x = THREE.MathUtils.lerp(x0, x1, j / count);
        for (let k = 0; k < offsets.length; k++) {
          const p = this.#at(x, side * offsets[k]!);
          // Split the vertices at paint boundaries so the colors don't bleed.
          if (k <= 1) this.#point(p, .04, 0xffbd26);
          if (k >= 1 && k <= 8) this.#point(p, .04, wood, grain);
          if (k === 8 || k === 9) this.#point(p, .04, 0x36f6ef);
          if (k >= 9 && k <= 11) this.#point(p, .04, wood, grain);
          if (k >= 11) this.#point(p, .04, 0xffbd26);
        }
      }
      const b = a + 17;
      this.#strip(a, b, 1);
      this.#strip(a + 2, b + 2, 7);
      this.#strip(a + 10, b + 10, 1);
      this.#strip(a + 12, b + 12, 2);
      this.#strip(a + 15, b + 15, 1);
    }

    // Seat the posts behind the lip, down to the unbanked trail elevation.
    const posts = Math.ceil((x1 - x0) / 2);
    for (let i = 0; i <= posts; i++) {
      const x = THREE.MathUtils.lerp(x0, x1, i / posts);
      const top = this.#at(x, side * 3.76);
      top[1] = this.#at(x, side * 3.6)[1] + .24;
      this.#timber([top[0], this.#at(x, 0)[1] - .2, top[2]], top, .095, 0x754227);
    }
  }

  geometry() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.#pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.#color, 3));
    geo.setIndex(this.#index);
    geo.computeVertexNormals();
    return geo;
  }
}

/** The collision cylinder keeps its surveyed radius up through handlebar
 * height. Only those trees get the bright two-tone trail-crew wraps. */
function fir(area: District, hazard: boolean) {
  const rings: [number, number, number][] = [[1, -1.3, 0x40312a], [1, .48, 0x78472f]];
  if (hazard) rings.push([1, .51, 0xff5523], [1, .72, 0xff5523], [1, .74, 0xfff4b0], [1, .91, 0xfff4b0],
    [1, .93, 0xf9381b], [1, 1.21, 0xf9381b], [1, 1.23, 0x633828]);
  rings.push([1, 1.9, 0x633828], [.76, 4.1, 0x38241d], [6.7, 3.6, area.shade], [2.4, 6.8, area.pine],
    [5.2, 6.3, area.shade], [1.7, 9, area.pine], [3.6, 8.5, area.pine], [0, 12, area.sun]);
  const geo = new THREE.LatheGeometry(rings.map(([r, y]) => new THREE.Vector2(r, y)), hazard ? 12 : 7);
  const pos = geo.getAttribute('position');
  const colors = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
  const color = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const [radius, , paint] = rings[i % rings.length]!;
    const noise = hash01(i);
    if (radius > 1) pos.setY(i, pos.getY(i) + noise - .5);
    color.setHex(paint).multiplyScalar(.78 + .5 * noise);
    colors.setXYZ(i, color.r, color.g, color.b);
  }
  geo.setAttribute('color', colors);
  geo.computeVertexNormals();
  return geo;
}

export function wildScenery(course: Course, world: THREE.Group, at: Surface, dirt: THREE.MeshStandardMaterial,
  terrain: (start: number, end: number) => THREE.BufferGeometry, reach?: MountainBounds) {
  const { ground, plan, trail } = course;
  const { obstacles } = trail!.wild!;
  const track = trail!.track!;
  const knife = trail!.id === 'knife-edge';
  const riot = trail!.id === 'riot';
  const tight = knife || riot;
  const descent = course.activity?.living?.descent;
  const outpost = hasCanyonOutpost(course);
  if (riot) riotLandmarks(course, world, at);
  const area = district(course);
  const wood = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
  const bark = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true });
  const rider = new THREE.Vector2();
  // A near miss can send the chase camera right through the trunk a moment
  // later. Clear only trees between the lens and rider, never the next gap.
  bark.onBeforeCompile = shader => {
    shader.uniforms.wildRider = { value: rider };
    shader.vertexShader = 'uniform vec2 wildRider;\n' + shader.vertexShader.replace('#include <project_vertex>', `
      #include <project_vertex>
      vec2 lens = cameraPosition.xz - wildRider;
      vec2 delta = instanceMatrix[3].xz - wildRider;
      float along = dot(delta, lens) / max(.001, dot(lens, lens));
      if (along > .04 && along < 1.18 && length(delta - along * lens) < .82) gl_Position = vec4(2.,2.,2.,1.);
    `);
  };
  const part = new THREE.Object3D();
  const trees = obstacles.filter(o => o.kind === 'tree');
  const trunks = new THREE.InstancedMesh(fir(area, true), bark, trees.length);
  trees.forEach(({ x, d, radius }, i) => {
    part.position.set(...at(x, d));
    part.scale.set(radius, 1, radius);
    part.rotation.y = x;
    part.updateMatrix();
    trunks.setMatrixAt(i, part.matrix);
  });
  trunks.castShadow = trunks.receiveShadow = trunks.userData.inkNoHull = true;
  world.add(trunks);

  const pine = fir(area, false);
  const slots = Array.from({ length: REACH * 2 + 1 }, () => {
    const floor = new THREE.Mesh(new THREE.BufferGeometry(), dirt);
    const features = new THREE.Mesh(new THREE.BufferGeometry(), wood);
    const forest = new THREE.InstancedMesh(pine, bark, SECTION); // four rows, one candidate per 4 m
    for (const m of [floor, features, forest]) {
      m.visible = false;
      m.receiveShadow = m.userData.inkNoHull = true;
      m.castShadow = m !== floor;
      world.add(m);
    }
    return { id: -1, floor, features, forest, rockers: [] as Rocker[] };
  });

  function populate(id: number, slot: typeof slots[number]) {
    const start = SECTION * id, end = Math.min(start + SECTION, ground.length);
    slot.id = id;
    slot.floor.geometry.dispose();
    // Carry the cut behind the start gate and beyond the final wheel.
    slot.floor.geometry = terrain(reach && !start ? -7 : start, reach && end === ground.length ? end + 12 : end);
    slot.floor.visible = true;
    const batch = new Features(at);
    if (course.detour) batch.forks(course, start, end);
    if (reach) batch.scree(course, start, end);
    for (const { x0, x1, side } of track.natural?.walls ?? []) {
      if (x0 >= start && x0 < end) batch.wall(x0, x1, side);
    }
    if (trail!.id === 'talus-falls') {
      for (const slab of track.slabs ?? []) {
        const lo = Math.max(start, slab.x0), hi = Math.min(end, slab.x1);
        if (lo < hi) batch.cascade(lo, hi, track.width + track.shoulder + 3.5);
      }
    }
    for (const turn of plan.turns) {
      if (turn.x0 < start || turn.x0 >= end || reach && !isHairpin(turn)) continue;
      batch.corner(turn.x0, Math.sign(turn.to - turn.from), track.width);
    }
    for (const o of obstacles) {
      if (o.kind === 'tree' || o.kind === 'camber' || o.x0 < start) continue;
      if (o.x0 >= end) break;
      if (o.kind !== 'rock' && !(reach && o.kind === 'launch')) batch.approach(o);
      if (o.kind === 'log') batch.log(o);
      else if (o.kind === 'rock' || o.kind === 'launch') batch.rock(o, !!reach);
      else batch.deck(o);
    }

    const forest = slot.forest;
    forest.count = 0;
    // Leave clearings in the forest. Check neighbouring stations too: an
    // inside trunk beyond the shoulder can otherwise land on the next turn.
    const clearance = track.width + track.shoulder + (reach ? .95 : 2);
    for (let i = 0; i < SECTION; i++) {
      const seed = start + i;
      const x = start + (i & ~3) + 4 * hash01(seed + 17);
      if (x >= end) continue;
      const side = i % 2 ? 1 : -1;
      if (outpost && side > 0 && x > ground.length - 38) continue;
      const density = riot ? riotCover(x, side) : knife ? x < 170 ? THREE.MathUtils.smoothstep(x, 155, 170)
        : x < 390 ? 1 - .72 * THREE.MathUtils.smoothstep(x, 380, 390)
        : x < 740 ? .28 : x < 1020 ? .62 : 1 : 0;
      if (riot && !density) continue;
      // Nothing grows in a repo's canyon, and nothing hides the landing you are falling towards.
      if (descent && ground.pits.some(p => x > p.x0 - 14 && x < p.x1 + 46)) continue;
      const alpine = reach && !tight ? alpineCover(course, x) : 0;
      const clearing = tight ? .95 - .91 * density + .08 * Math.sin(x * .13)
        : .2 + .19 * Math.sin(x * .044) + .93 * alpine;
      if (hash01(seed + 23) < clearing) continue;
      const turn = tight ? plan.turn(x) : 0;
      const keepOut = tight ? ridingWidth(turn, side, x, trail) + track.shoulder + .95 : clearance;
      // Leave the water side open; keep uphill trunks as vertical references.
      if (trail!.id === 'talus-falls' && side > 0 && ground.onRock(x)) continue;
      const room = reach ? reach(x, side) - keepOut - .65 : 0;
      if (reach && (room < .5 || cliffSide(x, trail) === side)) continue;
      const spread = hash01(seed + 103);
      const near = tight && !(i & 2);
      const offset = keepOut + (near ? Math.min(room, 3.8) * (1 - .8 * density) * spread ** 2
        : reach ? room * (.045 + .9 * spread ** 2) : (i & 2 ? 6 : 0) + (i & 2 ? 20 : 4) * spread);
      const d = offset * side;
      // Keep the sun on ground you have to read.
      if (track.natural?.relief?.some(f => x > f.x0 - 26 && x < f.x1 + 14) && offset < 12.5) continue;
      if ((tight ? turn : plan.turn(x)) * d > .8) continue;
      const p = at(x, d);
      let clear = true;
      for (let j = x - offset * 2; j <= x + offset * 2; j += 2) {
        const q = plan.at(j);
        const dx = p[0] - q.x, dz = p[2] - q.z;
        const distance2 = dx ** 2 + dz ** 2;
        let limit = keepOut;
        // The next station may have a wider built bank, or face the other way.
        if (riot || knife && distance2 < (clearance + 1.12) ** 2) {
          const lateral = dz * Math.cos(q.h) - dx * Math.sin(q.h);
          const edge = ridingWidth(plan.turn(j), lateral, j, trail);
          limit = Math.max(limit, edge + track.shoulder + .95);
        }
        if (distance2 < limit ** 2) {
          clear = false;
          break;
        }
      }
      if (!clear) continue;
      const oldGrowth = riot && x >= 295 && x < 575;
      const rocky = riot && x >= 2020 && x < 2290;
      const size = tight ? .64 + .53 * density + (.55 + .35 * density) * hash01(seed + 91)
        : (.71 + 1.09 * hash01(seed + 91)) * (1 - .62 * alpine);
      const radius = tight ? size * (.16 + .12 * hash01(seed + .79)) : .31 * size;
      part.position.set(...p);
      part.rotation.y = seed;
      part.scale.set(radius, oldGrowth ? size * 1.32 : rocky ? size * .81 : size, radius);
      part.updateMatrix();
      forest.setMatrixAt(forest.count++, part.matrix);
      if (near && reach && hash01(seed + .32) < (rocky ? .88 : .46) * density) {
        batch.deadfall(course, x, side * Math.max(offset, clearance + .4), seed, end, reach);
      }
    }
    slot.rockers = batch.rockers;
    slot.features.geometry.dispose();
    slot.features.geometry = batch.geometry();
    slot.features.visible = !!slot.features.geometry.index!.count;
    forest.visible = forest.count > 0;
    forest.instanceMatrix.needsUpdate = true;
    forest.computeBoundingSphere();
  }

  let current = -1;
  return (run: Run) => {
    const { x } = run.bike;
    const rush = run.rush!;
    const here = run.line.plan.at(x);
    rider.set(here.x - rush.offset * Math.sin(here.h), here.z + rush.offset * Math.cos(here.h));
    const section = Math.floor(x / SECTION);
    if (current !== section) {
      current = section;
      for (let i = section - REACH; i <= section + REACH; i++) {
        const slot = slots[(i % slots.length + slots.length) % slots.length]!;
        if (i < 0 || i * SECTION >= ground.length) {
          slot.id = -1;
          slot.floor.visible = slot.features.visible = slot.forest.visible = false;
          slot.rockers.length = 0;
        } else if (slot.id !== i) populate(i, slot);
      }
    }
    for (const slot of slots) {
      let changed = false;
      for (const rocker of slot.rockers) {
        const tilt = rush.wild!.tiltAt(rocker.board);
        if (tilt === rocker.tilt) continue;
        rocker.tilt = tilt;
        const pos = slot.features.geometry.getAttribute('position');
        for (const row of rocker.rows) {
          const lift = wildLift(rocker.board, row.x, wildCenter(rocker.board, row.x), tilt);
          for (let i = 0; i < row.base.length; i++) pos.setY(row.first + i, row.base[i]! + lift);
        }
        pos.needsUpdate = changed = true;
      }
      if (changed) {
        slot.features.geometry.computeVertexNormals();
        slot.features.geometry.computeBoundingSphere();
      }
    }
  };
}
