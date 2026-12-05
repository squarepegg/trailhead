import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/** The CC0 models from tevy.dev and Quaternius (see public/models/CREDITS.md). */
export interface Assets {
  /** Full-suspension mountain bike. glTF space: +Z forward, +Y up, origin on the ground between the wheels. */
  bike: THREE.Object3D;
  /** Riders: rigged characters that share one skeleton and one set of clips, so the bike poses fit all. The cyclist comes first. */
  people: Person[];
  /** CC0 Quaternius trees, rocks, plants and pub props, by mesh name (see CREDITS.md). Units are the pack's own; `instance` rescales. */
  scenery: Map<string, THREE.Object3D>;
}

export interface Person {
  /** Origin on the ground between the feet, +Z forward, +Y up. */
  scene: THREE.Object3D;
  /** Looping clips: idle, look_around, walk, wave. */
  clips: Map<string, THREE.AnimationClip>;
  /** Multiply the cyclist's scale by this to give the character the cyclist's leg length. */
  fit: number;
}

/** tevy.dev characters on the cyclist's skeleton, in `Assets.people` order. */
const PEOPLE = ['cyclist', 'casual-walker', 'dog-walker', 'hiker', 'road-worker', 'astronaut'] as const;

const legLength = (root: THREE.Object3D): number => {
  root.updateMatrixWorld(true);
  const at = (name: string) => root.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
  return at('thigh_L').distanceTo(at('calf_L')) + at('calf_L').distanceTo(at('foot_L'));
};

const base = import.meta.env.BASE_URL;

/** The riders ship meshopt geometry and Basis (KTX2) textures; the scenery ships meshopt geometry and WebP textures. */
export async function loadAssets(renderer: THREE.WebGLRenderer): Promise<Assets> {
  const ktx2 = new KTX2Loader().setTranscoderPath(`${base}basis/`).detectSupport(renderer);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(ktx2);
  const [bike, people, scenery] = await Promise.all([
    loader.loadAsync(`${base}models/mountain-bicycle-lod1.glb`),
    Promise.all(PEOPLE.map((name) => loader.loadAsync(`${base}models/${name}-lod1.glb`))),
    loader.loadAsync(`${base}models/scenery.glb`),
  ]);
  ktx2.dispose();
  // The bundle is a flat list of RootNode > <mesh name>; index each prop by that name.
  const props = new Map<string, THREE.Object3D>();
  for (const root of scenery.scene.children) {
    const prop = root.children[0] ?? root;
    props.set(prop.name, root);
  }
  const reference = legLength(people[0]!.scene);
  return {
    bike: bike.scene,
    people: people.map((p) => ({ scene: p.scene, clips: new Map(p.animations.map((c) => [c.name, c])), fit: reference / legLength(p.scene) })),
    scenery: props,
  };
}
