import * as THREE from 'three';
import type { Course } from './course.ts';
import { cedar, gold, props, steel, timber, white } from './park-life.ts';
import { freeExits, freeTrail, LANE, type Exit } from './traverse.ts';

type At = (x: number, d: number) => [number, number, number];
type Board = (w: number, h: number, paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) => THREE.Mesh;

/** Continue each track into the distance beyond the switch to the next survey.
 * The last 35 m of every profile are straight, with the same 4% run-out. */
function junction(course: Course, ways: readonly Exit[], world: THREE.Group) {
  const split = course.ground.length - 5;
  const vertices: number[] = [], colors: number[] = [], indices: number[] = [];
  const soil = new THREE.Color(0xbc8051), rut = new THREE.Color(0x724229);
  const moss = new THREE.Color(0x69783b), needles = new THREE.Color(0x3f5936);
  const columns = [-1, -.8, -.34, -.21, -.12, .18, .26, .37, .8, 1];
  const end = course.ground.height(split);
  const vertex = (x: number, z: number, y: number, color: THREE.Color) => {
    vertices.push(x, y, z);
    colors.push(color.r, color.g, color.b);
  };
  for (const way of ways) {
    for (let u = -34; u <= 28; u++) {
      const p = course.plan.at(split + u), cos = Math.cos(p.h), sin = Math.sin(p.h);
      const fade = THREE.MathUtils.smoothstep(u, -34, -13);
      const spread = Math.max(0, u - 5);
      const centre = way.side * LANE * (.5 + .5 * fade) + way.side * spread * .37;
      const half = ((way.hidden ? .49 : .75) + .025 * Math.sin(u)) * (way.side ? fade : 1);
      const y = end - .04 * u - .005 * spread * spread + .022;
      for (let j = 0; j < columns.length; j++) {
        const v = columns[j]!;
        const d = centre + v * half;
        const i = vertices.length / 3;
        const color = Math.abs(v) === 1 ? way.hidden ? needles : moss : j === 3 || j === 6 ? rut : soil;
        vertex(p.x - sin * d, p.z + cos * d, y, color);
        if (u > -34 && j) {
          const a = i - columns.length;
          indices.push(a - 1, a, i, a - 1, i, i - 1);
        }
      }
    }
  }
  // Fill the forest floor between the outgoing tracks past the surveyed dirt.
  for (let u = 5; u <= 28; u++) {
    const p = course.plan.at(split + u);
    const y = end - .04 * u - .005 * (u - 5) ** 2 - .1;
    const i = vertices.length / 3;
    for (const d of [-15, 15]) vertex(p.x - Math.sin(p.h) * d, p.z + Math.cos(p.h) * d, y, needles);
    if (u > 5) indices.push(i - 2, i - 1, i + 1, i - 2, i + 1, i);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const dirt = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }));
  dirt.receiveShadow = true;
  dirt.userData.inkNoHull = true;
  world.add(dirt);
}

/** Guideboards face the uphill approach. Unofficial lanes have only tyre marks
 * and a break in the cedars; they get their name once the rider drops in. */
