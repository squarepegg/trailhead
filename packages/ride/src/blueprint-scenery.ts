import * as THREE from 'three';
import type { Course } from './course.ts';
import { APPROACH } from './blueprint.ts';

/** One draw call per shape, including for a trail lined with the maximum number of props. */
export function mountCustomScenery(world: THREE.Object3D, course: Course, atMetres: (x: number, d: number) => [number, number, number]) {
  const blueprint = course.activity?.blueprint;
  if (!blueprint) return;
  const shapes = {
    pole: () => new THREE.CylinderGeometry(1, 1, 1, 6),
    crown: () => new THREE.ConeGeometry(1, 1, 7),
    stone: () => new THREE.DodecahedronGeometry(1),
    tent: () => new THREE.ConeGeometry(1, 1, 4),
    banner: () => new THREE.BoxGeometry(),
  };
  type Shape = keyof typeof shapes;
  const batches = new Map<Shape, { matrix: THREE.Matrix4; tint: number }[]>();
  const transform = new THREE.Object3D();
  for (const [i, piece] of blueprint.pieces.entries()) {
    const { x0, x1 } = course.stretches[0]!.sections[i]!;
    for (const prop of piece.decor) {
      const x = x0 + APPROACH + (x1 - x0 - APPROACH) * prop.at / 100;
      const [u, y, v] = atMetres(x, prop.side * prop.distance);
      const angle = -course.plan.at(x).h;
      const place = (shape: Shape, color: number, up: number, width: number, height: number, depth: number, yaw = 0, out = 0) => {
        let batch = batches.get(shape);
        if (!batch) batches.set(shape, batch = []);
        transform.position.set(u + Math.sin(angle) * out, y + up, v + Math.cos(angle) * out);
        transform.scale.set(width, height, depth);
        transform.rotation.y = angle + yaw;
        transform.updateMatrix();
        batch.push({ matrix: transform.matrix.clone(), tint: color });
      };
      switch (prop.kind) {
        case 'fir':
          place('pole', 0x643522, 1.2, .18, 3.6, .18);
          place('crown', 0x105346, 3.1, 1.5, 3.4, 1.5);
          place('crown', 0x178060, 4.4, 1.25, 3.4, 1.25, .42);
          place('crown', 0x65b47d, 5.8, .87, 2.9, .87);
          break;
        case 'cairn':
          place('stone', 0x495559, .1, .9, .6, .72);
          place('stone', 0xa2b2af, .82, .63, .32, .55, .7);
          place('stone', 0xe5cfaa, 1.21, .4, .2, .36, 1);
          place('stone', 0xf87837, 1.54, .2, .22, .25);
          break;
        case 'flag':
          place('pole', 0x573f34, 1.5, .059, 3.9, .059);
          place('banner', 0xff572f, 2.96, .06, .78, 1.28, 0, prop.side * .64);
          place('banner', 0xffdc65, 3.2, .075, .12, 1.28, 0, prop.side * .64);
          break;
        case 'tent':
          place('tent', 0xffaa29, .75, 2.1, 2.4, 2.1, Math.PI / 4);
          place('tent', 0x312935, .4, .84, 1.7, .84, Math.PI / 4, -prop.side * .91);
          break;
      }
    }
  }
  for (const [shape, batch] of batches) {
    const mesh = new THREE.InstancedMesh(shapes[shape](), new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1 }), batch.length);
    const color = new THREE.Color();
    batch.forEach(({ matrix, tint }, index) => {
      mesh.setMatrixAt(index, matrix);
      mesh.setColorAt(index, color.setHex(tint));
    });
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.inkNoHull = true;
    world.add(mesh);
  }
}
