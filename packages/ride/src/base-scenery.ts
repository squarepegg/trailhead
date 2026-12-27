import * as THREE from 'three';
import { baseHeight, bowls, dirt, ledges, lips, practice, practiceLip, pumpGates, pumpOffset, railEnd, rails, railStart } from './base-terrain.ts';
import { challenges, pumpRun, street, type BaseSessions } from './base-sessions.ts';
import { cedar, gold, props, red, steel, timber, white } from './park-life.ts';
import { plazaGround, villagePaint } from './plaza-ground.ts';
import type { Recording } from './replay.ts';

const V = THREE.Vector3;
const teal = 0x24cfa6, clay = 0xb06c40, apricot = 0xd9a066;

export const todayBoard = { x: -10, z: 13.5, radius: 7.5, label: 'Read Today on the Mountain' };

/** Sample only the developed plots, not a second full valley. Use a finer step
 * along the direction of travel so the kickers keep their sharp breakover. */
function ridingSurface(world: THREE.Group) {
  const xyz: number[] = [], rgb: number[] = [], indices: number[] = [];
  const tint = new THREE.Color();
  function plot(x0: number, x1: number, z0: number, z1: number, sx: number, sz: number, paint: (x: number, z: number) => number) {
    const stride = (x1 - x0) / sx + 1;
    for (let z = z0; z <= z1; z += sz) for (let x = x0; x <= x1; x += sx) {
      const i = xyz.length / 3;
      const y = baseHeight(x, z);
      xyz.push(x, y || -.015, z);
      tint.set(paint(x, z)).multiplyScalar(1 + .045 * Math.sin(73 * x + 12 * z));
      rgb.push(tint.r, tint.g, tint.b);
      if (x > x0 && z > z0) indices.push(i - stride - 1, i - 1, i - stride, i - stride, i - 1, i);
    }
  }
  plot(-94, -32, 50, 120, .5, .5, (x, z) => {
    if (z < 80) {
      for (const l of ledges) if (Math.abs(x - l.x) <= 1 && z >= 58 && z <= 79) return 0x485269;
      return (x % 6 === 0 || z % 6 === 0) ? 0x939599 : 0xb4b4b0;
    }
    const radius = Math.hypot(x - (x < -63 ? -76 : -50), z - 98);
    return radius > 10 ? 0xc1b9b0 : radius > 9.5 ? teal : radius > 8.9 ? 0x246684 : 0x8baaba;
  });
  plot(-28, 6, 49, 123, .5, .5, (x, z) => {
    const d = Math.abs(pumpOffset(x, z));
    return d > 4 ? clay : d === 4 || d > 3.5 ? white : d < .5 ? 0x3a4447 : 0x52545b;
  });
  for (const line of dirt) plot(line.x - 6, line.x + 6, 44, 128, 1, .5, (x, z) => {
    const distance = Math.abs(x - line.x);
    if (distance >= 5) return 0x8c4e36;
    for (const lip of lips) {
      if (z === lip) return white;
      if (z === lip + line.gap) return line.color;
      if (z > lip && z < lip + line.gap) return 0x99542e;
    }
    return distance === 1 ? 0xbd7a49 : apricot;
  });
  for (const lane of practice) plot(lane.x - 8, lane.x + 8, 44, 96, 1, .5, (x, z) => {
    if (Math.abs(x - lane.x) > 6) return steel;
    if (z === practiceLip) return white;
    if (z <= practiceLip) return z > practiceLip - 6 && z % 1 === 0 ? 0x905e43 : apricot;
    if (z > practiceLip + 21) return steel;
    return (x - lane.x) % 4 === 0 ? 0xffcc6f : lane.color;
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
  geometry.computeVertexNormals();
  const surface = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  surface.receiveShadow = true;
  world.add(surface);
}

/** Single atlas for all lettering. Local +X points right when viewed from the face. */
function lettering() {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;
  const xyz: number[] = [], uv: number[] = [], index: number[] = [];
  function sign(x: number, y: number, z: number, w: number, text: string, color: number, angle = Math.PI) {
    const i = xyz.length / 3;
    const col = i / 4 % 4, row = Math.floor(i / 16);
    ctx.setTransform(1, 0, 0, 1, col * 512, row * 128);
    ctx.fillStyle = '#142d34';
    ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = '#' + color.toString(16).padStart(6, '0');
    ctx.fillRect(0, 0, 512, 15);
    ctx.fillStyle = '#fff3d2';
    ctx.textAlign = 'center';
    ctx.font = 'italic 900 70px system-ui';
    ctx.fillText(text, 256, 94, 482);
    for (let j = 0; j < 4; j++) {
      const u = j % 2, v = Math.floor(j / 2);
      xyz.push(x + (u - .5) * w * Math.cos(angle), y + (v - .5) * w / 4, z - (u - .5) * w * Math.sin(angle));
      uv.push((col + .01 + u * .98) / 4, 1 - (row + .98 - v * .96) / 8);
    }
    index.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
  }
  function draw(world: THREE.Group) {
    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(index);
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    world.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map })));
  }
  return { sign, draw };
}

