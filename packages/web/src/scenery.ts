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
    const mesh = new THREE.InstancedMesh(node.geometry, material, spots.length);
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
