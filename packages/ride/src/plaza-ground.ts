import { LIFT_LANDMARKS } from '@viz/core';
import * as THREE from 'three';

export const villagePaint = Number.parseInt(LIFT_LANDMARKS.trailhead.color.slice(1), 16);
const packed = new THREE.Color(0xb98156), gravel = new THREE.Color(0xa19580), verge = new THREE.Color(0x807864);

/** A static ground decal: feathered gravel and flat wayfinding paint in one batch. */
export function plazaGround(at: (station: number, offset: number) => [number, number, number]) {
  const xyz: number[] = [], rgba: number[] = [], indices: number[] = [];
  const tint = new THREE.Color();
  const vertex = (s: number, d: number, lift: number, alpha: number) => {
    const [x, y, z] = at(s, d);
    xyz.push(x, y + lift, z);
    rgba.push(tint.r, tint.g, tint.b, alpha);
  };
  const quad = (a: number, b: number, c: number, d: number) => indices.push(a, b, c, b, d, c);

  function surface(from: number, to: number, min: number, max: number,
    sample: (s: number, d: number, ground: { pack: number; alpha: number }) => void) {
    const rows = Math.ceil((to - from) * 2), columns = Math.ceil((max - min) * 2);
    const lerp = THREE.MathUtils.lerp;
    const ground = { pack: 0, alpha: 0 };
    for (let row = 0; row <= rows; row++) {
      const s = lerp(from, to, row / rows);
      for (let col = 0; col <= columns; col++) {
        const d = lerp(min, max, col / columns);
        const grit = Math.sin(13.7 * s + 9.3 * d) * Math.cos(7.1 * d - 2.9 * s);
        const i = xyz.length / 3;
        sample(s, d, ground);
        const { pack, alpha } = ground;
        tint.copy(gravel).lerp(packed, pack).lerp(verge, .45 * (1 - alpha)).multiplyScalar(1 + .1 * grit);
        vertex(s, d, .025, alpha);
        if (row && col) quad(i - columns - 2, i - columns - 1, i - 1, i);
      }
    }
  }

  function stroke(s0: number, d0: number, s1: number, d1: number, width: number, color: number, alpha: number) {
    const ds = s1 - s0, dd = d1 - d0;
    const half = width * .5 / Math.hypot(ds, dd);
    const s = -dd * half, d = ds * half;
    const i = xyz.length / 3;
    tint.setHex(color);
    vertex(s0 - s, d0 - d, .045, alpha);
    vertex(s0 + s, d0 + d, .045, alpha);
    vertex(s1 - s, d1 - d, .045, alpha);
    vertex(s1 + s, d1 + d, .045, alpha);
    quad(i, i + 1, i + 2, i + 3);
  }

  // Keep the orange leg distinct even where it crosses the sunlit clay.
  function mark(s0: number, d0: number, s1: number, d1: number, width: number, color: number) {
    stroke(s0, d0, s1, d1, width + .16, 0x4a382a, .86);
    stroke(s0, d0, s1, d1, width, color, .98);
  }

  function arrow(s: number, d: number, slope: number, color: number) {
    const norm = 1 / Math.hypot(1, slope);
    for (const side of [-1, 1]) {
      mark(s + norm * (-.82 - side * .63 * slope), d + norm * (-.82 * slope + side * .63), s, d, .22, color);
    }
  }

  function stopBar(s: number, d: number, half: number, color: number) {
    mark(s, d - half, s, d + half, .24, color);
    for (const side of [-1, 1]) {
      mark(s - 1.35, d + side * half, s + .115, d + side * half, .18, color);
    }
  }

  function draw(parent: THREE.Group, name: string) {
    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(indices);
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(rgba, 4));
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 1, transparent: true, depthWrite: false,
    }));
    mesh.name = name;
    mesh.receiveShadow = mesh.userData.inkNoHull = true;
    parent.add(mesh);
  }

  return { surface, stroke, arrow, stopBar, draw };
}