export function traverseScenery(course: Course, at: At, board: Board, world: THREE.Group) {
  const id = course.trail!.id;
  if (!freeTrail(id)) return;
  const ways = freeExits(id);
  const { box, rail, bike, draw } = props();
  const { ground, plan } = course;
  const split = ground.length - 5;
  const point = (x: number, d: number, up: number) => {
    const p = plan.at(x);
    return new THREE.Vector3(p.x - Math.sin(p.h) * d, ground.height(x) + up, p.z + Math.cos(p.h) * d);
  };
  const sign = (x: number, d: number, up: number, width: number, title: string, color: string, side?: number) => {
    const face = board(width, width * .28, (ctx, w, h) => {
      ctx.fillStyle = '#142f32'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = color; ctx.fillRect(0, h * .88, w, h * .12);
      ctx.fillStyle = '#fff6db';
      const label = side === undefined ? 0 : h;
      if (side !== undefined) {
        ctx.save(); ctx.translate(h * .5, h * .44); ctx.rotate(side * Math.PI / 4);
        ctx.lineWidth = h * .085; ctx.strokeStyle = ctx.fillStyle;
        ctx.beginPath(); ctx.moveTo(0, h * .28); ctx.lineTo(0, -h * .25);
        ctx.moveTo(-h * .24, 0); ctx.lineTo(0, -h * .25); ctx.lineTo(h * .24, 0);
        ctx.stroke(); ctx.restore();
      }
      ctx.font = `900 ${h * .41}px system-ui`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(title.toUpperCase(), (w + label) / 2, h * .46, w - label - 24);
    });
    face.position.copy(point(x, d, up));
    face.rotation.y = -plan.at(x).h - Math.PI / 2;
    world.add(face);
  };
  const pillar = (x: number, d: number, height: number) => {
    const foot = new THREE.Vector3(...at(x, d));
    foot.y -= .25;
    rail(foot, point(x, d, height), .22, timber);
  };
  if (id === 'summit') {
    const h = plan.at(2).h;
    for (const d of [-4, 4]) {
      for (const x of [-5, 6]) pillar(x, d, 5.2);
      rail(point(-5, d, 5.2), point(6, d, 5.2), .37, steel);
      rail(point(-7, d, 6.1), point(-36, d, 3.7), .08, steel);
    }
    box(point(0, 0, 5.65), 13, .55, 9.2, steel, h);
    box(point(0, 0, 5.99), 13.3, .18, 9.4, gold, h);
    box(point(6, 0, 4.99), .38, 1.18, 8.2, timber, h);
    sign(5.77, 0, 4.99, 4.1, 'Summit express', '#ffb62c');
    // A chair at the unloading ramp, with a rack for the bikes.
    for (const x of [-3, 2]) {
      rail(point(x, -3, 5.4), point(x, -3, 1.4), .12, steel);
      box(point(x, -3, 1.22), .18, .8, 1.5, gold, h);
      box(point(x - .32, -3, .83), .85, .13, 1.5, steel, h);
      bike(point(x, 3, .05), h, x < 0 ? white : gold, -.16);
    }
  }
  if (!ways.length) {
    pillar(split - 22, -3.9, 2.6);
    sign(split - 22.15, -3.9, 2.3, 3.2, 'Village · Lift', '#ffb62c');
  } else {
    const x = split - 34;
    for (const d of [-4.25, 4.25]) pillar(x, d, 4.45);
    box(point(x, 0, 4.12), .3, .32, 8.9, cedar, plan.at(x).h);
    for (const way of ways) {
      if (way.hidden) continue;
      const color = way.grade === 'green' ? '#54dc91' : way.grade === 'blue' ? '#46b8fe' : '#e67b42';
      sign(x - .19, 2.77 * way.side, 4.13, 2.72, way.name, color, way.side);
    }
    junction(course, ways, world);
    const track = course.trail!.track!;
    const edge = track.width + track.shoulder + .25;
    for (const d of [-edge, edge]) {
      const stake = new THREE.Vector3(...at(split, d));
      box(stake, .14, 2.2, .14, timber);
      box(stake.setY(stake.y + 1.1), .16, .29, .16, gold);
    }
    // Frame each departure beyond the playable surface. Keep the camera and
    // every lane clear, including the unmarked approach beside the rock lip.
    const trees = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 7),
      new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1 }), 48);
    const pose = new THREE.Object3D(), tint = new THREE.Color();
    let index = 0;
    for (const side of [-1, 1]) {
      for (let i = 0; i < 8; i++) {
        const u = -13 + i * 5;
        const d = side * (i < 4 ? Math.max(3.45, edge + .2) + .32 * (i % 2) : (LANE + (u - 5) * .37) / 2);
        const base = i < 4 ? new THREE.Vector3(...at(split + u, d)) : point(split + u, d, -.13 * (u - 5));
        const height = 4.6 + (i * 7 + side) % 4;
        box(pose.position.copy(base).setY(base.y + height * .27), .25, height * .64, .25, timber);
        for (let j = 0; j < 3; j++) {
          const radius = (1.1 - j * .22) * Math.min(1, Math.abs(d) / 2.6);
          pose.position.copy(base); pose.position.y += height * (.45 + j * .18);
          pose.scale.set(radius, height * .51, radius); pose.rotation.y = i + j;
          pose.updateMatrix(); trees.setMatrixAt(index, pose.matrix);
          trees.setColorAt(index++, tint.setHex(j === 0 ? 0x173b37 : j === 1 ? 0x28604e : 0x45825c));
        }
      }
    }
    trees.castShadow = true;
    world.add(trees);
  }
  draw(world);
}
