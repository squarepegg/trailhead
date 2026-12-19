import * as THREE from 'three';
import type { Course } from './course.ts';

export const cedar = 0x965938, timber = 0x593524, steel = 0x233137, gold = 0xffb62c, red = 0xe74723, white = 0xfff3d2;
const ink = 0x131921, mint = 0x29cfb1;
const up = new THREE.Vector3(0, 1, 0);
const scale = new THREE.Vector3(), delta = new THREE.Vector3(), centre = new THREE.Vector3();
const rotation = new THREE.Quaternion();
export type PointAt = (x: number, side: number, height: number) => THREE.Vector3;

export function bar(out: THREE.Matrix4, a: THREE.Vector3, b: THREE.Vector3, width: number) {
  delta.subVectors(b, a);
  scale.set(width, delta.length(), width);
  return out.compose(centre.lerpVectors(a, b, 0.5), rotation.setFromUnitVectors(up, delta.normalize()), scale);
}

/** One draw for all the timbers, people and frames in a rigid assembly, one for its tyres. */
export function props() {
  const blocks: THREE.Matrix4[] = [], colors: number[] = [], tyres: THREE.Matrix4[] = [];
  const box = (p: THREE.Vector3, x: number, y: number, z: number, color: number, heading = 0) => {
    blocks.push(new THREE.Matrix4().compose(p, rotation.setFromAxisAngle(up, -heading), scale.set(x, y, z)));
    colors.push(color);
  };
  const rail = (a: THREE.Vector3, b: THREE.Vector3, size: number, color: number) => {
    blocks.push(bar(new THREE.Matrix4(), a, b, size));
    return colors.push(color) - 1;
  };
  const wheel = (p: THREE.Vector3, h: number, lean = 0) => {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(lean, -h, 0, 'YXZ'));
    tyres.push(new THREE.Matrix4().compose(p, q, scale.setScalar(1)));
    for (let i = 0; i < 3; i++) {
      const v = new THREE.Vector3(0.31 * Math.cos(i * Math.PI / 3), 0.31 * Math.sin(i * Math.PI / 3), 0).applyQuaternion(q);
      rail(p.clone().sub(v), p.clone().add(v), 0.018, 0x90989d);
    }
  };
  function bike(base: THREE.Vector3, h: number, kit: number, lean = 0, repair = false) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(lean, -h, 0, 'YXZ'));
    const p = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z).applyQuaternion(q).add(base);
    const rear = p(-0.58, 0.35), pedal = p(-0.09, 0.29), seat = p(-0.2, 0.78), head = p(0.41, 0.79);
    wheel(rear, h, lean);
    if (!repair) wheel(p(0.58, 0.35), h, lean);
    rail(rear, seat, 0.045, kit); rail(rear, pedal, 0.05, kit);
    rail(seat, pedal, 0.055, kit); rail(pedal, head, 0.09, kit); rail(seat, head, 0.055, kit);
    rail(p(-0.2, 0.78), p(-0.24, 0.94), 0.05, steel);
    rail(p(-0.37, 0.91), p(-0.1, 0.93), 0.07, ink);
    rail(p(0.58, 0.35), p(0.35, 0.97), 0.067, gold);
    rail(p(0.38, 0.98, -0.33), p(0.38, 0.98, 0.33), 0.048, ink);
  }
  function draw(parent: THREE.Group) {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.95 }), blocks.length);
    const tint = new THREE.Color();
    blocks.forEach((m, i) => { mesh.setMatrixAt(i, m); mesh.setColorAt(i, tint.set(colors[i]!)); });
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    if (tyres.length) {
      const wheels = new THREE.InstancedMesh(new THREE.TorusGeometry(0.31, 0.048, 5, 16), new THREE.MeshStandardMaterial({ color: ink }), tyres.length);
      tyres.forEach((m, i) => wheels.setMatrixAt(i, m));
      wheels.castShadow = true;
      parent.add(wheels);
    }
    return mesh;
  }
  return { box, rail, bike, wheel, draw };
}

/** Facing uphill across the trail. Translate each entire row by one chair spacing,
 * then wrap on an identical chair. Only the far ends of the cable ever change. */
