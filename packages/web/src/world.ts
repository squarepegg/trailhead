import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { instance, prepareFoliage, Scatter, swayInWind, wind, type InstanceOptions, type Spot } from './scenery.ts';
import { atmosphere } from './atmosphere.ts';
import { ContactShadows, type Contact } from './contact.ts';
import { withGroundDetail } from './terrain-material.ts';
import { quality } from './quality.ts';
import { simplify } from './lod.ts';
import { buildCourse, LIFT_COLORS, type Course, type Route, type RouteName } from './course.ts';
import { buildDirt } from './dirt.ts';
import { Lift } from './lift.ts';
import { atPub, COURSE, GROUND, groundTop, HALF_X, HALF_Z, PEAK, rng, SCALE, smooth, TRAILHEAD, vnoise, YARD } from './terrain.ts';

type Prop = (name: string) => THREE.Object3D;

const PALETTE = {
  grassLow: new THREE.Color(0x86c25f),
  grassMid: new THREE.Color(0x5b9b49),
  grassDark: new THREE.Color(0x3f7a3d),
  rock: new THREE.Color(0x8f8c86),
  rockLight: new THREE.Color(0xc4b89d),
  dirt: new THREE.Color(0xa87649),
  dirtDark: new THREE.Color(0x86593a),
};
/** A spot within this many world units of the camera draws the full prop; farther ones draw the light copy. */
const NEAR = 85;
/** The Stylized Nature MegaKit trees, each with its own height in world units (about 0.45 of the model's own height, so the variants keep their proportions). */
const PINES = [{ name: 'Pine_1', height: 3.3 }, { name: 'Pine_2', height: 3.3 }, { name: 'Pine_3', height: 3.4 }, { name: 'Pine_4', height: 4.6 }, { name: 'Pine_5', height: 3.9 }] as const;
const BROADLEAF = [{ name: 'CommonTree_1', height: 3.8 }, { name: 'CommonTree_2', height: 4 }, { name: 'CommonTree_3', height: 4.9 }, { name: 'CommonTree_4', height: 4.9 }, { name: 'CommonTree_5', height: 3.6 }] as const;
/** Dead trees, a few among the living. */
const SNAGS = [{ name: 'DeadTree_1', height: 3.3 }, { name: 'DeadTree_5', height: 5.7 }] as const;
/** Direction to the moon: behind the hill from the overview camera, so the night sky has something in it. */
const MOON = new THREE.Vector3(0.35, 0.5, -0.8).normalize();

/** The hill is bigger, so there is more of it to dress: scatter counts grow by this (less than its area, to hold the frame rate). */
const DENSITY = 3;

