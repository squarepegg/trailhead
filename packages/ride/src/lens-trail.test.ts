import * as THREE from 'three';
import { expect, it } from 'vitest';
import { tyreSpray } from './lens-trail.ts';
import { signatureCourse } from './signature.ts';

it('closes the spacing on both shoulders before a repo jump without posting through its landing', () => {
  const base = signatureCourse({ kind: 'signature', trail: 'waterworks' });
  const course = { ...base, trail: undefined, features: [
    { kind: 'gap' as const, x0: 70, lip: 75, x1: 87 },
    { kind: 'roots' as const, x0: 94, limit: 12, x1: 98 },
  ] };
  const world = new THREE.Group();
  tyreSpray(world, course, (x, d) => [x, 0, d]);
  const marks = world.children.find(o => o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh)) as THREE.Mesh;
  const p = marks.geometry.getAttribute('position');
  for (const side of [-1, 1]) {
    const stations = new Set<number>();
    for (let i = 0; i < p.count; i++) {
      expect(Math.abs(p.getZ(i))).toBeGreaterThan(1);
      const x = p.getX(i);
      expect(x < 70 || x > 87).toBe(true);
      // Group the two corners of a turned stake at half-metre resolution.
      if (x < 70 && p.getZ(i) * side > 0) stations.add(Math.round(2 * x) / 2);
    }
    const xs = [...stations].sort((a, b) => a - b);
    expect(xs.length).toBeGreaterThanOrEqual(4);
    for (let i = 2; i < xs.length; i++) expect(xs[i]! - xs[i - 1]!).toBeLessThan(xs[i - 1]! - xs[i - 2]!);
  }
});
