import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// Fork-node space of the vinish enduro: metres, +Z forward, +Y up, origin on the steering axis at the top of the head tube.
const LEG_X = 0.086;
const LEG_Z = 0.015;
const LOWER_CROWN_Y = -0.115;
const UPPER_CROWN_Y = 0.075;

const crownGeo = new RoundedBoxGeometry(0.25, 0.042, 0.105, 2, 0.012);
const bossGeo = new THREE.CylinderGeometry(0.029, 0.029, 0.062, 18);
const stanchionGeo = new THREE.CylinderGeometry(0.0195, 0.0195, UPPER_CROWN_Y - LOWER_CROWN_Y + 0.07, 14);
const boltGeo = new THREE.CylinderGeometry(0.0075, 0.0075, 0.014, 8).rotateZ(Math.PI / 2);
const plateGeo = new RoundedBoxGeometry(0.21, 0.15, 0.012, 2, 0.01);

const anodised = new THREE.MeshStandardMaterial({ color: 0x17181c, metalness: 0.75, roughness: 0.3 });
const gold = new THREE.MeshStandardMaterial({ color: 0xd9a63a, metalness: 0.9, roughness: 0.22 });
const plates = new Map<number, THREE.MeshStandardMaterial>();

/** A race number plate: white, with a bold black number. */
function plateMaterial(n: number): THREE.MeshStandardMaterial {
  let material = plates.get(n);
  if (!material) {
    const canvas = document.createElement('canvas');
    canvas.width = 168;
    canvas.height = 120;
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#f4f1e8';
    g.fillRect(0, 0, 168, 120);
    g.fillStyle = '#111';
    g.font = 'bold 88px ui-monospace, Menlo, monospace';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(n), 84, 66);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    material = new THREE.MeshStandardMaterial({ map, roughness: 0.6 });
    plates.set(n, material);
  }
  return material;
}

/**
 * Dress a fork node as a downhill triple clamp: a lower and an upper crown clamping long gold stanchions,
 * red-bolted in the project's accent colour, with a race number plate on the front.
 */
export function addTripleCrown(fork: THREE.Object3D, accent: THREE.Material, plateNumber: number): void {
  const add = (geo: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number): void => {
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    fork.add(mesh);
  };
  const stanchionY = (LOWER_CROWN_Y + UPPER_CROWN_Y) / 2 + 0.035;
  for (const crownY of [LOWER_CROWN_Y, UPPER_CROWN_Y]) {
    add(crownGeo, anodised, 0, crownY, LEG_Z);
    for (const side of [-1, 1]) {
      add(bossGeo, anodised, side * LEG_X, crownY, LEG_Z);
      add(boltGeo, accent, side * 0.12, crownY, LEG_Z + 0.02);
    }
  }
  for (const side of [-1, 1]) add(stanchionGeo, gold, side * LEG_X, stanchionY, LEG_Z);
  add(plateGeo, plateMaterial(plateNumber), 0, UPPER_CROWN_Y + 0.12, LEG_Z + 0.085);
}
