import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/** The CC0 models from tevy.dev (see public/models/CREDITS.md). */
export interface Assets {
  /** Full-suspension mountain bike. glTF space: +Z forward, +Y up, origin on the ground between the wheels. */
  bike: THREE.Object3D;
  /** Rigged cyclist, same conventions. Origin on the ground between the feet. */
  cyclist: THREE.Object3D;
  /** The cyclist's looping clips: idle, look_around, walk, wave. */
  clips: Map<string, THREE.AnimationClip>;
}

const base = import.meta.env.BASE_URL;

/** The models ship meshopt-compressed geometry and Basis (KTX2) textures. */
export async function loadAssets(renderer: THREE.WebGLRenderer): Promise<Assets> {
  const ktx2 = new KTX2Loader().setTranscoderPath(`${base}basis/`).detectSupport(renderer);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(ktx2);
  const [bike, cyclist] = await Promise.all([
    loader.loadAsync(`${base}models/mountain-bicycle-lod1.glb`),
    loader.loadAsync(`${base}models/cyclist-lod1.glb`),
  ]);
  ktx2.dispose();
  return { bike: bike.scene, cyclist: cyclist.scene, clips: new Map(cyclist.animations.map((c) => [c.name, c])) };
}
