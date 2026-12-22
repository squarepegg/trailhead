import * as THREE from 'three';
import type { Course } from './course.ts';
import { hash01, type Surface } from './ink.ts';
import { cedar, gold, props, red, steel, timber, white } from './park-life.ts';
import { ridingWidth, shoulderWidth } from './rush.ts';

const pink = 0xed286e, mint = 0x20c9b3;

// Local X follows the trail (or cable), Z points to its right.
function frame(base: THREE.Vector3, h: number) {
  const c = Math.cos(h), s = Math.sin(h);
  return (x: number, y: number, z = 0) => new THREE.Vector3(base.x + x * c - z * s, base.y + y, base.z + x * s + z * c);
}

function creek(course: Course, world: THREE.Group, at: Surface) {
  const xyz: number[] = [], rgb: number[] = [], indices: number[] = [];
  const tint = new THREE.Color();
  // Long, broken streaks across the cut, not along the direction of travel.
  // The water follows the bed survey, never the surface of the bridge.
  for (let row = 0; row <= 24; row++) {
    const d = (row - 12) * 1.5;
    for (let col = 0; col <= 48; col++) {
      const i = xyz.length / 3;
      const riffle = hash01(i + 731);
      const x = 627 + col * 22 / 48 + .22 * Math.sin(d * .75 + col * .41) + .14 * riffle;
      const [a, , b] = at(x, d);
      const crest = col % 7 === 1 && riffle > .24 || riffle > .957;
      const fall = Math.max(0, Math.abs(d) - 12);
      xyz.push(a, course.ground.line(x) - 2.55 + (crest ? .14 : .05 * riffle) - fall * fall, b);
      const foam = crest || fall > 0 || col < 2 || col > 46;
      tint.setHex(foam ? 0xd6efee : 0x0e879a).multiplyScalar(.62 + .45 * riffle).toArray(rgb, i * 3);
      if (row && col) indices.push(i - 50, i, i - 49, i - 50, i - 1, i);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const water = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide, roughness: .35 }));
  water.receiveShadow = water.userData.inkNoHull = true;
  world.add(water);
}

function chairlift(course: Course, world: THREE.Group, at: Surface) {
  const { box, rail, draw } = props();
  // Cantilever both carriers from the uphill side. Nothing comes down on
  // the switchback, including where it crosses beneath the return chairs.
  const tower = (x: number) => {
    const foot = new THREE.Vector3(...at(x, -11));
    const head = foot.clone().setY(Math.max(foot.y, course.ground.line(x), at(x, 5)[1]) + 13);
    const h = course.plan.at(x).h, p = frame(head, h);
    rail(foot, head, .72, steel);
    box(foot.setY(foot.y + 1), 1.22, 2.8, 1.22, gold, h);
    box(p(0, -.42, 7), .86, .66, 16, steel, h);
    rail(p(0, -5), p(0, -.58, 12), .38, steel);
    for (const d of [8, 14]) box(p(0, 0, d), 3, .46, .8, gold, h);
    return p;
  };
  const upper = tower(826), lower = tower(896);
  for (const side of [-1, 1]) {
    const d = 11 + 3 * side;
    const a = upper(0, .24, d), b = lower(0, .24, d);
    const h = Math.atan2(b.z - a.z, b.x - a.x);
    const cable = (t: number) => {
      const p = new THREE.Vector3().lerpVectors(a, b, t);
      p.y -= 4 * t * (1 - t);
      return p;
    };
    let prev = a;
    for (let i = 1; i <= 20; i++) {
      const next = cable(i / 20);
      rail(prev, next, .095, steel);
      prev = next;
      if (i % 4 !== (side > 0 ? 1 : 3)) continue;
      const p = frame(next, h);
      rail(p(0, 0), p(0, -1.1), .13, steel);
      for (const z of [-1.45, 1.45]) {
        rail(p(0, -1), p(0, -1.47, z), .1, steel);
        rail(p(0, -1.47, z), p(0, -2.92, z), .1, steel);
      }
      box(p(0, -2.92), .94, .2, 3.08, steel, h);
      box(p(side * .42, -2.46), .15, .85, 3.08, side > 0 ? pink : gold, h);
      box(p(-side * .42, -2.49), .09, .09, 3.08, steel, h);
    }
  }
  draw(world);
}