function lift(parent: THREE.Group, at: PointAt, course: Course, direction: number) {
  // Cross before the side line takes off so even the loaded racks clear the riders.
  const x = direction < 0 ? 17 : 12;
  const h = course.plan.at(x).h;
  const line = new THREE.Group(), chairs = new THREE.Group();
  line.position.copy(at(x, 0, 8.3));
  line.rotation.y = -h;
  parent.add(line);
  line.add(chairs);
  const cable = props();
  const anchor = (d: number, y = 0) => new THREE.Vector3(0, y - d * 0.18, d);
  cable.rail(anchor(-55), anchor(55), 0.07, steel);
  for (const d of [-14, 15]) {
    const tower = anchor(d, 0.38);
    tower.x = -direction * 2.6;
    cable.rail(tower, tower.clone().setY(tower.y - 16), 0.34, steel);
    cable.rail(tower, anchor(d, 0.38), 0.28, steel);
    cable.box(anchor(d, 0.15), 0.54, 0.28, 2.6, steel);
    cable.box(tower.clone().setY(tower.y - 2), 0.4, 0.39, 0.4, gold);
  }
  cable.draw(line);
  const { box, rail, bike, draw } = props();
  for (let i = -3; i <= 3; i++) {
    const d = i * 14 - 2;
    const p = (a: number, y: number, z = 0) => new THREE.Vector3(a, y - 0.18 * d, d + direction * z);
    rail(p(0, 0), p(0, -1), 0.11, steel);
    for (const side of [-1, 1]) {
      rail(p(0, -0.9), p(side * 1.58, -1.35), 0.085, steel);
      rail(p(side * 1.58, -1.35), p(side * 1.58, -2.85), 0.085, steel);
    }
    box(p(0, -2.82), 3.27, 0.18, 0.85, steel);
    box(p(0, -2.39, -0.4), 3.24, 0.76, 0.11, red);
    if (direction > 0) continue;
    for (const a of [-0.2, 0.66]) {
      const kit = a > 0 ? gold : mint;
      box(p(a, -2.39), 0.48, 0.68, 0.34, kit);
      box(p(a, -1.91), 0.35, 0.35, 0.39, white);
      box(p(a, -1.93, 0.19), 0.34, 0.14, 0.1, steel);
      for (const side of [-1, 1]) {
        const leg = a + side * 0.14;
        rail(p(leg, -2.64), p(leg, -2.68, 0.57), 0.17, steel);
        rail(p(leg, -2.68, 0.57), p(leg, -3.22, 0.64), 0.15, steel);
        box(p(leg, -3.22, 0.69), 0.18, 0.11, 0.32, white);
        rail(p(a + side * 0.22, -2.17), p(leg, -2.32, 0.47), 0.15, kit);
      }
    }
    box(p(0, -2.36, 0.5), 3.26, 0.09, 0.1, steel);
    for (const a of [-1.36, -0.87]) {
      rail(p(a, -2.8, -0.28), p(a, -3.36, -0.65), 0.075, steel);
      box(p(a, -3.42, -1.46), 0.13, 0.09, 1.94, steel);
      bike(p(a, -3.38, -1.46), -Math.PI / 2, a < -1 ? gold : red);
    }
  }
  draw(chairs);
  return (time: number) => {
    const d = direction * ((time * 4.5) % 14);
    chairs.position.set(0, -0.18 * d, d);
  };
}

/** A separate timber line with its own takeoff and downhill landing. Actors sample
 * the same centre points as the deck; no steps or contacts on the player's trail. */
