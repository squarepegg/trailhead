import * as THREE from 'three';
import type { Course } from './course.ts';
import { reducedMotion } from './effects.ts';
import { hash01, type Surface } from './ink.ts';
import { bar, cedar, gold, props, red, steel, timber, white } from './park-life.ts';
import type { Run } from './run.ts';
import { FIREWORKS, MINE_EXIT, WATER_CROSSINGS, WATERFALL } from './signature.ts';

type Clock = (run: Run, time: number) => void;
const sides = [-1, 1];

/** Batch all instances of a primitive across the course, including the
 * translucent light volumes. Nothing in the static sets updates per tick. */
class Batch {
  readonly matrices: THREE.Matrix4[] = [];
  readonly colors: number[] = [];

  add(matrix: THREE.Matrix4, color: number) {
    this.matrices.push(matrix);
    this.colors.push(color);
  }

  draw(group: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material) {
    const mesh = new THREE.InstancedMesh(geometry, material, this.matrices.length);
    const tint = new THREE.Color();
    this.matrices.forEach((m, i) => {
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, tint.setHex(this.colors[i]!));
    });
    mesh.userData.inkNoHull = true;
    if (material.transparent) mesh.userData.ink = true;
    else mesh.receiveShadow = true;
    group.add(mesh);
  }
}

class SetPieces {
  readonly blocks = props();
  readonly stones = new Batch();
  readonly tubes = new Batch();
  readonly beams = new Batch();
  readonly course: Course;
  readonly group: THREE.Group;
  readonly at: Surface;

  constructor(group: THREE.Group, course: Course, at: Surface) {
    this.group = group;
    this.course = course;
    this.at = at;
  }

  // Props sit on the hillside. Gantries, mine timbers and bridge anchors
  // instead reference the line under the tyres, even over an open cut.
  point(x: number, d: number, up = 0) {
    const [a, y, b] = this.at(x, d);
    return new THREE.Vector3(a, y + up, b);
  }

  line(x: number, d: number, up = 0) {
    const p = this.course.plan.at(x);
    return new THREE.Vector3(p.x - Math.sin(p.h) * d, this.course.ground.line(x) + up, p.z + Math.cos(p.h) * d);
  }

  rock(p: THREE.Vector3, rx: number, ry: number, rz: number, color: number) {
    const m = new THREE.Matrix4().makeRotationY(p.x).scale(new THREE.Vector3(rx, ry, rz)).setPosition(p);
    this.stones.add(m, color);
  }

  pipe(a: THREE.Vector3, b: THREE.Vector3, radius: number, color: number) {
    this.tubes.add(bar(new THREE.Matrix4(), a, b, radius), color);
  }

  shaft(top: THREE.Vector3, base: THREE.Vector3, radius: number, color: number) {
    this.beams.add(bar(new THREE.Matrix4(), base, top, radius), color);
  }

  mount() {
    const { group, stones, tubes, beams } = this;
    this.blocks.draw(group).userData.inkNoHull = true;
    if (stones.matrices.length) stones.draw(group, new THREE.DodecahedronGeometry(), new THREE.MeshStandardMaterial({ flatShading: true }));
    if (tubes.matrices.length) tubes.draw(group, new THREE.CylinderGeometry(1, 1, 1, 9), new THREE.MeshStandardMaterial({ flatShading: true }));
    if (beams.matrices.length) beams.draw(group, new THREE.CylinderGeometry(.16, 1, 1, 12, 1, true), new THREE.MeshBasicMaterial({
      blending: THREE.AdditiveBlending, transparent: true, opacity: .115, depthWrite: false,
    }));
  }
}

/** Planks are the deck's sampled centre-line. Parabolic cables drop
 * toward the midpoint; short vertical suspenders support the deck. */