function village(course: Course, world: THREE.Group, at: Surface) {
  const { box, rail, draw } = props();
  const roofs: number[] = [];
  const jackets = [mint, gold, red, 0x3888dc, pink, white, 0x8748c9];
  const point = (x: number, d: number, up = 0) => {
    const [a, y, b] = at(x, d);
    return new THREE.Vector3(a, y + up, b);
  };
  const fence = (x: number, side: number) => side * (ridingWidth(course.plan.turn(x), side, x, course.trail)
    + shoulderWidth(x, side, course.trail) + 1.1);

  function cabin(x: number, side: number, paint: number) {
    const h = course.plan.at(x).h;
    const p = frame(point(x, fence(x, side) + side * 7, .7), h);
    box(p(0, -1.7), 7.8, 3.5, 6.4, timber, h);
    box(p(0, 2.35), 7.9, 4.7, 6.5, paint, h);
    box(p(0, 4.56), 8.1, .28, 6.8, cedar, h);
    box(p(-4, 1.34), .15, 2.7, 1.3, timber, h);
    for (const s of [-1, 1]) {
      box(p(-4, 2.2, s * 2.12), .14, 1.7, 1.4, 0xffce79, h);
      box(p(-4.1, 2.2, s * 2.12), .11, 1.8, .1, timber, h);
      box(p(s * 2, 2.2, -side * 3.27), 2.6, 1.7, .14, 0xffce79, h);
      box(p(s * 2, 2.2, -side * 3.36), .12, 1.8, .11, timber, h);
      // Two overhanging roof planes and closed gable ends.
      const a = p(-4.5, 4.4, s * 3.9), b = p(4.5, 4.4, s * 3.9);
      const c = p(-4.5, 7), d = p(4.5, 7);
      const g = s * 3.95;
      for (const v of [a, b, c, b, d, c, p(g, 4.7, -3.45), p(g, 4.7, 3.45), p(g, 7)]) roofs.push(v.x, v.y, v.z);
      rail(a, c, .22, white);
    }
    box(p(1.9, 6, side * 1.8), .8, 2.8, .83, timber, h);
  }

  for (const side of [-1, 1]) {
    for (let i = 0; i < 7; i++) cabin(2336 + 25 * i + (side > 0 ? 9 : 0), side, jackets[(i + side + 1) % jackets.length]!);
    let prev = point(2330, fence(2330, side), 1);
    for (let i = 0; i <= 68; i++) {
      const x = 2330 + i * 2.5, d = fence(x, side);
      const top = point(x, d, 1);
      rail(point(x, d, -.35), top, .15, steel);
      if (i) rail(prev, top, .22, i % 4 < 2 ? pink : white);
      prev = top;
      if (i % 8 === 0) {
        const h = course.plan.at(x).h;
        rail(top, point(x, d, 5.1), .08, steel);
        box(point(x, d + side * .58, 3.84), .06, 2.5, 1.12, i % 16 ? pink : gold, h);
      }
      if (!i || i % 5 === 0) continue;
      const seed = x + side * 37;
      const station = x - .65 - hash01(seed);
      const h = course.plan.at(station).h;
      const p = frame(point(station, fence(station, side) + side * (.85 + .65 * hash01(seed + 1))), h);
      const coat = jackets[Math.floor(hash01(seed + 2) * jackets.length)]!;
      const y = 1.04 + .26 * hash01(seed + 3);
      box(p(0, y), .52, .73, .37, coat, h);
      box(p(0, y + .54), .34, .37, .34, i % 3 ? 0xe1a071 : 0x905335, h);
      box(p(0, y + .73, -side * .05), .42, .15, .49, coat, h);
      for (const s of [-1, 1]) {
        rail(p(s * .13, y - .3), p(s * .2, -.14), .17, steel);
        rail(p(s * .23, y + .24), p(s * .49, y + (i % 3 === s + 1 ? -.2 : .85), -side * .29), .14, coat);
      }
    }
  }
  draw(world);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(roofs, 3));
  geometry.computeVertexNormals();
  const roof = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: steel, side: THREE.DoubleSide }));
  roof.castShadow = roof.receiveShadow = true;
  world.add(roof);
}

export function riotLandmarks(course: Course, world: THREE.Group, at: Surface): void {
  creek(course, world, at);
  chairlift(course, world, at);
  village(course, world, at);
}
