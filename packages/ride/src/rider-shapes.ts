import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Vertical cuts of one 512 × 1024 print sheet. Each drawing uses 512 × 256 coordinates.
export const cuts = {
  shirt: [0, 256], helmet: [256, 256], sleeve: [512, 96], lens: [608, 64],
  peak: [672, 48], jaw: [720, 48], hood: [768, 48], hem: [816, 32],
  shoe: [848, 32], glove: [880, 32], pants: [912, 64], fork: [976, 48],
} as const;

// Walk from the chest around the left side to the broad, almost flat back and round
// again. The back patch spans the middle facets rather than wrapping onto the sides.
const section = [
  [1, 0], [0.95, -0.49], [0.8, -0.87], [0.5, -1], [0.17, -0.85], [0.025, -0.44],
  [0, 0], [0.025, 0.44], [0.17, 0.85], [0.5, 1], [0.8, 0.87], [0.95, 0.49], [1, 0],
] as const;

type Ring = [printY: number, y: number, back: number, front: number, halfWidth: number];

/** Closed lofts, top to bottom. The ink pass welds the print seam for the silhouette. */
function panel(cut: keyof typeof cuts, rings: Ring[]): THREE.BufferGeometry {
  const [start, height] = cuts[cut];
  const stride = section.length;
  const positions: number[] = [], uv: number[] = [], indices: number[] = [];
  for (const [v, y, back, front, width] of rings) {
    const row = positions.length / 3;
    for (const [j, [x, z]] of section.entries()) {
      positions.push(back + x * (front - back), y, z * width);
      uv.push(j / (stride - 1), 1 - (start + 2 + v / 256 * (height - 4)) / 1024);
      if (row && j) {
        const i = row + j;
        indices.push(i - stride - 1, i - 1, i - stride, i - stride, i - 1, i);
      }
    }
  }
  const bottom = (rings.length - 1) * stride;
  for (let i = 1; i < stride - 2; i++) {
    indices.push(0, i, i + 1, bottom, bottom + i + 1, bottom + i);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// The lens and chin face forward, so turn the broad printable face of those
// pieces toward +X. All four parts travel together, including the ink hull.
const head = mergeGeometries([
  panel('helmet', [
    [0, 0.205, -0.09, 0.065, 0.079], [22, 0.19, -0.138, 0.11, 0.123],
    [67, 0.127, -0.177, 0.158, 0.165], [93, 0.084, -0.191, 0.167, 0.17],
    [100, 0.078, -0.2, 0.171, 0.179], [157, -0.002, -0.198, 0.162, 0.178],
    [163, -0.008, -0.185, 0.157, 0.166], [212, -0.084, -0.153, 0.134, 0.156],
    [256, -0.132, -0.094, 0.111, 0.108],
  ]),
  panel('lens', [
    [0, 0.101, -0.2, -0.056, 0.139], [44, 0.081, -0.218, -0.052, 0.167],
    [156, 0.007, -0.232, -0.064, 0.158], [220, -0.029, -0.204, -0.07, 0.135],
    [256, -0.038, -0.173, -0.072, 0.111],
  ]).rotateY(Math.PI),
  panel('jaw', [
    [0, -0.034, -0.242, 0.005, 0.13], [74, -0.053, -0.268, 0.035, 0.147],
    [174, -0.111, -0.256, 0.054, 0.129], [256, -0.145, -0.21, -0.002, 0.091],
  ]).rotateY(Math.PI),
  panel('peak', [
    [0, 0.127, 0.02, 0.278, 0.123], [76, 0.112, -0.035, 0.307, 0.179],
    [184, 0.095, -0.01, 0.312, 0.185], [256, 0.084, 0.011, 0.266, 0.151],
  ]).rotateZ(0.165),
]);

/** Small parts baked into one draw per wheel. Tread blocks show rotation edge-on. */
function runningGear() {
  const parts: THREE.BufferGeometry[] = [];
  const tint = new THREE.Color();
  const add = (geo: THREE.BufferGeometry, paint: string) => {
    tint.set(paint);
    const colors = new THREE.BufferAttribute(new Float32Array(geo.getAttribute('position').count * 3), 3);
    for (let i = 0; i < colors.count; i++) colors.setXYZ(i, tint.r, tint.g, tint.b);
    geo.setAttribute('color', colors);
    parts.push(geo);
  };
  const spoke = new THREE.BoxGeometry(0.005, 0.245, 0.005).translate(0, 0.147, 0);
  const block = new THREE.BoxGeometry(0.035, 0.019, 0.043);
  for (let i = 0; i < 24; i++) {
    const a = i * Math.PI / 12;
    for (const side of [-1, 1]) {
      add(block.clone().rotateY(side * 0.38).translate(0, 0.351, side * 0.022).rotateZ(a), i % 3 ? '#333446' : '#454656');
    }
  }
  add(new THREE.TorusGeometry(0.266, 0.009, 5, 32), '#536171');
  add(new THREE.TorusGeometry(0.079, 0.013, 5, 20).translate(0, 0, -0.038), '#b2c2c7');
  add(new THREE.CylinderGeometry(0.038, 0.038, 0.132, 8).rotateX(Math.PI / 2), '#1a1e31');
  add(new THREE.CylinderGeometry(0.02, 0.02, 0.138, 8).rotateX(Math.PI / 2), '#e2d9b9');
  const hardware = mergeGeometries(parts);
  parts.length = 0;
  for (let i = 0; i < 24; i++) add(spoke.clone().rotateZ(i * Math.PI / 12), '#212034');
  const spokes = mergeGeometries(parts);
  // Rivals retain the original single draw. Only the player's spokes expose
  // a tangential sweep target, widening in proportion to radius.
  const wheel = mergeGeometries([hardware, spokes]);
  const sweep = spokes.getAttribute('position').clone();
  const local = spoke.getAttribute('position');
  for (let i = 0; i < sweep.count; i++) {
    const x = sweep.getX(i), y = sweep.getY(i);
    const side = Math.sign(local.getX(i % local.count));
    sweep.setXY(i, x + side * y * 0.1, y - side * x * 0.1);
  }
  spokes.morphAttributes.position = [sweep];
  return { wheel, hardware, spokes };
}

// Every rider owns paint and pivots, never a copy of the moulds.
const tailPath = new THREE.CatmullRomCurve3([
  new THREE.Vector3(), new THREE.Vector3(-0.12, 0.023, 0.035),
  new THREE.Vector3(-0.29, -0.028, 0.05), new THREE.Vector3(-0.43, 0.018, 0.079),
]);
const ribs = Array.from({ length: 11 }, (_, i) => new THREE.Vector2(i % 2 ? 1.68 : 1, (i - 5) * 0.05));

export const forms = {
  head,
  ...runningGear(),
  ribbon: new THREE.TubeGeometry(tailPath, 9, 0.029, 5),
  crest: new THREE.OctahedronGeometry(1),
  boot: new THREE.LatheGeometry(ribs, 8),
  band: new THREE.CylinderGeometry(1.16, 1.16, 0.18, 8),
  guard: new THREE.CylinderGeometry(1.1, 1.85, 0.58, 5),
  hub: new THREE.CylinderGeometry(0.061, 0.061, 0.162, 8).rotateX(Math.PI / 2),
  rim: new THREE.TorusGeometry(0.258, 0.022, 6, 24),
  rotor: new THREE.CylinderGeometry(0.103, 0.103, 0.025, 8).rotateX(Math.PI / 2),
  shirt: panel('shirt', [
    [0, 0.585, -0.095, 0.086, 0.172], [25, 0.5, -0.136, 0.129, 0.249],
    [67, 0.326, -0.155, 0.143, 0.274], [124, 0.073, -0.149, 0.138, 0.25],
    [165, -0.115, -0.142, 0.118, 0.228], [190, -0.235, -0.157, 0.118, 0.249],
    [201, -0.279, -0.143, 0.114, 0.234], [232, -0.419, -0.172, 0.115, 0.264],
    [241, -0.457, -0.151, 0.119, 0.25], [256, -0.538, -0.17, 0.117, 0.264],
  ]),
  hood: panel('hood', [
    [0, 0.116, -0.076, 0.064, 0.157], [38, 0.09, -0.081, 0.084, 0.179],
    [166, -0.055, -0.066, 0.069, 0.151], [256, -0.121, -0.045, 0.04, 0.063],
  ]),
  hem: panel('hem', [
    [0, 0.02, -0.009, 0.039, 0.194], [132, -0.118, -0.018, 0.02, 0.232],
    [256, -0.227, -0.05, -0.017, 0.25],
  ]),
  // Unit-length bones, with a little overlap to close the bent elbows and knees.
  sleeve: panel('sleeve', [
    [0, 0.59, -0.65, 0.65, 0.7], [31, 0.5, -1, 1, 1], [76, 0.29, -1.12, 1.12, 1.09],
    [137, 0.01, -1.04, 1.04, 1.04], [202, -0.28, -1.21, 1.21, 1.16],
    [236, -0.47, -1.1, 1.1, 1.08], [256, -0.57, -0.77, 0.77, 0.77],
  ]),
  forearm: panel('sleeve', [
    [0, 0.51, -0.74, 0.74, 0.74], [66, 0.21, -0.93, 0.93, 0.93],
    [167, -0.18, -1.13, 1.13, 1.13], [256, -0.56, -1.09, 1.09, 1.09],
  ]),
  leg: panel('pants', [
    [0, 0.59, -0.69, 0.69, 0.69], [27, 0.49, -0.96, 0.96, 0.96],
    [156, -0.13, -1.06, 1.06, 1.06], [200, -0.26, -0.99, 0.99, 0.99],
    [221, -0.37, -1.13, 1.13, 1.13], [256, -0.56, -1.01, 1.01, 1.01],
  ]),
  glove: panel('glove', [
    [0, 0.063, -0.055, 0.044, 0.048], [99, 0.017, -0.08, 0.071, 0.068],
    [168, -0.018, -0.068, 0.077, 0.064], [256, -0.055, -0.044, 0.045, 0.052],
  ]),
  shoe: panel('shoe', [
    [0, 0.068, -0.098, 0.045, 0.057], [126, 0.012, -0.113, 0.134, 0.069],
    [182, -0.021, -0.11, 0.152, 0.069], [256, -0.055, -0.107, 0.132, 0.064],
  ]),
  fork: panel('fork', [
    [0, 0.51, -0.85, 0.85, 0.85], [38, 0.4, -1.09, 1.09, 1.09],
    [148, -0.076, -1.15, 1.15, 1.15], [160, -0.12, -1.32, 1.32, 1.32],
    [175, -0.16, -0.85, 0.85, 0.85], [256, -0.51, -0.85, 0.85, 0.85],
  ]),
};
