import { LIFT_ORANGE, LIFT_PLAZA } from '@viz/core';
import * as THREE from 'three';
import { BOTTOM, EDGE, TOP, SUMMIT, bridges, cable, chairX, grade, inGlade, jumps, lineAt, lines, marked, onSlab, type Hillside, type RangeRide } from './range-world.ts';

function landscape(scene: THREE.Scene, hill: Hillside, random: () => number) {
  const position = new Float32Array(hill.heights.length * 3), color = new Float32Array(position.length);
  const index = new Uint32Array(-TOP * (hill.stride - 1) * 6), tint = new THREE.Color();
  let v = 0, i = 0;
  for (let z = TOP; z <= 0; z++) for (let x = -EDGE; x <= EDGE; x++, v++) {
    position[v * 3] = x; position[v * 3 + 1] = hill.heights[v]!; position[v * 3 + 2] = z;
    const lane = lineAt(x, z), clearing = inGlade(x, z);
    const ravine = bridges.some(b => Math.abs(z - b.z) < b.half - 2 && Math.abs(x) < 72);
    const dirt = lane >= 0 && lane < marked && (!ravine || lane > 0);
    const slab = onSlab(x, z);
    const grass = Math.sin(x * .17) + Math.cos(z * .09 + x * .06);
    const colorHex = dirt ? lane === 2 ? 0xebac77 : 0xedbc7f : lane >= marked ? 0xbba564
      : ravine ? bridges.some(b => Math.abs(z - b.z) < 3) ? 0xdfbb8b : 0x707b79
      : slab ? 0xa59a91 : clearing ? 0xc9cd72 : z < -395 ? 0xb6bfa0 : grass > 0 ? 0x80a762 : 0x709963;
    tint.setHex(colorHex).multiplyScalar(.91 + .16 * random()).toArray(color, v * 3);
    if (x < EDGE && z < 0) {
      const b = v + hill.stride;
      index[i++] = v; index[i++] = b; index[i++] = v + 1;
      index[i++] = b; index[i++] = b + 1; index[i++] = v + 1;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.computeVertexNormals();
  scene.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })));
  const meadow = new THREE.Mesh(new THREE.PlaneGeometry(EDGE * 2, BOTTOM), new THREE.MeshLambertMaterial({ color: 0x87a963 }));
  meadow.rotation.x = -Math.PI / 2;
  meadow.position.z = BOTTOM / 2;
  scene.add(meadow);
}

function sign(scene: THREE.Scene, text: string, stripe: string, x: number, y: number, z: number, width = 4.8) {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 128;
  const brush = canvas.getContext('2d')!;
  brush.fillStyle = '#132a32'; brush.fillRect(0, 0, 512, 128);
  brush.fillStyle = stripe; brush.fillRect(8, 9, 496, 110);
  brush.fillStyle = '#132a32'; brush.fillRect(22, 14, 477, 100);
  brush.fillStyle = '#fff7df'; brush.font = 'italic 1000 60px system-ui'; brush.textAlign = 'center';
  brush.fillText(text.toUpperCase(), 262, 87, 452);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map }));
  sprite.position.set(x, y + 2.7, z);
  sprite.scale.set(width, width / 4, 1);
  scene.add(sprite);
}

