import * as THREE from 'three';
import type { Course } from './course.ts';
import { hash01, type Surface } from './ink.ts';
import { exposure } from './rush.ts';

/** Three paper cut-outs, from snow fields to the dark tree line. Duplicate
 * the edges of each face so a sunlit spur can meet a blue face sharply. */
export function coastRange() {
  const vertices: number[] = [], colors: number[] = [];
  const tint = new THREE.Color();
  const point = (angle: number, r: number, y: number, color: number) => {
    vertices.push(r * Math.cos(angle), y, r * Math.sin(angle));
    tint.setHex(color);
    colors.push(tint.r, tint.g, tint.b);
  };
  for (const layer of [0, 1, 2]) {
    const radius = 1050 - layer * 230;
    const count = layer === 2 ? 960 : 320;
    const step = 2 * Math.PI / count;
    const peak = (i: number) => {
      const a = i * step;
      const tooth = Math.abs(Math.sin(11 * a + 1.2 * Math.sin(5 * a)));
      if (layer === 0) return 310 - 145 * tooth + 74 * Math.cos(7 * a) + 52 * hash01(i);
      if (layer === 1) return 82 + 60 * Math.sin(7 * a) + 36 * Math.cos(13 * a) + 29 * hash01(i);
      return -43 + 45 * Math.sin(4 * a) + 28 * Math.cos(9 * a) + 14 * hash01(i) + 9 * (i % 2);
    };
    const snow = (i: number, y: number) => layer ? y : Math.min(y, 131 + 76 * hash01(i + 41) + .19 * (y - 130));
    const foot = layer === 0 ? 0xd6e2e4 : layer === 1 ? 0xa8c7cc : 0x8cafbb;
    let y = peak(0), line = snow(0, y);
    for (let i = 1; i <= count; i++) {
      const a = (i - 1) * step, b = i * step;
      const top = peak(i % count), cap = snow(i % count, top);
      const sun = top > y;
      const rock = layer === 0 ? (sun ? 0xa2bfce : 0x7791ad) : layer === 1 ? (sun ? 0x7294a4 : 0x618598) : 0x3c6573;
      const ice = sun ? 0xfff8de : 0xc4dbed;
      // Snow runs diagonally down the face. Keep the same seam on both sides.
      const left = a + Math.min(1, (y - line) / 65) * step * .72;
      const right = b + Math.min(1, (top - cap) / 65) * step * .72;
      if (y > line || top > cap) {
        point(a, radius, y, ice); point(left, radius, line, ice); point(b, radius, top, ice);
        point(b, radius, top, ice); point(left, radius, line, ice); point(right, radius, cap, ice);
      }
      // Sweep the spurs across the face and dissolve them into valley haze
      // before the next silhouette. A vertical strip reads as a cliff wall.
      const footY = layer === 0 ? -20 : layer === 1 ? -160 : -790;
      const sweep = layer === 0 ? .098 : layer === 1 ? -.13 : 0;
      point(left, radius, line, rock); point(right, radius, cap, rock); point(a + sweep, radius, footY, foot);
      point(a + sweep, radius, footY, foot); point(right, radius, cap, rock); point(b + sweep, radius, footY, foot);
      if (layer < 2) {
        point(a + sweep, radius, footY, foot); point(b + sweep, radius, footY, foot); point(a + sweep, radius, -320, foot);
        point(a + sweep, radius, -320, foot); point(b + sweep, radius, footY, foot); point(b + sweep, radius, -320, foot);
      }
      y = top; line = cap;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const range = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
  range.userData.inkNoHull = true;
  return range;
}

export type District = {
  floor: number; shade: number; pine: number; sun: number; dirt: number;
  brush: number; tips: number; flowers?: number; spacing: number; alpine?: boolean;
};

// Palette changes stop at the shoulder: playable materials and pump gold
// retain their own colours, regardless of the vegetation beside them.
const rush: District = { floor: 0x77894a, shade: 0x183c3d, pine: 0x163938, sun: 0x56815a, dirt: 0xd68b4e,
  brush: 0x55733b, tips: 0xced658, spacing: 1.55 };
const districts: Record<string, District> = {
  'meadow-run': { floor: 0xacb64c, shade: 0x527e51, pine: 0x245858, sun: 0x78a755, dirt: 0xe9af69,
    brush: 0x83982e, tips: 0xffdc58, flowers: 0xfffaf1, spacing: .72 },
  'crank-it-up-rush': { floor: 0x959348, shade: 0x315745, pine: 0x233d39, sun: 0x8b9e46, dirt: 0xd49a62,
    brush: 0x768a37, tips: 0xe99332, flowers: 0xffae36, spacing: 1.05 },
  'b-line-rush': { floor: 0x478355, shade: 0x134541, pine: 0x123d3b, sun: 0x3c8860, dirt: 0xbd7844,
    brush: 0x19754c, tips: 0x9ae752, spacing: .85 },
  'dirt-merchant-rush': { floor: 0xae6739, shade: 0x69483c, pine: 0x2e4643, sun: 0x828044, dirt: 0xe2773f,
    brush: 0x956136, tips: 0xfec65f, spacing: 2.4 },
  deadfall: { floor: 0x37614e, shade: 0x102e36, pine: 0x112636, sun: 0x28625a, dirt: 0x995536,
    brush: 0x216253, tips: 0x86c861, spacing: .78 },
  'the-gauntlet': { floor: 0x707882, shade: 0x304661, pine: 0x173344, sun: 0x478084, dirt: 0xc29879,
    brush: 0x4c7682, tips: 0xb9d2cb, flowers: 0xa997ee, spacing: 2.8, alpine: true },
};

const regions: Record<string, string> = {
  summit: 'the-gauntlet', 'alpine-ridgeline': 'the-gauntlet', 'hidden-cliffs': 'the-gauntlet',
  'technical-forest': 'deadfall', 'fox-hollow': 'b-line-rush', 'north-shore': 'deadfall',
  'jump-park': 'dirt-merchant-rush', slopestyle: 'crank-it-up-rush', flow: 'meadow-run', 'lower-mountain': 'meadow-run',
  'fern-gully': 'meadow-run', airtime: 'crank-it-up-rush', 'split-cedar': 'b-line-rush',
  'high-wire': 'deadfall', 'talus-falls': 'the-gauntlet',
};

const timber: District = { floor: 0x496037, shade: 0x182d2b, pine: 0x103a35, sun: 0x529255, dirt: 0xc57a45,
  brush: 0x658c38, tips: 0xb7cb55, spacing: .85 };
const ridge: District = { floor: 0x817952, shade: 0x263849, pine: 0x194044, sun: 0x629889, dirt: 0xd9a36c,
  brush: 0x97954d, tips: 0xede1a5, spacing: 2.4, alpine: true };

export function district(course: Course): District {
  const { id, track } = course.trail!;
  const base = track?.natural ? (track.natural.terrain === 'ridge' ? ridge : timber) : districts[regions[id] ?? id] ?? rush;
  // Preserve local soil and evergreen shadows under the seasonal canopy.
  switch (course.activity?.season) {
    case 'autumn': return { ...base, floor: 0x987038, sun: 0xff9924, brush: 0xb0421f, tips: 0xffcb4b, flowers: 0xe55325 };
    case 'winter': return { ...base, dirt: 0x9da6b7, floor: 0x9eb2c2, shade: 0x385476, pine: 0x426074, sun: 0x92b0c6,
      brush: 0x517180, tips: 0xdfedf3, flowers: 0xfafaff, spacing: base.spacing * 2 };
    case 'spring': return { ...base, dirt: 0x885036, floor: 0x80a958, sun: 0x86bf58, brush: 0x498f42, tips: 0xcaee84, flowers: 0xff90ba };
    default: return base;
  }
}

/** Snowline, scrub, then dark timber on the summit-to-valley ride. */
export function alpineCover(course: Course, x: number): number {
  if (course.detour) return 1 - THREE.MathUtils.smoothstep(x, 231, 292);
  const terrain = course.trail?.track?.natural?.terrain;
  return terrain === 'summit' ? 1 - THREE.MathUtils.smoothstep(x / course.ground.length, .16, .81) : terrain === 'ridge' ? .71 : 0;
}

export type MountainBounds = (x: number, side: number) => number;

/** Stop each cut short of the next bench, including legs not yet streamed.
 * At lateral distance t the competing station is equidistant when
 * 2t (delta · normal) = |delta|². Sweep in world X, not course order:
 * another leg can be hundreds of profile metres away, but just below us. */
export function mountainBounds({ plan }: Course): MountainBounds {
  const radius = 16, count = Math.ceil(plan.length) + 1;
  const points = Array.from({ length: count }, (_, i) => ({ ...plan.at(i), i }));
  points.sort((a, b) => a.x - b.x);
  const limits = new Float32Array(points.length * 2).fill(radius);
  let first = 0;
  for (const p of points) {
    while (points[first]!.x < p.x - 2 * radius) first++;
    const nx = -Math.sin(p.h), nz = Math.cos(p.h);
    for (let j = first; j < points.length; j++) {
      const q = points[j]!;
      const dx = q.x - p.x, dz = q.z - p.z;
      if (dx > 2 * radius) break;
      if (Math.abs(dz) > 2 * radius || Math.abs(p.i - q.i) < 2) continue;
      const projection = dx * nx + dz * nz;
      const index = 2 * p.i + Number(projection > 0);
      const distance = .46 * (dx * dx + dz * dz);
      if (distance < limits[index]! * Math.abs(projection)) limits[index] = distance / Math.abs(projection);
    }
  }
  return (x: number, side: number) => {
    const i = THREE.MathUtils.clamp(Math.floor(x), 0, count - 2);
    const j = i * 2 + Number(side > 0);
    return THREE.MathUtils.lerp(limits[j]!, limits[j + 2]!, THREE.MathUtils.clamp(x - i, 0, 1));
  };
}

/** One continuous valley under the gaps between spurs. The fall line is
 * world X: take the lowest shelf in each contour, then limit the uphill
 * rise before adding facets. It must stay below *both* legs of a reversal. */
export function mountainValley({ plan, ground }: Course) {
  const step = 12, margin = 14;
  const columns = Math.ceil(plan.at(plan.length).x / step) + 2 * margin + 1;
  const heights = new Float32Array(columns).fill(Infinity);
  let left = 0, right = 0;
  for (let x = 0; x <= plan.length; x += step / 2) {
    const p = plan.at(x);
    const i = margin + Math.round(p.x / step);
    heights[i] = Math.min(heights[i]!, ground.height(x) - 35);
    left = Math.min(left, p.z);
    right = Math.max(right, p.z);
  }
  for (let i = 1; i < columns; i++) heights[i] = Math.min(heights[i]!, heights[i - 1]! - .16 * step);
  for (let i = columns - 2; i >= 0; i--) heights[i] = Math.min(heights[i]!, heights[i + 1]! + step);
  const rows = Math.ceil((right - left) / step) + 2 * margin;
  const geo = new THREE.PlaneGeometry((columns - 1) * step, rows * step, columns - 1, rows).rotateX(-Math.PI / 2)
    .translate(((columns - 1) / 2 - margin) * step, 0, (right + left) / 2);
  const pos = geo.getAttribute('position');
  const colors = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
  const shade = new THREE.Color(0x24444c), mist = new THREE.Color(0x72958a), tint = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const spur = .5 + .22 * Math.sin(pos.getZ(i) * .081 + pos.getX(i) * .034) + .54 * (hash01(i) - .5);
    pos.setY(i, heights[i % columns]! + 13 * (spur - .5));
    tint.copy(shade).lerp(mist, spur);
    colors.setXYZ(i, tint.r, tint.g, tint.b);
  }
  geo.setAttribute('color', colors);
  geo.computeVertexNormals();
  const basin = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  basin.userData.inkNoHull = true;
  return basin;
}

/** One two-sided batch of folded leaves and flower spikes. Cluster by
 * station rather than planting equally spaced rows on both shoulders. */
export function undergrowth(course: Course, at: Surface, shoulder: number) {
  const palette = district(course);
  const { ground, trail } = course;
  const vertices: number[] = [], colors: number[] = [];
  const root = new THREE.Color(palette.brush).multiplyScalar(.35), tip = new THREE.Color(palette.tips);
  const bud = new THREE.Color(palette.flowers);
  const mid = new THREE.Color(palette.brush);
  const paint = (x: number, y: number, z: number, c: THREE.Color) => {
    vertices.push(x, y, z);
    colors.push(c.r, c.g, c.b);
  };
  for (let i = 0; i < 8; i++) {
    const a = 2.4 * i, x = Math.cos(a), z = Math.sin(a), h = .33 + .32 * hash01(i + 1);
    const width = palette.flowers ? .055 : .12;
    const leaf = (side: number) => paint(.24 * x + side * z * width, .64 * h, .24 * z - side * x * width, mid);
    paint(0, -.06, 0, root); leaf(-1); leaf(1);
    leaf(1); leaf(-1); paint(.53 * x, h, .53 * z, tip);
    if (palette.flowers && i % 2) {
      paint(.45 * x, h - .05, .45 * z, tip);
      paint(.54 * x - .09 * z, h + .05, .54 * z + .09 * x, bud);
      paint(.54 * x + .09 * z, h + .09, .54 * z - .09 * x, bud);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const batch = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    3 * Math.ceil(ground.length / palette.spacing));
  const part = new THREE.Object3D();
  let n = 0;
  for (let x = 18; x < ground.length - 25; x += palette.spacing) {
    if (exposure(x, trail) || ground.pits.some(p => x > p.x0 - 3 && x < p.x1 + 3)) continue;
    const side = hash01(x * 7) > .5 ? 1 : -1;
    for (let j = 0; j < 3; j++) {
      const seed = 31 * x + j, q = hash01(seed);
      const d = shoulder + .58 + 2.8 * q * q;
      part.position.set(...at(x + hash01(seed + 91) * 1.4, d * side));
      part.rotation.y = seed;
      part.scale.setScalar(.44 + .64 * hash01(seed + 49) + .46 * q);
      part.updateMatrix();
      batch.setMatrixAt(n++, part.matrix);
    }
  }
  batch.count = n;
  batch.receiveShadow = true;
  batch.userData.inkNoHull = true;
  return batch;
}
