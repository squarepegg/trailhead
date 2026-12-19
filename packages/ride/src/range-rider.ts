import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { KITS, RiderKit, type RiderId } from './rider-kit.ts';
import { bridgeAt, grade, lines, SUMMIT, type Hillside, type RangeRide } from './range-world.ts';

const V = THREE.Vector3, up = new V(0, 1, 0), axis = new V();
function link(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, radius: number) {
  mesh.position.lerpVectors(a, b, .5);
  axis.subVectors(b, a);
  mesh.scale.set(radius, axis.length(), radius);
  mesh.quaternion.setFromUnitVectors(up, axis.normalize());
  return mesh;
}

/** Use the race's printed kit, with a free-heading rig and dismounted poses. Local +X is forward. */
export function makeRider(scene: THREE.Scene) {
  const kit = new RiderKit(), root = new THREE.Group(), frame = new THREE.Group(), rider = new THREE.Group();
  const preferred = localStorage.getItem('trailhead.ride2.rider');
  kit.wear(preferred && Object.hasOwn(KITS, preferred) ? preferred as RiderId : 'local');
  scene.add(root);
  root.add(frame, rider);
  const tube = new THREE.CylinderGeometry(1, 1, 1, 8);
  const paint = new THREE.MeshStandardMaterial({ color: kit.frame, flatShading: true });
  const black = new THREE.MeshLambertMaterial({ color: 0x192232 });
  const stay = new THREE.Mesh(tube, paint), chain = stay.clone(), fork = stay.clone();
  const bb = new V(-.09, .37, 0), seat = new V(-.26, .79, 0), head = new V(.35, .81, 0), bar = new V(.4, .98, 0);
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(.27, .065, .16), black);
  saddle.position.copy(seat);
  frame.add(stay, chain, fork, saddle,
    link(stay.clone(), seat, bb, .04), link(stay.clone(), seat, head, .037), link(stay.clone(), bb, head, .047),
    link(stay.clone(), head, bar, .029), link(new THREE.Mesh(tube, black), new V(.4, .98, -.39), new V(.4, .98, .39), .024));
  const tyre = new THREE.TorusGeometry(.309, .053, 8, 28);
  const wheels = [-.59, .59].map(x => {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(tyre, black));
    group.position.set(x, .36, 0);
    frame.add(group);
    return group;
  });
  const legs = [0, 1].map(() => {
    const thigh = new THREE.Mesh(tube, kit.pants), shin = thigh.clone();
    const sleeve = new THREE.Mesh(tube, kit.jersey), arm = sleeve.clone();
    rider.add(thigh, shin, sleeve, arm);
    return { thigh, shin, sleeve, arm };
  });
  kit.attach(rider, legs.map(l => l.sleeve), [stay, chain, fork], wheels);
  const shade = new THREE.Mesh(new THREE.CircleGeometry(1, 18), new THREE.MeshBasicMaterial({ color: 0x192a32, opacity: .33, transparent: true, depthWrite: false }));
  shade.geometry.rotateX(-Math.PI / 2);
  scene.add(shade);
  const hip = new V(), shoulder = new V(), foot = new V(), hand = new V(), pivot = new V(), joint = new V();
  return (ride: RangeRide, seconds: number) => {
    const { x, y, z, yaw, pitch, lean, trick, impact, pushing, lift, crank } = ride;
    root.position.set(x, y, z);
    root.rotation.set(-lean, yaw - Math.PI / 2, pitch, 'YZX');
    frame.position.set(lift ? -.35 : 0, lift ? .24 : -.12 * impact, lift ? -.81 : pushing ? -.28 : 0);
    frame.rotation.set(-1.24 * trick, -.41 * trick, lift ? .33 : 0);
    for (const wheel of wheels) {
      wheel.rotation.z = -ride.roll;
      wheel.position.y = .36 + .12 * impact;
    }
    link(stay, wheels[0]!.position, seat, .032);
    link(chain, wheels[0]!.position, bb, .032);
    link(fork, head, wheels[1]!.position, .054);
    hip.set(lift ? -.08 : pushing ? -.35 : -.22, lift ? .73 : .94 - .2 * impact, pushing ? .34 : -.09 * lean);
    shoulder.set(lift ? -.04 : pushing ? -.13 : .11, hip.y + (lift || pushing ? .54 : .4 + .12 * trick), pushing ? .29 : -.15 * lean);
    link(kit.torso, hip, shoulder, 1);
    kit.head.position.copy(shoulder).add(pivot.set(.1, .22, 0));
    kit.head.rotation.set(-.55 * lean, lean, lift ? -.38 : -.53 * pitch);
    for (let i = 0; i < 2; i++) {
      const side = 2 * i - 1, leg = legs[i]!;
      const stride = side * Math.cos(crank), stroke = side * Math.sin(crank);
      if (pushing) foot.set(-.32 + stride * .31, .07 + Math.max(0, stroke) * .14, .34 + side * .11);
      else if (lift) foot.set(.36 + side * .03, .29 + .03 * Math.sin(seconds * 3 + i), .12 * side);
      else foot.set(bb.x + .15 * stride, .42 - .15 * stroke, .155 * side).applyQuaternion(frame.quaternion).add(frame.position);
      pivot.copy(hip); pivot.z += side * .1;
      joint.lerpVectors(pivot, foot, .51);
      joint.x += lift ? .22 : .1 + .22 * Math.max(0, 1 - pivot.distanceToSquared(foot));
      joint.y += lift ? .25 : .04;
      joint.z += side * .065;
      link(leg.thigh, pivot, joint, .103);
      link(leg.shin, joint, foot, .075);
      kit.shoes[i]!.position.copy(foot);
      kit.shoes[i]!.rotation.copy(frame.rotation);
      if (lift) hand.set(.32, .94, .24 * side);
      else hand.set(bar.x, bar.y, side * .335).applyQuaternion(frame.quaternion).add(frame.position);
      pivot.copy(shoulder); pivot.z += side * .186;
      joint.lerpVectors(pivot, hand, .5);
      joint.z += .19 * side; joint.x -= .13;
      link(leg.sleeve, pivot, joint, .087);
      link(leg.arm, joint, hand, .063);
      kit.gloves[i]!.position.copy(hand);
    }
    kit.flutter(seconds, ride.speed, true);
    const floor = ride.floor(x, z, y);
    shade.visible = !lift;
    shade.position.set(x, floor + .045, z);
    shade.rotation.set(0, root.rotation.y, ride.ground ? pitch : 0, 'YXZ');
    shade.scale.set(1.08, 1, .34 + Math.min(.4, (y - floor) * .1));
  };
}