function spans(s: SetPieces, hanging: boolean) {
  const { box, rail } = s.blocks;
  for (const deck of s.course.ground.decks) {
    const a = deck.xs[0]!, b = deck.xs.at(-1)!;
    for (let x = a; x < b; x += .25) {
      box(s.line(x, 0, -.042), .23, .1, 2.18, hash01(x * 4) < .5 ? 0xb78853 : 0x93623a, s.course.plan.at(x).h);
    }
    for (const d of sides) {
      const cable = (x: number) => s.line(x, d * 1.13, hanging ? 1.12 + 3.45 * ((2 * x - a - b) / (b - a)) ** 2 : .67);
      for (let x = a; x < b; x += 2) {
        rail(cable(x), cable(x + 2), .085, hanging ? steel : cedar);
        rail(cable(x), s.line(x, d * 1.13, -.21), hanging ? .044 : .11, hanging ? steel : timber);
      }
      for (const x of [a, b]) {
        rail(s.line(x, d * 1.13, -.57), cable(x), .23, timber);
        if (hanging) rail(cable(x), s.line(x === a ? a - 5 : b + 5, d * 1.86), .074, steel);
      }
    }
  }
}

function cathedral(s: SetPieces) {
  spans(s, true);
  // Broad fluted bases, exposed root fans, moss cushions and hanging lichen.
  for (let i = 0; i < 91; i++) {
    const x = i * 5 + 10, side = i % 2 ? -1 : 1;
    const d = side * (4.9 + 4 * hash01(i * 7));
    const base = s.point(x, d, -.6);
    const top = base.clone();
    top.y += 23 + 11 * hash01(i + 1);
    s.pipe(base, top, 1.13, i % 3 ? 0x463326 : 0x543b2a);
    s.rock(top, 7, 8, 6, 0x253f29);
    for (let j = -1; j <= 1; j++) {
      const root = s.point(x + 2.3 * j, d - 1.45 * side, .07);
      s.pipe(root, s.point(x, d, 3.25), .41, timber);
      s.rock(root, 1.02, .61, 1, j ? 0x6b8937 : 0x487534);
      const limb = s.point(x + 2 * j, d - 2.3 * side, 7.2 + j);
      s.pipe(s.point(x, d, 6), limb, .19, 0x3d3223);
      s.rock(limb, 2.6, 1.2, 1.97, 0x3b642c);
      const vine = limb.clone();
      vine.y -= 2.2 + hash01(i) * 2;
      s.pipe(limb, vine, .065, 0x698d36);
    }
    if (i % 4 === 0) for (const dx of [0, 2.1, 3.2]) {
      s.shaft(s.line(x + dx - 6, -7, 21), s.line(x + dx, 1.5, -1), dx ? .68 : 1.37, 0xffe58a);
    }
  }
}

function quarry(s: SetPieces) {
  const { box, rail } = s.blocks;
  const { ground, plan } = s.course;
  // Shell the existing speed-sensitive wall decks in sheet steel. The
  // striped outside lip makes the high route legible from the approach.
  for (const deck of ground.decks) {
    const a = deck.xs[0]!, b = deck.xs.at(-1)!;
    for (let x = a; x < b; x += .5) {
      const h = plan.at(x).h;
      box(s.line(x, 0, -.075), .49, .18, 2.88, 0x64727b, h);
      box(s.line(x, -1.48, .15), .51, 1.8, .22, 0x46535a, h);
      box(s.line(x, -1.46, 1.07), .5, .18, .29, Number.isInteger(x) ? gold : steel, h);
    }
  }
  for (let x = 10; x < ground.length - 52; x += 6) {
    for (const side of sides) {
      const d = 5.4 * side;
      const a = s.line(x, d, 2.2), b = s.line(x + 6, d, 2.2);
      s.pipe(a, b, .43, side < 0 ? 0xc55625 : 0x78858c);
      s.pipe(a, a.clone().lerp(b, .054), .54, steel);
      rail(s.point(x, d, -.4), a, .32, 0x3a3432);
      s.rock(s.point(x, side * 9), 4, 3 + 6 * hash01(x), 4, x % 4 ? 0x674738 : 0x895941);
    }
  }
  // Excavators: tracked base, glass cab, two-part boom, hydraulic ram and bucket.
  for (const x of [35, 136, 254, 354, 477]) {
    const h = plan.at(x).h;
    const p = (dx: number, y: number, d = 0) => {
      const a = s.line(x + dx, 7 + d);
      return a.setY(ground.height(x) + y);
    };
    box(p(0, -1.4), 11, 4, 5.5, 0x574637, h);
    for (const d of [-1.47, 1.47]) {
      box(p(0, 1, d), 6.8, 1.12, 1, steel, h);
      for (let i = -3; i <= 3; i++) box(p(i, 1, d), .66, 1.2, 1.07, 0x39414a, h);
    }
    box(p(0, 2), 5.6, .96, 3.8, gold, h);
    box(p(-1, 3.6, -1), 2.2, 2.4, 1.7, 0x2c4751, h);
    box(p(-1, 4.89, -1), 2.49, .26, 1.9, gold, h);
    rail(p(-1, 2.5), p(-4, 8, -.9), 1, gold);
    rail(p(-4, 8, -.9), p(-7, 4, -2), .76, gold);
    s.pipe(p(-2.2, 2.45, -.7), p(-4, 7, -1.5), .17, 0xdcd8c9);
    box(p(-7, 3.6, -2), 1.62, 1.38, 2.22, 0x3b3531, h);
  }
}

