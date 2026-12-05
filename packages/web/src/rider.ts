import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { hash32, type ProjectView } from '@viz/core';
import { groundTop, PUB_DOOR, type World } from './world.ts';

const DAY = 86_400_000;

const BOX = new THREE.BoxGeometry(1, 1, 1);
const WHEEL = new THREE.CylinderGeometry(0.45, 0.45, 0.14, 8);
const DARK = new THREE.MeshLambertMaterial({ color: 0x222222 });
const FRAME = new THREE.MeshLambertMaterial({ color: 0xcccccc });
const SKIN = new THREE.MeshLambertMaterial({ color: 0xf1c27d });
const BEER = new THREE.MeshLambertMaterial({ color: 0xf2b632 });
const SPOKE = new THREE.MeshBasicMaterial({ color: 0xffffff });

const unit = (s: string): number => hash32(s) / 0xffffffff;
const shortest = (from: number, to: number): number => ((to - from + Math.PI * 3) % (Math.PI * 2)) - Math.PI;

function ago(ms: number): string {
  const d = Math.floor(ms / DAY);
  return d <= 0 ? 'today' : d < 14 ? `${d}d` : d < 90 ? `${Math.round(d / 7)}w` : `${Math.round(d / 30)}mo`;
}

/** Slot in the pub yard: a 5x8 grid in front of the door, filled in path order. */
function yardSlot(i: number): THREE.Vector3 {
  const col = i % 5;
  const row = Math.floor(i / 5) % 8;
  return new THREE.Vector3(PUB_DOOR.x - col * 3.2, 0, 3.5 + row * 2.3);
}

/** One project, drawn as a voxel mountain biker whose behaviour reflects its stage. */
export class Rider {
  readonly root = new THREE.Group();
  readonly element = document.createElement('div');
  view: ProjectView;
  /** Index in the pub yard when parked there. */
  yardIndex = 0;

  readonly #pose = new THREE.Group();
  readonly #bike = new THREE.Group();
  readonly #body = new THREE.Group();
  readonly #wheels: THREE.Group[] = [];
  readonly #mug: THREE.Mesh;
  readonly #head: THREE.Group;
  readonly #seed: number;
  #shown: number;
  #yaw = 0;
  #y = 0;
  #placed = false;
  #spin = 0;
  #dustClock = 0;