/** Static solids are batched by shape; colours, sizes and inclinations stay per instance. */
export function makeScenery(scene: THREE.Scene, hill: Hillside, plaza = false) {
  let seed = 1977;
  const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  scene.background = new THREE.Color(0xb5e4f1);
  scene.fog = new THREE.FogExp2(0xc4e5e4, .0058);
  const sun = new THREE.DirectionalLight(0xfff1cb, 1.8);
  sun.position.set(35, 64, -23);
  scene.add(new THREE.HemisphereLight(0xfffdf2, 0xa7b2cd, 1.75), sun);
  landscape(scene, hill, random);

  const tint = new THREE.Color(), transform = new THREE.Object3D();
  const solid = new THREE.MeshLambertMaterial({ flatShading: true });
  function batch(geometry: THREE.BufferGeometry, capacity: number) {
    const mesh = new THREE.InstancedMesh(geometry, solid, capacity);
    mesh.count = 0;
    scene.add(mesh);
    return (x: number, y: number, z: number, w: number, h: number, d: number, color: number | string, rx = 0, ry = 0) => {
      transform.position.set(x, y, z); transform.scale.set(w, h, d); transform.rotation.set(rx, ry, 0);
      transform.updateMatrix();
      mesh.setColorAt(mesh.count, tint.set(color));
      mesh.setMatrixAt(mesh.count++, transform.matrix);
    };
  }
  const box = batch(new THREE.BoxGeometry(), 2400);
  const fir = batch(new THREE.ConeGeometry(1, 1, 7), 2800);
  const rock = batch(new THREE.DodecahedronGeometry(), 1500);
  const shade = batch(new THREE.CircleGeometry(1, 8).rotateX(-Math.PI / 2), 1300);
  const trunks = new Set<number>();
  for (let i = 0; i < 1200; i++) {
    const x = Math.round((random() - .5) * 216), z = -Math.round(random() * 371 + 18);
    if (lineAt(x, z, 4) >= 0 || inGlade(x, z) || bridges.some(b => Math.abs(z - b.z) <= b.half)) continue;
    const y = hill.ground(x, z), angle = random() * 6;
    if (onSlab(x, z) || random() < .14) {
      rock(x, y - .16, z, .4 + random(), .33 + random() * .32, 1.1, 0x73787c, 0, angle);
      continue;
    }
    trunks.add(x + z * hill.stride);
    const h = 4 + random() * 8, autumn = random() < .14;
    box(x, y + h * .22, z, .36, h * .6, .36, 0x624639, 0, angle);
    fir(x, y + h * .54, z, h * .21, h * .58, h * .21, autumn ? 0xd67831 : 0x1e5245, 0, angle);
    fir(x, y + h * .79, z, h * .16, h * .56, h * .16, autumn ? 0xf3b637 : 0x32755b, 0, angle);
    shade(x, y + .055, z, 1.6, 1, 1.5, 0x426951, .23);
  }
  // Overlapping serrated ridges outside the rideable shelf.
  for (let i = 0; i < 100; i++) {
    const x = i < 68 ? (i % 2 ? -1 : 1) * (163 + random() * 77) : random() * 420 - 210;
    const z = i < 68 ? TOP + (BOTTOM - TOP) * random() : i % 2 ? TOP - 55 : BOTTOM + 65;
    const h = 64 + random() * 116;
    fir(x, grade(z) + h * .19, z, 67, h, 76, i % 2 ? 0x527c85 : 0x658b8c);
    fir(x, grade(z) + h * .596, z, 14, h * .2, 16, 0xeaf6e8);
  }
  for (const b of bridges) {
    const angle = Math.atan(.236);
    for (let z = b.z - b.half; z < b.z + b.half; z++) {
      box(0, grade(z + .5) - .105, z + .5, 5.2, .22, .993, z % 2 ? 0xd09755 : 0xb7804e, angle);
    }
    for (const side of [-1, 1]) {
      box(side * 2, grade(b.z) - .37, b.z, .36, .36, b.half * 2.04, 0x50372c, angle);
      for (const k of [-1, 1]) {
        const z = b.z + k * 8;
        box(side * 2, grade(z) - 3.2, z, .43, 6.4, .43, 0x654333);
        box(side * 2.53, grade(z) + .5, z, .16, 1, .16, 0xffc049);
      }
    }
  }
  for (const j of jumps) for (const side of [-1, 1]) {
    const x = lines[j.line]!.x(j.z) + side * 3.4;
    const y = hill.ground(x, j.z);
    box(x, y + .73, j.z, .084, 1.46, .084, 0x263e41);
    box(x + side * .28, y + 1.25, j.z, .53, .42, .055, lines[j.line]!.color);
  }
  for (let i = 0; i < marked; i++) {
    const line = lines[i]!;
    for (const z of [-392, -327, -280, -191, -140, -68]) {
      const x = line.x(z) + (i === 1 ? 4.8 : -4.8);
      box(x, hill.ground(x, z) + 1.3, z, .16, 2.6, .16, 0x614134);
      sign(scene, line.name, line.color, x, hill.ground(x, z), z);
    }
  }
  for (let z = SUMMIT; z <= 0; z += 60) {
    const height = cable(z) - grade(z);
    for (const side of [-1, 1]) {
      box(side * 4.4, grade(z) + height / 2, z, .42, height + .75, .42, 0x35474a);
      box(side * 4.4, grade(z) + .8, z, .72, 1.6, .75, 0xe98c32);
    }
    box(0, cable(z) + .44, z, 9.5, .45, .72, 0x314849);
    if (z === 0 && plaza) {
      // Reskin the range's actual lower terminal, rather than placing a second lift on Main Street.
      box(0, height + .82, z, 10.6, .46, 5.2, LIFT_ORANGE);
      box(0, height + 1.15, z, 9.95, .2, 4.7, LIFT_ORANGE);
      box(0, height + .47, z + 2.45, 10.2, .69, .18, 0x1d3640);
      sign(scene, LIFT_PLAZA, LIFT_ORANGE, 0, height - 2.23, z + 2.62, 4.6);
      box(0, .035, z + 3.8, 9.4, .032, .12, LIFT_ORANGE);
    } else if (z === 0 || z === SUMMIT) {
      box(0, cable(z) + 1.05, z, 10.6, .85, 5.2, 0xb04d36);
      sign(scene, z === 0 ? 'Chair 01' : 'Summit', '#ffbc42', 0, cable(z) - 1.4, z + 2.64);
    }
  }
  for (let z = SUMMIT; z < 0; z += 5) {
    const delta = cable(z) - cable(z + 5);
    for (const side of [-1, 1]) box(chairX * side, cable(z) - delta / 2, z + 2.5, .064, .07, Math.hypot(5, delta) + .02, 0x26353d, Math.atan(delta / 5));
  }
  const chair = new THREE.Group(), steel = new THREE.MeshLambertMaterial({ color: 0x1d3640 });
  const red = new THREE.MeshLambertMaterial({ color: 0xe75131 });
  for (const [x, y, z, w, h, d] of [[0, -2.24, 0, 2.36, .15, .66], [0, -1.93, .31, 2.36, .63, .13], [0, -.87, .34, .11, 1.89, .11], [0, -1.91, -.37, 2.31, .08, .08]] as const) {
    const part = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), w > 2 && d > .1 ? red : steel);
    part.position.set(x, y, z);
    chair.add(part);
  }
  const chairs = Array.from({ length: 19 }, () => chair.clone());
  scene.add(chair, ...chairs);
  return {
    tree(x: number, z: number) { return trunks.has(Math.round(x) + Math.round(z) * hill.stride); },
    update(ride: RangeRide, seconds: number) {
      chair.visible = ride.lift;
      chair.position.set(chairX, cable(ride.z), ride.z);
      for (let i = 0; i < chairs.length; i++) {
        const car = chairs[i]!;
        const distance = ((ride.lift ? -ride.z : seconds * 16) + (i + 1) * 42) % 840;
        const uphill = distance < 420, z = uphill ? -distance : distance - 840;
        car.position.set(uphill ? chairX : -chairX, cable(z), z);
        car.rotation.y = uphill ? 0 : Math.PI;
      }
    },
  };
}
