import * as THREE from 'three';
import type { Course } from './course.ts';
import { cuts, gateRadius, gates, halfWidth, startOffset } from './league-course.ts';

/** One instanced draw, disposed along with the rest of the loaded mountain. */
export function dressLeague(course: Course, world: THREE.Group): void {
  const heat = course.activity?.league;
  if (!heat || heat.format === 'enduro') return;
  const blue = 0x0078ff, red = 0xf43a30, chalk = 0xfff2cf, yellow = 0xffc300;
  const dual = heat.format === 'dual', knockout = heat.format === 'eliminator';
  const divider = dual ? Math.floor((course.ground.length - 5) / 3) : 0;
  const count = heat.grid.length + divider + (dual ? gates.length * 10 : knockout ? cuts.length * 7 : 0);
  const model = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ color: 0xffffff }), count);
  const pose = new THREE.Object3D(), color = new THREE.Color();
  let n = 0;
  function mark(x: number, d: number, y: number, length: number, height: number, width: number, paint: number) {
    const p = course.plan.at(x);
    pose.position.set(p.x - d * Math.sin(p.h), course.ground.height(x) + y, p.z + d * Math.cos(p.h));
    pose.rotation.set(0, -p.h, y < 0.1 ? Math.atan(course.ground.slope(x)) : 0, 'YXZ');
    pose.scale.set(length, height, width);
    pose.updateMatrix();
    model.setMatrixAt(n, pose.matrix);
    model.setColorAt(n++, color.setHex(paint));
  }
  heat.grid.forEach((id, i) => {
    const d = dual ? (id ? 2.6 : -2.6) : startOffset(i, heat.grid.length);
    mark(3, d, 0.035, 0.22, 0.05, dual ? 2 : .73, id ? chalk : yellow);
  });
  for (let i = 1; i <= divider; i++) mark(3 * i, 0, 0.045, 1.9, 0.07, 0.14, chalk);
  if (dual) for (const { x, d } of gates) for (const side of [-1, 1]) {
    const lane = side * d, paint = side < 0 ? blue : red;
    mark(x, lane, 0.04, 0.4, 0.06, gateRadius * 2, paint);
    for (const sign of [-1, 1]) {
      const edge = lane + gateRadius * sign;
      mark(x, edge, 0.88, 0.07, 1.8, 0.07, chalk);
      mark(x, edge + 0.24 * sign, 1.48, 0.065, 0.58, 0.48, paint);
    }
  }
  if (knockout) for (const x of cuts) {
    mark(x, 0, 0.04, 0.44, 0.06, 2 * halfWidth, yellow);
    for (const side of [-1, 1]) {
      mark(x, side * halfWidth, 1.45, 0.15, 3, 0.15, chalk);
      mark(x, side * (halfWidth - 0.35), 2.25, 0.1, 1.48, 0.7, red);
      mark(x - 0.07, side * (halfWidth - 0.35), 2.25, 0.06, 0.19, 0.48, chalk);
    }
  }
  world.add(model);
}