export class World {
  readonly scene = new THREE.Scene();
  /** Colour of the horizon; the renderer matches fog to it. */
  readonly horizon = new THREE.Color();
  /** Normalised direction towards the sun. */
  readonly sunDir = new THREE.Vector3(0, 1, 0);
  /** 0 at night, 1 in full daylight. */
  day = 1;
  readonly course: Course;
  readonly routes: Record<RouteName, Route>;
  readonly lifts: Lift[] = [];
  readonly #hemi = new THREE.HemisphereLight(0xcfe6ff, 0x6b6c52, 1);
  readonly #sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
  readonly #moon = new THREE.DirectionalLight(0x8aa6ff, 0);
  /** Gradient dome: zenith blue to the fog-coloured horizon, with a warm glow around the sun. */
  readonly #sky = new THREE.Mesh(
    new THREE.SphereGeometry(900 * SCALE, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        zenith: { value: new THREE.Color(0x3d7fd0) },
        horizon: { value: new THREE.Color(0xb7d6f0) },
        sun: { value: new THREE.Vector3(0, 1, 0) },
        glow: { value: new THREE.Color(0xffd9a0) },
        glowAmount: { value: 0.5 },
        ground: { value: new THREE.Color(0x5b7a45) },
        night: { value: 0 },
        moon: { value: MOON },
      },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        uniform vec3 zenith; uniform vec3 horizon; uniform vec3 sun; uniform vec3 glow; uniform float glowAmount; uniform vec3 ground; uniform float night; uniform vec3 moon;
        varying vec3 vDir;
        void main() {
          float up = clamp(vDir.y, 0.0, 1.0);
          vec3 col = mix(horizon, zenith, pow(up, 0.42));
          col = mix(col, ground, smoothstep(0.0, -0.25, vDir.y));
          float s = max(dot(normalize(vDir), normalize(sun)), 0.0);
          col += glow * (pow(s, 24.0) * 0.45 + pow(s, 400.0) * 1.6) * glowAmount;
          vec3 d = normalize(vDir);
          vec3 sp = d * 90.0;
          vec3 cell = floor(sp);
          float tw = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          float dot3 = 1.0 - smoothstep(0.08, 0.22, length(fract(sp) - 0.5));
          col += vec3(0.8, 0.88, 1.0) * step(0.93, tw) * dot3 * (0.4 + 0.6 * tw) * smoothstep(0.02, 0.25, d.y) * night;
          float md = dot(d, normalize(moon));
          col = mix(col, vec3(0.93, 0.95, 1.0), smoothstep(0.9993, 0.9996, md) * night);
          col += vec3(0.35, 0.42, 0.6) * pow(max(md, 0.0), 80.0) * 0.35 * night;
          gl_FragColor = vec4(col, 1.0);
        }`,
    }),
  );
  readonly #windows = new THREE.MeshStandardMaterial({ color: 0x3a3022, emissive: 0xffb347, emissiveIntensity: 0.1, roughness: 0.4 });
  readonly #lantern = new THREE.PointLight(0xffb86b, 0, 22, 1.6);
  readonly #clouds: THREE.Group[] = [];
  readonly #focus = new THREE.Vector3();
  /** Valley mist: a noise-faded plane just above the ground, thickest at dawn and dusk. */
  readonly #mist = { time: { value: 0 }, amount: { value: 0.2 }, tint: { value: this.horizon } };
  /** The sky seen from the ground, filtered into image-based lighting: soft blue from above, green bounce from below. */
  readonly #envScene = new THREE.Scene();
  #env: THREE.WebGLRenderTarget | null = null;
  #envStale = true;
  #envElevation = 9;
  #pmrem: THREE.PMREMGenerator | null = null;
  /** Where the summit flag and cairn stand: beside the trail at the viewpoint, on the ground. */
  readonly #summitMark = new THREE.Vector3();
  /** Circles around the village, the stations, the towers and the viewpoint where no trees or rocks go. */
  readonly #keepClear: { x: number; z: number; r: number }[] = [];
  /** Every ride-able trail's points, for colouring the dirt and keeping scenery off it. */
  readonly #trail: THREE.Vector3[] = [];
  /** Where things meet the ground, for soft contact shadows. */
  readonly #contacts: Contact[] = [];
  readonly contact = new ContactShadows(256);
  readonly #scatters: Scatter[] = [];

  constructor() {
    this.course = buildCourse();
    this.routes = this.course.routes;
    const stop = this.course.summit;
    const arrival = this.routes.pedal.at(this.routes.pedal.length).dir;
    // The flag and cairn stand ahead and to one side of where riders rest.
    this.#summitMark.copy(stop).addScaledVector(arrival, 7).addScaledVector(new THREE.Vector3(-arrival.z, 0, arrival.x), 9);
    this.#summitMark.y = groundTop(this.#summitMark.x, this.#summitMark.z);
    this.#keepClear.push({ x: YARD.x, z: YARD.z, r: 20 }, { x: TRAILHEAD.x, z: TRAILHEAD.z, r: 6 }, { x: stop.x, z: stop.z, r: 14 }, { ...atPub(33, 23), r: 15 });
    for (const route of [this.routes.gondola, this.routes.express]) {
      for (const end of [route.at(0).pos, route.at(route.length).pos]) this.#keepClear.push({ x: end.x, z: end.z, r: 9 });
      for (const t of route.towers) this.#keepClear.push({ x: t.top.x, z: t.top.z, r: 3.5 });
      for (const end of [route.at(0).pos, route.at(route.length).pos]) this.#contacts.push({ x: end.x, z: end.z, rx: 5.6, rz: 4.6, yaw: -Math.atan2(route.at(0).dir.z, route.at(0).dir.x) });
      for (const t of route.towers) this.#contacts.push({ x: t.top.x, z: t.top.z, rx: 1.8, rz: 1.8 });
    }
    this.#trail.push(...this.routes.pedal.points(), ...this.routes.flow.points(), ...this.routes.jump.points());
    this.#envScene.add(new THREE.Mesh(this.#sky.geometry, this.#sky.material));

    this.#sun.castShadow = quality.shadow > 0;
    this.#sun.shadow.mapSize.set(quality.shadow, quality.shadow);
    const cam = this.#sun.shadow.camera;
    cam.left = -48;
    cam.right = 48;
    cam.top = 34;
    cam.bottom = -34;
    cam.near = 1;
    cam.far = 400;
    this.#sun.shadow.bias = -0.0006;
    this.#sun.shadow.normalBias = 0.04;
    this.#moon.position.copy(MOON).multiplyScalar(90);
    this.scene.add(this.#hemi, this.#sun, this.#sun.target, this.#moon);

    this.#sky.renderOrder = -1;
    this.scene.add(this.#sky);

    const trail = this.#trail;
    this.#addTerrain(trail);
    this.#addFarGround();
    this.scene.add(buildDirt(Object.values(this.routes)));
    for (const name of ['gondola', 'express'] as const) {
      const lift = new Lift(this.routes[name], { color: LIFT_COLORS[name] });
      this.lifts.push(lift);
      this.scene.add(lift.group);
    }
    this.scene.add(this.contact.group);
    this.#addLandmarks();
    this.#addClouds();
    if (quality.mist) this.#addMist();
  }

  /** Sun, sky, fog colour and the pub's lights for a local hour in [0, 24). */
  setHour(hour: number): void {
    const angle = ((hour - 6) / 12) * Math.PI;
    this.sunDir.set(-Math.cos(angle), Math.sin(angle), 0.45).normalize();
    const elevation = this.sunDir.y;
    this.day = smooth(-0.08, 0.3, elevation);

    this.#sun.position.copy(this.#focus).addScaledVector(this.sunDir, 90);
    this.#sun.intensity = 3.8 * this.day;
    // Warm and low near the horizon, white at noon.
    this.#sun.color.set(0xff9b5e).lerp(new THREE.Color(0xfff4e0), smooth(0.05, 0.5, elevation));
    const dusk = 1 - smooth(0, 0.35, Math.abs(elevation));
    this.#moon.intensity = 1.6 * (1 - this.day);
    // A low sun leaves the forest dark, so dawn and dusk get extra sky fill.
    const fill = (1 - smooth(0.1, 0.6, elevation)) * this.day;
    this.#hemi.intensity = 0.3 + 0.4 * this.day + 0.5 * fill;
    this.scene.environmentIntensity = 1 + 1.0 * fill;
    this.horizon.set(0x0a1022).lerp(new THREE.Color(0xb7d6f0), this.day).lerp(new THREE.Color(0xf0a070), dusk * 0.55 * smooth(-0.15, 0.1, elevation));
    this.#mist.amount.value = 0.18 + 0.3 * dusk;

    const u = (this.#sky.material as THREE.ShaderMaterial).uniforms;
    u.horizon!.value.copy(this.horizon);
    u.zenith!.value.set(0x03060f).lerp(new THREE.Color(0x3f84d8), this.day);
    u.sun!.value.copy(this.sunDir);
    u.glowAmount!.value = smooth(-0.12, 0.05, elevation) * (1 - smooth(0.3, 0.7, elevation) * 0.8);
    u.ground!.value.set(0x1c2a45).lerp(new THREE.Color(0x6f7f55), this.day);
    u.night!.value = 1 - this.day;

    atmosphere.sunDir.value.copy(this.sunDir);
    atmosphere.sunTint.value.copy(this.#sun.color).lerp(this.horizon, 0.25).multiplyScalar(this.day);
    if (Math.abs(elevation - this.#envElevation) > quality.envStep) {
      this.#envElevation = elevation;
      this.#envStale = true;
    }

    const night = 1 - this.day;
    this.#windows.emissiveIntensity = 0.1 + 2.4 * night;
    this.#lantern.intensity = 14 * night;
  }

  /** Re-filter the sky into the scene's ambient light when the sun has moved enough to matter. Call once a frame with the renderer. */
  updateEnvironment(renderer: THREE.WebGLRenderer): void {
    if (!this.#envStale) return;
    this.#envStale = false;
    this.#pmrem ??= new THREE.PMREMGenerator(renderer);
    const next = this.#pmrem.fromScene(this.#envScene, 0, 1, 2000);
    this.#env?.dispose();
    this.#env = next;
    this.scene.environment = next.texture;
  }

  /** Aim the sun's shadow box at what the camera looks at; `span` is how much ground matters (the camera's distance from it). */
  focus(p: THREE.Vector3, span: number): void {
    const half = Math.min(100, Math.max(32, span * 0.55));
    const cam = this.#sun.shadow.camera;
    if (Math.abs(cam.top - half) > 2) {
      cam.left = -half * 1.4;
      cam.right = half * 1.4;
      cam.top = half;
      cam.bottom = -half;
      cam.updateProjectionMatrix();
    }
    this.#focus.copy(p);
    this.#sun.target.position.copy(p);
    this.#sun.position.copy(p).addScaledVector(this.sunDir, 90);
  }

  /** Sort the scattered props into near and far copies for a camera at `at`; call once a frame before rendering. */
  lod(at: THREE.Vector3): void {
    for (const s of this.#scatters) s.update(at, NEAR);
  }

  /** Scatter a prop over `spots`: `quality.detail` thins every copy, and the far copy, drawn from a distance, loses most of what is left. */
  #scatter(root: THREE.Object3D, height: number, spots: readonly Spot[], opts: InstanceOptions): void {
    const keep = (ratio: number) => (g: THREE.BufferGeometry) => (ratio < 1 ? simplify(g, ratio, 0.15) : g);
    const scatter = new Scatter(root, height, spots, opts, { near: keep(quality.detail), far: keep(quality.detail * 0.4) });
    this.#scatters.push(scatter);
    this.scene.add(scatter.group);
  }

  update(dt: number): void {
    this.#mist.time.value += dt;
    wind.value += dt;
    for (const c of this.#clouds) {
      c.position.x += dt * 0.9;
      if (c.position.x > HALF_X + 25) c.position.x = -HALF_X - 25;
    }
    for (const lift of this.lifts) lift.update(dt);
  }

  #distToTrail(x: number, z: number, pts: readonly THREE.Vector3[]): number {
    let best = Infinity;
    for (const p of pts) {
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }

  #addTerrain(trail: readonly THREE.Vector3[]): void {
    // About one cell per world unit, however big the hill is.
    const sx = Math.round(HALF_X * 2);
    const sz = Math.round(HALF_Z * 2);
    const geo = new THREE.PlaneGeometry(HALF_X * 2, HALF_Z * 2, sx, sz);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position!;
    const colors = new Float32Array(pos.count * 3);
    const splat = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    const tmp = new THREE.Color();
    const e = 0.4;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const h = groundTop(x, z);
      pos.setY(i, h);

      const gx = (groundTop(x + e, z) - groundTop(x - e, z)) / (2 * e);
      const gz = (groundTop(x, z + e) - groundTop(x, z - e)) / (2 * e);
      const slope = Math.hypot(gx, gz);
      const n = vnoise(x * 0.7, z * 0.7);

      // The slopes are gentler per unit than before the course grew, so the thresholds are too.
      c.copy(PALETTE.grassLow).lerp(PALETTE.grassMid, smooth(0.8, 5, h)).lerp(PALETTE.grassDark, smooth(0.35, 0.8, n) * 0.55);
      c.lerp(PALETTE.rock, Math.max(smooth(0.42, 0.8, slope), smooth(PEAK * 0.71, PEAK * 0.88, h) * 0.8));
      c.lerp(tmp.copy(PALETTE.rockLight), smooth(PEAK * 0.89, PEAK * 0.97, h) * (1 - smooth(0.4, 0.72, slope)));
      const d = this.#distToTrail(x, z, trail);
      const dirt = smooth(2.9, 1.3, d);
      c.lerp(tmp.copy(PALETTE.dirt).lerp(PALETTE.dirtDark, smooth(0.4, 0.9, vnoise(x * 2.2, z * 2.2)) * 0.6), dirt);
      colors.set([c.r, c.g, c.b], i * 3);
      const rockness = Math.min(1, Math.max(smooth(0.42, 0.8, slope), smooth(PEAK * 0.71, PEAK * 0.88, h) * 0.8));
      splat.set([(1 - dirt) * (1 - rockness), dirt, (1 - dirt) * rockness], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('splat', new THREE.BufferAttribute(splat, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, withGroundDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 })));
    mesh.receiveShadow = true;
    this.scene.add(mesh);
  }

  /** Flat grass out to the horizon, under the terrain, so the edge of the hill never shows; fog does the rest. */
  #addFarGround(): void {
    const geo = new THREE.CircleGeometry(1400, 48).rotateX(-Math.PI / 2);
    const ground = new THREE.Mesh(geo, withGroundDetail(new THREE.MeshStandardMaterial({ color: PALETTE.grassLow, roughness: 0.95, metalness: 0 }), [1, 0, 0]));
    ground.position.y = GROUND * 0.5 - 0.02;
    this.scene.add(ground);
  }

  #clear(x: number, z: number, trail: readonly THREE.Vector3[], margin: number): boolean {
    for (const c of this.#keepClear) if (Math.hypot(x - c.x, z - c.z) < c.r) return false;
    const from = atPub(27, 3);
    const to = atPub(41, 15);
    if (x > from.x && x < to.x && z > from.z && z < to.z) return false; // the pub itself
    return this.#distToTrail(x, z, trail) > margin;
  }

  /** Trees, ground cover, rocks and the pub, from the CC0 Quaternius scenery bundle. Call once after the assets load. */
  dress(scenery: ReadonlyMap<string, THREE.Object3D>): void {
    const prop: Prop = (name) => {
      const found = scenery.get(name);
      if (!found) throw new Error(`scenery.glb has no "${name}"`);
      return found;
    };
    for (const root of scenery.values()) prepareFoliage(root);
    for (const root of scenery.values()) swayInWind(root);
    const trail = this.#trail;
    this.#addForest(prop, trail);
    this.#addGroundCover(prop, trail);
    this.#addRocks(prop, trail);
    this.#addPub(prop);
    this.#addVillage(prop);
    this.contact.setStill(this.#contacts);
  }

  #addForest(prop: Prop, trail: readonly THREE.Vector3[]): void {
    const rand = rng(7);
    const pines: Spot[][] = PINES.map(() => []);
    const broadleaf: Spot[][] = BROADLEAF.map(() => []);
    const snags: Spot[][] = SNAGS.map(() => []);
    let n = 0;
    for (let attempt = 0; attempt < 16000 * SCALE ** 2 && n < quality.trees * DENSITY; attempt++) {
      const x = (rand() - 0.5) * 2 * (HALF_X - 6);
      const z = (rand() - 0.5) * 2 * (HALF_Z - 4);
      const h = groundTop(x, z);
      if (h > PEAK * 0.69 || !this.#clear(x, z, trail, 3)) continue;
      // The forest crowds the course; far from it the slopes are thin.
      if (this.#distToTrail(x, z, trail) > 34 && rand() < 0.8) continue;
      // Thicker forest on the slopes than on the valley floor.
      if (h < 1.2 && rand() < 0.5) continue;
      if (z > 17 * COURSE && rand() < 0.75) continue; // keep the foreground open so the trail reads
      const spot: Spot = { p: new THREE.Vector3(x, h, z), yaw: rand() * Math.PI * 2, scale: 0.8 + rand() * 0.7, tint: rand() };
      n++;
      this.#contacts.push({ x, z, rx: spot.scale * 1.3, rz: spot.scale * 1.3 });
      const kind = rand();
      if (kind < 0.04) snags[n % SNAGS.length]!.push(spot);
      else if (kind < (h < 3 ? 0.55 : 0.22)) broadleaf[n % BROADLEAF.length]!.push(spot);
      else pines[n % PINES.length]!.push(spot);
    }
    const add = (kinds: readonly { name: string; height: number }[], spots: Spot[][]) =>
      kinds.forEach(({ name, height }, i) => this.#scatter(prop(name), height, spots[i]!, { brightness: 1.45 }));
    add(PINES, pines);
    add(BROADLEAF, broadleaf);
    add(SNAGS, snags);
  }

  /** Grass, flowers, bushes and ferns scattered on the open ground, and pebbles strewn along the trail edge. */
  #addGroundCover(prop: Prop, trail: readonly THREE.Vector3[]): void {
    const rand = rng(31);
    const kinds = {
      grassShort: { name: 'Grass_Common_Short', height: 0.5, spots: [] as Spot[], shadow: false },
      grassTall: { name: 'Grass_Common_Tall', height: 0.8, spots: [] as Spot[], shadow: false },
      flowers: { name: 'Flower_4_Group', height: 0.55, spots: [] as Spot[], shadow: false },
      bushFlowers: { name: 'Bush_Common_Flowers', height: 0.9, spots: [] as Spot[], shadow: true },
      fern: { name: 'Fern_1', height: 0.45, spots: [] as Spot[], shadow: false },
    };
    let n = 0;
    for (let attempt = 0; attempt < 22000 * SCALE ** 2 && n < quality.cover * DENSITY; attempt++) {
      const x = (rand() - 0.5) * 2 * (HALF_X - 4);
      const z = (rand() - 0.5) * 2 * (HALF_Z - 3);
      const h = groundTop(x, z);
      if (h > PEAK * 0.72 || !this.#clear(x, z, trail, 1.5)) continue;
      if (this.#distToTrail(x, z, trail) > 30 && rand() < 0.75) continue;
      const r = rand();
      const kind =
        r < 0.42 ? kinds.grassShort
        : r < 0.64 ? kinds.grassTall
        : r < 0.72 ? (h < 4 ? kinds.flowers : kinds.grassShort)
        : r < 0.8 ? kinds.bushFlowers
        : h > 1.2 ? kinds.fern
        : kinds.grassTall;
      kind.spots.push({ p: new THREE.Vector3(x, h, z), yaw: rand() * Math.PI * 2, scale: 0.7 + rand() * 0.7, tint: rand() });
      n++;
    }
    for (const k of Object.values(kinds)) this.#scatter(prop(k.name), k.height, k.spots, { castShadow: k.shadow, brightness: 1.2 });
    for (const s of kinds.bushFlowers.spots) this.#contacts.push({ x: s.p.x, z: s.p.z, rx: s.scale * 0.8, rz: s.scale * 0.8 });

    const pebbles = { round: [] as Spot[], square: [] as Spot[] };
    for (let attempt = 0; attempt < 14000 * SCALE ** 2 && pebbles.round.length + pebbles.square.length < 260 * DENSITY; attempt++) {
      const x = (rand() - 0.5) * 2 * (HALF_X - 4);
      const z = (rand() - 0.5) * 2 * (HALF_Z - 3);
      if (!this.#clear(x, z, trail, 1) || this.#distToTrail(x, z, trail) > 2.6) continue;
      const spot: Spot = { p: new THREE.Vector3(x, groundTop(x, z), z), yaw: rand() * Math.PI * 2, scale: 0.5 + rand() * 0.9, tint: rand() };
      (rand() < 0.5 ? pebbles.round : pebbles.square).push(spot);
    }
    this.scene.add(instance(prop('Pebble_Round_1'), 0.1, pebbles.round, { castShadow: false }));
    this.scene.add(instance(prop('Pebble_Square_1'), 0.1, pebbles.square, { castShadow: false }));
  }

  #addRocks(prop: Prop, trail: readonly THREE.Vector3[]): void {
    const rand = rng(23);
    const variants: Spot[][] = [[], [], []];
    for (let attempt = 0, n = 0; attempt < 4000 * SCALE ** 2 && n < 110 * DENSITY; attempt++) {
      const x = (rand() - 0.5) * 80 * COURSE;
      const z = (rand() - 0.5) * 50 * COURSE;
      const h = groundTop(x, z);
      if (h < 1.5 || !this.#clear(x, z, trail, 1.9)) continue;
      const scale = 0.6 + rand() * 1;
      variants[n++ % 3]!.push({ p: new THREE.Vector3(x, h - 0.06 * scale, z), yaw: rand() * Math.PI * 2, scale, tint: rand() });
      this.#contacts.push({ x, z, rx: scale * 1.2, rz: scale * 1.2 });
    }
    ['Rock_Medium_1', 'Rock_Medium_2', 'Rock_Medium_3'].forEach((name, i) => this.scene.add(instance(prop(name), 1, variants[i]!, { brightness: 1.7 })));
    // The summit cairn: three stacked rocks under the flag.
    const mark = this.#summitMark;
    for (const [name, height, y, yaw] of [['Rock_Medium_1', 1.1, -0.1, 0.4], ['Rock_Medium_2', 0.8, 0.8, 2], ['Rock_Medium_3', 0.55, 1.4, 4]] as const) {
      this.scene.add(instance(prop(name), height, [{ p: new THREE.Vector3(mark.x, mark.y + y, mark.z), yaw, scale: 1, tint: 0.6 }], { brightness: 1.7 }));
    }
  }

  #label(text: string, at: THREE.Vector3): void {
    const el = document.createElement('div');
    el.className = 'place';
    el.textContent = text;
    const obj = new CSS2DObject(el);
    obj.position.copy(at);
    this.scene.add(obj);
  }

  #solid<T extends THREE.BufferGeometry>(geo: T, color: number | THREE.Material, at: [number, number, number], parent: THREE.Object3D = this.scene): THREE.Mesh {
    const material = typeof color === 'number' ? new THREE.MeshStandardMaterial({ color, roughness: 0.8 }) : color;
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(...at);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  /** The Quaternius Fantasy Inn with its yard props. The door faces the trail (-x), where riders park. */
  #addPub(prop: Prop): void {
    const at = (x: number, z: number, yaw = 0, scale = 1, tint = 0.5): Spot => {
      const p = atPub(x, z);
      return { p: new THREE.Vector3(p.x, groundTop(p.x, p.z), p.z), yaw, scale, tint };
    };
    // The windows share one material so they can glow at night.
    this.scene.add(instance(prop('Inn'), 5.4, [at(34, 9, -Math.PI / 2)], { material: (m) => (m.name === 'Windows' ? this.#windows : m), tint: false }));
    const inn = atPub(34, 9);
    this.#contacts.push({ x: inn.x, z: inn.z, rx: 4.2, rz: 5.4 });
    this.scene.add(instance(prop('Barrel'), 0.95, [at(31.6, 5.2), at(32.5, 4.8, 1), at(31.3, 4.3, 2)]));
    this.scene.add(instance(prop('Bench_1'), 0.55, [at(29.8, 6.4, Math.PI / 2), at(29.8, 11.8, Math.PI / 2)], { tint: false }));
    this.scene.add(instance(prop('Crate'), 0.7, [at(31.8, 13.6, 0.3), at(32.8, 13.2, 1.2)]));
    this.scene.add(instance(prop('Hay'), 0.8, [at(33.6, 14.6, 0.5)]));
    this.scene.add(instance(prop('Bonfire'), 0.8, [at(26, 15.4)], { tint: false }));
    const lantern = atPub(30.2, 10.6);
    this.#lantern.position.set(lantern.x, 3.2, lantern.z);
    this.scene.add(this.#lantern);
    const sign = atPub(34, 9);
    this.#label('PUB', new THREE.Vector3(sign.x, 7.8, sign.z));
  }

  /** The rest of the village, in the pub's coordinates: a bell tower, two houses, a stable, two market stands and a well, on the open meadow south of the pub. Windows share the pub's night glow and the roofs are terracotta like the pub's. */
  #addVillage(prop: Prop): void {
    const buildings = [
      { name: 'Bell_Tower', height: 8, u: 43, v: 20, yaw: 0 },
      { name: 'House_1', height: 4.4, u: 34, v: 22, yaw: Math.PI },
      { name: 'House_2', height: 4.2, u: 28.5, v: 25.5, yaw: Math.PI },
      { name: 'Stable', height: 3.4, u: 41, v: 26, yaw: Math.PI },
      { name: 'MarketStand_1', height: 2, u: 31.5, v: 17.6, yaw: Math.PI },
      { name: 'MarketStand_2', height: 2, u: 35, v: 17.4, yaw: Math.PI },
      { name: 'Well', height: 1.7, u: 28.4, v: 19.6, yaw: 0 },
    ];
    const roof = new THREE.MeshStandardMaterial({ color: 0xa0482f, roughness: 0.8 });
    const material = (m: THREE.Material) => (m.name === 'Windows' ? this.#windows : m.name === 'RoofTiles' ? roof : m);
    for (const { name, height, u, v, yaw } of buildings) {
      const p = atPub(u, v);
      // Stand on the lowest ground under the footprint so no corner floats.
      const y = Math.min(...[[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].map(([dx, dz]) => groundTop(p.x + dx!, p.z + dz!)));
      this.scene.add(instance(prop(name), height, [{ p: new THREE.Vector3(p.x, y - 0.05, p.z), yaw, scale: 1, tint: 0.5 }], { material, tint: false }));
      this.#contacts.push({ x: p.x, z: p.z, rx: height * 0.8, rz: height * 0.8 });
    }
    const bell = atPub(43, 20);
    this.#label('VILLAGE', new THREE.Vector3(bell.x, 10.5, bell.z));
  }


  #addLandmarks(): void {
    const mark = this.#summitMark;
    // Summit flag (the cairn is in #addRocks).
    this.#solid(new THREE.CylinderGeometry(0.04, 0.04, 3.4, 6), 0xdddddd, [mark.x, mark.y + 2.2, mark.z]);
    this.#solid(new THREE.BoxGeometry(1.1, 0.7, 0.04), 0xd23b3b, [mark.x + 0.55, mark.y + 3.4, mark.z]);
    this.#label('SUMMIT', new THREE.Vector3(mark.x, mark.y + 5.4, mark.z));
    // Trail signs at the top: the flow trail is green, the jump line a black diamond.
    const { dir } = this.routes.pedal.at(this.routes.pedal.length);
    for (const [k, text, color] of [[0, 'FLOW', 0x2f9e44], [1, 'A-LINE', 0x1b1b1b]] as const) {
      const p = this.course.summit.clone().addScaledVector(dir, 5).addScaledVector(new THREE.Vector3(-dir.z, 0, dir.x), 5 + k * 2.4);
      const y = groundTop(p.x, p.z);
      this.#solid(new THREE.CylinderGeometry(0.07, 0.09, 2, 6), 0x5a3d22, [p.x, y + 1, p.z]);
      this.#solid(new RoundedBoxGeometry(1.1, 0.9, 0.12, 2, 0.03), color, [p.x, y + 2.3, p.z]);
      this.#label(text, new THREE.Vector3(p.x, y + 3.6, p.z));
    }
    // Trailhead post with a board.
    const th = groundTop(TRAILHEAD.x - 3, TRAILHEAD.z + 2);
    this.#solid(new THREE.CylinderGeometry(0.1, 0.12, 2.2, 6), 0x5a3d22, [TRAILHEAD.x - 3, th + 1.1, TRAILHEAD.z + 2]);
    this.#solid(new RoundedBoxGeometry(1.8, 0.8, 0.14, 2, 0.03), 0x8b5a2b, [TRAILHEAD.x - 3, th + 2.1, TRAILHEAD.z + 2]);
    this.#label('TRAILHEAD', new THREE.Vector3(TRAILHEAD.x - 3, th + 3.6, TRAILHEAD.z + 2));
  }

  /** A big transparent plane just above the valley floor; the hill's slopes rise through it. */
  #addMist(): void {
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      uniforms: this.#mist,
      vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `
        uniform float time; uniform float amount; uniform vec3 tint;
        varying vec3 vW;
        float h(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float vn(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), f.x), f.y); }
        void main() {
          vec2 p = vW.xz * 0.012 + vec2(time * 0.01, time * 0.004);
          float n = vn(p) * 0.6 + vn(p * 2.3 + 9.0) * 0.4;
          float d = distance(vW, cameraPosition);
          float a = smoothstep(0.35, 0.75, n) * amount * smoothstep(25.0, 110.0, d) * (1.0 - smoothstep(380.0, 700.0, d));
          gl_FragColor = vec4(mix(tint, vec3(1.0), 0.35), a);
        }`,
    });
    const mist = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600).rotateX(-Math.PI / 2), material);
    mist.position.y = 1.6;
    mist.renderOrder = 2;
    this.scene.add(mist);
  }

  #addClouds(): void {
    const rand = rng(11);
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true, emissive: 0x9aa8bc, emissiveIntensity: 0.25 });
    for (let i = 0; i < 6; i++) {
      const cloud = new THREE.Group();
      for (let j = 0; j < 5; j++) {
        const blob = this.#solid(new THREE.IcosahedronGeometry(1.1 + rand() * 1.4, 1), material, [j * 2.2 - 4, rand() * 0.8, rand() * 2], cloud);
        blob.castShadow = false;
        blob.receiveShadow = false;
        blob.scale.y = 0.55;
      }
      cloud.position.set((rand() - 0.5) * 2 * HALF_X, 30 + rand() * 8, (-30 - rand() * 30) * COURSE);
      cloud.scale.setScalar(COURSE);
      this.#clouds.push(cloud);
      this.scene.add(cloud);
    }
  }
}