/** One draw per local, even when watching the whole field from the chair. */
function localModel(jersey: number) {
  const parts: THREE.BufferGeometry[] = [];
  function add(g: THREE.BufferGeometry, hex: number) {
    const tint = new THREE.Color(hex);
    const color = new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3), 3);
    for (let i = 0; i < color.count; i++) color.setXYZ(i, tint.r, tint.g, tint.b);
    g.setAttribute('color', color);
    parts.push(g);
  }
  const ink = 0x1b2c38;
  for (const side of [-1, 1]) {
    add(new THREE.TorusGeometry(.305, .055, 5, 14).translate(side * .59, .36, 0), ink);
    add(new THREE.BoxGeometry(.065, .68, .076).rotateZ(side * .68).translate(side * .37, .58, 0), 0xffbf37);
    add(new THREE.BoxGeometry(.16, .58, .15).rotateZ(side * .24).translate(-.07, .69, .14 * side), ink);
    add(new THREE.BoxGeometry(.12, .49, .12).rotateZ(.69).translate(.23, 1.16, side * .224), jersey);
  }
  add(new THREE.BoxGeometry(.92, .07, .08).translate(0, .7, 0), 0xfabb54);
  add(new THREE.BoxGeometry(.32, .62, .42).rotateZ(-.54).translate(-.06, 1.13, 0), jersey);
  add(new THREE.SphereGeometry(.216, 8, 5).translate(.18, 1.56, 0), 0xfff1d8);
  add(new THREE.BoxGeometry(.2, .1, .37).translate(.33, 1.54, 0), ink);
  return mergeGeometries(parts);
}
export function makeLocals(scene: THREE.Scene, hill: Hillside) {
  const bikes = [0xf24d45, 0x2cd7c2, 0xffbc23, 0xde8afa].map(localModel);
  const paint = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const locals = Array.from({ length: 21 }, (_, i) => {
    const mesh = new THREE.Mesh(bikes[i % bikes.length], paint);
    scene.add(mesh);
    return { mesh, lane: i % 3, z: SUMMIT + i * 20 + 3, vy: 0, speed: 8.4 + i % 5, dodge: 0 };
  });
  return (ride: RangeRide, dt: number) => {
    for (const local of locals) {
      const { lane, mesh, speed } = local, path = lines[lane]!;
      const yaw = Math.atan((path.x(local.z + .5) - path.x(local.z - .5)));
      local.z += speed * Math.cos(yaw) * dt;
      if (local.z > -6) { local.z = SUMMIT; local.vy = 0; mesh.position.y = 0; }
      const z = local.z, line = path.x(z) + (lane === 0 ? -.65 : .5);
      const near = ride.ground && Math.abs(z - ride.z) < 6 && Math.abs(line - ride.x) < 1.2;
      local.dodge += ((near ? line < ride.x ? -1.1 : 1.1 : 0) - local.dodge) * dt * 6;
      const x = line + local.dodge;
      const floor = bridgeAt(x, z) ? grade(z) : hill.ground(x, z);
      if (!mesh.position.y) mesh.position.y = floor;
      const y = Math.max(floor, mesh.position.y + local.vy * dt - 7 * dt ** 2);
      local.vy = y === floor ? Math.max(-9, Math.min(9, (y - mesh.position.y) / dt)) : local.vy - 14 * dt;
      mesh.position.set(x, y, z);
      mesh.rotation.set(.11 * Math.sin(z * .09), yaw - Math.PI / 2, Math.atan(local.vy / speed), 'YZX');
      const d2 = (x - ride.x) ** 2 + (z - ride.z) ** 2;
      mesh.visible = d2 < 185 ** 2;
      if (d2 < 1.1 && !ride.lift && !ride.ground && ride.y > y + 1.7) ride.message('Clean pass  /  over the top');
    }
  };
}
