import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { simplifierReady } from './lod.ts';

/** The CC0 models from tevy.dev and Quaternius, and the CC BY enduro from vinish.dev (see public/models/CREDITS.md). */
export interface Assets {
  /** The bikes riders are cast on; see `BikeKind`. */
  bikes: Record<BikeKind, Bike>;
  /** Riders: rigged characters that share one skeleton and one set of clips, so the bike poses fit all. The cyclist comes first. */
  people: Person[];
  /** CC0 Quaternius trees, rocks, plants and pub props, by mesh name (see CREDITS.md). Units are the pack's own; `instance` rescales. */
  scenery: Map<string, THREE.Object3D>;
}

/** Hardtail, BMX and ebike are further vinish.dev bikes. Trail: the tevy full-suspension. Enduro: the vinish full-suspension with the gold fork. Downhill: the enduro with a triple-crown fork and a number plate, for riders sending the big stuff. */
export type BikeKind = 'trail' | 'enduro' | 'downhill' | 'hardtail' | 'bmx' | 'ebike';

/** A bike model and the names the rig needs from it. glTF space: +Z forward, +Y up, origin on the ground between the wheels. */
export interface Bike {
  scene: THREE.Object3D;
  wheelsFront: string[];
  wheelsRear: string[];
  /** Tyre radius in bike metres, measured from the front wheel at load. */
  wheelRadius: number;
  cranks: string;
  pedals: [string, string];
  /** Materials that take the project's colour: the frame, and optionally the accent (shock, pedals). */
  paint: string;
  accent?: string;
  /** The part whose meshes bound the handlebar, and the material that narrows it to the grips. */
  grips: { part: string; material?: string };
  /** The fork node, when it gets a triple crown. */
  tripleCrown?: string;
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

const wheelRadius = (scene: THREE.Object3D, names: string[]): number => {
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3();
  for (const name of names) box.expandByObject(scene.getObjectByName(name)!);
  return (box.max.y - box.min.y) / 2;
};

const base = import.meta.env.BASE_URL;

/** The riders ship meshopt geometry and Basis (KTX2) textures; the scenery and the trees ship meshopt geometry and WebP textures. */
export async function loadAssets(renderer: THREE.WebGLRenderer): Promise<Assets> {
  const ktx2 = new KTX2Loader().setTranscoderPath(`${base}basis/`).detectSupport(renderer);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(ktx2);
  const [trail, enduro, hardtail, bmx, ebike, people, scenery, trees, village] = await Promise.all([
    loader.loadAsync(`${base}models/mountain-bicycle-lod1.glb`),
    loader.loadAsync(`${base}models/enduro-bike-lod1.glb`),
    loader.loadAsync(`${base}models/mountain-bike-lod1.glb`),
    loader.loadAsync(`${base}models/bmx-bike-lod1.glb`),
    loader.loadAsync(`${base}models/electric-bike-lod1.glb`),
    Promise.all(PEOPLE.map((name) => loader.loadAsync(`${base}models/${name}-lod1.glb`))),
    loader.loadAsync(`${base}models/scenery.glb`),
    loader.loadAsync(`${base}models/nature.glb`),
    loader.loadAsync(`${base}models/village.glb`),
  ]);
  ktx2.dispose();
  await simplifierReady;
  // The bundles are flat lists of RootNode > <mesh name>; index each prop by that name.
  const props = new Map<string, THREE.Object3D>();
  for (const root of [...scenery.scene.children, ...trees.scene.children, ...village.scene.children]) {
    const prop = root.children[0] ?? root;
    props.set(prop.name, root);
  }
  const reference = legLength(people[0]!.scene);
  const vinish = (scene: THREE.Object3D, paint: string, grip: string, accent?: string): Bike => ({
    scene,
    wheelsFront: ['Front_Wheel'],
    wheelsRear: ['Rear_Wheel'],
    wheelRadius: wheelRadius(scene, ['Front_Wheel']),
    cranks: 'Crank',
    pedals: ['Pedal_L', 'Pedal_R'],
    paint,
    accent,
    grips: { part: 'Fork', material: grip },
  });
  const enduroBike = vinish(enduro.scene, 'Paint_Sand', 'Grip', 'Anod_Red');
  return {
    bikes: {
      trail: {
        scene: trail.scene,
        wheelsFront: ['wheel_F_fittings', 'wheel_F_mesh'],
        wheelsRear: ['wheel_R'],
        wheelRadius: wheelRadius(trail.scene, ['wheel_F_fittings', 'wheel_F_mesh']),
        cranks: 'cranks',
        pedals: ['pedal_L', 'pedal_R'],
        paint: 'mountain-bicycle_body1',
        grips: { part: 'handlebar_mesh' },
      },
      enduro: enduroBike,
      downhill: { ...enduroBike, tripleCrown: 'Fork' },
      hardtail: vinish(hardtail.scene, 'Paint_Teal', 'Grip', 'Anod_Blue'),
      bmx: vinish(bmx.scene, 'Paint_Purple', 'Grip_Color', 'Anod_Gold'),
      ebike: vinish(ebike.scene, 'Paint_White', 'Grip', 'Anod_Blue'),
    },
    people: people.map((p) => ({ scene: p.scene, clips: new Map(p.animations.map((c) => [c.name, c])), fit: reference / legLength(p.scene) })),
    scenery: props,
  };
}