function avalanche(s: SetPieces) {
  for (let x = 5; x < s.course.ground.length - 34; x += 2) {
    const d = 3.7 + hash01(x) * 2.2;
    const block = s.point(x, -d, .2);
    s.rock(block, 2.4, 1.8, 2.1, 0x465c75);
    block.y += 1.05;
    s.rock(block, 2.58, 1.24, 2.14, 0xe2f7ff);
    for (let i = 0; i < 6; i++) {
      const size = .04 + .31 * hash01(7 * x + i);
      const side = i % 2 ? -1 : 1;
      const p = s.point(x + i / 3, side * (1.65 + size * 5));
      s.rock(p, size, size * .71, size * 1.2, i % 3 ? 0x697d92 : 0x3d5065);
    }
    if (x % 12 === 5) {
      const a = s.point(x, 1.26);
      s.pipe(a, s.point(x, 1.26, 1.38), .045, red);
      s.pipe(s.point(x, 1.26, 1.39), s.point(x, 1.26, 1.62), .059, white);
    }
  }
  for (let x = 44; x < 546; x += 48) {
    const p = s.line(x, 87, -41 + 13 * hash01(x));
    s.rock(p, 59, 54, 59, 0x6590b2);
    p.y += 26;
    s.rock(p, 36, 31, 36, 0xe0f6ff);
  }
  // A snow fence at the gate, with the mesh clear of the shoulder.
  for (let i = 0; i < 15; i++) {
    const x = 12 + i * 1.65;
    s.blocks.rail(s.point(x, -2.4), s.point(x, -2.4, 1.12), .084, red);
    for (const y of [.29, .55, .81]) s.blocks.rail(s.point(x, -2.4, y), s.point(x + 1.65, -2.4, y), .065, red);
  }
}

/** One flowing sheet folds out from each headwall and follows the actual
 * slope across the ford. The high falls use the same shader across the gap. */