/** +z down Main Street, with the board pull-in beside the approaching rider. */
function mainStreet(world: THREE.Group) {
  const ground = plazaGround((s, d) => [-d, -.01, s]);
  const { lerp, smoothstep } = THREE.MathUtils;
  const boardD = -todayBoard.x, boardS = todayBoard.z;
  function pullIn(s: number) {
    return lerp(5.8, boardD, smoothstep(s, 4.5, boardS - 2));
  }
  // End underneath the cross-street apron rather than leaving a grass seam at the join.
  ground.surface(0, 41, -9, boardD + 3.5, (s, d, sample) => {
    const edge = Math.abs(d) + .23 * Math.sin(s * 1.7 + d);
    const street = 1 - smoothstep(edge, 6.4, 8.65);
    const turn = Math.abs(d - pullIn(s));
    const pull = (1 - smoothstep(turn, 1.25, 3.3)) * (1 - smoothstep(s, boardS - .4, boardS + 2.2));
    sample.alpha = Math.max(street, pull) * smoothstep(s, 0, 2.8) * (1 - smoothstep(s, 40, 41));
    const sideWear = (1 - smoothstep(turn, .6, 1.8)) *
      smoothstep(s, 3, 6) * (1 - smoothstep(s, boardS - .5, boardS + 1.4));
    sample.pack = Math.max(.65 * (1 - smoothstep(edge, 3.3, 5.7)), sideWear);
  });
  for (const side of [-1, 1]) for (let s = side < 0 ? 5 : 17; s < 39; s += 4) {
    ground.stroke(s, side * 5.75, s + 1.75, side * 5.75, .1, white, .6);
  }
  for (const s of [6.9, 9.35]) {
    ground.arrow(s, pullIn(s), (pullIn(s + .2) - pullIn(s - .2)) / .4, villagePaint);
  }
  ground.stopBar(boardS - 1.3, boardD, 1.55, villagePaint);
  ground.draw(world, 'Main Street gravel and Village board pull-in');
}