function sideLine(parent: THREE.Group, at: PointAt, distant = false) {
  const bridge = props();
  const samples: THREE.Vector3[] = [];
  const lip = 22, land = 37;
  const lane = (x: number) => 5.2 + 0.95 * Math.sin((x - 11) / 10) + 0.21 * Math.max(0, x - 46);
  for (let x = -10; x <= 62; x++) {
    const tip = Math.max(0, 1 - Math.abs(x - lip) / 6);
    const p = at(x, lane(x), 1.2 + 1.35 * tip * tip);
    samples.push(p);
    if (x > lip && x < land) continue;
    if (x % 3 === 0 || x === lip || x === land) {
      bridge.rail(at(x, lane(x), -0.2), p, 0.22, timber);
    }
    if (x === -10 || x === land) continue;
    const last = samples[samples.length - 2]!;
    const h = Math.atan2(p.z - last.z, p.x - last.x);
    const cross = new THREE.Vector3(-Math.sin(h), 0, Math.cos(h));
    for (let j = 0; j < 4; j++) {
      const mid = last.clone().lerp(p, (j + 0.5) / 4);
      bridge.rail(mid.clone().addScaledVector(cross, -0.88), mid.addScaledVector(cross, 0.88), 0.28, j % 2 ? cedar : 0xb58051);
    }
    for (const side of [-1, 1]) {
      const v = cross.clone().multiplyScalar(side * 0.71);
      v.y = -0.16;
      bridge.rail(last.clone().add(v), p.clone().add(v), 0.17, timber);
    }
  }
  bridge.draw(parent);
  for (let x = lip + 1; x < land; x++) {
    const u = (x - lip) / (land - lip);
    const p = samples[x + 10]!;
    p.lerpVectors(samples[lip + 10]!, samples[land + 10]!, u);
    p.y += 13.5 * u * (1 - u);
  }
  const riders = (distant ? [gold, mint] : [red, mint, gold]).map(kit => {
    const root = new THREE.Group();
    const { bike, box, rail, draw } = props();
    const p = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);
    bike(p(0, 0), 0, white);
    rail(p(-0.28, 1.04), p(0.13, 1.36), 0.36, kit);
    box(p(0.25, 1.56), 0.39, 0.35, 0.33, ink);
    box(p(0.31, 1.68), 0.48, 0.15, 0.36, kit);
    box(p(0.43, 1.56), 0.06, 0.1, 0.3, 0x89defe);
    for (const side of [-1, 1]) {
      const z = side * 0.17;
      rail(p(-0.27, 1.05, z), p(0.05, 0.71, z), 0.18, steel);
      rail(p(0.05, 0.71, z), p(-0.12 + z, 0.3, z), 0.14, steel);
      rail(p(0.13, 1.34, z), p(0.12, 1.07, 2 * z), 0.14, kit);
      rail(p(0.12, 1.07, 2 * z), p(0.38, 0.98, 2 * z), 0.12, ink);
    }
    draw(root);
    parent.add(root);
    return root;
  });
  const tangent = new THREE.Vector3();
  return (time: number) => {
    for (let i = 0; i < riders.length; i++) {
      const root = riders[i]!;
      const u = (time * 15 + i * (72 / riders.length) + 1) % 72;
      const j = Math.floor(u);
      const a = samples[j]!, b = samples[j + 1]!;
      root.position.lerpVectors(a, b, u - j);
      tangent.subVectors(b, a);
      const flight = Math.sin(Math.PI * THREE.MathUtils.clamp((u - 10 - lip) / (land - lip), 0, 1));
      root.position.y += 0.15;
      root.rotation.set(flight * 0.54, -Math.atan2(tangent.z, tangent.x) + flight * 0.39,
        Math.atan2(tangent.y, Math.hypot(tangent.x, tangent.z)), 'YZX');
    }
  };
}

export function startTraffic(world: THREE.Group, at: PointAt, course: Course, crossing?: number) {
  const start = course.activity?.kind === 'freeride' ? undefined : new THREE.Group();
  const up = start && lift(start, at, course, -1), down = start && lift(start, at, course, 1);
  const train = start && sideLine(start, at);
  if (start) world.add(start);
  // A second line higher than the treetops in the drainage. Its separate
  // takeoff passes below the tram, never on the player's riding surface.
  const far = crossing === undefined ? undefined : new THREE.Group();
  const offset = crossing === undefined ? 0 : crossing - 22;
  const line = far && sideLine(far, (x, d, y) => {
    const station = offset + x;
    const p = at(station, d + 5, y);
    // Don't follow the bottom of a pit or the vertical edge of a scarp.
    if (y > 0) p.y = Math.max(p.y, course.ground.line(station) - 2.4 + y);
    return p;
  }, true);
  if (far) world.add(far);
  return (x: number, time: number) => {
    if (start && up && down && train) {
      start.visible = x < 76;
      if (start.visible) { up(time); down(time); train(time); }
    }
    if (far && line) {
      far.visible = x > offset - 135 && x < offset + 81;
      if (far.visible) line(time);
    }
  };
}
