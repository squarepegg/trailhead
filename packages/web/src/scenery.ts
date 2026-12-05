import { patchFog } from './atmosphere.ts';
import * as THREE from 'three';

/** One placed copy of a prop: foot position, heading, size multiplier, and a [0, 1) seed for per-copy colour variation. */
export interface Spot {
  p: THREE.Vector3;
  yaw: number;
  scale: number;
  tint: number;
}

export interface InstanceOptions {
  /** Replace a part's material (by the material's glTF name), e.g. to hang the pub windows on the day/night cycle. */
  material?: (source: THREE.Material) => THREE.Material;
  /** Vary brightness and warmth per copy so a forest is not a stamp. Default true. */
  tint?: boolean;
  /** Overall brightness multiplier on top of the tint; the Quaternius foliage textures are dark under this lighting. Default 1. */
  brightness?: number;
  castShadow?: boolean;
  /** Swap a part's geometry, e.g. for a thinned copy. */
  geometry?: (source: THREE.BufferGeometry) => THREE.BufferGeometry;
}

const _place = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);
const _s = new THREE.Vector3();
const _color = new THREE.Color();

/**
 * Draws `spots` copies of a glTF prop with one InstancedMesh per material.
 * The prop is rescaled so it is `height` tall at `scale` 1 and stands on y = 0, centred on x/z,
 * because the source packs use wildly different units.
 */
export function instance(root: THREE.Object3D, height: number, spots: readonly Spot[], opts: InstanceOptions = {}): THREE.Group {
  const out = new THREE.Group();
  if (spots.length === 0) return out;
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const k = height / (box.max.y - box.min.y);
  const base = new THREE.Matrix4()
    .makeScale(k, k, k)
    .multiply(new THREE.Matrix4().makeTranslation(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2));

  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const local = base.clone().multiply(node.matrixWorld);
    const material = opts.material ? opts.material(node.material) : node.material;
    const mesh = new THREE.InstancedMesh(opts.geometry ? opts.geometry(node.geometry) : node.geometry, material, spots.length);
    spots.forEach((spot, i) => {
      _q.setFromAxisAngle(_up, spot.yaw);
      _place.compose(spot.p, _q, _s.setScalar(spot.scale)).multiply(local);
      mesh.setMatrixAt(i, _place);
      if (opts.tint !== false) {
        const bright = (opts.brightness ?? 1) * (0.82 + spot.tint * 0.3);
        const warm = (spot.tint - 0.5) * 0.14;
        mesh.setColorAt(i, _color.setRGB(bright * (1 + warm), bright, bright * (1 - warm)));
      }
    });
    mesh.castShadow = opts.castShadow ?? true;
    mesh.receiveShadow = true;
    out.add(mesh);
  });
  return out;
}

/**
 * Foliage cut-outs are authored as single cards with normals pointing out of the crown.
 * Show both faces and never sort them, and keep the authored normal on the back face
 * (three flips it, which turns every card seen from behind into a dark one).
 */
export function prepareFoliage(root: THREE.Object3D): void {
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const m = node.material as THREE.MeshStandardMaterial;
    if (m.alphaTest <= 0 || m.side === THREE.DoubleSide) return;
    m.side = THREE.DoubleSide;
    m.transparent = false;
    m.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''));
      patchFog(shader);
    };
    m.customProgramCacheKey = () => 'foliage-outward-normals';
  });
}

/**
 * A prop scattered by the hundred, drawn twice over: every spot is in both a full and a light copy, and `update` hands each spot
 * to the one that fits its distance from the camera. Each copy's instance buffer holds only its own spots, so frustum culling
 * (the camera's and the sun's shadow box) sees where they really are.
 */
export class Scatter {
  readonly group = new THREE.Group();
  readonly #pairs: { near: THREE.InstancedMesh; far: THREE.InstancedMesh; matrices: Float32Array; colors: Float32Array | null }[] = [];
  readonly #spots: readonly Spot[];
  readonly #from = new THREE.Vector3(Infinity, 0, 0);

  constructor(root: THREE.Object3D, height: number, spots: readonly Spot[], opts: InstanceOptions, geometry: { near: (g: THREE.BufferGeometry) => THREE.BufferGeometry; far: (g: THREE.BufferGeometry) => THREE.BufferGeometry }) {
    this.#spots = spots;
    const near = instance(root, height, spots, { ...opts, geometry: geometry.near });
    const far = instance(root, height, spots, { ...opts, geometry: geometry.far });
    near.children.forEach((child, i) => {
      const n = child as THREE.InstancedMesh;
      this.#pairs.push({ near: n, far: far.children[i] as THREE.InstancedMesh, matrices: (n.instanceMatrix.array as Float32Array).slice(), colors: n.instanceColor ? (n.instanceColor.array as Float32Array).slice() : null });
    });
    this.group.add(near, far);
  }

  /** Re-sort the spots once the camera has moved a few units; `radius` is how close a spot must be to get the full copy. */
  update(camera: THREE.Vector3, radius: number): void {
    if (this.#from.distanceToSquared(camera) < 9) return;
    this.#from.copy(camera);
    const near: number[] = [];
    const far: number[] = [];
    this.#spots.forEach((spot, i) => (spot.p.distanceToSquared(camera) < radius * radius ? near : far).push(i));
    for (const pair of this.#pairs) {
      for (const [mesh, list] of [[pair.near, near], [pair.far, far]] as const) {
        const matrices = mesh.instanceMatrix.array as Float32Array;
        list.forEach((spot, slot) => matrices.set(pair.matrices.subarray(spot * 16, spot * 16 + 16), slot * 16));
        mesh.instanceMatrix.needsUpdate = true;
        if (pair.colors && mesh.instanceColor) {
          const colors = mesh.instanceColor.array as Float32Array;
          list.forEach((spot, slot) => colors.set(pair.colors!.subarray(spot * 3, spot * 3 + 3), slot * 3));
          mesh.instanceColor.needsUpdate = true;
        }
        mesh.count = list.length;
        mesh.computeBoundingSphere();
      }
    }
  }
}

/** Seconds of wind; `World.update` advances it. */
export const wind = { value: 0 };

const swaying = new WeakSet<THREE.Material>();
const SWAY: Record<string, true> = { Grass: true, Flowers: true, Leaves: true };

/**
 * Sway the grass, flowers and ferns in the wind: each instance bends from its feet, more the higher the vertex.
 * Wraps the material's existing shader patch (fog, outward normals), so call it after `prepareFoliage`.
 */
export function swayInWind(root: THREE.Object3D): void {
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const m = node.material as THREE.MeshStandardMaterial;
    if (!SWAY[m.name] || swaying.has(m)) return;
    swaying.add(m);
    const patch = m.onBeforeCompile;
    const key = m.customProgramCacheKey();
    m.onBeforeCompile = (shader, renderer) => {
      patch.call(m, shader, renderer);
      shader.uniforms.windTime = wind;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float windTime;').replace(
        '#include <project_vertex>',
        `vec4 mvPosition = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
          float bend = clamp(mvPosition.y - instanceMatrix[3].y, 0.0, 1.5);
          float phase = windTime * 1.7 + mvPosition.x * 0.45 + mvPosition.z * 0.3;
          mvPosition.xz += vec2(sin(phase), cos(phase * 0.8)) * 0.22 * bend * bend;
        #endif
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`,
      );
    };
    m.customProgramCacheKey = () => `${key}-wind`;
    m.needsUpdate = true;
  });
}
