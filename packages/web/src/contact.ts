import * as THREE from 'three';
import { groundTop } from './terrain.ts';

/** A soft dark footprint on the ground: an ellipse `rx` by `rz` rotated by `yaw`. */
export interface Contact {
  x: number;
  z: number;
  rx: number;
  rz: number;
  yaw?: number;
}

/** A body that stands on the ground and can be lifted off it (a rider): where it is, which way it faces, how big. */
export interface Grounded {
  position: THREE.Vector3;
  yaw: number;
  /** Half-length and half-width of the footprint. */
  rx: number;
  rz: number;
}

function blobTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    grad.addColorStop(t, `rgba(0,0,0,${(1 - t * t * (3 - 2 * t)) ** 1.6})`);
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const UP = new THREE.Vector3(0, 1, 0);
const E = 0.5;

/**
 * Ambient occlusion where things meet the ground, which the sun's shadow map can't give: dark soft blobs under trees,
 * rocks, buildings and riders, tilted to the slope. One instanced draw each for the still ones and for the riders.
 */
export class ContactShadows {
  readonly group = new THREE.Group();
  readonly #geometry = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  readonly #texture = blobTexture();
  #still: THREE.InstancedMesh | null = null;
  readonly #riders: THREE.InstancedMesh;
  readonly #m = new THREE.Matrix4();
  readonly #q = new THREE.Quaternion();
  readonly #qYaw = new THREE.Quaternion();
  readonly #n = new THREE.Vector3();
  readonly #p = new THREE.Vector3();
  readonly #s = new THREE.Vector3();

  constructor(riderCapacity: number) {
    this.#riders = this.#mesh(0.55, riderCapacity);
    this.group.add(this.#riders);
  }

  #mesh(opacity: number, capacity: number): THREE.InstancedMesh {
    const material = new THREE.MeshBasicMaterial({
      map: this.#texture,
      transparent: true,
      opacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      color: 0x0b1409,
    });
    const mesh = new THREE.InstancedMesh(this.#geometry, material, Math.max(1, capacity));
    mesh.count = capacity;
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    return mesh;
  }

  /** Lay a blob on the ground at (x, z), tilted to the slope, scaled by `fade` in [0, 1]. */
  #place(mesh: THREE.InstancedMesh, i: number, x: number, z: number, rx: number, rz: number, yaw: number, fade: number): void {
    const y = groundTop(x, z);
    this.#n.set(groundTop(x - E, z) - groundTop(x + E, z), 2 * E, groundTop(x, z - E) - groundTop(x, z + E)).normalize();
    this.#q.setFromUnitVectors(UP, this.#n);
    this.#qYaw.setFromAxisAngle(UP, yaw);
    this.#q.multiply(this.#qYaw);
    this.#p.set(x, y + 0.08, z);
    this.#s.set(rx * fade, 1, rz * fade);
    mesh.setMatrixAt(i, this.#m.compose(this.#p, this.#q, this.#s));
  }

  /** The permanent ones: call once after the scenery is placed. */
  setStill(spots: readonly Contact[]): void {
    if (this.#still) {
      this.group.remove(this.#still);
      this.#still.dispose();
    }
    const mesh = this.#mesh(0.42, spots.length);
    spots.forEach((c, i) => this.#place(mesh, i, c.x, c.z, c.rx, c.rz, c.yaw ?? 0, 1));
    mesh.instanceMatrix.needsUpdate = true;
    this.#still = mesh;
    this.group.add(mesh);
  }

  /** Every frame: put a blob under each body, shrinking to nothing as it rises off the ground (jumps, lifts). */
  setRiders(bodies: readonly Grounded[]): void {
    const mesh = this.#riders;
    const n = Math.min(bodies.length, mesh.instanceMatrix.count);
    for (let i = 0; i < n; i++) {
      const b = bodies[i]!;
      const height = b.position.y - groundTop(b.position.x, b.position.z);
      this.#place(mesh, i, b.position.x, b.position.z, b.rx, b.rz, b.yaw, Math.max(0, 1 - height / 5));
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
  }
}
