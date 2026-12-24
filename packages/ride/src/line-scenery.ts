import * as THREE from 'three';
import type { Course } from './course.ts';
import { enhanced } from './pressure.ts';
import { gatesFor, lineRise, LOG_HEIGHT, type TrailLine } from './lines.ts';

/** One flat-lit batch. All offsets are tyre metres, including on the banking;
 * independently sample each plank corner so the boards follow the actual turn. */
export function lineScenery(course: Course, lines: readonly TrailLine[], at: (x: number, d: number) => [number, number, number]) {
  const pos: number[] = [], col: number[] = [], index: number[] = [];
  const tint = new THREE.Color();
  const point = (x: number, d: number, lift: number) => {
    const [u, y, v] = at(x, d);
    return new THREE.Vector3(u, y + lift, v);
  };
  const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, color: string) => {
    const i = pos.length / 3;
    tint.set(color);
    for (const p of [a, b, c, d]) {
      pos.push(p.x, p.y, p.z);
      col.push(tint.r, tint.g, tint.b);
    }
    index.push(i, i + 1, i + 2, i, i + 2, i + 3);
  };
  const up = new THREE.Vector3(0, 1, 0);
  const tube = (a: THREE.Vector3, b: THREE.Vector3, r: number, color: string, cap = color) => {
    const axis = b.clone().sub(a).normalize();
    const u = new THREE.Vector3().crossVectors(axis, Math.abs(axis.y) < .9 ? up : new THREE.Vector3(1, 0, 0)).normalize();
    const v = new THREE.Vector3().crossVectors(axis, u);
    let prev = u.clone().multiplyScalar(r);
    for (let i = 1; i <= 8; i++) {
      const t = i * Math.PI / 4;
      const next = u.clone().multiplyScalar(r * Math.cos(t)).addScaledVector(v, r * Math.sin(t));
      const a0 = a.clone().add(prev), a1 = a.clone().add(next), b0 = b.clone().add(prev), b1 = b.clone().add(next);
      quad(a0, a1, b1, b0, color);
      if (i % 2) {
        const mid = u.clone().multiplyScalar(r * Math.cos(t + Math.PI / 4)).addScaledVector(v, r * Math.sin(t + Math.PI / 4));
        quad(b, b0, b1, b.clone().add(mid), cap);
        quad(a, a.clone().add(mid), a1, a0, cap);
      }
      prev = next;
    }
  };
  const timber = '#6e452b', fresh = '#ffca79', chalk = '#ffeac3';
  for (const line of lines) {
    const { kind, x0, lip, d, half } = line;
    // A pair of turquoise chevrons on the approach, repeated at the split.
    if ((enhanced || line === course.trail?.choice?.line) && kind !== 'storm' && kind !== 'log') {
      const marks = line.commit === undefined ? [x0 - 12, x0 - 6, x0 - 1] : [x0 - 8, x0, x0 + 8, line.lip - 12, line.lip - 5];
      for (const x of marks) {
        if (x < 0 || course.ground.pits.some(p => x >= p.x0 && x <= p.x1)) continue;
        const tip = point(x, d, .053);
        for (const dir of [-1, 1]) {
          const edge = d + dir * half * .68;
          quad(tip, point(x - .51, edge, .053), point(x - .77, edge, .053), point(x - .26, d, .053), '#38efda');
        }
      }
    }
    if (kind === 'log' || kind === 'storm') {
      const side = Math.sign(d);
      const r = LOG_HEIGHT / 2;
      const stump = d + side * half;
      tube(point(lip, stump, r), point(lip, d - side * half, r), r, '#503223', fresh);
      tube(point(lip, stump, 0), point(lip + .06, stump, .67), .23, timber, fresh);
      for (const dir of [-1, 1]) tube(point(lip, d, r), point(lip + dir * .43, d + dir * .16, .4), .045, timber, fresh);
      continue;
    }
    if (kind === 'chute' || kind === 'transfer') {
      // Split the dirt with a low broken spine, leaving the entry and the
      // catch open. A matching pair of white rocks pick out each gap edge.
      const side = Math.sign(d), seam = d - side * half;
      if (kind === 'chute') {
        for (let x = lip; x < line.x1 - 2; x += 1.32) {
          const h = .12 + .045 * Math.sin(x * 3);
          tube(point(x, seam, h), point(x + 1, seam, h * .7), h, '#80684a');
        }
      } else {
        for (const x of [lip + 1.7, lip + 8.1]) {
          for (const edge of [seam, d + side * half]) tube(point(x, edge, 0), point(x, edge, .32), .064, chalk);
        }
      }
      continue;
    }
    const stone = kind === 'rock' || kind === 'triple';
    const n = Math.ceil((lip - x0) / (stone ? .78 : .3));
    const step = (lip - x0) / n;
    const top = (x: number, edge: number) => point(x, edge, .036 + lineRise(line, x));
    const near = d - half, far = d + half;
    for (let i = 0; i < n; i++) {
      const x = x0 + i * step, to = x + step - (stone ? 0 : .015);
      const a = top(x, near), b = top(to, near), c = top(to, far), e = top(x, far);
      const surface = kind === 'rock' ? (i % 3 ? '#879598' : '#a5aba4') : kind === 'triple' ? '#d79150' :
        i === n - 1 || kind === 'kicker' && i % 6 === 0 ? '#ffb137' : i % 3 ? '#c2894d' : '#e9af69';
      quad(a, b, c, e, surface);
      const base = (p: THREE.Vector3, x: number, edge: number) => stone ? point(x, edge, -.08) : p.clone().addScaledVector(up, -.12);
      const aa = base(a, x, near), bb = base(b, to, near), cc = base(c, to, far), ee = base(e, x, far);
      const side = kind === 'rock' ? '#485259' : timber;
      quad(aa, bb, b, a, side);
      quad(e, c, cc, ee, side);
      if (!stone || i === n - 1) quad(b, bb, cc, c, side);
      if (!stone) {
        quad(aa, a, e, ee, side);
        if (i % 6 === 4 || i === n - 1) {
          for (const edge of [near + .09, far - .09]) {
            tube(point(x, edge, -.13), point(x, edge, lineRise(line, x)), .072, timber);
          }
        }
      }
    }
  }
  if (course.event === 'race') {
    for (const [i, { x, d, half }] of gatesFor(course.trail!).entries()) {
      const color = i % 2 ? '#178cf5' : '#ff473c';
      for (const side of [-1, 1]) {
        const pole = d + side * half;
        const base = point(x, pole, -.06);
        const flag = (h: number, w = 0) => {
          const p = point(x, pole + w * side, 0);
          p.y = base.y + h;
          return p;
        };
        tube(base, flag(1.83), .034, chalk);
        tube(flag(.61), flag(.96), .039, color);
        quad(flag(1.28), flag(1.83), flag(1.75, .42), flag(1.32, .42), color);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, side: THREE.DoubleSide }));
  mesh.receiveShadow = mesh.castShadow = true;
  mesh.userData.inkNoHull = true;
  return mesh;
}