function waterworks(s: SetPieces): Clock {
  spans(s, false);
  const pos: number[] = [], uv: number[] = [], indices: number[] = [];
  const pair = (p: THREE.Vector3, q: THREE.Vector3, v: number, first = false) => {
    const i = pos.length / 3;
    pos.push(p.x, p.y, p.z, q.x, q.y, q.z);
    uv.push(0, v, p.distanceTo(q), v);
    if (!first) indices.push(i - 2, i - 1, i, i, i - 1, i + 1);
  };
  for (const { x0, x1 } of WATER_CROSSINGS) {
    const x = (x0 + x1) / 2;
    s.rock(s.point(x, -8.2, 3), 5.8, 7.1, 4.2, 0x294451);
    pair(s.point(x0, -4.5, 10), s.point(x1, -4.5, 10), 0, true);
    for (let d = -3.5; d <= 9; d += .5) {
      pair(s.point(x0, d, .04), s.point(x1, d, .04), 13.5 + d);
    }
    for (let i = 0; i < 15; i++) {
      const dx = x0 + hash01(x * 15 + i) * (x1 - x0);
      s.rock(s.point(dx, -3.24 + hash01(i)), .59, .35, .46, i % 3 ? 0xb4f2fa : 0x368790);
    }
  }
  const x = WATERFALL;
  // Water pouring off an aqueduct over the lip, with an open sightline
  // through the centre of the moving spray to the landing behind it.
  for (const side of sides) {
    s.rock(s.line(x, side * 7, 3), 4.8, 15, 4.6, 0x344657);
    s.blocks.rail(s.line(x, side * 4, -6), s.line(x, side * 4, 14), .68, timber);
  }
  s.blocks.rail(s.line(x, -7, 14), s.line(x, 7, 14), 1.2, 0x38464c);
  pair(s.line(x - .64, -5, 14), s.line(x - .64, 5, 14), 0, true);
  pair(s.line(x, -5, -6), s.line(x, 5, -6), 20);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  const clock = { value: 0 };
  const sheet = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent: true, side: THREE.DoubleSide, depthWrite: false, uniforms: { clock },
    vertexShader: `varying vec2 flow;
      void main(){ flow = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
    fragmentShader: `varying vec2 flow; uniform float clock;
      void main(){
        float v = flow.y - clock * 6.;
        float u = flow.x + .046 * sin(1.7 * v + 2. * flow.x);
        float streak = .5 + .25 * sin(38. * u + v) + .25 * sin(71. * u - v * .8);
        float foam = smoothstep(.6, .95, streak);
        vec3 color = mix(vec3(.035,.48,.72), vec3(.85,1.,1.), foam);
        gl_FragColor = vec4(color, .21 + .47 * foam);
        #include <colorspace_fragment>
      }`,
  }));
  sheet.userData.ink = true;
  s.group.add(sheet);
  return (_, time) => { clock.value = reducedMotion() ? 0 : time; };
}

function lastLight(s: SetPieces): Clock {
  const finish = s.course.ground.length - 5;
  const { rail } = s.blocks;
  for (let x = 10; x < finish - 24; x += 9) {
    const d = x % 2 ? 2.6 : -2.6;
    rail(s.point(x, d), s.point(x, d, 1.54), .07, steel);
    rail(s.point(x, d, .82), s.point(x, d, 1.46), .14, x % 3 ? gold : red);
    const p = s.point(x, -6.8);
    s.rock(p, 6.3, 1.9 + 4 * hash01(x), 4, x % 3 ? 0x693f53 : 0x944a50);
    if (x % 4 === 0) s.rock(s.line(x, 96, -54), 43, 54 + 21 * hash01(x), 28, 0x804365);
  }
  // A low sun aligned with the straight run-out, above the distant saddle.
  const sun = new THREE.Mesh(new THREE.CircleGeometry(14, 48), new THREE.MeshBasicMaterial({ color: 0xffbb62, fog: false }));
  sun.position.copy(s.line(finish + 135, 24, 6));
  sun.lookAt(s.line(finish, 0));
  s.group.add(sun);
  const count = 96;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const tint = new THREE.Color();
  const centres = [s.line(finish + 17, -8, 7), s.line(finish + 23, 9, 10), s.line(finish + 15, 1, 8)];
  const hues = [0xffb342, 0xff506e, 0x7dffff];
  for (let i = 0; i < count; i++) tint.setHex(hues[i % 3]!).toArray(colors, 3 * i);
  const geo = new THREE.BufferGeometry();
  const sparks = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', sparks);
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const stars = new THREE.Points(geo, new THREE.PointsMaterial({ size: .32, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  stars.frustumCulled = false;
  s.group.add(stars);
  return (run, time) => {
    stars.visible = run.bike.x >= run.finishX - FIREWORKS;
    if (!stars.visible) return;
    const quiet = reducedMotion();
    for (let i = 0; i < count; i++) {
      const c = centres[i % 3]!;
      const angle = 2.4 * i;
      const u = quiet ? .5 : (time / 1.78 + (i % 3) / 3) % 1;
      const radius = (1 - (1 - u) ** 3) * (3 + 4 * hash01(i));
      sparks.setXYZ(i, c.x + Math.sin(i) * radius * .52, c.y + Math.sin(angle) * radius - 11 * u ** 3, c.z + Math.cos(angle) * radius);
    }
    sparks.needsUpdate = true;
  };
}

function underground(s: SetPieces): Clock {
  const { rail, box } = s.blocks;
  const from = 26;
  const { plan } = s.course;
  const positions: number[] = [], colors: number[] = [];
  const tint = new THREE.Color();
  const section = [[-4.85,-3], [-4.47,4.9], [-2.31,6.76], [2.31,6.76], [4.47,4.9], [4.85,-3]] as const;
  const wall = (x: number) => section.map(([d,y], i) => s.line(x, d * (1 + .09 * hash01(x + i)), y + .46 * hash01(x - i)));
  let prev = wall(from);
  // Continuous faceted shell: even in bends the camera cannot see sky
  // between timber sets. A shared cross-section seals each seam.
  for (let x = from + 2; x <= MINE_EXIT; x += 2) {
    const next = wall(x);
    for (let i = 1; i < prev.length; i++) {
      tint.setHex(i === 3 ? 0x1f2027 : 0x35303a).multiplyScalar(.5 + hash01(x + i));
      for (const p of [prev[i - 1]!, prev[i]!, next[i]!, next[i]!, next[i - 1]!, prev[i - 1]!]) {
        positions.push(p.x, p.y, p.z);
        colors.push(tint.r, tint.g, tint.b);
      }
    }
    prev = next;
    for (const side of sides) {
      rail(s.point(x - 2, side * .83, .05), s.point(x, side * .83, .05), .078, 0xb3aaa1);
      s.pipe(s.line(x - 2, side * 3.57, 3.35), s.line(x, side * 3.57, 3.35), .1, steel);
    }
    for (const dx of [0, .99]) rail(s.point(x - dx, -1.15, -.046), s.point(x - dx, 1.15, -.046), .14, timber);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const tunnel = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true }));
  tunnel.castShadow = tunnel.receiveShadow = true;
  tunnel.userData.inkNoHull = true;
  s.group.add(tunnel);
  const lamps: THREE.Vector3[] = [];
  for (let x = from; x <= MINE_EXIT; x += 8) {
    for (const side of sides) {
      rail(s.line(x, side * 3.89, -2), s.line(x, side * 3.66, 5.84), .39, cedar);
      rail(s.line(x, side * 3.77, 3.85), s.line(x, side * 2, 5.62), .28, timber);
      box(s.line(x, side * 3.72, 2.24), .48, .57, .51, gold, plan.at(x).h);
    }
    rail(s.line(x, -4, 5.83), s.line(x, 4, 5.83), .48, timber);
    const lamp = s.line(x, 0, 5.34);
    box(s.line(x, 0, 5.55), .55, .29, 2.36, steel, plan.at(x).h);
    s.pipe(s.line(x, -1, 5.34), s.line(x, 1, 5.34), .144, 0xfff0c5);
    s.shaft(lamp, s.line(x, 0, -.18), 2.88, 0xffbb66);
    lamps.push(lamp);
  }
  // Pool two lights between the neighbouring fixed lamps; intensity goes
  // to zero before switching stations, including when seeking a replay.
  const lights = [new THREE.PointLight(0xffbc68, 0, 10), new THREE.PointLight(0xffbc68, 0, 10)];
  s.group.add(...lights);
  return run => {
    const station = (run.bike.x - from) / 8;
    for (let i = 0; i < 2; i++) {
      const j = Math.floor(station) + i, lamp = lamps[j];
      const light = lights[i]!;
      light.intensity = lamp ? 89 * (1 - Math.abs(station - j)) : 0;
      if (lamp) light.position.copy(lamp);
    }
  };
}

export function signatureScenery(group: THREE.Group, course: Course, at: Surface): Clock | undefined {
  if (course.activity?.kind !== 'signature') return;
  const s = new SetPieces(group, course, at);
  let clock: Clock | undefined;
  switch (course.trail?.id) {
    case 'cathedral': cathedral(s); break;
    case 'quarry': quarry(s); break;
    case 'avalanche': avalanche(s); break;
    case 'waterworks': clock = waterworks(s); break;
    case 'last-light': clock = lastLight(s); break;
    case 'underground': clock = underground(s); break;
  }
  s.mount();
  return clock;
}