export function villageScenery(scene: THREE.Scene, rec: Recording | undefined, sessions: BaseSessions, plaza = false) {
  const world = new THREE.Group();
  scene.add(world);
  ridingSurface(world);
  const letters = lettering();
  const { sign } = letters;
  const { box, rail, bike, wheel, draw } = props();
  function rider(x: number, y: number, z: number, jacket: number) {
    box(new V(x, y + 1.08, z), .48, .68, .33, jacket);
    box(new V(x, y + 1.59, z), .34, .36, .34, 0xb7734b);
    box(new V(x, y + 1.78, z - .03), .43, .18, .5, jacket);
    box(new V(x, y + 1.62, z - .15), .38, .12, .13, steel);
    for (const side of [-1, 1]) {
      rail(new V(x + .12 * side, y + .84, z), new V(x + .23 * side, y + .04, z), .16, steel);
      rail(new V(x + .19 * side, y + 1.29, z), new V(x + .35 * side, y + 1.06, z - .28), .15, jacket);
    }
  }
  // A gravel high street and timber shop bays you can ride into from either end.
  if (plaza) {
    mainStreet(world);
    const { x, z } = todayBoard;
    for (const side of [-1, 1]) box(new V(x + side * 1.95, 1.51, z), .22, 3.02, .24, cedar);
    box(new V(x, 1.9, z), 4.35, 2.15, .21, timber);
    box(new V(x, 3.02, z), 4.65, .15, .68, villagePaint);
    sign(x, 2.52, z - .12, 4.1, 'TODAY ON THE MOUNTAIN', villagePaint);
    box(new V(x, 1.54, z - .12), 3.97, .82, .035, 0xffe2ac);
    for (const side of [-1, 1]) {
      box(new V(x + side * .95, 1.69, z - .15), 1.48, .08, .035, teal);
      box(new V(x + side * .95, 1.45, z - .15), 1.48, .08, .035, cedar);
    }
  } else {
    box(new V(0, -.035, 24), 16, .1, 32, 0xb8a380);
  }
  box(new V(0, -.025, 43), 184, .1, 6, 0xc29868);
  for (const [x, z, label, trim] of [
    [13, 20, 'BIKE SHOP', teal], [-13, 20, 'LAST LAP PUB', gold],
    [13, 34, 'MECHANIC', red], [-13, 34, 'RACE LEAGUE', street.color],
  ] as const) {
    const side = Math.sign(x);
    box(new V(x, -.02, z), 10, .1, 10, 0xb67f55);
    for (const end of [-1, 1]) {
      box(new V(x, 2, z + 4.25 * end), 10, 4, 1.5, timber);
      for (let i = -4; i <= 4; i += 4) {
        box(new V(x + i, 2, z + 4.25 * end), .24, 4.6, 1.62, cedar);
      }
      for (const offset of [-2, 2]) {
        box(new V(x + offset, 2, z + 5 * end), 3, 1.8, .08, 0xffc778);
        box(new V(x + offset, 2, z + 5.1 * end), .14, 2, .08, cedar);
      }
      box(new V(x, 4.03, z + 4.25 * end), 11, .24, 2, trim);
      box(new V(x - 5 * end, 4.34, z), .22, .47, 10, steel);
    }
    box(new V(x, 5, z), 11.6, .65, 11.6, steel);
    box(new V(x, 4.55, z), 11.4, .34, 11.4, trim);
    sign(x, 3.9, z - 5.35, 6.5, label, trim);
    sign(x - side * 5.3, 4, z, 6.4, label, trim, -side * Math.PI / 2);
    if (x > 0 && z === 20) {
      for (const s of [-1, 1]) for (const i of [-3, 0, 3]) {
        bike(new V(x + i, 1.5, z + 3.26 * s), 0, s < 0 ? teal : gold);
      }
    } else if (x > 0) {
      rider(x - 4.6, 0, z + 2.8, red);
      bike(new V(x, .9, z + 3), 0, teal, 0, true);
      box(new V(x, .8, z + 3), .14, 1.6, .14, red);
      for (let i = 1; i <= 4; i++) wheel(new V(x - 3 + i, 2.4, z - 3.25), 0);
    } else if (z === 20) {
      const lap = rec?.expect;
      box(new V(x, 2.2, z + 3.4), 7, 2.4, .16, steel);
      sign(x, 2.2, z + 3.25, 6.6, lap ? `TELLY  /  ${lap.time.toFixed(1)} s` : 'FILM ROOM', gold);
      // Taproom counter, brass taps and stools opposite the screen, with two regulars waiting to order.
      rider(x - 2, 0, z - 1.9, red);
      rider(x + 2, 0, z - 1.9, teal);
      for (const i of [-2, 2]) box(new V(x + i + .3, 1.28, z - 2.75), .16, .27, .16, gold);
      box(new V(x, .6, z - 3), 8, 1.1, .85, cedar);
      for (const i of [-3, -1, 1, 3]) {
        box(new V(x + i, 1.32, z - 3), .11, .52, .17, gold);
        box(new V(x + i, .4, z - 2.25), .13, .8, .13, steel);
        box(new V(x + i, .8, z - 2.25), .6, .12, .6, red);
      }
    } else {
      for (const i of [-1, 0, 1]) {
        box(new V(x + i * 1.6, .6, z + 3.2), 1.6, 1.4 - Math.abs(i) * .7, .8, !i ? gold : white);
        rider(x + i * 1.6, 1.3 - Math.abs(i) * .35, z + 3, i ? teal : red);
      }
    }
  }
  // Destination boards face incoming riders above the shop street.
  for (const side of [-1, 1]) box(new V(side * 6, 3, 39), .27, 6, .27, timber);
  sign(4.5, 5.35, 38.8, 7.5, '← DIRT  /  AIR', gold);
  sign(-4.5, 5.35, 38.8, 7.5, 'SKATE →', street.color);
  rail(new V(-8, 5, 39), new V(8, 5, 39), .3, cedar);

  // Check line and paired gate posts around the banked loop.
  for (let i = 0; i < 16; i++) for (let row = 0; row < 2; row++) {
    box(new V(i * .5 - 3.75, .14, 65.25 + row * .5), .5, .06, .5, (i + row) % 2 ? white : steel);
  }
  for (const [cx, cz, across] of pumpGates) {
    for (const s of [-5, 5]) {
      const x = cx + (across ? 0 : s), z = cz + (across ? s : 0);
      const y = baseHeight(x, z);
      box(new V(x, y + 1.2, z), .15, 2.4, .15, white);
      box(new V(x, y + 2.3, z), .72, .57, .72, teal);
    }
  }
  for (const line of dirt) for (const lip of lips) for (const s of [-1, 1]) {
    box(new V(line.x + 4 * s, line.rise + .44, lip), .22, .82, .22, line.color);
  }
  for (const r of rails) {
    box(new V(r.x, r.top - .07, (railStart + railEnd) / 2), .18, .14, railEnd - railStart, gold);
    for (let z = railStart; z <= railEnd; z += 3) box(new V(r.x, r.top / 2, z), .14, r.top - .1, .14, steel);
  }
  for (const l of ledges) for (const s of [-1, 1]) {
    box(new V(l.x + s, l.top, 68.5), .16, .06, 15, red);
  }
  for (const b of bowls) {
    let p = new V(b.x + 10, 2.54, 98);
    for (let i = 1; i <= 64; i++) {
      const angle = i * Math.PI / 32;
      const q = new V(b.x + Math.cos(angle) * 10, 2.54, 98 + Math.sin(angle) * 10);
      rail(p, q, .13, steel);
      p = q;
    }
  }
  for (let i = 0; i < 16; i++) for (let j = 0; j < 26; j++) {
    const y = .49 + .065 * Math.sin(i * 46 + j * 19);
    box(new V(80.375 + i * .75, y, practiceLip + 1.4 + j * .75), .74, .62, .74,
      [0x77ded2, 0xe070cc, 0x7153bf, 0xffcd57][(i * i + 3 * j + i * j) % 4]!, i + 3 * j);
  }

  const flags = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.9, 1), new THREE.MeshBasicMaterial({ color: gold, side: THREE.DoubleSide }), challenges.length);
  const earned = challenges.map(c => sessions.earned(c));
  const pose = new THREE.Matrix4();
  function flag(i: number) {
    const x = challenges[i]!.x + 4.86;
    flags.setMatrixAt(i, pose.makeScale(earned[i] ? 1 : 0, 1, 1).setPosition(x, 5.85, 47));
  }
  challenges.forEach((c, i) => {
    const { x, color } = c;
    const label = c === pumpRun ? 'PUMP TRACK' : c === street ? 'RAILS  /  BOWLS' : c.name.toUpperCase();
    for (const side of [-4, 4]) box(new V(x + side, 2.6, 47), .18, 5.2, .18, timber);
    box(new V(x + 4, 5.66, 47), .09, 1.56, .09, steel);
    box(new V(x, 4, 47), 8.4, .17, .2, color);
    sign(x, 4.2, 46.8, 7.6, label, color);
    rider(x + 4.8, baseHeight(x + 4.8, 46), 46, color);
    bike(new V(x + 4.8, .1, 45.45), 0, color, .2);
    flag(i);
  });
  world.add(flags);
  draw(world);
  letters.draw(world);
  let marks = sessions.revision;
  return () => {
    if (marks === sessions.revision) return;
    marks = sessions.revision;
    challenges.forEach((c, i) => {
      if (!earned[i] && sessions.earned(c)) {
        earned[i] = true;
        flag(i);
        flags.instanceMatrix.needsUpdate = true;
      }
    });
  };
}
