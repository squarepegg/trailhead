import * as THREE from 'three';
import { MeshoptSimplifier } from 'meshoptimizer';

/** Resolves once the simplifier's WebAssembly is compiled; `simplify` needs it. */
export const simplifierReady: Promise<void> = MeshoptSimplifier.ready;

const cache = new WeakMap<THREE.BufferGeometry, Map<string, THREE.BufferGeometry>>();

/**
 * The geometry with about `ratio` of its triangles (never more error than `error`, a fraction of its size).
 * Only the index changes: the result shares the source's vertex buffers, so skinning and UVs carry over and it costs no extra vertex memory.
 * Results are cached per source geometry, so bikes cloned from one model share their far versions.
 */
export function simplify(geometry: THREE.BufferGeometry, ratio: number, error = 0.05): THREE.BufferGeometry {
  const key = `${ratio}/${error}`;
  const known = cache.get(geometry)?.get(key);
  if (known) return known;

  const index = geometry.index!;
  const position = geometry.attributes.position!;
  const count = position.count;
  const xyz = new Float32Array(count * 3);
  // UVs and normals keep the foliage cards and shading from collapsing into each other.
  const extra = new Float32Array(count * 5);
  const uv = geometry.attributes.uv;
  const normal = geometry.attributes.normal;
  for (let i = 0; i < count; i++) {
    xyz[i * 3] = position.getX(i);
    xyz[i * 3 + 1] = position.getY(i);
    xyz[i * 3 + 2] = position.getZ(i);
    if (uv) {
      extra[i * 5] = uv.getX(i);
      extra[i * 5 + 1] = uv.getY(i);
    }
    if (normal) {
      extra[i * 5 + 2] = normal.getX(i);
      extra[i * 5 + 3] = normal.getY(i);
      extra[i * 5 + 4] = normal.getZ(i);
    }
  }
  const target = Math.max(3, Math.floor((index.count * ratio) / 3) * 3);
  const [indices] = MeshoptSimplifier.simplifyWithAttributes(Uint32Array.from(index.array), xyz, 3, extra, 5, [1, 1, 0.5, 0.5, 0.5], null, target, error);

  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(geometry.attributes)) out.setAttribute(name, geometry.attributes[name]!);
  out.setIndex(new THREE.BufferAttribute(indices, 1));
  out.boundingBox = geometry.boundingBox;
  out.boundingSphere = geometry.boundingSphere;
  const versions = cache.get(geometry) ?? new Map<string, THREE.BufferGeometry>();
  versions.set(key, out);
  cache.set(geometry, versions);
  return out;
}