  constructor(view: ProjectView) {
    this.view = view;
    this.#shown = view.progress;
    this.#seed = unit(view.path) * Math.PI * 2;
    this.root.add(this.#pose);

    const color = new THREE.Color().setHSL(view.hue / 360, 0.7, 0.5);
    const shirt = new THREE.MeshLambertMaterial({ color });
    const helmet = new THREE.MeshLambertMaterial({ color: new THREE.Color().setHSL(view.hue / 360, 0.8, 0.35) });

    for (const x of [-0.75, 0.75]) {
      const pivot = new THREE.Group();
      pivot.position.set(x, 0.45, 0);
      const wheel = new THREE.Mesh(WHEEL, DARK);
      wheel.rotation.x = Math.PI / 2;
      const spoke = new THREE.Mesh(BOX, SPOKE);
      spoke.scale.set(0.5, 0.1, 0.18);
      spoke.position.set(0.2, 0, 0);
      pivot.add(wheel, spoke);
      this.#bike.add(pivot);
      this.#wheels.push(pivot);
    }
    this.#addBox(this.#bike, FRAME, [1.5, 0.14, 0.14], [0, 0.85, 0]);
    this.#addBox(this.#bike, FRAME, [0.14, 0.14, 0.7], [0.7, 1.15, 0]); // bars
    this.#addBox(this.#bike, FRAME, [0.14, 0.5, 0.14], [0.7, 0.9, 0]);

    this.#addBox(this.#body, shirt, [0.45, 0.8, 0.5], [0, 0, 0]);
    this.#head = new THREE.Group();
    this.#head.position.y = 0.65;
    this.#addBox(this.#head, SKIN, [0.34, 0.34, 0.34], [0, 0, 0]);
    this.#addBox(this.#head, helmet, [0.4, 0.18, 0.4], [0, 0.2, 0]);
    this.#body.add(this.#head);
    this.#mug = this.#addBox(this.#body, BEER, [0.2, 0.3, 0.2], [0.35, 0.1, 0.3]);
    this.#body.position.set(-0.1, 1.5, 0);
    this.#pose.add(this.#bike, this.#body);
    
    const anchor = new THREE.Object3D();
    anchor.position.y = 3.4;
    this.root.add(anchor);
    anchor.add(new CSS2DObject(this.element));
    this.element.className = 'rider';
    this.element.style.setProperty('--hue', String(view.hue));
    this.element.append(document.createElement('b'), document.createElement('small'));
    this.element.addEventListener('click', () => {
      window.location.href = `vscode://file${this.view.path}`;
    });
    this.#applyText();

    this.root.scale.setScalar(view.size * 1.8);
  }

  setView(view: ProjectView): void {
    this.view = view;
    this.#applyText();
  }

  /** Dust is requested by returning a world position to puff at, or null. */
  update(dt: number, time: number, world: World): THREE.Vector3 | null {
    const stage = this.view.stage;
    const diff = this.view.progress - this.#shown;
    const moving = Math.abs(diff) > 0.0015;
    if (moving) {
      const step = (diff > 0 ? 0.09 : 0.22) * dt;
      this.#shown += Math.sign(diff) * Math.min(Math.abs(diff), step);
    }

    const { pos, yaw, dir } = this.#target(Math.sign(diff) < 0 && moving ? Math.PI : 0, world);
    if (!this.#placed) {
      this.#placed = true;
      this.#y = pos.y;
      this.#yaw = yaw;
    }
    this.root.position.x = pos.x;
    this.root.position.z = pos.z;
    this.#y += (pos.y - this.#y) * Math.min(1, dt * 8);
    this.root.position.y = this.#y;
    this.#yaw += shortest(this.#yaw, yaw) * Math.min(1, dt * 6);
    this.#pose.rotation.y = this.#yaw;

    const t = time + this.#seed;
    // Stage-specific idle behaviour.
    this.#body.rotation.z = 0;
    this.#bike.rotation.x = 0;
    this.#mug.visible = stage === 'pub';
    this.#head.rotation.y = 0;
    this.#body.position.y = 1.5;
    this.#body.position.x = -0.1;
    let spinRate = 0;
    switch (stage) {
      case 'climb':
        spinRate = 4;
        this.#body.rotation.z = -0.35;
        this.#body.position.y = 1.5 + Math.abs(Math.sin(t * 5)) * 0.06;
        break;
      case 'descent':
        spinRate = moving ? 10 : 2.5;
        this.#body.rotation.z = -0.75;
        this.#body.position.set(-0.3, 1.2 + Math.sin(t * 3) * 0.05, 0);
        break;
      case 'summit':
        this.#head.rotation.y = Math.sin(t * 0.7) * 0.9;
        this.#body.position.y = 1.5 + Math.sin(t * 1.2) * 0.03;
        break;
      case 'pub':
        this.#bike.rotation.x = 0.45;
        this.#body.position.x = 0.5;
        this.#body.position.y = 1.5 + Math.sin(t * 1.8) * 0.04;
        this.#mug.position.y = 0.1 + Math.max(0, Math.sin(t * 0.9)) * 0.45;
        break;
    }
    this.#spin += dt * spinRate;
    for (const w of this.#wheels) w.rotation.z = -this.#spin;

    // Dust off the back wheel while descending (or limping back up the hill).
    this.#dustClock -= dt;
    if (this.#dustClock <= 0 && (stage === 'descent' || moving)) {
      this.#dustClock = moving ? 0.08 : 0.9 + (Math.sin(this.#seed * 7) + 1);
      return pos.clone().addScaledVector(dir, -0.9).setY(this.#y + 0.2);
    }
    return null;
  }

  #applyText(): void {
    const v = this.view;
    const [name, small] = this.element.children as unknown as [HTMLElement, HTMLElement];
    name.textContent = v.name;
    small.textContent = v.stage === 'summit' ? `${v.heat.toFixed(0)}` : ago(Date.now() - v.lastTouched);
    this.element.className = `rider stage-${v.stage}`;
    this.element.title = `${v.path}\nheat ${v.heat.toFixed(1)} · ${v.events} events · last touched ${ago(Date.now() - v.lastTouched)} ago`;
  }

  /** Where the rider belongs at the currently shown progress. `extraYaw` flips them when pushing back uphill. */
  #target(extraYaw: number, world: World): { pos: THREE.Vector3; yaw: number; dir: THREE.Vector3 } {
    const { pos, dir } = world.trailAt(this.#shown);
    const stage = this.view.stage;

    const lateral = (unit(this.view.path + 'l') - 0.5) * (stage === 'summit' ? 1.6 : 1.2);
    pos.x += -dir.z * lateral;
    pos.z += dir.x * lateral;

    let yaw = -Math.atan2(dir.z, dir.x) + extraYaw;
    if (stage === 'summit') yaw = -Math.atan2(1, 0.4); // face the view
    if (stage === 'pub') {
      const f = Math.min(1, Math.max(0, (this.#shown - 0.96) / 0.04));
      const slot = yardSlot(this.yardIndex);
      pos.x += (slot.x - pos.x) * f;
      pos.z += (slot.z - pos.z) * f;
      yaw = 0; // facing the pub
    }
    pos.y = groundTop(pos.x, pos.z);
    return { pos, yaw, dir };
  }

  #addBox(parent: THREE.Object3D, mat: THREE.Material, size: [number, number, number], at: [number, number, number]): THREE.Mesh {
    const m = new THREE.Mesh(BOX, mat);
    m.scale.set(...size);
    m.position.set(...at);
    parent.add(m);
    return m;
  }
}
