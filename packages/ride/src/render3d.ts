import * as THREE from 'three';
import { Film } from './film.ts';
import { choiceSection } from './agenda.ts';
import { BOARD_DIAMOND, boardLandmark } from './board-landmark.ts';
import { nightRace, type LightRace } from './lens-night.ts';
import { brush, tyreSpray } from './lens-trail.ts';
import { signatureScenery } from './signature-scenery.ts';
import { signaturePalette } from './signature.ts';
import { livingScenery } from './living-scenery.ts';
import { wildScenery } from './wild-scenery.ts';
import { FORKS } from './forks.ts';
import { wildLift, type WildSpan } from './wild.ts';
import { dressLeague } from './league-scenery.ts';
import { remoteRiders, roomSpectating } from './rooms.ts';
import { setWaterView } from './effects.ts';
import type { Condition } from './mountain.ts';
import { localName } from './locals.ts';
import { raceVillage } from './landmarks.ts';
import { hasLiftSummit, liftScenery } from './lift-scenery.ts';
import { hasPlazaRideOut, LIFT_PLAZA_LAYOUT } from './lift-plaza-layout.ts';
import { summitGateShot } from './gate-sign.ts';
import { CANYON_BLUFF, CANYON_CREEK, CANYON_OUTPOST_X, CANYON_RETURN } from './canyon-return.ts';
import { mountCustomScenery } from './blueprint-scenery.ts';
import { traverseScenery } from './traverse-scenery.ts';
import { survey, type Site } from './high-country.ts';
import { furniture } from './freestyle.ts';
import { spectatorAreas } from './park-events.ts';
import { banked, cliffSide, rollersFor, rootsFor, rutLine, secretBlend, treadAt, wallAt, wallHeight, WEAVES } from './tread.ts';
import { onBoulder, onReliefRock, reliefHeight } from './relief.ts';
import { linesFor, onLine, transferSlot, type TrailLine } from './lines.ts';
import { lineScenery } from './line-scenery.ts';
import { MountainAir } from './weather.ts';
import { alpineCover, coastRange, district, mountainBounds, mountainValley, undergrowth, type MountainBounds } from './landscape.ts';
import { tyreInk } from './tyre-ink.ts';
import { RiderKit } from './rider-kit.ts';
import { CrashMotion, HoldMix, RiderTyre } from './rider-motion.ts';
import { PARTS } from './bikes.ts';
import { bikePaint, type Sticker } from './garage.ts';
import { A_LINE_RUSH, exposure, ridingWidth, shoulderWidth, RUSH, TROUGH, TUNNEL, type Rush } from './rush.ts';
import { gradeAt, signText, type Course } from './course.ts';
import { conditionScenery } from './condition-scenery.ts';
import { freshDirt } from './trail-condition.ts';
import { FEEL } from './feel.ts';
import { lineStrength, openSky } from './fx.ts';
import { enhanced } from './pressure.ts';
import { reducedMotion } from './effects.ts';
import { PeripheralBlur, WheelPaint } from './motion.ts';
import { rideQuality } from './ride-quality.ts';
import { focusY } from './camera.ts';
import { groundStrokes, Ink, INK, type InkGroup } from './ink.ts';
import { isHairpin, type Pose } from './plan.ts';
import { LABEL, ratingMark, type View } from './render.ts';

/**
 * Draw a `Run` along the course's `Plan`. Rush also supplies a line and heading relative to the plan.
 * Presentation only; metres throughout. The rider's frame is x forward, y up, z right.
 */
export const R3 = {
  /** Half-width of the ridden trail (m) and the wall step beside it, so a gap reads as a slot. */
  trailHalf: 1.1,
  wall: 0.2,
  /** The bench is cut into the hillside. Positive offsets fall away towards the camera. */
  cut: 0.62,
  fall: 0.24,
  /** Banking in a turn: height gained on the outer side (per metre out, up to 5 m) and the turn rate (rad/m) that gives all of it. */
  bank: 0.3,
  bankTurn: 0.03,
  /** Chase camera: metres behind, to the right of, and above the rider (so travel reads left to right, as in 2D); how far ahead it looks. */
  camBack: 4.8,
  camSide: 11,
  camUp: 3.7,
  /** The camera stays at least this far above the terrain beside the route. */
  camClear: 1.8,
  headingRate: 2.5,
  fov: 52,
  fovPerSpeed: 0.5,
  fovMax: 12,
  /** Shake in the 2D view is pixels; this turns it into metres. */
  shakeScale: 0.004,
} as const;

const edge = R3.trailHalf;
const shoulder = edge + R3.wall;
const columns = [-90, -45, -24, -12, -6, -3, -shoulder, -edge, -0.5, 0.5, edge, shoulder, 3, 6, 12, 24, 45, 90];
const looseEdge = edge + RUSH.shoulder;
// A narrow ridge on either side of each worn line. These expand with the bank.
const lowRut = edge / 4, highRut = 3 * edge / 4;
const rushSide = [lowRut - 0.055, lowRut, lowRut + 0.055, edge / 2, highRut - 0.055, highRut, highRut + 0.055,
  edge, edge + 0.06, looseEdge - 0.08, looseEdge, looseEdge + 0.2, 2.5, 3.1, 4.3, 6, 9, 12, 18, 24, 45, 90];
const rushColumns = [...rushSide.map(d => -d).reverse(), 0, ...rushSide];
// Retain the two contact grooves, but give rough ground its own broken
// colour bands instead of stretching the narrow trail's gravel lip across it.
const wildSide = [...rushSide.slice(0, 7), edge - .045, edge, edge + .018, edge + .14, edge + .42,
  looseEdge - .05, looseEdge, looseEdge + .8, 5, 11, 23, 45, 90];
const wildColumns = [...wildSide.map(d => -d).reverse(), 0, ...wildSide];
// A single worn line and two broken edges. The last column goes straight
// down the far face so another switchback sees rock, not the back of a sheet.
const skirt = looseEdge + 17;
const mountainSide = [.16, .34, .63, .88, edge, edge + .09, edge + .31, edge + .61, looseEdge,
  ...[.08, .23, .5, .93, 1.6, 2.9, 5, 8, 12, 16].map(d => looseEdge + d), skirt];
const mountainColumns = [...mountainSide.map(d => -d).reverse(), 0, ...mountainSide];
// Rock with holes in it needs an even grid across the whole tread.
const reliefSide = [...Array.from({ length: 16 }, (_, i) => edge * (i + 1) / 17), ...mountainSide.slice(mountainSide.indexOf(edge))];
const reliefColumns = [...reliefSide.map(d => -d).reverse(), 0, ...reliefSide];

// Only the widened, outside part of a bend builds a wall. d is in actual metres,
// not the unexpanded column coordinates used to lay out terrain and ink strokes.
function bankRise(x: number, turn: number, d: number, trail: Course['trail']): number {
  const natural = trail?.track?.natural;
  const timber = wallAt(x, natural);
  if (timber) return wallHeight(timber, x, d);
  if (turn * d >= 0 || (natural && !banked(x, natural))) return 0;
  const width = ridingWidth(turn, d, x, trail);
  return (width - ridingWidth(0, d, x, trail)) * 1.4 * Math.min(1, Math.abs(d) / width) ** 2;
}

/** Heavy cover ends at the third cut's first sight of sky. */
function tunnelShade(x: number, trail: Course['trail']): number {
  if (trail?.id !== A_LINE_RUSH.id) return 0;
  return THREE.MathUtils.smoothstep(x, TUNNEL - 7, TUNNEL) * (1 - THREE.MathUtils.smoothstep(x, TUNNEL + 4, TUNNEL + 11));
}

const rand = (n: number): number => {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
};

const V = (x: number, y: number, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const PITCH_AXIS = V(0, 0, 1);
const tmp = V(0, 0, 0);
const VIEW_TARGET = V(0, 0);
const srgb = (h: number, s: number, l: number): THREE.Color => new THREE.Color().setHSL(h, s, l, THREE.SRGBColorSpace);
const dustTints = {
  dust: new THREE.Color('#c4aa80'), chip: new THREE.Color('#966b3c'), scrub: new THREE.Color('#555555'),
  grit: new THREE.Color('#643d29'), mote: new THREE.Color('#fff4b6'),
};
const amberDust = new THREE.Color('#ffc06b'), wetDirt = new THREE.Color('#543626'), moonDust = new THREE.Color('#889cb3');
const particleMatrix = new THREE.Matrix4();

/** Orient a unit cylinder (radius 1, height 1, along y) so it runs from a to b with radius r. */
function bone(m: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, r: number): void {
  tmp.subVectors(b, a);
  const len = Math.max(1e-4, tmp.length());
  m.position.addVectors(a, b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(UP, tmp.multiplyScalar(1 / len));
  m.scale.set(r, len, r);
}

// Pose construction runs serially for all riders. `bone` and the kit copy the
// results; no rig keeps a reference to a working vector across updates.
const hip = V(0, 0), shoulders = V(0, 0), limbRoot = V(0, 0), foot = V(0, 0), hand = V(0, 0);
const limbDir = V(0, 0), joint = V(0, 0);
const hold = new HoldMix(), crash = new CrashMotion();
const riderInverse = new THREE.Quaternion();

/** Middle joint of an equal-length two-bone limb, bent toward `pole`. */
function ik2(root: THREE.Vector3, target: THREE.Vector3, length: number, pole: THREE.Vector3): THREE.Vector3 {
  limbDir.subVectors(target, root);
  const a = Math.min(length - 0.0005, Math.max(0.0005, limbDir.length() / 2));
  limbDir.normalize();
  const h = Math.sqrt(length * length - a * a);
  pole.addScaledVector(limbDir, -pole.dot(limbDir)).normalize();
  return joint.copy(root).addScaledVector(limbDir, a).addScaledVector(pole, h);
}

// Mud sticks in each part's UV space. A rising wetness threshold reveals
// larger clumps in the same places, even after a replay seek or a repaint.
// Ink forwards the hook to its toon fill, so neither mode needs decal draws.
function mudCoat(material: THREE.Material, mud: THREE.IUniform<number>, tyre = false): void {
  material.customProgramCacheKey = () => tyre ? 'mud-tyre' : 'mud-frame';
  material.onBeforeCompile = shader => {
    shader.uniforms.uBikeMud = mud;
    shader.vertexShader = 'varying vec2 vBikeUv;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vBikeUv = uv * ${tyre ? 'vec2(48., 7.)' : 'vec2(8., 19.)'};
    `);
    shader.fragmentShader = 'varying vec2 vBikeUv;\nuniform float uBikeMud;\n' + shader.fragmentShader.replace('#include <color_fragment>', /* glsl */ `
      #include <color_fragment>
      if (uBikeMud > 0.) {
        vec2 cell = floor(vBikeUv);
        vec3 seed = fract(vec3(cell.xyx) * vec3(.1031, .1030, .0973));
        seed += dot(seed, seed.yzx + 33.33);
        vec3 splash = fract((seed.xxy + seed.yzz) * seed.zyx);
        vec2 p = fract(vBikeUv) - .5 + (splash.xy - .5) * .4;
        float dirt = ${tyre ? '1.' : '.76'} * uBikeMud;
        float clump = smoothstep(.06, .15, dirt - .61 * splash.z - 2.3 * dot(p, p));
        vec3 clay = mix(vec3(.061, .026, .014), vec3(.33, .17, .075), splash.x);
        diffuseColor.rgb = mix(diffuseColor.rgb, clay, .23 * dirt + .74 * clump);
      }
    `);
  };
}

// A last-life crash stays on the ground when the clock stops.
function wipeoutProgress({ rush, dead }: View['run']): number | null {
  return rush && (rush.wipeout || dead) ? 1 - rush.wipeout / RUSH.wipeout : null;
}

const BB = V(0, -0.12);
const SEAT = V(-0.05, 0.1);
const HEAD_TUBE = V(0.45, 0.1);
const BARS = V(0.42, 0.3);

const CYL = new THREE.CylinderGeometry(1, 1, 1, 8);
const SPHERE = new THREE.SphereGeometry(1, 12, 8);
const TYRE = new THREE.TorusGeometry(0.31, 0.045, 8, 24);
const SPOKE = new THREE.BoxGeometry(0.62, 0.02, 0.02);
const BAR = new THREE.CylinderGeometry(0.02, 0.02, 0.72, 6).rotateX(Math.PI / 2);
const SADDLE = new THREE.BoxGeometry(0.26, 0.05, 0.12);
const CROWN = new THREE.BoxGeometry(2, 0.13, 6.7);
const COIL = new THREE.LatheGeometry(Array.from({ length: 17 }, (_, i) =>
  new THREE.Vector2(i % 2 ? 2.35 : 1.4, i * 0.02 - 0.16)), 8);
// The dust seal is part of each casting, not a third draw per fork leg.
const LOWER = new THREE.LatheGeometry([
  new THREE.Vector2(0, -0.5), new THREE.Vector2(1.25, -0.5), new THREE.Vector2(1.25, -0.4),
  new THREE.Vector2(1.09, -0.38), new THREE.Vector2(1.09, 0.39), new THREE.Vector2(1.24, 0.42),
  new THREE.Vector2(1.24, 0.5), new THREE.Vector2(0, 0.5),
], 8);
const CRANK_RADIUS = 0.175;
const CRANK = new THREE.BoxGeometry(CRANK_RADIUS, 0.033, 0.036).translate(CRANK_RADIUS / 2, 0, 0);
const RIM = new THREE.TorusGeometry(0.26, 0.026, 8, 32);
const STRIPE = new THREE.TorusGeometry(0.354, 0.009, 5, 24);

// Use distance rather than the frame clock: the suspension stops when the bike does.
function vibration(x: number, chatter: number): number {
  return chatter * (0.68 * Math.sin(x * 5.4) + 0.32 * Math.sin(x * 9.1));
}

// Longitudinal load from gravity, pump and brakes, not a frame-to-frame
// speed difference (which would kick on a camera switch or replay seek).
function surge(pitch: number, rush: Rush): number {
  const { front, rear } = rush.handling;
  return THREE.MathUtils.clamp(-Math.sin(pitch) + 0.42 * rush.drive / RUSH.pump - front - 0.65 * rear, -1, 1);
}

function steering(carve: number, drift: number, buzz: number): number {
  return -0.31 * carve - 0.8 * drift + 0.08 * buzz;
}

// Rock away from the driving foot just after it passes horizontal. Both
// rigs read the pedals themselves, so a seek can't put the bars out of step.
function pedalRock(sprint: number, crank: number): number {
  return sprint && !reducedMotion() ? -0.11 * sprint * Math.cos(crank - 0.55) : 0;
}

// Shape a short, sim-timed impulse into a pose that relaxes before the
// notification clears. No renderer-owned animation clocks to rewind.
function activePose(remaining: number, duration: number): number {
  return remaining > 0 ? Math.sin(Math.PI * remaining / duration) : 0;
}

/** The full fork, wheels and print are shared designs. Only the player
 * owns a garage sticker sheet; a rival's paint comes from their race kit. */
class BikeKit extends RiderKit {
  readonly chassis = new THREE.MeshStandardMaterial();
  readonly fork = new THREE.MeshStandardMaterial({ flatShading: true });
  readonly wheel = new THREE.MeshStandardMaterial();
  readonly suspension = new THREE.MeshStandardMaterial({ metalness: 0.22, roughness: 0.35 });
  readonly tyre = new THREE.MeshStandardMaterial({ color: '#161616', flatShading: true });
  readonly #coil = new THREE.Mesh(COIL, this.suspension);
  readonly #legs = new THREE.Group();
  readonly #forkParts: { lower: THREE.Mesh; upper: THREE.Mesh }[] = [];
  readonly mud = { value: 0 };
  readonly #classicFork = new THREE.Group();
  readonly #trailParts: THREE.Object3D[] = [];
  readonly #decal?: THREE.MeshBasicMaterial;
  readonly #patches: THREE.Mesh[] = [];
  #print: Sticker = null;
  #downhill?: boolean;

  constructor(race?: RiderKit['race']) {
    super(race);
    if (race) {
      this.chassis.color.copy(this.frame);
      this.fork.color.copy(this.pants.color);
      this.wheel.color.copy(this.frame);
      this.suspension.color.set('#e4c47b');
    } else {
      this.#decal = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(document.createElement('canvas')) });
    }
    for (const metal of [this.chassis, this.fork, this.suspension]) mudCoat(metal, this.mud);
    mudCoat(this.tyre, this.mud, true);
    mudCoat(this.wheel, this.mud, true);
  }

  repaint(): void {
    const { frame, fork, wheel, suspension, sticker } = bikePaint();
    this.chassis.color.set(frame);
    this.fork.color.set(fork);
    this.wheel.color.set(wheel);
    this.suspension.color.set(suspension);
    if (sticker === this.#print) return;
    this.#print = sticker;
    for (const patch of this.#patches) patch.visible = !!sticker;
    if (!sticker) return;
    const sheet = this.#decal!.map!;
    const canvas = sheet.image as HTMLCanvasElement;
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(3.2, 3.2);
    ctx.fillStyle = sticker.base;
    ctx.fillRect(0, 0, 80, 20);
    ctx.fillStyle = sticker.ink;
    ctx.fill(new Path2D(sticker.path));
    sheet.colorSpace = THREE.SRGBColorSpace;
    sheet.needsUpdate = true;
  }

  patch(parent: THREE.Group, width: number, height: number, depth: number): THREE.Mesh {
    const patch = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), this.#decal);
    patch.visible = !!this.#print;
    patch.userData.inkNoHull = true;
    parent.add(patch);
    this.#patches.push(patch);
    return patch;
  }

  /** The fork pivot inherits the head-to-axle transform, just like the stock tube.
   * Kit changes can still dress that tube without touching the downhill fork. */
  mount(frame: THREE.Group, stay: THREE.Mesh, stock: THREE.Mesh, wheels: readonly THREE.Group[], head: THREE.Vector3): THREE.Group {
    const pivot = new THREE.Group(), legs = this.#legs;
    frame.add(pivot);
    this.#classicFork.add(stock);
    pivot.add(this.#classicFork, legs);
    this.#trailParts.push(legs);
    for (const side of [-1, 1]) {
      const lower = new THREE.Mesh(LOWER, this.fork), upper = new THREE.Mesh(CYL, this.suspension);
      lower.position.z = upper.position.z = side * 2.55;
      upper.scale.set(0.82, 1, 0.82);
      lower.castShadow = upper.castShadow = true;
      legs.add(lower, upper);
      this.#forkParts.push({ lower, upper });
    }
    const crown = new THREE.Mesh(CROWN, this.fork);
    crown.position.y = -0.47;
    legs.add(crown);

    this.#coil.userData.inkNoHull = true;
    stay.add(this.#coil);
    this.#trailParts.push(this.#coil);
    for (const wheel of wheels) {
      const band = new THREE.Mesh(RIM, this.wheel);
      band.userData.inkNoHull = true;
      wheel.add(band);
      this.#trailParts.push(band);
    }
    if (this.#decal) {
      const labels = new THREE.Group();
      frame.add(labels);
      this.#trailParts.push(labels);
      const tube = this.patch(labels, 0.29, 0.075, 0.075);
      tube.position.copy(head).multiplyScalar(0.53);
      tube.rotation.z = Math.atan2(head.y, head.x);
      const tail = this.patch(labels, 0.16, 0.047, 0.018);
      tail.position.set(-0.2, 0.27, 0);
      tail.rotation.y = -Math.PI / 2;
    }
    this.downhill(false);
    return pivot;
  }

  /** The pivot is scaled to the current axle distance. Undo that scale on
   * the fixed lower castings so only the exposed stanchions telescope. */
  compress(length: number, turn: number, rigid: boolean, rear: number): void {
    const casting = Math.min(0.94, 0.195 / length);
    this.#legs.rotation.y = -turn;
    for (const { lower, upper } of this.#forkParts) {
      lower.scale.y = casting;
      lower.position.y = (1 - casting) / 2;
      upper.scale.y = 1 - casting;
      upper.position.y = -casting / 2;
    }
    this.#coil.visible = !rigid;
    this.#coil.scale.y = 1 - 0.52 * rear;
    this.#coil.position.y = 0.13 + 0.16 * (1 - this.#coil.scale.y);
  }

  downhill(on: boolean): void {
    if (this.#downhill === on) return;
    this.#downhill = on;
    this.#classicFork.visible = !on;
    for (const part of this.#trailParts) part.visible = on;
  }
}

/** Bike and rider from primitives. `root` is placed at the chassis centre; the squash and trick poses are applied by `update`. */
class BikeModel {
  readonly root = new THREE.Group();
  readonly #body = new THREE.Group();
  readonly #rider = new THREE.Group();
  readonly #frame = new THREE.Group();
  readonly #bars = new THREE.Group();
  readonly wheels = [new THREE.Group(), new THREE.Group()] as const;
  readonly #tyres: RiderTyre[] = [];
  readonly #cranks = new THREE.Group();
  readonly #fork: THREE.Group;
  readonly #suspension: { m: THREE.Object3D; a: THREE.Vector3; b: THREE.Vector3; r: number }[] = [];
  readonly #limbs: THREE.Mesh[] = [];
  readonly #kit: BikeKit;
  readonly #frameMat = new THREE.MeshStandardMaterial({ roughness: 0.7, flatShading: true });
  readonly #lamp: THREE.Mesh;

  constructor(kit: BikeKit, ghost = false) {
    this.#kit = kit;
    mudCoat(this.#frameMat, kit.mud);
    const part = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D): THREE.Mesh => {
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    this.root.add(this.#body);
    this.#body.add(this.#frame, this.#rider);
    // Only tubes that end at an axle change length. Keep references to the moving endpoints.
    const rear = this.wheels[0].position;
    const front = this.wheels[1].position;
    const seat = SEAT.clone().sub(BB);
    const head = HEAD_TUBE.clone().sub(BB);
    const bb = V(0, 0);
    this.#bars.position.subVectors(BARS, BB);
    const tube = () => part(CYL, this.#frameMat, this.#frame);
    const stay = tube(), chain = tube(), stock = tube();
    this.#fork = kit.mount(this.#frame, stay, stock, this.wheels, head);
    this.#suspension.push(
      { m: stay, a: rear, b: seat, r: 0.025 },
      { m: chain, a: rear, b: bb, r: 0.025 },
      { m: this.#fork, a: head, b: front, r: 0.03 },
    );
    bone(tube(), seat, bb, 0.03);
    bone(tube(), seat, head, 0.03);
    bone(tube(), bb, head, 0.035);
    bone(tube(), head, this.#bars.position, 0.025);
    part(SADDLE, new THREE.MeshStandardMaterial({ color: '#222' }), this.#frame).position.copy(seat).add(V(-0.02, 0.05));
    this.#frame.add(this.#bars);
    part(BAR, this.#frameMat, this.#bars);
    this.#frame.add(this.#cranks);
    for (const side of [-1, 1]) {
      const arm = part(CRANK, kit.fork, this.#cranks);
      arm.position.z = side * 0.135;
      if (side < 0) arm.rotation.z = Math.PI;
      arm.userData.inkNoHull = true;
    }
    for (const w of this.wheels) {
      this.#frame.add(w);
      const tyre = new RiderTyre(kit.tyre, kit.wheel);
      w.add(tyre);
      this.#tyres.push(tyre);
    }
    for (let i = 0; i < 8; i++) this.#limbs.push(part(CYL, i < 4 ? kit.pants : kit.jersey, this.#rider));
    kit.attach(this.#rider, this.#limbs.slice(4, 6), [stay, chain, stock], this.wheels);
    this.#lamp = part(SPHERE, new THREE.MeshBasicMaterial({ color: '#fff2c9' }), this.#bars);
    this.#lamp.position.set(0.048, 0.042, 0);
    this.#lamp.scale.set(.055, .041, .058);
    this.#lamp.userData.ink = true;
    this.#lamp.castShadow = false;
    this.#lamp.visible = false;
    if (ghost) this.root.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      o.castShadow = enhanced && o.castShadow && (o.material === kit.tyre || o === kit.torso || o.parent === kit.head);
      const m = o.material;
      m.transparent = true;
      m.opacity = 0.34;
      m.depthWrite = false;
      if (m instanceof THREE.MeshStandardMaterial) m.emissive.set('#00c9eb');
      else if (m instanceof THREE.MeshBasicMaterial) m.color.set('#63ffff');
    });
  }

  /** A point on the frame, in body coordinates. */
  #onFrame(v: THREE.Vector3): THREE.Vector3 {
    return v.sub(BB).applyEuler(this.#frame.rotation).add(this.#frame.position);
  }

  fallPosition(out: THREE.Vector3): THREE.Vector3 {
    return this.#body.localToWorld(out.copy(this.#rider.position));
  }

  /** Both the chase rider and each rival use their own heading, tyre line and suspension. */
  update(run: View['run'], here: Pose, squash = 0, sideLean = 0, fall = wipeoutProgress(run)): void {
    const { bike: b, rush, line: course, freestyle } = run;
    const kit = this.#kit;
    kit.mud.value = rush?.handling.mud ?? 0;
    this.#lamp.visible = run.condition === 'night';
    const fallen = fall !== null;
    const ride = fallen ? null : rush;
    const contact = b.grounded ? ride : null;
    const offset = rush?.offset ?? 0;
    // The sim's heading is the velocity, not the yaw of a sliding frame.
    // Positive drift puts the rear tyre to the right of that line.
    const drift = ride?.drift ?? 0;
    const travelHeading = ride?.heading ?? 0;
    const heading = travelHeading - drift;
    const rise = offset ? bankRise(b.x, course.plan.turn(b.x), offset, course.trail) : 0;
    const wheelX = b.tuning.wheelbase / 2;
    this.root.position.set(here.x - offset * Math.sin(here.h), b.y + rise + freestyle.lift, here.z + offset * Math.cos(here.h));
    let pitch = b.angle;
    if (contact && (rise || heading)) {
      // Riding across a wall changes the slope between the two tyres. Add just
      // that difference to the physical pitch, retaining manuals and impacts.
      const dx = wheelX * Math.cos(heading);
      const dz = wheelX * Math.sin(heading);
      const rear = bankRise(b.x - dx, course.plan.turn(b.x - dx), offset - dz, course.trail);
      const front = bankRise(b.x + dx, course.plan.turn(b.x + dx), offset + dz, course.trail);
      const grade = course.ground.slope(b.x);
      pitch += Math.atan(grade * Math.cos(heading) + (front - rear) / b.tuning.wheelbase) - Math.atan(grade);
    }
    const timber = contact && wallAt(b.x, course.trail?.track?.natural);
    if (timber && rise > 0) sideLean -= timber.side * Math.atan(2 * rise / (Math.abs(offset) - .6));
    this.root.rotation.set(sideLean, -here.h - heading, fallen ? 0 : pitch, 'YZX');

    const pose = fallen ? null : b.jumpTricks.pose;
    const id = pose?.id;
    const p = pose?.p ?? 0;
    const dir = pose?.dir ?? 1;
    const out = Math.sin(Math.PI * p);
    const tweak = pose?.tweak ?? 0;
    hold.set(pose);
    const whip = id === 'whip' ? pose?.whip ?? dir * out : id ? 0 : ride?.whip ?? 0;
    const lowWhip = pose?.scrub ? whip : 0;
    const scrub = id || !ride ? 0 : ride.scrubPose(b, course.features) * (1 - Math.abs(whip));
    const spin = fallen ? 0 : b.jumpTricks.yaw;
    const cork = ride ? b.jumpTricks.cork : 0;
    const fakie = !fallen && b.jumpTricks.fakie;
    const balance = contact && freestyle.on ? freestyle.balance : 0;
    const controls = contact?.handling;
    const brake = controls?.front ?? 0;
    const skid = controls?.skid ?? 0;
    const stop = controls?.stoppie ? brake : 0;
    const bottom = ride?.handling.bottomOut ?? 0;
    const manual = Math.max(0, controls?.balance ?? 0);
    const bonk = activePose(ride?.handling.bonk ?? 0, 0.55);
    const tuck = id ? 0 : activePose(ride?.handling.preJump ?? 0, 0.65);
    const steer = ride?.carve ?? 0;
    const slip = contact?.slip ?? 0;
    const buzz = contact?.chatter ? vibration(b.x, contact.chatter) : 0;
    const load = ride?.compression ?? 0;
    const frontStroke = contact && b.frontOn ? b.frontStroke : 0;
    const rearStroke = contact && b.rearOn ? b.rearStroke : 0;
    const travel = frontStroke * (b.handling?.travel ?? RUSH.travel);
    const rearTravel = rearStroke * (b.handling?.rearTravel ?? b.handling?.travel ?? RUSH.travel);
    const pressure = PARTS.tyres[run.setup?.tyres ?? 'stock'].psi;
    const rigid = run.setup?.bike === 'hardtail' || run.setup?.bike === 'jumper';
    const bank = contact?.bank ?? 0;
    // Follow the loaded outside tyre into the turn, not the bars during a save.
    const press = (contact?.bankPress ?? 0) * (1 - slip);
    const sprint = contact && !id ? contact.sprint : 0;
    const crank = rush?.handling.crank ?? 0;
    const rock = pedalRock(sprint, crank);
    const lean = steer * (0.69 + 0.09 * bank - 0.18 * slip) - 0.34 * drift + 0.22 * press + 0.43 * balance + rock;
    const pivot = 0.7 + b.ext - (b.frontOn && b.rearOn ? (travel + rearTravel) / 2 : travel + rearTravel);
    const stretch = rush ? 0 : squash;
    // Roll about the tyre patches, not the chassis. Only rubber deforms.
    // Rotate in the trail's tangent plane: a backwards landing reverses both
    // axles without flipping the sign of a steep descent or the banking.
    this.#body.rotation.set(lean + cork, -spin, 0, 'XYZ');
    this.#body.scale.set(1 + 0.5 * stretch, 1 - stretch, 1);
    this.#body.position.set(0, pivot * (Math.cos(lean) - 1) - 0.7 * stretch, pivot * Math.sin(lean) + 0.22 * scrub);
    // Yaw already contains the nose pivot. Translate its centre from the
    // bracket to the planted front axle, including on a backwards approach.
    const nose = ride ? b.jumpTricks.pivot : 0;
    if (nose) {
      tmp.set(wheelX * (Math.cos(nose) - 1), 0, -wheelX * Math.sin(nose));
      this.#body.position.add(tmp.applyQuaternion(this.#body.quaternion));
    }
    this.#rider.position.set(0, 0, 0);
    this.#rider.rotation.set(0, 0, 0);
    const impact = ride ? Math.max(squash, load * 0.27, bottom * 0.33) : 0;
    const active = ride && !id;
    const attack = active ? 1 - THREE.MathUtils.smoothstep(b.airTime, 0, 0.18) : 0;
    const steep = attack * THREE.MathUtils.smoothstep(-Math.sin(pitch), 0.2, 0.72);
    const weight = active ? ride.weight : 0;
    const sideways = active ? ride.handling.bodyX : 0;
    const forward = active ? ride.handling.bodyY : 0;
    const drive = active ? THREE.MathUtils.clamp(ride.drive / RUSH.pump, -1, 1) : 0;
    // Keep the rider folded while the tyres skim over a crest. Suspension
    // rebound and the fading ground stance must not undo a held crouch.
    const extension = active ? b.ext : 0;
    const pump = extension / b.tuning.pumpDepth;
    // On a pop tracking into the clean window, kick the tyres out under
    // the rider. Roll about the stem, never add yaw to the player's actual whip.
    let kick = 0;
    if (active && ride.takeoff === 'POP' && !b.landingPending && b.airTime > 0.12 && Math.abs(whip) < 0.25) {
      const remaining = b.timeToLand;
      if (remaining && remaining > 0.32 && ride.cleanAt(b.x + b.vx * remaining)) {
        kick = THREE.MathUtils.smoothstep(b.airTime, 0.12, 0.48) * THREE.MathUtils.smoothstep(remaining, 0.32, 0.68)
          * (1 - THREE.MathUtils.smoothstep(Math.abs(whip), 0, 0.25));
      }
    }
    const dive = 0.11 * brake - 0.035 * skid + 0.044 * buzz + load * (b.frontOn ? 0.055 : -0.035) + 0.045 * bank;
    const sinDive = Math.sin(dive);
    const cosDive = Math.cos(dive);
    // Aim the fork back down the line while the rear walks out. Steering
    // into the slide visibly crosses the bars farther through the frame.
    const barYaw = steering(steer, drift, buzz);
    // Feed the buzz into the bike, not its parent. The ankles and wrists follow
    // the frame; the knees and elbows take the difference below a quiet head.
    // Take part of the pump at the pedals instead of spending the entire
    // leg stroke telescoping the fork and rear triangle.
    const table = hold.table;
    const barspin = id === 'barspin' ? dir * 4 * Math.PI * p : 0;
    // A landing drives the sprung chassis down between the axles. On a
    // hardtail the stays can't shorten, so take the extra stroke at the fork.
    const sink = rigid ? b.ext - (b.rearOn ? rearTravel : 0)
      : 0.16 * impact + 0.15 * squash + 0.04 * bank + 0.58 * extension - 0.08 * tuck;
    this.#frame.position.set(0, BB.y - wheelX * sinDive - sink, 0.24 * kick + 0.16 * whip);
    this.#frame.rotation.set(-1.2 * table - 0.29 * hold.tableTweak + 1.08 * scrub - 0.76 * kick + 0.081 * buzz - 0.38 * whip - 0.81 * lowWhip,
      whip * (1 + 0.22 * tweak) - 1.05 * scrub, -0.15 * scrub - dive - 0.19 * Math.abs(lowWhip), 'YXZ');
    this.#bars.rotation.y = barspin + 0.55 * scrub + barYaw - 0.44 * kick - 0.47 * whip + hold.tableTweak * 0.31;
    kit.downhill(!!rush);
    const strike = ride?.handling.strike ?? 0;
    this.#cranks.visible = !!rush;
    this.#cranks.rotation.z = -crank;
    const pedalX = rush ? CRANK_RADIUS * Math.cos(crank) : 0.08;
    const pedalY = rush ? CRANK_RADIUS * Math.sin(crank) : 0.03;
    this.#frameMat.color.set(b.crashed && !rush ? '#cc3333' : rush ? kit.chassis.color : kit.frame);
    for (let i = 0; i < 2; i++) {
      const w = this.wheels[i]!;
      const roll = i && rush ? b.spinFront : b.spinRear;
      w.rotation.set(0, i ? this.#bars.rotation.y : 0, fakie ? roll : -roll, 'YXZ');
      const tyre = this.#tyres[i]!;
      tyre.stripe.visible = !!rush;
      const stroke = i ? frontStroke : rearStroke;
      const surface = stroke ? dive - (i ? b.frontPitch : b.pitch) - w.rotation.z : 0;
      const flatten = tyre.load(stroke, pressure, surface, lean + (i ? 0 : drift));
      // A rigid rear loses rolling radius at the bracket, not in the stays.
      if (!i && rigid) this.#frame.position.y -= flatten;
      const axleY = -0.35 - b.ext + (i ? travel : rearTravel) - flatten - this.#frame.position.y;
      const x = (i ? 1 : -1) * wheelX;
      if (!i && rigid) w.position.set(x, -0.35 - BB.y, 0);
      else w.position.set(x * cosDive - axleY * sinDive, x * sinDive + axleY * cosDive, 0);
    }
    for (const f of this.#suspension) bone(f.m, f.a, f.b, f.r);
    if (rush) kit.compress(this.#fork.scale.y, this.#bars.rotation.y, rigid, rearStroke);
    if (fallen && rush) {
      crash.set(fall, run.lives > 0 && run.lastCrash !== 'cliff');
      this.#tumble(run, rush, crash);
      riderInverse.copy(this.#rider.quaternion).invert();
    }

    const sup = hold.superman;
    const lift = 0.25 * Math.abs(table);
    hip.set(-0.25, 0.3 + lift, 0).lerp(tmp.set(-0.85, 0.34, 0), sup);
    shoulders.set(0.1, 0.72 + lift, 0).lerp(tmp.set(-0.15, 0.42, 0), sup);
    // Hinge at the hips: on a chute the pelvis moves back much farther than
    // the chest. On exit drive the hips forward as the legs push the bike away.
    hip.x += 0.23 * weight - 0.07 * steep - 0.065 * brake + 0.065 * drive + 0.085 * forward;
    hip.y += 0.07 * pump - 0.16 * scrub - 0.04 * brake - 0.37 * impact - 0.024 * attack - 0.044 * bank - 0.023 * buzz;
    shoulders.x += 0.075 * weight + 0.063 * attack - 0.048 * brake - 0.055 * steep + 0.045 * drive - 0.07 * pump + 0.16 * forward;
    shoulders.y += 0.15 * pump - 0.39 * scrub - 0.073 * brake - 0.56 * impact - 0.093 * attack - 0.051 * bank - 0.1 * kick;
    hip.x -= 0.14 * stop + 0.12 * manual + 0.055 * skid + 0.14 * bonk;
    hip.y += 0.1 * stop - 0.055 * manual + 0.085 * bonk - 0.11 * tuck;
    shoulders.x -= 0.085 * stop + 0.16 * manual + 0.1 * bonk;
    shoulders.y += 0.085 * stop + 0.09 * manual - 0.064 * bottom + 0.05 * bonk - 0.18 * tuck;
    // Stand over the bracket and reach over the stem. The pelvis rises
    // twice per revolution; the arms absorb most of the bike's sideways roll.
    hip.x += 0.15 * sprint;
    hip.y += 0.13 * sprint + 0.24 * Math.abs(rock);
    shoulders.x += 0.13 * sprint;
    shoulders.y += 0.068 * sprint + 0.1 * Math.abs(rock);
    // The crew's stance complements their riding style: racing tuck, local
    // counter-lean, stretched sends, quiet technical crouch and loose style.
    const bib = ride && kit.race?.number;
    if (bib === 1) { shoulders.y -= 0.075 * attack; shoulders.x += 0.07 * attack; }
    if (bib === 3) hip.x -= 0.1 * (1 - attack);
    if (bib === 4) hip.y -= 0.064 * attack;
    if (active && b.rearOn) {
      // With the hips right back, a fully loaded rear tyre can rise above
      // the saddle. Let the pelvis float up over it while the chest stays low.
      const dx = Math.max(0, wheelX + hip.x - 0.06);
      const top = -0.35 - b.ext + rearTravel + Math.sqrt(Math.max(0, 0.355 ** 2 - dx * dx));
      const lift = Math.max(0, top + 0.055 - hip.y);
      hip.y += lift;
      shoulders.y += lift * 0.48;
    }
    // Work in the banked bike's axes. Push the bike under the outside hip
    // and rotate the spine back toward vertical, not the whole bike and rider.
    const counter = (lean - 0.48 * press) * attack * (bib === 2 ? 1.24 : 1);
    hip.z = 0.12 * scrub - 0.21 * counter + 0.15 * kick - 0.13 * drift + 0.12 * whip;
    shoulders.z = 0.34 * scrub - 0.48 * counter - 0.09 * kick + 0.15 * drift - 0.095 * whip - 0.14 * balance;
    if (bib === 5) shoulders.z -= 0.085 * whip;
    // The rider can hang off either side with the bars held straight.
    // Lead from the hips, dropping the inside shoulder toward the grip.
    hip.z += 0.29 * sideways + 0.12 * lowWhip - 0.08 * cork - 0.64 * rock;
    shoulders.z += 0.21 * sideways - 0.18 * lowWhip + 0.11 * cork - 0.91 * rock;
    hip.y += 0.11 * strike - 0.08 * Math.abs(sideways) - 0.12 * Math.abs(lowWhip);
    shoulders.y -= 0.09 * Math.abs(sideways) + 0.25 * Math.abs(lowWhip);
    shoulders.x -= 0.12 * strike;
    const airPitch = ride?.handling.airPitch ?? 0;
    if (airPitch) {
      // The frame already carries airPitch. Undo it around the bottom bracket
      // for the rider; IK below connects the moving pedals and grips.
      hip.sub(BB).applyAxisAngle(PITCH_AXIS, -airPitch).add(BB);
      shoulders.sub(BB).applyAxisAngle(PITCH_AXIS, -airPitch).add(BB);
    }
    const release = fallen ? crash.release * (1 - crash.mount) : 0;
    const flail = fallen ? Math.sin(crash.flight * Math.PI) : 0;
    const brace = fallen ? crash.brace - crash.rise : 0;
    if (fallen) {
      hip.lerp(tmp.set(-0.05 - 0.12 * brace, 0.24 - 0.17 * brace + 0.04 * crash.stride, -0.06 * crash.stride), release);
      shoulders.lerp(tmp.set(0.07 + 0.23 * brace, 0.73 - 0.37 * brace, 0.085 * crash.stride), release);
    }
    bone(kit.torso, hip, shoulders, 1);
    kit.head.position.copy(shoulders).add(tmp.set(0.1 + 0.08 * sup, 0.2 - 0.1 * sup, 0));
    // Integrate the turn ahead of the front tyre; the eyes lead the bars into a berm.
    const reach = Math.max(4, b.vx * 0.42);
    const gaze = active ? THREE.MathUtils.clamp(course.plan.turn(b.x + reach, reach) * (2 * reach) - heading, -0.68, 0.68) : 0;
    const glance = fakie ? 1.42 : 0.42 * Math.sin(spin);
    kit.head.rotation.set(-0.86 * counter - 0.21 * sideways - 0.34 * cork, -gaze - glance, 0.32 * steep - airPitch + 0.36 * brace, 'XYZ');
    kit.head.position.z += 0.12 * gaze - 0.14 * counter + 0.085 * glance;
    // Unweight the inside foot as the tyres break loose, then draw it back in
    // as grip returns. A crossed-up landing can need a save even on the centreline.
    const dab = controls?.dab || attack * THREE.MathUtils.smoothstep(slip, 0.12, 0.5)
      * THREE.MathUtils.clamp(steer - offset - 5 * travelHeading - 3 * drift, -1, 1);
    for (let side = -1; side <= 1; side += 2) {
      this.#onFrame(foot.set(side * pedalX, BB.y - side * pedalY, side * 0.17));
      if (sup) {
        foot.lerp(tmp.set(-1.55, 0.32, side * 0.12), sup);
        foot.y += side * 0.21 * hold.split;
        foot.z += side * 0.24 * hold.spread;
      }
      const free = id === 'kick' && (pose?.foot === 'none' || side === dir) ? out : 0;
      if (free) {
        const crossing = !pose?.foot || pose.foot === 'can-can';
        const split = pose?.foot === 'none';
        const z = crossing ? -0.5 : 0.73 + 0.12 * tweak;
        foot.lerp(this.#onFrame(tmp.set(crossing ? 0.35 : split ? -0.29 : -0.58,
          (crossing ? 0.4 : 0.13) + 0.24 * tweak, side * z)), free);
      }
      if (fallen) {
        this.#relativeToRider(foot);
        const swing = side === (offset < 0 ? -1 : 1) ? Math.sin(Math.PI * crash.mount) : 0;
        foot.lerp(tmp.set(-0.12 + side * (0.26 * crash.stride + 0.23 * flail),
          -0.49 + 0.23 * brace - 0.15 * crash.rise + 0.22 * Math.max(0, side * crash.stride), side * (0.24 + 0.19 * flail)), release);
        foot.y += 0.42 * swing;
        foot.z += side * 0.24 * swing;
      }
      const save = Math.max(0, side * dab);
      if (save) {
        const ground = -pivot + side * 0.48 * Math.tan(lean);
        foot.lerp(tmp.set(-0.03, Math.max(-0.61, ground + 0.055), side * 0.48), save);
      }
      limbRoot.copy(hip).add(tmp.set(side * 0.08 * kick, 0, side * 0.1));
      const knee = ik2(limbRoot, foot, 0.43, tmp.set(1 - release, 0.15 + 0.19 * buzz,
        side * (0.4 + 0.36 * attack + 0.3 * save - 0.18 * pump) + 0.2 * counter));
      const i = side === -1 ? 0 : 1;
      bone(this.#limbs[i]!, limbRoot, knee, 0.097);
      bone(this.#limbs[i + 2]!, knee, foot, 0.076);
      // Stagger the two arms over chatter and let the loaded arm fold farther
      // on impact. Hands stay on their respective ends of the moving bar.
      const chatter = contact?.chatter ? contact.chatter * Math.sin(b.x * 5.4 + side * 1.15) : 0;
      const fold = 0.032 * chatter + side * (counter * (0.22 * impact + 0.054 * bank) + 0.079 * sideways);
      limbRoot.copy(shoulders).add(tmp.set(-side * 0.054 * kick, -fold, side * 0.17));
      hand.set(0, 0, side * 0.32);
      if (barspin) hand.y += 0.17 * out;
      else hand.applyQuaternion(this.#bars.quaternion);
      this.#onFrame(hand.add(BARS));
      if (hold.hands) {
        hand.lerp(tmp.set(0.05, 0.46, side * 0.55).add(shoulders), hold.hands);
        hand.y += side * 0.16 * hold.handsTweak;
      }
      if (fallen) {
        this.#relativeToRider(hand);
        hand.lerp(tmp.set(0.17 + 0.23 * brace - 0.26 * side * crash.stride,
          0.91 + side * 0.22 * flail - 1.21 * brace - 0.5 * crash.rise, side * (0.31 + 0.31 * flail)),
          crash.release * (1 - crash.grip));
      }
      const elbow = ik2(limbRoot, hand, 0.3, tmp.set(-0.42 * attack, 0.35 + 0.28 * attack + 7 * fold, side));
      bone(this.#limbs[4 + i]!, limbRoot, elbow, 0.081);
      bone(this.#limbs[6 + i]!, elbow, hand, 0.06);
      kit.gloves[i]!.position.copy(hand);
      const shoe = kit.shoes[i]!;
      shoe.position.copy(foot);
      if (fallen) shoe.quaternion.multiplyQuaternions(riderInverse, this.#frame.quaternion).slerp(this.#body.quaternion, release);
      else shoe.rotation.copy(this.#frame.rotation);
      shoe.rotation.y -= side * (0.5 * save + 0.57 * free);
      shoe.rotation.z += 0.24 * save - 0.49 * free;
    }
    if (kit.race) kit.flutter(b.time + kit.race.number, b.speed, !!ride);
    else if (enhanced) {
      const moving = ride && !reducedMotion();
      kit.rolling(moving ? b.spinRear : 0, moving ? b.spinFront : 0, moving && contact ? surge(pitch, contact) : 0);
    }
  }

  /** Reconnect to the actual moving bars and pedals as the rider catches
   * the bike. Wipeout poses are in rider space, the frame now moves alone. */
  #relativeToRider(v: THREE.Vector3): void {
    v.sub(this.#rider.position).applyQuaternion(riderInverse);
  }

  /** The sim holds at the impact. Two independent arcs, then a short skid.
   * Derive the whole pose from time remaining so resets and replay seeks need no cleanup. */
  #tumble({ bike: b, course: { ground, plan, trail }, lastCrash }: View['run'], { offset: d, heading, drift }: Rush,
    { flight: t, brace, rise, collect, stride }: CrashMotion): void {
    const side = d < 0 ? -1 : 1;
    const slide = 1 - (1 - t) ** 3;
    const flip = 1 - Math.max(0, 1 - t / 0.78) ** 2;
    const flight = Math.min(1, t / 0.67);
    const lift = 4 * flight * (1 - flight);
    const bounce = t > 0.67 ? Math.max(0, Math.sin((t - 0.67) * 15)) * 0.16 : 0;
    const yaw = (drift - heading) * (1 - slide);
    if (lastCrash === 'cliff') {
      // No ground to catch the skid: carry momentum out over the scree.
      this.#rider.position.set(1.2 * slide, 0.32 * lift - 6.8 * t * t, side * 3.7 * t);
      this.#rider.rotation.set(3.5 * t, yaw, b.angle - 2.2 * t, 'ZYX');
      this.#frame.position.set(-0.45 * t, BB.y + 0.6 * lift - 5.4 * t * t, side * 2.8 * t);
      this.#frame.rotation.set(5 * t, yaw - t, b.angle - 5.4 * t, 'ZYX');
      return;
    }
    const bars = lastCrash === 'bars';
    // A short landing rebounds into the gap instead of climbing the near-vertical wall.
    const pit = ground.pits.find(p => b.x > p.x0 && b.x < p.x1);
    const relief = trail?.track?.natural?.relief;
    const land = (x: number, z: number, clearance: number) =>
      ground.height(b.x + x) + bankRise(b.x + x, plan.turn(b.x + x), d + z, trail) + (relief ? reliefHeight(relief, b.x + x, d + z) : 0) - this.root.position.y +
      clearance * (pit ? 1 : Math.hypot(1, ground.slope(b.x + x)));
    const loop = lastCrash === 'loopout';
    const throwX = pit ? Math.min(1.55, pit.x1 - b.x - 1.65) : bars ? 2.55 : loop ? -1.1 : 1.55;
    const bx = (pit ? Math.min(0.42, pit.x1 - b.x - 1.5) : 0.42) * slide;
    const bz = side * 0.38 * slide;
    const rx = THREE.MathUtils.lerp(throwX * slide, bx, collect);
    const rz = THREE.MathUtils.lerp(-side * 0.92 * slide, bz, collect);
    const slope = pit ? 0 : Math.atan(ground.slope(b.x));
    const pitch = Math.atan2(Math.sin(b.angle - slope), Math.cos(b.angle - slope));
    const turn = loop ? 1 : -1;
    const roll = turn * Math.PI * ((bars || loop ? 2 : 0) + 0.5 * (1 - brace));
    const height = land(rx, rz, 0.31 + 0.39 * rise);
    this.#rider.position.set(rx, slide * height + lift * (bars ? 1.55 : 0.88) + bounce + 0.07 * Math.abs(stride), rz);
    this.#rider.rotation.set(side * (0.65 * lift - 0.22 * (brace - rise)), yaw,
      slope + pitch * (1 - flip) + flip * roll, 'ZYX');
    // Stand the bike on its tyres while the rider runs back, then bring
    // both local origins together around the bottom bracket for the catch.
    this.#frame.position.set(bx - Math.sin(slope) * BB.y * collect,
      BB.y * (1 - slide) + slide * land(bx, bz, 0.32 + 0.38 * collect) + Math.cos(slope) * BB.y * collect +
      lift * 1.22 + bounce * 1.6, bz);
    this.#frame.rotation.set(side * flip * Math.PI / 2 * (1 - collect), yaw + side * slide * 0.56 * (1 - collect),
      slope + pitch * (1 - flip) + turn * flip * 2 * Math.PI, 'ZYX');
  }
}

/**
 * Close-up rig in the same lit scene. The horizon follows the trail, not the
 * spinning bike: pose the front end relative to that gaze, in camera axes.
 * This leaves the landing visible even through a flip or a full whip.
 */
class Cockpit {
  readonly root = new THREE.Group();
  readonly #fork = new THREE.Group();
  readonly #bars = new THREE.Group();
  readonly #wheel = new THREE.Group();
  readonly #lamp: THREE.Mesh;
  readonly #sides: { arm: THREE.Mesh; glove: THREE.Mesh; lower: THREE.Mesh; stanchion: THREE.Mesh; lever: THREE.Mesh;
    cable: THREE.Mesh; axis: THREE.Vector3 }[] = [];

  readonly #kit: BikeKit;

  constructor(kit: BikeKit) {
    this.#kit = kit;
    const black = new THREE.MeshStandardMaterial({ color: '#171c20' });
    const cuffPaint = new THREE.MeshStandardMaterial({ roughness: 0.55 });
    cuffPaint.color = kit.frame;
    // Uniform scale toward the eye keeps the front end clear of rising lips
    // without changing its projection or drawing over the world in a second pass.
    this.root.scale.setScalar(0.5);
    const box = new THREE.BoxGeometry();
    const part = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material) => {
      const mesh = new THREE.Mesh(geo, mat);
      parent.add(mesh);
      return mesh;
    };
    this.root.add(this.#fork);
    this.#fork.add(this.#wheel, this.#bars);
    part(this.#wheel, TYRE, kit.tyre);
    part(this.#wheel, STRIPE, kit.wheel).userData.inkNoHull = true;
    for (const a of [0, Math.PI / 2]) part(this.#wheel, SPOKE, kit.wheel).rotation.z = a;
    // Knobs make wheel speed legible looking edge-on down the tyre.
    const tread = new THREE.InstancedMesh(new THREE.BoxGeometry(0.034, 0.016, 0.071), kit.tyre, 32);
    const matrix = new THREE.Matrix4();
    for (let i = 0; i < tread.count; i++) {
      const a = 2 * Math.PI * i / tread.count;
      tread.setMatrixAt(i, matrix.makeRotationZ(a).setPosition(-0.355 * Math.sin(a), 0.355 * Math.cos(a), 0));
    }
    tread.userData.inkNoHull = true;
    this.#wheel.add(tread);

    const bar = part(this.#bars, BAR, kit.chassis);
    bar.rotation.y = Math.PI / 2;
    bar.scale.z = 1.1;
    part(this.#bars, box, black).scale.set(0.093, 0.059, 0.084);
    kit.patch(this.#bars, 0.17, 0.045, 0.046).position.z = 0.024;
    this.#lamp = part(this.#bars, box, new THREE.MeshBasicMaterial({ color: '#fff2c9' }));
    this.#lamp.scale.set(.074, .029, .11);
    this.#lamp.position.set(0, .04, -.035);
    this.#lamp.userData.ink = true;
    bone(part(this.#fork, CYL, kit.chassis), V(0, 0), V(0, -0.21, -0.095), 0.039);
    bone(part(this.#fork, CYL, kit.fork), V(-0.097, -0.093, -0.045), V(0.097, -0.093, -0.045), 0.026);
    for (let side = -1; side <= 1; side += 2) {
      bone(part(this.#bars, CYL, black), V(side * 0.24, 0), V(side * 0.39, 0), 0.025);
      const lever = part(this.#bars, CYL, black);
      const hose = new THREE.QuadraticBezierCurve3(V(side * 0.2, 0), V(-side * 0.05, 0.065, -0.25), V(-side * 0.08, -0.19, -0.12));
      // Pivot about the chord so both ferrules stay fixed as the loop swings.
      const axis = hose.v2.clone().sub(hose.v0).normalize();
      const cable = part(this.#bars, new THREE.TubeGeometry(hose, 10, 0.005, 5).translate(-hose.v0.x, 0, 0), black);
      cable.position.copy(hose.v0);
      cable.userData.inkNoHull = true;
      const glove = part(this.root, SPHERE, kit.pants);
      glove.scale.set(0.068, 0.053, 0.062);
      const arm = part(this.root, CYL, kit.jersey);
      const cuff = part(arm, CYL, cuffPaint);
      cuff.scale.set(1.025, 0.085, 1.025);
      cuff.position.y = 0.32;
      this.#sides.push({ arm, glove, lever, cable, axis, lower: part(this.#fork, CYL, kit.fork), stanchion: part(this.#fork, CYL, kit.suspension) });
    }
  }

  update(cam: THREE.PerspectiveCamera, v: View, rush: Rush, pitch: number, headLead?: number): void {
    const b = v.run.bike;
    const { carve, drift, compression, bank, weight, handling } = rush;
    this.#kit.mud.value = handling.mud;
    this.#lamp.visible = v.run.condition === 'night';
    const { clamp } = THREE.MathUtils;
    const buzz = b.grounded ? vibration(b.x, rush.chatter) : 0;
    const steer = steering(carve, drift, buzz);
    const stroke = b.frontOn ? b.frontStroke : 0;
    const travel = 0.6 * (b.handling?.travel ?? RUSH.travel) * stroke + 0.045 * handling.front + 0.03 * bank + 0.09 * v.fx.squash;
    const width = Math.min(1, cam.aspect * 0.9);
    const pose = b.jumpTricks.pose;
    const dir = pose?.dir ?? 1;
    hold.set(pose);
    const whip = pose?.id === 'whip' ? pose.whip ?? dir * Math.sin(Math.PI * pose.p) : rush.whip;
    const barspin = pose?.id === 'barspin' ? dir * 4 * Math.PI * pose.p : 0;
    const release = pose?.id === 'barspin' ? 0.12 * Math.sin(Math.PI * pose.p) : 0;
    const glance = 0.5 - 0.5 * Math.cos(b.jumpTricks.yaw);
    const rock = pedalRock(rush.sprint, handling.crank);
    const roll = -0.21 * carve + 0.16 * drift - 0.038 * buzz + 0.23 * hold.table - 0.17 * v.run.freestyle.balance - 0.7 * rock
      - 0.09 * handling.dab + 0.16 * handling.bodyX + 0.24 * b.jumpTricks.cork + (pose?.scrub ? 0.17 * whip : 0);
    // Fit the bar in the lower part of the lens, including at full lock.
    this.root.position.copy(cam.position);
    this.root.quaternion.copy(cam.quaternion);
    this.#bars.scale.x = width;
    const depth = 0.58 - 0.04 * weight + 0.12 * b.ext - 0.05 * handling.bodyY + 0.12 * hold.superman;
    const nod = 0.062 * Math.sin(b.angle - pitch) + 0.025 * buzz + 0.04 * compression - 0.02 * handling.front + 0.1 * handling.airPitch;
    const height = depth * Math.tan(cam.fov * Math.PI / 360);
    // Looking right leaves the stem left of centre. Keep both grips in
    // frame at full lock, and let the fork come up as the rider loads it.
    const lag = clamp(headLead ?? 0, -.36, .36);
    const lift = headLead === undefined ? 0 : .032 * stroke * compression;
    // Looking back over the shoulder in fakie shifts the stem to the edge
    // of the lens without rotating the horizon away from the landing.
    this.#fork.position.set(0.053 * carve - 0.087 * whip - 0.32 * width * glance - 0.13 * handling.bodyX + 0.3 * width * rock - .17 * width * lag,
      -0.59 * height + clamp(nod + lift, -0.065, 0.085) + 0.12 * Math.abs(roll) - 0.1 * glance, -depth);
    this.#fork.rotation.set(0, clamp(0.7 * steer + 0.32 * whip + .36 * lag, -0.32, 0.32) + 0.46 * glance, clamp(roll, -0.24, 0.24), 'ZYX');
    this.#bars.rotation.y = barspin;
    this.#wheel.position.set(0, -0.425 + travel, -0.55 + 0.77 * travel);
    this.#wheel.rotation.set(0, Math.PI / 2 + barspin, b.jumpTricks.fakie ? b.spinFront : -b.spinFront, 'YXZ');
    const swing = enhanced && !reducedMotion()
      ? 0.32 * (b.grounded ? surge(b.angle, rush) : 0) + 0.22 * compression + 0.1 * buzz : 0;
    for (let side = -1; side <= 1; side += 2) {
      const { arm, glove, lever, stanchion, lower, cable, axis } = this.#sides[side === -1 ? 0 : 1]!;
      if (enhanced) cable.quaternion.setFromAxisAngle(axis, side * swing);
      // The lower casting moves with the axle; only the exposed stanchion shortens.
      const axle = foot.copy(this.#wheel.position).setX(side * 0.076);
      const seal = joint.copy(axle).add(limbRoot.set(0, 0.207, 0.158));
      bone(lower, axle, seal, 0.032);
      bone(stanchion, seal, limbRoot.set(axle.x, -0.093, -0.045), 0.021);
      const braking = side < 0 ? handling.front : handling.rear;
      bone(lever, limbRoot.set(side * 0.197, 0, 0), hand.set(side * 0.33, 0.008, -0.085 + 0.049 * braking), 0.012);
      hand.set(side * 0.32 * width, 0, 0).applyQuaternion(this.#fork.quaternion).add(this.#fork.position);
      hand.y += release;
      if (hold.hands) {
        hand.lerp(limbRoot.set(side * 0.56 * width, -0.25, -0.34), hold.hands);
        hand.y += side * 0.14 * hold.handsTweak;
      }
      glove.position.copy(hand);
      const elbow = limbRoot.set(side * 0.51 * width, -0.44 + 0.056 * (bank + compression) - side * 0.029 * buzz, -0.2);
      bone(arm, elbow, hand, 0.052);
    }
  }
}

/** A canvas-textured sign: a flat label that always faces where the rider comes from. */
function textPlane(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, cw: number, ch: number) => void): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = Math.round((512 * h) / w);
  draw(c.getContext('2d')!, c.width, c.height);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, fog: false }));
  m.castShadow = true;
  return m;
}

function boardApproach(group: THREE.Group, course: Course, at: (x: number, d: number) => [number, number, number]): void {
  const landmark = boardLandmark(course.activity);
  if (!landmark) return;
  const section = course.stretches[0]!.sections[landmark.section]!;
  const choice = course.trail?.choice;
  // Linked merges start their section on the lead-in drop, not at the actual compression.
  const jump = section.pullRequest === undefined ? undefined
    : course.features.find(f => f.lip !== undefined && f.x0 >= section.x0 && f.x0 < section.x1);
  const x = choice && choiceSection(course) === landmark.section ? choice.approach - 2
    : jump ? jump.x0 + 4 : section.x0 + 8;

  // An overhead board stays in the portrait sightline without putting posts on the riding line.
  const width = 6.6, height = 1.42;
  const center = V(...at(x, 0));
  center.y += 3.5;
  const sign = textPlane(width, height, (ctx, w, h) => {
    ctx.fillStyle = '#ffda91';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#132d31';
    ctx.fillRect(0, 0, w, 5);
    ctx.fillRect(0, h - 5, w, 5);
    ctx.textBaseline = 'middle';
    ctx.font = `bold ${h * .54}px system-ui`;
    ctx.fillText(BOARD_DIAMOND, 19, h / 2);
    ctx.fillText(landmark.name, h * .66 + 22, h / 2, w - h * .66 - 42);
  });
  sign.position.copy(center);
  sign.rotation.y = -course.plan.at(x).h - Math.PI / 2;
  group.add(sign);
  const timber = new THREE.MeshStandardMaterial({ color: 0x604534, roughness: 1 });
  const post = new THREE.BoxGeometry(.19, 1, .19);
  for (const d of [-width / 2, width / 2]) {
    const foot = V(...at(x, d));
    const upright = new THREE.Mesh(post, timber);
    upright.scale.y = center.y - foot.y + height / 2 + .25;
    upright.position.copy(foot).setY(foot.y - .25 + upright.scale.y / 2);
    group.add(upright);
  }
}

const FEATURE_COLOR: Partial<Record<string, string>> = { logs: '#4a321c', whoops: '#a98a5c', berm: '#c9a77a', kicker: '#a98a5c', gap: '#a98a5c', double: '#a98a5c', table: '#b8925f', steep: '#8b6a45', bridge: '#b98b52', stepup: '#b8925f', stepdown: '#a98a5c', manual: '#c9a77a' };

export interface Label {
  text: string;
  hue: number;
  x: number;
  y: number;
}

/**
 * Camera roll (rad, for `rotateZ` after `lookAt`) that shows the run's `grade` at (1 + tilt) times its true angle between two route
 * points a and b (b downhill of a, same height: the grade is applied here). A chase camera above and behind shows a gentle descent as
 * level or even climbing, because the far trail rises toward the horizon; this makes up for it. Null when the route runs into the
 * screen there and has no angle to read.
 */
export function rollFor(cam: THREE.PerspectiveCamera, a: THREE.Vector3, b: THREE.Vector3, grade: number, tilt = FEEL.tilt): number | null {
  const half = a.distanceTo(b) / 2;
  cam.updateMatrixWorld();
  const pa = a.clone().setY(a.y + half * grade).project(cam);
  const pb = b.clone().setY(b.y - half * grade).project(cam);
  const dx = (pb.x - pa.x) * cam.aspect;
  const dy = pb.y - pa.y;
  if (Math.hypot(dx, dy) < 0.02) return null;
  // Positive is downhill to the right: the route travels left to right on screen.
  const shown = Math.atan2(-dy, Math.abs(dx));
  const want = (1 + tilt) * Math.atan(Math.max(0, grade));
  return Math.max(-0.6, Math.min(0.6, want - shown));
}

/**
 * The two points `rollFor` reads, 3 m either side of `x` along the route, on the trail line under the bike.
 * Anchored on the ground, not the rider, so the roll keeps reading the trail's grade while the bike is in the air.
 */
export function rollAnchors(plan: { at(x: number): Pick<Pose, 'x' | 'z'> }, ground: { line(x: number): number }, x: number): [THREE.Vector3, THREE.Vector3] {
  const y = ground.line(x);
  const p0 = plan.at(x - 3);
  const p1 = plan.at(x + 3);
  return [V(p0.x, y, p0.z), V(p1.x, y, p1.z)];
}

/** The 3D world of one course plus the follow camera. Call `load` for a course, then `render` every frame. */
export class Scene3D {
  readonly canvas: HTMLCanvasElement;
  readonly #renderer: THREE.WebGLRenderer;
  readonly #scene = new THREE.Scene();
  readonly #camera = new THREE.PerspectiveCamera(R3.fov, 1, 0.3, 1500);
  readonly #sun = new THREE.DirectionalLight(0xfff0d6, 2.4);
  readonly #sky = new THREE.HemisphereLight(0xdfeaff, 0x6b5a45, 1.15);
  readonly #ridges = coastRange();
  readonly rider = new BikeKit();
  readonly #bike = new BikeModel(this.rider);
  #cockpit: Cockpit | null = null;
  #helmet = false;
  #rivals: BikeModel[] = [];
  readonly #guests = new Map<string, BikeModel>();
  #spectating = false;
  #wide = 0;
  #squash = 0;
  #personalBest?: BikeModel;
  #air?: MountainAir;
  #world: THREE.Group | null = null;
  #ground: Group3D | null = null;
  #dust: THREE.InstancedMesh | null = null;
  #course: Course | null = null;
  #run: View['run'] | null = null;
  #gateOpening?: { run: View['run']; station: number };
  #plazaRun?: View['run'];
  readonly #chaseEye = new THREE.Vector3();
  readonly #chaseAim = new THREE.Quaternion();
  readonly #touch = matchMedia('(any-pointer: coarse)');
  #lowOnAuto = false;
  #low = false;
  #ch = 0;
  #cy = 0;
  #ly = 0;
  /** Camera roll about its view axis (rad), eased: see `FEEL.tilt`. */
  #roll = 0;
  /** Set on a new run: the first frame takes the roll at once instead of easing from the last run's. */
  #snapRoll = true;
  #fallen = false;
  #lean = 0;
  #bankRoll = 0;
  #pace = 0;
  #flowFov = 0;
  #film?: Film;
  #paint?: WheelPaint;
  #blur?: PeripheralBlur;
  #aperture = 0;
  #tech = 0;
  #send = 0;
  #swing = 0;
  #time = 0;
  /** Chase offsets in metres, `?cam=back,side,up` overrides them. */
  readonly #customCamera = new URLSearchParams(location.search).has('cam');
  readonly #rig = (() => {
    // A missing or empty part keeps its default (`Number('')` is 0, which would put the camera on the rider).
    const [back, side, up] = (new URLSearchParams(location.search).get('cam') ?? '').split(',').map((p) => (p.trim() === '' ? NaN : Number(p)));
    const pick = (x: number | undefined, dflt: number): number => (x === undefined || Number.isNaN(x) ? dflt : x);
    return { back: pick(back, R3.camBack), side: pick(side, R3.camSide), up: pick(up, R3.camUp) };
  })();
  labels: Label[] = [];
  /** The ink look (see `ink.ts`): made on first use, so the plain view pays nothing for it. */
  #ink: Ink | null = null;
  #inkWorld: InkGroup | null = null;
  #inkRidges: InkGroup | null = null;
  /** Ink groups that move with a bike: their wobble is anchored to it. */
  readonly #inkBikes = new Map<THREE.Object3D, InkGroup>();
  readonly #plainSky: string;
  readonly #res = new THREE.Vector2();

  constructor(parent: HTMLElement) {
    this.canvas = document.createElement('canvas');
    Object.assign(this.canvas.style, { position: 'fixed', inset: '0', zIndex: '0', width: '100vw', height: '100vh', background: 'linear-gradient(#5f98c9 0%, #a9cbe0 38%, #dbe6ea 62%)' });
    parent.prepend(this.canvas);
    this.#plainSky = this.canvas.style.background;
    this.#renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.#renderer.setClearColor(0x000000, 0);
    this.#renderer.shadowMap.enabled = true;
    this.#renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.#scene.fog = new THREE.Fog(0xdbe6ea, 70, 360);
    this.#scene.add(this.#sky);
    this.#sun.castShadow = true;
    this.#sun.shadow.mapSize.setScalar(2048);
    const sc = this.#sun.shadow.camera;
    Object.assign(sc, { left: -38, right: 38, top: 38, bottom: -38, near: 1, far: 160 });
    this.#sun.shadow.bias = -0.0004;
    this.#sun.shadow.normalBias = 0.06;
    this.#scene.add(this.#sun, this.#sun.target, this.#bike.root);
    this.#scene.add(this.#ridges);
  }

  /** The scene, for headless checks. */
  get scene(): THREE.Scene {
    return this.#scene;
  }

  /** The camera, for headless checks. */
  get camera(): THREE.PerspectiveCamera {
    return this.#camera;
  }

  get course(): Course | null {
    return this.#course;
  }

  /** The chase view and Draw gestures share the same physical trail surface. */
  trailPoint(out: THREE.Vector3, x: number, d: number): THREE.Vector3 {
    return this.#ground!.tyrePoint(out, x, d);
  }

  get creekX(): number | undefined {
    return this.#ground?.creekX;
  }

  /** Look at the chest, including bank height and a crash away from the frame. */
  photoSubject(): THREE.Vector3 {
    if (this.#helmet && this.#run) {
      const run = this.#run;
      this.#bike.update(run, run.line.plan.at(run.bike.x), this.#squash);
    }
    if (this.#fallen) return this.#bike.fallPosition(V(0, 0));
    const target = this.#bike.root.position.clone();
    target.y += .37;
    return target;
  }

  /** Camera-independent redraw of the frozen instant. Never move the chase
   * camera, advance the animation clocks or write the selected light to Run. */
  expose(camera: THREE.PerspectiveCamera, condition: Condition,
    draw: (renderer: THREE.WebGLRenderer, scene: THREE.Scene) => void, rival: number | 'field' | null = 'field'): void {
    const run = this.#run;
    if (!run) return;
    const { line: course, bike: b } = run;
    const here = course.plan.at(b.x);
    const visibility = this.#rivals.map(m => m.root.visible);
    const ghost = this.#personalBest?.root;
    const showGhost = ghost?.visible;
    const showBike = this.#bike.root.visible;
    const showPaint = this.#paint?.mesh.visible;
    const background = this.#scene.background;
    const lighting = (target: THREE.PerspectiveCamera, light: Condition, helmet: boolean) => {
      this.#ridges.position.copy(target.position);
      if (!run.rush) return;
      // MountainAir only reads the presentation fields; inherit the frozen
      // state, overriding just the light, never the handling/weather model.
      const state: View['run'] = light === run.condition ? run : Object.create(run, { condition: { value: light } });
      const rise = bankRise(b.x, course.plan.turn(b.x), run.rush.offset, course.trail);
      this.#air!.update(state, target, this.#time, helmet, here, rise, openSky(course.ground, b.x, course.trail), tunnelShade(b.x, course.trail));
      this.#ground!.lights(light, this.#time, target.position);
    };
    const sun = this.#sun.intensity, sky = this.#sky.intensity;
    try {
      if (this.#cockpit) this.#cockpit.root.visible = false;
      if (this.#paint) this.#paint.mesh.visible = false;
      if (ghost) ghost.visible = false;
      if (this.#helmet) this.#bike.update(run, here, this.#squash);
      this.#bike.root.visible = !this.#spectating;
      for (const [i, model] of this.#rivals.entries()) {
        const other = run.rivals[i]?.run;
        model.root.visible = !!other && (rival === 'field' ? !other.dead : i === rival);
        if (model.root.visible && other && !visibility[i]) model.update(other, other.line.plan.at(other.bike.x));
      }
      for (const [root, g] of this.#inkBikes) if (root.visible) g.u.uInkAnchor.value.copy(root.position);
      lighting(camera, condition, false);
      if (!run.rush) {
        // Classic's sky is normally CSS, outside the captured framebuffer.
        const night = condition === 'night', late = condition === 'dusk', warm = condition === 'golden';
        this.#scene.background = new THREE.Color(night ? 0x10284e : late ? 0x795492 : warm ? 0xffbd83 : 0x9ac8e0);
        this.#sun.color.setHex(night ? 0x7597ec : warm || late ? 0xff984a : 0xfff0d6);
        this.#sun.intensity = night ? .32 : late ? 1.05 : 2.4;
        this.#sky.intensity = night ? .28 : late ? .68 : 1.15;
      }
      draw(this.#renderer, this.#scene);
    } finally {
      this.#scene.background = background;
      if (!run.rush) this.#sun.color.setHex(0xfff0d6);
      lighting(this.#camera, run.condition, this.#helmet);
      this.#sun.intensity = sun;
      this.#sky.intensity = sky;
      this.#bike.root.visible = showBike;
      if (this.#cockpit) this.#cockpit.root.visible = this.#helmet;
      if (ghost) ghost.visible = !!showGhost;
      if (this.#paint) this.#paint.mesh.visible = !!showPaint;
      this.#rivals.forEach((m, i) => { m.root.visible = visibility[i]!; });
    }
  }

  /** Press camera: isolate the two finishers or just the cover rider. */
  shoot(camera: THREE.PerspectiveCamera, copy: (canvas: HTMLCanvasElement) => void, rival?: number): void {
    if (!this.#run) return;
    try {
      this.expose(camera, this.#run.condition, (renderer, scene) => {
        renderer.render(scene, camera);
        copy(this.canvas);
      }, rival ?? null);
    } finally {
      this.#renderer.render(this.#scene, this.#camera);
    }
  }

  /** Near trunks, in actual trail metres, for passing sounds. */
  get rushTrees(): readonly { x: number; d: number }[] {
    return this.#ground?.rushTrees ?? [];
  }

  /** True while the ink look is on. */
  get ink(): boolean {
    return this.#ink?.on ?? false;
  }

  /** Switch between the plain look and ink (hand drawn, redrawn a few times a second). */
  setInk(on: boolean): void {
    if (on && !this.#ink) {
      this.#ink = new Ink(this.#scene);
      this.#inkWorld = this.#ink.group(0.35, INK.wobble);
      this.#inkRidges = this.#ink.group(0.01, INK.wobble, { fog: false });
    }
    if (!this.#ink) return;
    this.#ink.set(on);
    this.#dressInk();
    this.canvas.style.background = on ? INK.sky : this.#plainSky;
    (this.#scene.fog as THREE.Fog).color.set(on ? INK.paper : 0xdbe6ea);
  }

  /** Ink everything that is not inked yet: after `setInk(true)`, and after `load` builds a new world while ink is on. */
  #dressInk(): void {
    const ink = this.#ink;
    if (!ink?.on) return;
    const bike = (root: THREE.Object3D, alpha: number): void => {
      let g = this.#inkBikes.get(root);
      if (!g) this.#inkBikes.set(root, (g = ink.group(2.2, INK.riderWobble, { alpha, hero: root === this.#bike.root || root === this.#cockpit?.root })));
      ink.dress(root, g);
    };
    bike(this.#bike.root, 1);
    if (this.#cockpit) bike(this.#cockpit.root, 1);
    for (const rival of this.#rivals) bike(rival.root, 1);
    for (const guest of this.#guests.values()) bike(guest.root, 1);
    for (const [root] of this.#inkBikes) if (!root.parent) this.#inkBikes.delete(root);
    ink.dress(this.#ridges, this.#inkRidges!);
    if (this.#dust) ink.dress(this.#dust, this.#inkWorld!);
    if (this.#world && this.#ground && !this.#world.userData.inkDressed) {
      ink.dress(this.#world, this.#inkWorld!);
      const ground = this.#ground;
      // The long routes paint their edges into the streamed terrain itself.
      if (!this.#course!.trail?.wild) ink.strokes(this.#world, groundStrokes(this.#course!, (x, d) => ground.at(x, d), R3.trailHalf), this.#inkWorld!);
    }
  }

  /** Take a rival's bike out of the scene and free what it owns on the GPU: its materials and its ink group (shared geometry stays). */
  #retire(gm: BikeModel): void {
    this.#scene.remove(gm.root);
    const materials = new Set<THREE.Material>();
    gm.root.traverse(o => {
      if (!(o instanceof THREE.Mesh) || o.material instanceof THREE.ShaderMaterial) return;
      materials.add(o.material);
      if (o.userData.plain) materials.add(o.userData.plain);
      if (o.userData.inked) materials.add(o.userData.inked);
    });
    // A rival's plain and inked shirt, limbs and helmet share one print.
    let sheet: THREE.Texture | null = null;
    for (const mat of materials) {
      if (mat instanceof THREE.MeshBasicMaterial) sheet ??= mat.map;
      mat.dispose();
    }
    sheet?.dispose();
    const g = this.#inkBikes.get(gm.root);
    if (g) {
      this.#ink?.release(g);
      this.#inkBikes.delete(gm.root);
    }
  }

  /** Contact height for the display bike, whose model adds track bank rise itself. */
  plazaHeight(x: number, d: number): number {
    const { plan, trail } = this.#course!;
    return this.trailPoint(tmp, x, d).y - bankRise(x, plan.turn(x), d, trail);
  }

  /** Adopt the visual run without cutting the camera at the timing line. */
  plazaView(origin: View['run'], show: View['run']): void {
    this.#plazaRun = show;
    if (this.#run === origin) this.#run = show;
  }

  /** Build the world for a course (and drop the previous one). */
  load(course: Course): void {
    this.#film?.close();
    this.#film = undefined;
    if (this.#world) {
      this.#scene.remove(this.#world);
      this.#world.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry !== CYL) m.geometry?.dispose();
        m.customDepthMaterial?.dispose();
        if (m instanceof THREE.InstancedMesh) m.dispose();
        if (m.userData.plain && m.userData.plain !== m.material) m.userData.plain.dispose();
        if (m.userData.inked && m.userData.inked !== m.material) m.userData.inked.dispose();
        for (const mat of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) {
          (mat as THREE.MeshBasicMaterial).map?.dispose();
          mat.dispose();
        }
      });
    }
    for (const gh of this.#rivals) this.#retire(gh);
    this.#rivals.length = 0;
    for (const guest of this.#guests.values()) this.#retire(guest);
    this.#guests.clear();
    this.#spectating = false;
    if (this.#personalBest) this.#personalBest.root.visible = false;
    const rush = !!course.trail?.downhill;
    this.#air?.hide(this.ink ? INK.paper : 0xdbe6ea);
    if (rush) this.#air ??= new MountainAir(this.#scene, this.#sun, this.#sky, this.#ridges);
    this.#course = course;
    // Auto keeps the existing touch budget for the busier jump line and return.
    this.#lowOnAuto = this.#touch.matches &&
      (!!course.activity?.living?.descent && !course.trail?.wild || course.trail?.id === CANYON_RETURN.id);
    this.#ground = new Group3D(course, rush ? this.#air : undefined);
    this.#world = this.#ground.group;
    this.#scene.add(this.#world);
    if (this.#dust) {
      this.#scene.remove(this.#dust);
      this.#dust.geometry.dispose();
      (this.#dust.material as THREE.Material).dispose();
      this.#dust.dispose();
    }
    if (!rush) {
      this.#sky.color.setHex(0xdfeaff);
      this.#sky.groundColor.setHex(0x6b5a45);
      this.#sun.color.setHex(0xfff0d6);
      this.#sky.intensity = 1.15;
      this.#sun.intensity = 2.4;
    }
    this.#dust = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.5, 0),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, depthWrite: !rush, fog: false }), 300);
    // Keep the alpha of drifting clouds instead of the ink pass's opaque fill.
    this.#dust.userData.ink = rush;
    this.#dust.frustumCulled = false;
    this.#dust.count = 0;
    this.#scene.add(this.#dust);
    this.#run = null;
    this.#dressInk();
  }

  #room(run: View['run'], helmet: boolean): void {
    const riders = run.activity?.kind === 'room' ? remoteRiders(run) : [];
    for (const [id, model] of this.#guests) {
      if (riders.some(r => r.id === id)) continue;
      this.#retire(model);
      this.#guests.delete(id);
    }
    let added = false;
    for (const rider of riders) {
      const { id, name, run: other } = rider;
      let model = this.#guests.get(id);
      if (!model) {
        let hue = 37;
        for (let i = 0; i < id.length; i++) hue = (31 * hue + id.charCodeAt(i)) % 360;
        model = new BikeModel(new BikeKit({ name, hue, number: 10 + hue % 90 }));
        this.#guests.set(id, model);
        this.#scene.add(model.root);
        added = true;
      }
      const gap = other.bike.x - run.bike.x;
      const apart = Math.abs((other.rush?.offset ?? 0) - (run.rush?.offset ?? 0));
      model.root.visible = this.#spectating || (helmet ? gap > 1.35 : gap > -1.5 && (gap > .65 || apart > .68));
      if (model.root.visible) model.update(other, other.line.plan.at(other.bike.x));
    }
    if (added) this.#dressInk();
  }

  /** Only an explicit Drop in requests the gate shot; other starts keep their selected lens. */
  openSummitGate(run: View['run']): void {
    this.#gateOpening = { run, station: run.bike.x };
  }

  render(v: View): void {
    if (!this.#course) return;
    const course = v.run.line;
    const dt = Math.min(0.1, Math.max(0, v.time - this.#time));
    this.#time = v.time;
    const quality = rideQuality();
    const low = quality === 'low' || (quality === 'auto' && this.#lowOnAuto);
    if (this.#low !== low) {
      this.#low = low;
      const shadow = this.#sun.shadow;
      shadow.mapSize.setScalar(low ? 1024 : 2048);
      shadow.map?.dispose();
      shadow.map = null;
      if (low) {
        this.#blur?.dispose();
        this.#blur = undefined;
      }
    }
    // Only budget the moving 3D image. The HUD and photo mode retain their own resolution.
    const pixels = low ? 1_100_000 : quality === 'high' ? Infinity : 2_560_000;
    const ratio = Math.min(devicePixelRatio || 1, low ? 1 : 2, Math.sqrt(pixels / (v.W * v.H)));
    const size = this.#renderer.getSize(this.#res);
    if (v.W !== size.x || v.H !== size.y || ratio !== this.#renderer.getPixelRatio()) {
      this.#renderer.setDrawingBufferSize(v.W, v.H, ratio);
    }
    this.#camera.aspect = v.W / v.H;
    const run = v.run;
    const b = run.bike;
    const plaza = this.#plazaRun === run;
    if (!plaza) this.#plazaRun = undefined;
    const apron = plaza ? THREE.MathUtils.smoothstep(b.x - run.finishX, .5, 9) : 0;
    const g = course.ground;
    const plan = course.plan;
    const here = plan.at(b.x);
    const fall = wipeoutProgress(run);
    const fallen = fall !== null;
    const opening = this.#gateOpening;
    let gateShot = 0;
    if (opening) {
      if (opening.run === run && !fallen) {
        gateShot = 1 - THREE.MathUtils.smoothstep(b.x - opening.station, .45, 7.5);
      }
      if (!gateShot) this.#gateOpening = undefined;
    }
    // Cut to the outside of a crash. Never inherit eye height, roll or the
    // previous lens's damping across a toggle, checkpoint or a fresh run.
    const spectating = run.activity?.kind === 'room' && roomSpectating(run);
    const helmet = !!(run.rush && v.helmet && !fallen && !spectating && !gateShot);
    if (this.#run !== run || (this.#fallen && !fallen) || this.#helmet !== helmet || spectating !== this.#spectating) {
      this.#spectating = spectating;
      this.#wide = 0;
      this.#paint?.clear();
      this.#aperture = run.rush ? openSky(g, b.x, course.trail) : 0;
      this.#run = run;
      this.#helmet = helmet;
      this.#camera.near = helmet ? 0.055 : 0.3;
      this.#bike.root.visible = !helmet && !spectating;
      if (this.#cockpit) this.#cockpit.root.visible = helmet;
      this.#ch = here.h;
      this.#cy = Math.max(b.y, g.line(b.x));
      this.#ly = g.line(b.x + 8) + 1;
      this.#lean = 0;
      this.#bankRoll = 0;
      this.#roll = 0;
      this.#snapRoll = true;
    }

    this.#fallen = fallen;
    this.#squash = v.fx.squash;
    if (run.activity?.kind === 'room' || this.#guests.size) this.#room(run, helmet);
    // A square touchdown holds the reveal past contact, after the normal
    // airborne framing has already started to wind down.
    const wide = !fallen && !reducedMotion() ? Math.max(v.fx.burst, THREE.MathUtils.smoothstep(b.airTime, .56, 1.1)) : 0;
    this.#wide += (wide - this.#wide) * (1 - Math.exp(-(wide > this.#wide ? 11 : 3.2) * dt));
    // Stay banked through a slide; a catch straightens the horizon.
    const lean = !b.grounded || fallen ? 0 : run.rush ? run.rush.carve * 0.64 - run.rush.drift * 0.46 :
      Math.atan((b.speed * b.speed * plan.turn(b.x)) / b.tuning.gravity) * 0.8;
    this.#lean += (lean - this.#lean) * Math.min(1, dt * 6);
    // Let the horizon follow sustained pressure, not every flick of the bars.
    const bank = run.rush && b.grounded && !fallen ? run.rush.bankPress * (1 - run.rush.slip) : 0;
    this.#bankRoll += (-0.085 * bank - this.#bankRoll) * (1 - Math.exp(-6 * dt));
    if (!helmet) {
      this.#bike.update(run, here, v.fx.squash, run.rush ? 0 : this.#lean, fall);
      this.rider.flutter(v.time, b.speed, !!run.rush && !fallen);
    }

    // Practice can start on a previously loaded course. Keep the field out
    // of the scene until it actually races, and hide it on a solo retry.
    if (run.rivals.length && !this.#rivals.length) {
      this.#rivals = run.rivals.map((r, i) => {
        const name = run.rush ? localName(r.name) : r.name;
        const gm = new BikeModel(new BikeKit({ name, hue: r.hue, number: i + 1 }));
        this.#scene.add(gm.root);
        return gm;
      });
      this.#dressInk();
    }
    for (let i = 0; i < this.#rivals.length; i++) {
      const rival = run.rivals[i]?.run;
      const model = this.#rivals[i]!;
      const gap = rival ? rival.bike.x - b.x : -Infinity;
      // An opaque chaser behind the player can fill the entire chase lens.
      // Film and custom cameras can look back down the trail.
      const external = this.#customCamera || v.film === 'auto' || v.film === 'trackside';
      model.root.visible = !!rival && !(run.activity?.kind === 'league' && rival.dead) && (helmet ? gap > 1.35 : external || (run.rush
        ? gap > -1.5 && gap < 110 && (gap > 0.65 || Math.abs((rival.rush?.offset ?? 0) - run.rush.offset) > 0.68)
        : Math.abs(gap) > 0.48));
      // Classic still projects labels from the root during a dead heat.
      if (rival && (model.root.visible || !run.rush)) model.update(rival, rival.line.plan.at(rival.bike.x));
    }
    const pb = v.ghost;
    if (pb && !this.#personalBest) {
      this.#personalBest = new BikeModel(new BikeKit({ name: 'Ghost', hue: 185, number: 0 }), true);
      this.#scene.add(this.#personalBest.root);
    }
    if (this.#personalBest) {
      const model = this.#personalBest;
      // Keep the lens and the player's silhouette clear at a dead heat.
      model.root.visible = !!pb && !pb.over && (helmet ? pb.bike.x - b.x > 1.35 :
        Math.abs(pb.bike.x - b.x) > 0.55 || Math.abs((pb.rush?.offset ?? 0) - (run.rush?.offset ?? 0)) > 0.45);
      if (model.root.visible && pb) model.update(pb, pb.line.plan.at(pb.bike.x));
    }

    const cam = this.#camera;
    const film = run.rush && !gateShot && (spectating ? 'trackside' : v.film);
    if (film) {
      if (film !== 'chase') this.#film ??= new Film(course, this.#ground!, this.#world!);
      if (this.#film?.frame(cam, spectating ? { ...v, film: 'trackside' } : v, here, this.#bike.root.position, fallen && !spectating)) {
        if (run.rivals.length) {
          // A close pass can put a rival directly over the player from the
          // sideline. Rider visibility is recomputed above on every frame.
          cam.updateMatrixWorld();
          const hero = VIEW_TARGET.copy(this.#bike.root.position).project(cam);
          for (const { root } of this.#rivals) {
            if (!root.visible) continue;
            const p = tmp.copy(root.position).project(cam);
            if (p.z < hero.z && Math.hypot((p.x - hero.x) * cam.aspect, p.y - hero.y) < 0.22) root.visible = false;
          }
        }
        // The next chase shot starts on the new section, not at the last
        // chase camera's height and heading before the cut.
        this.#snapRoll = true;
        this.#draw(v, here, dt);
        return;
      }
    } else if (this.#film) {
      this.#film.close();
      this.#film = undefined;
    }
    if (run.rush) {
      const ease = this.#snapRoll ? 1 : 1 - Math.exp(-3.5 * dt);
      this.#flowFov += (6 * run.flow.level - this.#flowFov) * ease;
    }
    if (run.rush && (!this.#customCamera || helmet || film || gateShot)) {
      const { offset, heading, braking, drift, compression, bank, tread } = run.rush;
      const { smoothstep, clamp } = THREE.MathUtils;
      // Read the bend through its exit. Integrated heading, not instantaneous
      // curvature, keeps the look-ahead continuous at each end of the turn.
      const turn = clamp(plan.turn(b.x + 9, 9) * 18, -0.78, 0.78);
      const tech = Math.max(bank, Math.abs(turn), tread === 'hardpack' ? 0 : 1);
      const flight = smoothstep(b.airTime, 0.08, 0.54);
      const send = flight * smoothstep(b.y - g.line(b.x), 0.85, 3.1);
      const ease = this.#snapRoll ? 1 : 1 - Math.exp(-6 * dt);
      this.#pace += (smoothstep(b.speed, 10, 24) - this.#pace) * ease;
      this.#tech += (tech - this.#tech) * ease;
      this.#send += (send - this.#send) * ease;
      const pace = this.#pace;
      // On a U-turn the usual long chord can point behind the bike. Shorten
      // both ends of the rig before the apex and open them out on the exit.
      const natural = course.trail?.track?.natural;
      const bend = natural ? smoothstep(Math.abs(plan.turn(b.x + 2, 5)), .022, .14) : 0;
      const lead = natural ? THREE.MathUtils.lerp(7.4 + pace * 2, helmet ? 3.6 : 4.6, bend)
        : 8 + 3.5 * pace + 4 * Math.abs(turn) + 3 * this.#send;
      const ahead = plan.at(b.x + lead);
      const yaw = Math.sin(heading);
      const open = exposure(b.x, course.trail);
      // On an open descent the rider can be several metres into the rough.
      // Look along their bearing rather than panning back to the marked line.
      const wild = course.trail?.wild;
      const trailAim = natural ? clamp(.49 * offset + yaw * .86, -.58, .58)
        : wild ? offset + yaw * lead * .75 : offset * .45 + yaw * 1.5 + (helmet ? 0 : open * .8);
      const aimD = THREE.MathUtils.lerp(trailAim, .8 * offset + yaw * 1.5, apron);
      const aheadY = plaza ? this.trailPoint(tmp, b.x + lead, aimD).y :
        wild && course === run.course && !g.pits.length ? this.#ground!.heightAt(b.x + lead, aimD) :
        g.line(b.x + lead) + bankRise(b.x + lead, plan.turn(b.x + lead), aimD, course.trail);
      let aimX = ahead.x - Math.sin(ahead.h) * aimD;
      let aimZ = ahead.z + Math.cos(ahead.h) * aimD;
      if (helmet) {
        this.#helmetCamera(v, run.rush, here, VIEW_TARGET.set(aimX, aheadY, aimZ), dt);
        this.#draw(v, here, dt);
        return;
      }
      const rider = this.#bike.root.position;
      const cliff = run.lastCrash === 'cliff' && fall !== null ? smoothstep(fall, 0, 0.65) : 0;
      const downhill = cliffSide(b.x, course.trail) || (offset < 0 ? -1 : 1);
      // Crane up and back to show the asphalt during the road gap. After
      // a miss, look into the cut instead of through its takeoff wall.
      const road = course.trail?.id === A_LINE_RUSH.id ? g.pits[0] : undefined;
      // A repo's canyon is the moment of its trail: rise at the edge and look down into it for the whole flight.
      const canyon = run.activity?.living?.descent ? g.pits[0] : undefined;
      const reveal = road ? 1 - smoothstep(Math.abs(b.x - road.x0 - 1), 0, 13)
        : canyon ? smoothstep(b.x, canyon.x0 - 9, canyon.x0 + 5) * (1 - smoothstep(b.x, canyon.x1 + 4, canyon.x1 + 34)) : 0;
      const pit = fallen && g.pits.find(p => b.x > p.x0 && b.x < p.x1);
      // Give up the low lens before a corner, rough patch or vertical transition.
      // Keep the normal clearance clamp and road-gap reveal in charge throughout.
      const responsive = enhanced && !film && !reducedMotion();
      const live = responsive && !fallen && v.phase === 'run';
      const clear = live && !pit && !run.rush.activeLine ? (1 - Math.max(tech, bend, flight, reveal, open, v.fx.pressure)) : 0;
      const tuck = clear && v.fx.motion.tuck > .01 ? clear * v.fx.motion.tuck *
        (1 - smoothstep(Math.abs(g.slope(b.x + lead) - g.slope(b.x)), .06, .26)) : 0;
      // Ease back as speed builds, separately from the short acceleration
      // lag. The switchback and gap shots still close in on their own marks.
      const pull = responsive ? 0.62 * pace : 0;
      const chase = (responsive ? 4.05 + pull : 4.85 - 1.32 * pace) - 0.75 * this.#tech + 1.32 * this.#send + 2.1 * this.#wide;
      // Stand taller over broken rock to see past the rider into the holes.
      let scout = 0;
      for (const f of natural?.relief ?? []) {
        if (f.kind === 'rock') scout = Math.max(scout, smoothstep(b.x, f.x0 - 14, f.x0) * (1 - smoothstep(b.x, f.x1, f.x1 + 8)));
      }
      const back = (natural ? THREE.MathUtils.lerp(3.85 + 0.7 * pull + this.#send, 2.55, bend) + .7 * scout + 2.6 * reveal
        : pit ? Math.min(5, 0.85 * (b.x - pit.x0)) : THREE.MathUtils.lerp(chase, 4.85, reveal)) + clear * v.fx.motion.lag;
      const rx = b.x - back;
      const rear = plan.at(rx);
      // Look across the shoulder in flight and out over the cut on a chute.
      // Stay behind the velocity, not the rear wheel when it fishtails.
      const swing = natural ? -.85 * yaw - .24 * drift - .39 * turn : wild ? -back * yaw * .85 - .6 * drift - .58 * turn :
        -1.85 * yaw - 1.1 * drift - 0.46 * open - 0.86 * flight - 0.92 * turn;
      this.#swing += (swing - this.#swing) * (this.#snapRoll ? 1 : 1 - Math.exp(-8 * dt));
      const k = plan.turn(rx);
      const impact = v.fx.squash;
      // Reserve direct shake for impacts. The bike, not the horizon, should
      // rattle at the spatial frequency of the braking bumps.
      const shake = fallen ? (v.fx.freeze && !film ? 0 : .006) : .018 * impact;
      const line = offset + this.#swing + v.shakeX * shake;
      const trailSide = natural ? .83 * ridingWidth(k, line, rx, course.trail)
        : ridingWidth(k, line, rx, course.trail) + (wild ? 1 : .32) * shoulderWidth(rx, line, course.trail);
      const safe = THREE.MathUtils.lerp(trailSide, LIFT_PLAZA_LAYOUT.width, apron);
      const rearD = clamp(line, -safe, safe) + 2.5 * cliff * downhill;
      const rearY = plaza && rx > run.finishX ? this.trailPoint(tmp, rx, rearD).y :
        natural && cliff ? g.line(rx) : wild && course === run.course ? this.#ground!.heightAt(rx, rearD) : g.line(rx) + bankRise(rx, k, rearD, course.trail);
      const slope = (aheadY - rearY) / (back + lead);
      // Follow the bike's travel, not the rider sinking towards the bars.
      const height = Math.max(rearY + 2.52, rider.y - b.ext + 2.25 - slope * back) - 0.78 * pace - .34 * tuck + 5.6 * reveal
        + 0.72 * this.#send + .83 * this.#wide - 0.26 * this.#tech + (natural ? .88 + 1.14 * bend + .9 * scout : wild ? .52 : 0);
      // Let the rider drop away briefly, then follow down the chute.
      const follow = (height < this.#cy ? 9 : 13) + pace * 4 + (canyon ? 14 * reveal : 0);
      this.#cy += (height - this.#cy) * (this.#snapRoll ? 1 : 1 - Math.exp(-follow * dt));
      // The sprung chase rig nods on compression, with a shorter, sharper
      // impulse at contact. Apply after smoothing so a hard hit reads at speed.
      const dip = 0.16 * compression + 0.18 * braking + 0.65 * impact;
      const cameraY = Math.max(rearY + 1.36, this.#cy - dip + v.shakeY * shake);
      const grade = (g.line(b.x + 2) - g.line(b.x - 2)) / 4;
      const aim = Math.max(aheadY + 1.25, rider.y + (b.grounded ? lead * Math.min(0.5, grade) - 1.1 : -4.5));
      this.#ly += (aim - this.#ly) * (this.#snapRoll ? 1 : 1 - Math.exp(-9 * dt));
      cam.position.set(rear.x - Math.sin(rear.h) * rearD, cameraY, rear.z + Math.cos(rear.h) * rearD);
      // In a tight trough the rear camera is still high on the descent
      // while the look-ahead is already climbing the opposite wall.
      const distance = Math.hypot(aimX - cam.position.x, aimZ - cam.position.z);
      const pitch = Math.atan2(this.#ly - cam.position.y, distance) - 0.11 * impact;
      const focus = rider.y + (fallen ? -0.15 : 0.55 - impact);
      const dx = rider.x - cam.position.x, dz = rider.z - cam.position.z;
      const riderPitch = Math.atan2(focus - cam.position.y, Math.hypot(dx, dz));
      // Keep a little horizon over a rollover. Aiming down the sightline
      // alone levels the face before the front wheel even reaches the edge.
      const revealFace = !reducedMotion() && (natural?.bigAir || course.trail?.id === 'fern-gully' || course.trail?.id === 'talus-falls' || course.trail?.id === 'knife-edge' || course.trail?.id === 'rock-lab')
        ? smoothstep((g.line(b.x) - g.line(b.x + 18)) / 18, .18, .5) : 0;
      const framed = clamp(pitch + .13 * revealFace, riderPitch - 0.25, riderPitch + 0.22) - 0.092 * braking;
      // On a narrow screen or a sharp switchback, don't pan past the rider.
      const ax = aimX - cam.position.x, az = aimZ - cam.position.z;
      const pan = Math.atan2(dx * az - dz * ax, dx * ax + dz * az);
      const limit = Math.min(0.34, 0.28 * cam.aspect);
      if (!pit && Math.abs(pan) > limit) {
        const bearing = Math.atan2(dz, dx) + Math.sign(pan) * limit;
        aimX = cam.position.x + distance * Math.cos(bearing);
        aimZ = cam.position.z + distance * Math.sin(bearing);
      }
      if (cliff) {
        const tumble = this.#bike.fallPosition(tmp);
        tumble.lerp(VIEW_TARGET.set(aimX, cameraY + distance * Math.tan(framed), aimZ), 1 - cliff);
        cam.lookAt(tumble);
      } else cam.lookAt(aimX, cameraY + distance * Math.tan(framed), aimZ);
      cam.rotateZ(this.#bankRoll - (natural ? .035 * downhill : .08) * open - .12 * cliff * downhill);
      cam.fov = (natural ? 69 + 13 * pace + 10 * bend : 63 + 23 * pace) + 3 * open + 4 * impact + 7 * this.#send
        - 3 * this.#tech + this.#flowFov + 6 * this.#wide + (live ? 3 * v.fx.pressure : 0);
      cam.updateProjectionMatrix();
      this.#snapRoll = false;
    } else {
      this.#sideCamera(v, course, here, dt);
    }
    if (gateShot) {
      const { back, up, ahead, side, aimUp, fov } = summitGateShot;
      const dx = Math.cos(here.h), dz = Math.sin(here.h), y = g.line(b.x);
      this.#chaseEye.copy(cam.position);
      this.#chaseAim.copy(cam.quaternion);
      cam.position.set(here.x - dx * back, y + up, here.z - dz * back);
      cam.lookAt(here.x + dx * ahead + dz * side, y + aimUp, here.z + dz * ahead - dx * side);
      cam.position.lerp(this.#chaseEye, 1 - gateShot);
      cam.quaternion.slerp(this.#chaseAim, 1 - gateShot);
      cam.fov = THREE.MathUtils.lerp(cam.fov, fov(cam.aspect), gateShot);
      cam.updateProjectionMatrix();
    }
    if (plaza && !helmet && !this.#customCamera) {
      const { smoothstep, lerp } = THREE.MathUtils;
      const narrow = 1 - smoothstep(cam.aspect, .58, 1.15);
      cam.fov = lerp(cam.fov, Math.max(cam.fov, 89), apron * narrow);
      cam.updateProjectionMatrix();
      const heading = run.rush!.heading;
      const turn = -heading * smoothstep(Math.abs(heading), .7, 1.85);
      if (turn && !reducedMotion()) {
        const center = this.#bike.root.position;
        cam.position.sub(center).applyAxisAngle(UP, turn).add(center);
        cam.rotateOnWorldAxis(UP, turn);
      }
    }
    this.#draw(v, here, dt);
  }

  #helmetCamera(v: View, rush: Rush, here: Pose, ahead: THREE.Vector3, dt: number): void {
    const cam = this.#camera;
    const { bike: b, line: { ground, plan, trail } } = v.run;
    const { offset, braking, compression, weight } = rush;
    const { clamp, lerp } = THREE.MathUtils;
    const natural = trail?.track?.natural;
    const d = natural ? clamp(offset + .22 * this.#lean, -.95, .95) : offset + 0.45 * this.#lean;
    const reach = 0.15 + 0.11 * weight;
    const c = Math.cos(here.h), s = Math.sin(here.h);
    const rise = bankRise(b.x, plan.turn(b.x), offset, trail);
    const eyes = b.y + rise + 0.84 - 0.1 * braking - 0.08 * compression - 0.08 * rush.bank;
    // Spatially bound the lag. The eyes trail a drop, but can't tunnel
    // through a rising lip while the suspension is coming up to meet them.
    const ease = this.#snapRoll ? 1 : 1 - Math.exp(-14 * dt);
    this.#cy = clamp(lerp(this.#cy, eyes, ease), eyes - 0.13, eyes + 0.36);
    const wild = trail?.wild && v.run.line === v.run.course && !ground.pits.length;
    const y = wild ? Math.max(this.#cy, this.#ground!.heightAt(b.x, d) + 1.1, this.#ground!.heightAt(b.x + reach + .6, d) + .62) :
      Math.max(this.#cy, ground.line(b.x) + rise + 1.1, ground.line(b.x + reach + 0.6) + rise + 0.62);
    cam.position.set(here.x + c * reach - s * d, y, here.z + s * reach + c * d);
    const dx = ahead.x - cam.position.x, dz = ahead.z - cam.position.z;
    const distance = Math.hypot(dx, dz);
    // Blend the next few metres of trail into the exit sightline. As the
    // rider lifts, look past the deck to the landing, not down at the tyres.
    const reachY = natural ? 2.7 : 4;
    const nearD = natural ? .65 * d : d + reachY * Math.sin(rush.heading);
    const nearY = wild ? this.#ground!.heightAt(b.x + reachY, nearD) : ground.line(b.x + reachY);
    const near = Math.atan2(nearY + 0.28 - y, reachY);
    const far = Math.atan2(ahead.y - y, distance);
    const pitch = lerp(far, near, (near > far ? 0.57 : 0.36) * (1 - this.#send)) - 0.096 * braking;
    const independent = (trail?.id === 'knife-edge' || trail?.id === 'riot') && !reducedMotion();
    // Filter tyre-scale chatter, but catch up quickly over a rollover.
    const pitchEase = independent && !this.#snapRoll
      ? 1 - Math.exp(-lerp(7, 18, THREE.MathUtils.smoothstep(Math.abs(pitch - this.#ly), .035, .19)) * dt)
      : ease;
    this.#ly = lerp(this.#ly, pitch, pitchEase);
    let bearing: number;
    if (natural) {
      let local = Math.atan2(c * dz - s * dx, c * dx + s * dz);
      if (independent) {
        // Blend toward the tangent beyond the chord, not across the
        // inside of a switchback. turn() integrates unwrapped headings.
        const span = 3.5 + this.#pace;
        const future = plan.turn(b.x + span, span) * 2 * span;
        local += clamp(.24 * (future - local), -.14, .14);
      }
      bearing = here.h + clamp(local, -.62, .62);
    } else {
      bearing = Math.atan2(dz, dx);
    }
    // Don't spin the long way round when a bearing passes the atan2 seam.
    const change = bearing - this.#ch;
    this.#ch += ease * Math.atan2(Math.sin(change), Math.cos(change));
    cam.lookAt(cam.position.x + Math.cos(this.#ch), y + Math.tan(this.#ly), cam.position.z + Math.sin(this.#ch));
    cam.rotateZ(-0.37 * this.#lean + this.#bankRoll);
    cam.fov = 86 + 6 * this.#pace + 7 * this.#send - 3 * this.#tech + this.#flowFov + 5 * this.#wide;
    cam.updateProjectionMatrix();
    this.#snapRoll = false;
    if (!this.#cockpit) {
      this.#cockpit = new Cockpit(this.rider);
      this.#scene.add(this.#cockpit.root);
      this.#dressInk();
    }
    const lead = this.#ch - here.h - rush.heading;
    this.#cockpit.update(cam, v, rush, this.#ly, independent ? Math.atan2(Math.sin(lead), Math.cos(lead)) : undefined);
  }

  #sideCamera(v: View, course: Course, here: Pose, dt: number): void {
    const { run } = v;
    const { bike: b } = run;
    const { ground: g, plan } = course;
    const cam = this.#camera;
    // Camera: behind and to the right, looking down the route; the heading is smoothed so a corner swings the view.
    this.#ch += (plan.at(b.x + 4).h - this.#ch) * Math.min(1, dt * R3.headingRate);
    const groundY = g.line(b.x);
    // Let the rider rise against the hill, then track the rest of a big send.
    const focus = Math.max(focusY(b, groundY, FEEL), b.y - 3.2 + Math.max(0, b.vy) * FEEL.lookAheadY);
    this.#cy += (focus - this.#cy) * Math.min(1, dt * FEEL.followY);
    const f = V(Math.cos(this.#ch), 0, Math.sin(this.#ch));
    const right = V(-Math.sin(this.#ch), 0, Math.cos(this.#ch));
    const lead = plan.at(b.x + Math.min(9, Math.max(2, b.speed * 0.3)));
    const offset = course.trail?.wild ? run.rush!.offset : 0;
    const side = this.#rig.side + offset;
    cam.position.set(here.x, this.#cy + this.#rig.up, here.z).addScaledVector(f, -this.#rig.back).addScaledVector(right, side);
    // Never sit inside a bank: stay clear above the terrain where the camera is.
    const bank = Math.max(...[-this.#rig.back, 0].flatMap((dx) => [-3, 0, 3].map((dd) => this.#ground!.heightAt(b.x + dx, side + dd))));
    // On a chute the hillside beside the trail falls away, but the near edge can
    // still hide the tyres. Clear the trail at the camera's distance uphill too.
    const lag = here.h - this.#ch;
    const behind = this.#rig.back * Math.cos(lag) - side * Math.sin(lag);
    cam.position.y = Math.max(cam.position.y, Math.max(bank, g.line(b.x - behind)) + R3.camClear);
    cam.position.x += v.shakeX * R3.shakeScale;
    cam.position.y += v.shakeY * R3.shakeScale;
    // Look at the trail ahead, not level: a steep face tilts the view down, so the drop reads.
    // Keep the landing in view without aiming so far below a long flight that the helmet leaves frame.
    const aim = Math.max(g.line(b.x + 8) + 1, b.y - 3.5);
    this.#ly += (aim - this.#ly) * Math.min(1, dt * 3);
    cam.lookAt(lead.x - offset * Math.sin(lead.h), 0.5 * (this.#cy + 0.9) + 0.5 * this.#ly, lead.z + offset * Math.cos(lead.h));
    cam.fov = R3.fov + Math.min(R3.fovMax, b.speed * R3.fovPerSpeed) + 8 * this.#wide;
    if (run.rush) cam.fov += Math.min(14, Math.max(0, b.speed - 11) * 1.3) + this.#flowFov;
    cam.updateProjectionMatrix();
    // Roll so the run's grade reads (see `rollFor`).
    const [a0, a1] = rollAnchors(plan, g, b.x);
    const target = rollFor(cam, a0, a1, gradeAt(run.course, b.x));
    if (target !== null) {
      this.#roll += (target - this.#roll) * (this.#snapRoll ? 1 : Math.min(1, dt * FEEL.tiltRate));
      this.#snapRoll = false;
    }
    cam.rotateZ(this.#roll);
  }
  #draw(v: View, here: Pose, dt: number): void {
    const { run } = v;
    const b = run.bike;
    const cam = this.#camera;

    if (run.rush) {
      this.#ground!.clock?.(run, v.time);
      this.#ground!.lights(run.condition, v.time, cam.position);
      const { trail, plan, ground } = run.line;
      const rise = bankRise(b.x, plan.turn(b.x), run.rush.offset, trail);
      const clear = openSky(ground, b.x, trail);
      const shade = tunnelShade(b.x, trail);
      this.#air!.update(run, cam, v.time, this.#helmet, here, rise, clear, shade);
      // The meter trails the canopy: a dark cut closes over the rider,
      // then the eye adjusts; daylight blooms briefly on the way out.
      this.#aperture += (clear - this.#aperture) * (1 - Math.exp(-dt * 2.25));
      if (run.condition !== 'night') {
        const adaptation = reducedMotion() ? 0 : (clear - this.#aperture) * .42;
        const canopy = (1 - clear) * (1 - shade);
        this.#sun.intensity *= 1 - .31 * canopy + adaptation;
        this.#sky.intensity *= 1 - .14 * canopy + .64 * adaptation;
      }
    } else {
      this.#sun.position.set(here.x - 28, b.y + 55, here.z + 18);
    }
    this.#sun.target.position.set(here.x, b.y, here.z);
    this.#ridges.position.copy(cam.position);
    this.#particles(v);
    if (this.#ink?.on) {
      for (const [root, g] of this.#inkBikes) {
        if (!root.visible) continue;
        g.u.uInkAnchor.value.copy(root.position);
        if (root === this.#bike.root) g.u.uInkWobble.value = INK.riderWobble + INK.riderWobblePerSpeed * b.speed;
      }
      this.#renderer.getDrawingBufferSize(this.#res);
      this.#ink.update(dt, b.speed, this.#res, this.#renderer.getPixelRatio());
    }
    const rush = run.rush;
    const moving = rush && v.phase === 'run' && !this.#fallen && !v.film && !this.#spectating && !reducedMotion();
    if (moving && !this.#helmet) {
      const paint = !b.grounded && Math.max(Math.abs(rush.whip), Math.abs(b.jumpTricks.pose?.whip ?? 0)) > .36;
      if (paint && !this.#paint) {
        this.#paint = new WheelPaint();
        this.#scene.add(this.#paint.mesh);
      }
      this.#paint?.update(b.time, paint, this.#bike.wheels, cam);
    } else this.#paint?.clear();
    this.#renderer.render(this.#scene, cam);
    if (rush) setWaterView(v, this.creekX, cam);
    if (moving) {
      const blur = this.#low ? 0 : lineStrength(b.speed);
      if (blur > .12) {
        this.#blur ??= new PeripheralBlur();
        // Intensify an existing pass only; never trigger the framebuffer copy at low speed.
        const strength = (blur - .12) / .88;
        const energy = 1 + .32 * v.fx.pressure + .28 * v.fx.surge + .22 * rush.sprint;
        this.#blur.draw(this.#renderer, cam, Math.min(1, strength * energy));
      }
      if (v.fx.burst && !this.#helmet) {
        tmp.copy(this.#bike.root.position);
        tmp.y -= b.tuning.wheelRadius + b.tuning.wheelDrop;
        tmp.project(cam);
        v.fx.strikeX = (tmp.x * .5 + .5) * v.W;
        v.fx.strikeY = (.5 - tmp.y * .5) * v.H;
      }
    }

    // In the chase view all three labels stack directly over the next lip.
    this.labels.length = 0;
    if (run.rush && (!this.#customCamera || this.#helmet || v.film)) return;
    for (const [i, r] of run.rivals.entries()) {
      const p = this.#rivals[i]!.root.position;
      const s = tmp.set(p.x, p.y + 1.5, p.z).project(cam);
      if (s.z < 1) this.labels.push({ text: r.name, hue: r.hue, x: (s.x * 0.5 + 0.5) * v.W, y: (-s.y * 0.5 + 0.5) * v.H });
    }
  }

  #particles(v: View): void {
    const mesh = this.#dust;
    if (!mesh || !this.#course) return;
    const plan = this.#course.plan;
    const rush = v.run.rush;
    const mood = v.run.condition;
    const behind = rush && !this.#customCamera && !v.film ? v.run.bike.x - 2.8 : -Infinity;
    let n = 0;
    for (const p of v.fx.particles) {
      if (p.x < behind) continue;
      const pose = plan.at(p.x);
      const k = p.age / p.life;
      const small = p.kind === 'grit' || p.kind === 'mote';
      const dust = rush && p.kind === 'dust';
      const s = p.size * (small ? 2 : dust && mood === 'rain' ? 0.45 : 1 + 1.6 * k) * (1 - k * k);
      const lateral = rush ? p.offset : p.offset + (((p.life * 1000) % 1) - 0.5) * 1.4;
      const y = p.y + (rush && p.offset ? bankRise(p.x, plan.turn(p.x), p.offset, this.#course.trail) : 0);
      particleMatrix.makeScale(s, s, s).setPosition(pose.x - Math.sin(pose.h) * lateral, y, pose.z + Math.cos(pose.h) * lateral);
      mesh.setMatrixAt(n, particleMatrix);
      mesh.setColorAt(n, dust && mood === 'golden' ? amberDust : dust && mood === 'rain' ? wetDirt :
        dust && (mood === 'dusk' || mood === 'night') ? moonDust : dustTints[p.kind]);
      n++;
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  /** Rival names, over the 3D view. */
  drawLabels(ctx: CanvasRenderingContext2D): void {
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#fffdf4db';
    for (const l of this.labels) {
      ctx.fillStyle = `hsl(${l.hue} 50% 22%)`;
      ctx.strokeText(l.text, l.x, l.y);
      ctx.fillText(l.text, l.x, l.y);
    }
    ctx.lineWidth = 1;
  }
}

// Three culls a whole InstancedMesh at once, including in the sun's much smaller
// shadow frustum. Keep nearby trail sections together across all scatter passes.
function scatter<T>(sections: Map<number, T[]>, metres: number, item: T): void {
  const key = Math.floor(metres / 96);
  const section = sections.get(key);
  if (section) section.push(item);
  else sections.set(key, [item]);
}

function canyonBluff(x: number, d: number): number {
  const { smoothstep } = THREE.MathUtils;
  return smoothstep(x, CANYON_BLUFF.from, CANYON_BLUFF.from + 7) *
    (1 - smoothstep(x, CANYON_BLUFF.to - 6, CANYON_BLUFF.to)) *
    smoothstep(d, 4, 8.4) * (1 - smoothstep(d, 16, 27));
}

/** Everything that stands still: terrain, trail, decks, signs, trees. */
class Group3D {
  readonly group = new THREE.Group();
  readonly rushTrees: { x: number; d: number }[] = [];
  readonly clock?: (run: View['run'], time: number) => void;
  readonly #course: Course;
  readonly #crowds: readonly number[];
  readonly #sites: readonly Site[];
  readonly #cambers: WildSpan[];
  readonly #reach?: MountainBounds;
  readonly creekX?: number;
  readonly #barren: boolean;
  readonly #canyonReturn: boolean;
  readonly #plazaFinish: number;
  #night?: LightRace;

  lights(light: Condition, time: number, eye: THREE.Vector3): void {
    if (light === 'night') this.#night ??= nightRace(this.#course, this.group, this.at.bind(this), this.#crowds);
    this.#night?.(light === 'night', time, eye);
  }

  constructor(course: Course, air?: MountainAir) {
    this.#course = course;
    this.#canyonReturn = course.trail?.id === CANYON_RETURN.id;
    this.#plazaFinish = hasPlazaRideOut(course) ? course.ground.length - 5 : Infinity;
    const wild = course.trail?.wild;
    this.#cambers = wild?.obstacles.filter((o): o is WildSpan => o.kind === 'camber') ?? [];
    const material = new THREE.MeshStandardMaterial({
      map: course.trail?.downhill ? this.#dirtMap() : null, vertexColors: true, roughness: 1, flatShading: true, side: THREE.DoubleSide,
    });
    this.#barren = ['underground', 'quarry', 'avalanche', 'last-light'].includes(course.trail?.id ?? '');
    if (wild && course.trail?.track?.natural) {
      this.#reach = mountainBounds(course);
      this.group.add(mountainValley(course));
    }
    const metres = (x: number, d: number) => this.#atMetres(x, d, course.plan.turn(x));
    liftScenery(course, metres, textPlane, this.group, this.#plazaFinish);
    boardApproach(this.group, course, metres);
    // Extend the drawn ground, not the timed profile. Include the chase camera's look-ahead.
    const plaza = Number.isFinite(this.#plazaFinish);
    const terrainEnd = plaza ? this.#plazaFinish + LIFT_PLAZA_LAYOUT.end + 28 : course.ground.length;
    if (wild) {
      // Race village, random stones and decorative near trunks occupy the
      // shoulders on the short courses. Here every close trunk is physical.
      this.#crowds = [];
      this.#sites = [];
      for (const o of wild.obstacles) if (o.kind === 'tree') this.rushTrees.push(o);
      const update = wildScenery(course, this.group, metres, material,
        (a, b) => this.#terrain([], a, plaza && b >= course.ground.length ? terrainEnd : b), this.#reach);
      const wood = this.#deadwood([]);
      this.group.add(wood, ...this.#signs());
      air!.banks(course, this.at.bind(this), this.rushTrees, material, this.group);
      const print = tyreInk(material);
      const spray = tyreSpray(this.group, course, metres);
      const living = livingScenery(this.group, course, (x, d) => V(...metres(x, d)));
      this.clock = (run, time) => {
        update(run);
        print(run);
        living?.(run, time);
        spray(run, time);
      };
      return;
    }
    const trail = course.trail;
    const racing = trail?.downhill && !this.#canyonReturn;
    this.#crowds = racing ? spectatorAreas(course) : [];
    const lines = racing ? linesFor(trail, course.plan, course.event) : [];
    this.#sites = this.#barren || this.#canyonReturn ? [] : survey(course, this.#crowds, lines);
    this.creekX = this.#sites.find(s => s.kind === 'creek')?.x;
    const terrain = new THREE.Mesh(this.#terrain(lines, course.ground.xs[0]!, terrainEnd), material);
    terrain.receiveShadow = true;
    terrain.userData.inkNoHull = true;
    this.group.add(terrain);
    if (!this.#canyonReturn) this.group.add(...this.#decks(), ...this.#signs(), ...this.#flags(), ...this.#logs());
    this.group.add(...this.#rocks());
    if (!this.#barren) this.group.add(...this.#trees(air));
    // A repo lap's runs dressed for their repos' trail conditions (docs/TRAIL-CONDITIONS.md). Drawing only.
    if (!course.trail) conditionScenery(this.group, course, (x, d) => V(...this.at(x, d)), textPlane);
    if (air) {
      const at = this.at.bind(this);
      if (lines.length) this.group.add(lineScenery(course, lines, metres));
      if (course.activity?.kind === 'freeride') traverseScenery(course, metres, textPlane, this.group);
      if (course.activity?.blueprint) mountCustomScenery(this.group, course, metres);
      this.#furniture(metres);
      if (!this.#barren && !this.#canyonReturn) {
        this.group.add(undergrowth(course, at, looseEdge));
        if (this.rushTrees.length && !reducedMotion()) this.group.add(brush(course, this.rushTrees, metres));
      }
      const signature = signatureScenery(this.group, course, metres);
      const living = livingScenery(this.group, course, (x, d) => V(...metres(x, d)));
      if (course.activity?.kind === 'league') dressLeague(course, this.group);
      const spray = tyreSpray(this.group, course, metres, this.creekX);
      const scarps = this.#scarps();
      if (scarps) this.group.add(scarps);
      const village = this.#canyonReturn ? undefined : raceVillage(course, at, textPlane, this.group, this.#sites);
      air.banks(course, at, this.rushTrees, terrain.material, this.group);
      const print = tyreInk(terrain.material);
      this.clock = (run, time) => {
        village?.(run, time);
        print(run);
        signature?.(run, time);
        living?.(run, time);
        spray(run, time);
      };
    }
  }

  #reserved(x: number, d: number): boolean {
    if (x > this.#plazaFinish && Math.abs(d) < LIFT_PLAZA_LAYOUT.width + 6) return true;
    if (this.#canyonReturn) {
      if (d > 0 && d < 12) return x >= CANYON_OUTPOST_X - 8;
      return x >= CANYON_BLUFF.from && d < 0 && d > -4.5;
    }
    if (x > this.#course.ground.length - 46 && Math.abs(d) < 14) return true;
    for (const site of this.#sites) {
      const dx = Math.abs(site.x - x);
      if (site.kind === 'lift' ? dx < 4 || (d > 0 && d < 14 && dx < 32) :
          site.kind === 'creek' ? dx < 7 && Math.abs(d) < 9 : dx < 5 && d < 0 && d > -6) return true;
    }
    return (x < 54 && d > 0 && d < 8) || (x < 18 && d < 0 && d > -5) ||
      (Math.abs(d) < 4.5 && this.#crowds.some(cx => Math.abs(x - cx) < 15));
  }

  /** Props and ink use the terrain's unexpanded column offsets. */
  at(x: number, d: number): [number, number, number] {
    const k = this.#course.plan.turn(x);
    return this.#atMetres(x, this.#lat(x, d, k), k);
  }

  tyrePoint(out: THREE.Vector3, x: number, d: number): THREE.Vector3 {
    const [px, y, pz] = this.#atMetres(x, d, this.#course.plan.turn(x));
    return out.set(px, y, pz);
  }

  /** Tyre marks, roots and loose stones already have a physical offset. Don't widen them again. */
  #atMetres(x: number, d: number, k: number): [number, number, number] {
    const pose = this.#course.plan.at(x);
    return [pose.x - Math.sin(pose.h) * d, this.#side(x, d, pose, this.#course.ground.height(x), this.#bridged(x), k), pose.z + Math.cos(pose.h) * d];
  }

  #inWeave(x: number, margin = 0): boolean {
    return this.#course.trail?.id === A_LINE_RUSH.id && WEAVES.some(w => x >= w.x0 - margin && x <= w.x1 + margin);
  }

  /** Terrain height at profile distance x and lateral offset d (right is +), for the camera to stay above it. */
  heightAt(x: number, d: number): number {
    const k = this.#course.plan.turn(x);
    const metres = this.#course.trail?.wild ? d : this.#lat(x, d, k);
    return this.#side(x, metres, this.#course.plan.at(x), this.#course.ground.height(x), this.#bridged(x), k);
  }

  /** Inside a turn the offset lines cross at the centre of curvature and the mesh would fold: past 85% of the turn radius they bunch up instead. */
  #lat(x: number, d: number, k: number): number {
    if (this.#course.trail?.downhill) {
      // Remap the two material bands separately. The packed/loose seam and
      // the last bit of rideable shoulder are the two physical grip limits.
      const ad = Math.abs(d);
      const width = ridingWidth(k, d, x, this.#course.trail);
      const loose = shoulderWidth(x, d, this.#course.trail);
      d = Math.sign(d) * (ad <= edge ? ad * width / edge :
        ad <= looseEdge ? width + loose * (ad - edge) / RUSH.shoulder : width + loose + ad - looseEdge);
      if (this.#reach && ad > looseEdge) {
        // Compress only scenery, retaining detail at the edge of the cut.
        const space = Math.max(.05, this.#reach(x, d) - width - loose);
        const off = Math.min(16, ad - looseEdge);
        return Math.sign(d) * (width + loose + off / (1 + off * (1 / space - 1 / 16)));
      }
      if (this.#course.trail.wild && d * k > 0) {
        // Never compress the rideable strip to avoid a fold on the distant hillside.
        const lim = Math.max(width + loose, .85 / Math.abs(k));
        return Math.abs(d) <= lim ? d : Math.sign(d) * (lim + (Math.abs(d) - lim) * .03);
      }
    }
    if (d * k <= 0) return d;
    const lim = 0.85 / Math.abs(k);
    const ad = Math.abs(d);
    return ad <= lim ? d : Math.sign(d) * (lim + (ad - lim) * 0.03);
  }

  #plazaFlat(x: number, d: number): number {
    const { smoothstep } = THREE.MathUtils;
    return smoothstep(x - this.#plazaFinish, 0, 7) *
      (1 - smoothstep(Math.abs(d), LIFT_PLAZA_LAYOUT.width + 2, LIFT_PLAZA_LAYOUT.width + 9));
  }

  /** The ground height beside the route. Row quantities are passed in because the terrain builder has them already. */
  #side(x: number, d: number, pose: Pose, y0: number, yb: number, k: number, flat = x > this.#plazaFinish ? this.#plazaFlat(x, d) : 0): number {
    if (flat === 1) return y0;
    const native = this.#nativeSide(x, d, pose, y0, yb, k);
    return flat ? THREE.MathUtils.lerp(native, y0, flat) : native;
  }

  #nativeSide(x: number, d: number, pose: Pose, y0: number, yb: number, k: number): number {
    const ad = Math.abs(d);
    let y = y0;
    if (this.#course.trail?.downhill) {
      // The service road runs across the entire cut, not just under the tread.
      const trail = this.#course.trail;
      const canyon = this.#course.activity?.living?.descent && this.#course.ground.pits.some(p => x > p.x0 && x < p.x1);
      // The canyon cuts the whole hillside, with a ragged wall instead of a slot under the tread.
      if (canyon) return y0 + 1.6 * Math.sin(d * .9 + x * .6) + .8 * Math.sin(d * 2.3);
      const pit = trail.id === A_LINE_RUSH.id ? this.#course.ground.pits[0] : undefined;
      const road = pit && x >= pit.x0 && x <= pit.x1;
      if (road && ad <= 12) return y0;
      let wall = bankRise(x, k, d, trail);
      const relief = trail.track?.natural?.relief;
      if (relief) {
        const w = ridingWidth(k, d, x, trail) + shoulderWidth(x, d, trail);
        wall += reliefHeight(relief, x, THREE.MathUtils.clamp(d, -w, w));
      }
      for (const o of this.#cambers) {
        if (x >= o.x0 && x <= o.x1) wall += wildLift(o, x, THREE.MathUtils.clamp(d, o.d - o.half, o.d + o.half));
      }
      const off = ad - ridingWidth(k, d, x, trail) - shoulderWidth(x, d, trail);
      if (off <= 0) return y0 + wall;
      const fracture = Math.sin(x * 1.57 + d * 0.4) + 0.44 * Math.sin(x * 4.3 + d * 2.1);
      if (this.#reach) {
        const ledge = cliffSide(x, trail) * Math.sign(d);
        // World X points down the mountain. The uphill bank changes hands
        // as the trail doubles back; the surveyed cliff overrides the slope.
        const slope = Math.sin(pose.h) * Math.sign(d);
        const rise = ledge > 0 ? -Math.min(1, off / .52) * (11 + 1.8 * fracture) - off * .84 :
          ledge < 0 ? Math.min(1, off / 1.58) * (3.9 + .83 * fracture) + .12 * off :
          Math.min(off, 6) * (.48 * slope + .12 * fracture) + Math.min(1, off) * .34 * fracture - .37 * Math.max(0, off - 6);
        return yb + wall + rise;
      }
      // Cut the ravine outside the physical shoulder, never into the rideable line.
      const open = trail.id === 'talus-falls'
        ? THREE.MathUtils.smoothstep((this.#course.ground.line(x - 16) - this.#course.ground.line(x + 16)) / 32, .2, .48)
        : exposure(x, trail);
      let hillside = yb + wall * Math.max(0, 1 - off / 5) - Math.sign(d) * off * R3.fall
        + Math.min(1, off / 4) * Math.sin(x * 0.26 + d);
      if (d < 0) {
        // A ragged road cut, steepening to a buttress above the chutes.
        const cut = Math.min(1, off * 0.83);
        hillside += cut * (0.61 + fracture * 0.22 + open * (4.7 + fracture * 0.84));
      } else {
        // The lip falls almost vertically into a talus fan. Widen the
        // drainage farther downhill so the next bench doesn't wall it in.
        const bowl = Math.max(open, exposure(x - 13, trail), exposure(x + 13, trail));
        const depth = THREE.MathUtils.lerp(open, bowl, THREE.MathUtils.smoothstep(off, 0, 11));
        const cliff = Math.min(1, off / 1.25) * (14.5 + 1.55 * fracture);
        const apron = Math.min(17, off) * 1.45 + Math.min(1, off / 12) * Math.sin(x * 0.64 + d) * 3;
        // Leave a shelf beside the shoulder for the cascade.
        const shelf = trail.id === 'talus-falls' ? THREE.MathUtils.smoothstep(off, 5.5, 9) : 1;
        hillside -= depth * shelf * (cliff + apron);
      }
      if (this.#canyonReturn && d > 0) {
        const { smoothstep, lerp } = THREE.MathUtils;
        // Let the creek sit on a shallow shelf next to the tread, then let
        // the inside shoulder rise into the buttress that hides the lift.
        const creek = smoothstep(Math.min(x - CANYON_CREEK.from + 5, CANYON_CREEK.to + 4 - x), 0, 5);
        const bank = smoothstep(d, 4.2, 5.25) * (1 - smoothstep(d, 8.2, 10.4));
        hillside = lerp(hillside, yb + CANYON_CREEK.height - .22, creek * bank);
        hillside += canyonBluff(x, d) * (10.2 + .65 * fracture);
      }
      return road && ad < 24 ? THREE.MathUtils.lerp(y0, hillside, (ad - 12) / 12) : hillside;
    }
    if (ad > edge) {
      const off = ad - edge;
      const bank = Math.min(4, off) * R3.cut + Math.max(0, off - 4) * R3.fall;
      const ripple = Math.sin(x * 0.31 + d) * Math.cos(d * 0.27 + x * 0.11);
      y = yb - Math.sign(d) * bank + Math.min(1, off / 5) * (ripple + Math.sin(pose.h) * d * 0.08);
    }
    // Camber the dirt into the turn, banking away from the camera so the near edge
    // never rises across the wheels when looking along a steep face.
    if (d < 0) y += Math.max(-1, Math.min(1, k / R3.bankTurn)) * R3.bank * Math.min(ad, 5);
    return y;
  }

  /** Ground height with pits bridged (the terrain beside a gap does not drop). */
  #bridged(x: number): number {
    const g = this.#course.ground;
    const pit = g.pits.find((p) => x > p.x0 && x < p.x1);
    if (!pit) return g.height(x);
    const a = g.height(pit.x0);
    return a + ((g.height(pit.x1) - a) * (x - pit.x0)) / (pit.x1 - pit.x0);
  }

  /** Rush: bare sky at the start, road gap and last send; double cover after the third berm. */
  #cover(x: number): number {
    if (this.#barren) return 0;
    const { ground, trail } = this.#course;
    const { smoothstep } = THREE.MathUtils;
    if (x < 30) return smoothstep(x, 12, 30);
    for (const gap of ground.pits) {
      if (x < gap.x0) return 1 - smoothstep(x, gap.x0 - 26, gap.x0 - 12);
      if (x < gap.x1 + 30) return smoothstep(x, gap.x1 + 13, gap.x1 + 30);
    }
    const clearing = trail?.id === A_LINE_RUSH.id ? 630 : ground.length - 56;
    if (x > clearing) return 1 - smoothstep(x, clearing, clearing + 20);
    if (trail?.grade === 'green') return 1 - .82 * smoothstep(Math.cos(x * .046), -.4, .68);
    return 1 + tunnelShade(x, trail);
  }

  /** A repeating 8 × 16 m sheet of grit. Unexpanded offsets keep the duff just
   * outside the riding line even where the wall flares out. */
  #dirtMap(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 768;
    c.height = 1536;
    const ctx = c.getContext('2d')!;
    ctx.scale(96, 96);
    ctx.translate(4, 0);
    ctx.fillStyle = '#efe8da';
    ctx.fillRect(-4, 0, 8, 16);
    // Broken, scuffed edges rather than ruler-straight seams with the scree.
    for (const side of [-1, 1]) {
      for (let i = 0; i < 450; i++) {
        const s = side * (i + 0.7);
        const d = edge - 0.09 + 0.91 * rand(s);
        ctx.fillStyle = rand(s + 8) < 0.75 ? '#542e1d68' : '#ffffffb8';
        ctx.beginPath();
        ctx.ellipse(side * d, 16 * rand(s + 45), 0.02 + 0.1 * rand(s + 97), 0.04 + 0.17 * rand(s + 3), rand(s + 4) - 0.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    for (let i = 0; i < 12000; i++) {
      const x = rand(i) * 8 - 4;
      const y = rand(i + 13003) * 16;
      const size = 0.008 + rand(i + 24317) ** 3 * 0.048;
      ctx.fillStyle = i % 3 ? '#4b30238c' : '#ffffff';
      ctx.fillRect(x, y, size, size * (0.55 + rand(i + 61337)));
    }
    // Shallow rain scars: a bright broken lip beside a dark channel. Only
    // the ends of the cuts fan onto the packed tread.
    for (let i = 0; i < 95; i++) {
      const start = (i % 2 ? -1 : 1) * (0.68 + 1.65 * rand(i + 129));
      const y = rand(i + 312) * 16;
      const path = new Path2D();
      path.moveTo(start, y);
      for (let j = 1; j < 7; j++) {
        path.lineTo(start + Math.sign(start) * (j * 0.065 + 0.1 * rand(i * 7 + j)), y + j * 0.16);
      }
      ctx.lineWidth = 0.045;
      ctx.strokeStyle = '#fff6d4bb';
      ctx.stroke(path);
      ctx.translate(0.014, 0);
      ctx.strokeStyle = '#492b1b8c';
      ctx.stroke(path);
      ctx.translate(-0.014, 0);
    }
    // Fans of dropped needles, with a few swept into the loose shoulder.
    ctx.lineWidth = 0.013;
    for (let i = 0; i < 480; i++) {
      const x = (i % 2 ? 1 : -1) * (edge + 0.22 + 2.6 * rand(i));
      const y = rand(i + 2304) * 16;
      ctx.strokeStyle = i % 3 ? '#64351d' : '#ffbd69';
      ctx.beginPath();
      for (let j = 0; j < 8; j++) {
        const s = i * 17 + j;
        const a = i + 2 * rand(s), u = x + 0.24 * rand(s + 89) - 0.12, v = y + 0.3 * rand(s + 55);
        ctx.moveTo(u, v);
        ctx.lineTo(u + 0.15 * Math.cos(a), v + 0.15 * Math.sin(a));
      }
      ctx.stroke();
    }
    if (this.#course.activity?.season === 'autumn') {
      // Windrows of fallen leaves, with a few blowing across the centre.
      const leaves = ['#853311', '#e4560b', '#ffb818', '#fd7921'];
      for (let i = 0; i < 510; i++) {
        const d = (i % 2 ? -1 : 1) * (edge * .72 + rand(i + 77) ** 2 * 1.15 - (i % 13 ? 0 : .74));
        ctx.fillStyle = leaves[Math.floor(rand(i + 343) * leaves.length)]!;
        ctx.beginPath();
        ctx.ellipse(d, rand(i + 2) * 16, .043, .083, i * 3.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const map = new THREE.CanvasTexture(c);
    map.wrapS = THREE.MirroredRepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 4;
    return map;
  }

  #terrain(lines: readonly TrailLine[], start = this.#course.ground.xs[0]!, end = this.#course.ground.length) {
    const c = this.#course;
    const g = c.ground;
    const rush = !!c.trail?.downhill;
    const wild = c.trail?.wild;
    const mountain = this.#reach;
    const relief = c.trail?.track?.natural?.relief;
    const cols = relief ? reliefColumns : mountain ? mountainColumns : wild ? wildColumns : rush ? rushColumns : columns;
    const rollers = rush ? rollersFor(c.trail) : [];
    const branch = c.trail?.secret;
    // A straight pitch in the physics profile can turn in plan. Subdivide long
    // spans so the dirt follows the bike around bends instead of cutting across.
    const spanRows = (x0: number, x1: number) =>
      Math.ceil((x1 - x0) * (relief?.some(f => f.kind === 'rock' && x0 < f.x1 && x1 > f.x0) ? 5 : rush ? 2 : 1));
    const first = g.seg(start), last = g.seg(end) + (end > g.length ? 2 : 1);
    const station = (i: number) => i === first ? start : i === last ? end : g.xs[i]!;
    let rows = 1;
    for (let i = first + 1; i <= last; i++) rows += spanRows(station(i - 1), station(i));
    const pos = new Float32Array(rows * cols.length * 3);
    const col = new Float32Array(rows * cols.length * 3);
    const uv = rush ? new Float32Array(rows * cols.length * 2) : null;
    const lateral = rush ? new Float32Array(rows * cols.length) : null;
    const area = rush ? signaturePalette(c) ?? district(c) : null;
    const trail = area ? new THREE.Color(area.dirt) : srgb(0.09, 0.38, 0.5);
    const forest = new THREE.Color(area?.floor ?? '#456341');
    const dark = new THREE.Color(area?.shade ?? '#1c3835');
    const winter = c.activity?.season === 'winter';
    const leaves = c.activity?.season === 'autumn' ? .72 * (c.trail?.track?.width ?? edge) : Infinity;
    const snow = new THREE.Color('#e1eff6');
    const cut = new THREE.Color('#755335');
    const gold = new THREE.Color('#ffce46');
    const gravel = new THREE.Color('#d5824d');
    const granite = new THREE.Color('#746c65');
    const shale = new THREE.Color('#393f46');
    const chalk = new THREE.Color('#e6dbbe');
    const plate = new THREE.Color('#d9d2c4');
    const rubble = new THREE.Color('#6b625b');
    const hollow = new THREE.Color('#1d1512');
    const packed = new THREE.Color('#dbac71');
    const loam = new THREE.Color('#492a21');
    const valley = new THREE.Color('#789b9d');
    const feat = new THREE.Color();
    const tmpc = new THREE.Color();
    // Jumps under construction: darker, freshly dug dirt.
    const fresh = c.trail ? [] : freshDirt(c);
    const dugDirt = new THREE.Color('#5b3a24');
    const row = (i: number, x: number, height: number) => {
      const seed = wild ? Math.round(100 * x) : i;
      const pose = c.plan.at(x);
      const k = c.plan.turn(x);
      const yb = this.#bridged(x);
      const s = c.stretches.find((st) => x >= st.x0 && x < st.x1);
      const dug = fresh.some((f) => x >= f.x0 && x < f.x1);
      const inPit = g.pits.some((p) => x > p.x0 && x < p.x1);
      const f = c.features.find((ft) => x >= ft.x0 && x < ft.x1 && FEATURE_COLOR[ft.kind]);
      const rock = g.onRock(x);
      const reliefRock = onReliefRock(relief, x);
      const line = rush ? rutLine(x, c.trail) : 0;
      const trench = rush && treadAt(x, line, k, c.trail, c.event) === 'rut';
      const route = rush ? lines.find(l => x >= l.x0 - 4 && x <= l.x1) : undefined;
      const split = branch ? secretBlend(x, c.trail) : 0;
      // The close-spaced brake ripples and the big pumpable twins have very
      // different rhythms. Light the former from the actual local relief.
      const ridge = rush && treadAt(x, 0, k, c.trail, c.event) === 'bumps' ? height - (g.height(x - 0.8) + g.height(x + 0.8)) / 2 : 0;
      const pair = rollers.find(start => x >= start && x <= start + 12);
      const crest = pair === undefined ? Infinity : Math.abs((x - pair) % 6 - 3);
      // Paint two bands just before and at the bottom, not on the lip.
      const offset = rush && f?.lip !== undefined ? x - (f.x0 + TROUGH) : Infinity;
      const stripe = Math.abs(offset + 2) <= 0.25 || Math.abs(offset) <= 0.25;
      const tint = s ? srgb(s.view.hue / 360, 0.3, 0.3) : forest;
      const open = rush ? exposure(x, c.trail) : 0;
      const alpine = mountain ? alpineCover(c, x) : 0;
      const cover = rush ? this.#cover(x) * (1 - open) * (1 - alpine) : 0;
      const bend = rush ? Math.min(1, Math.abs(k) / R3.bankTurn) : 0;
      const plaza = x - this.#plazaFinish;
      const { stop } = LIFT_PLAZA_LAYOUT;
      const fadeRunout = plaza > stop ? THREE.MathUtils.smoothstep(plaza, stop, stop + 8) : 0;
      cols.forEach((d, j) => {
        const o = (i * cols.length + j) * 3;
        const ad = Math.abs(d);
        const onTrail = ad <= edge;
        const groove = !mountain && !trench && bend && d * k < 0 && ad > 0 && ad < edge && ad !== edge / 2 && (!wild || ad < edge - .05);
        const bottom = ad === lowRut || ad === highRut;
        // Scalloped lips and a dark bottom give the turn two distinct lines.
        // Keep both ends of the bank and the whole tyre contact model unchanged.
        const wander = groove ? bend * (0.065 * Math.sin(x * 0.46 + (ad < edge / 2 ? 0 : 2)) + 0.02 * Math.sin(x * 1.6)) : 0;
        let e: number;
        const rim = trench ? lowRut + 0.055 : 0;
        if (trench && ad <= rim) {
          // Carry the middle seven columns with the tyre slot.
          e = line + .62 * d;
        } else if (onTrail && (trench || (branch && split && d * branch.side > 0))) {
          // Follow the alternate 1 m ribbon even where it skirts a rut.
          // The rim of the slot and both physical edges stay put.
          const side = Math.sign(d);
          const inner = trench ? line * side + .62 * rim : 0;
          const width = ridingWidth(k, d, x, c.trail);
          let centre = THREE.MathUtils.lerp(inner, width, (highRut - rim) / (edge - rim));
          if (branch && side === branch.side) centre = THREE.MathUtils.lerp(centre, branch.offset + .5, split);
          e = side * (ad <= highRut ? THREE.MathUtils.lerp(inner, centre, (ad - rim) / (highRut - rim)) :
            THREE.MathUtils.lerp(centre, width, (ad - highRut) / (edge - highRut)));
        } else e = this.#lat(x, d + wander, k);
        const tread = rush && onTrail && !inPit ? treadAt(x, e, k, c.trail, c.event) : undefined;
        const flat = plaza > 0 ? this.#plazaFlat(x, e) : 0;
        let y = this.#side(x, e, pose, height, yb, k, flat);
        if (c.detour) {
          if (x > 620 && x < 656) {
            const cut = THREE.MathUtils.smoothstep(Math.min(x - 620, 656 - x) + .56 * Math.sin(e * 2), 0, 6);
            const fall = Math.max(0, Math.abs(e) - 12);
            y = THREE.MathUtils.lerp(y, height - 3.3 - fall * fall, cut);
          }
          if (inPit) y += (height - yb) * THREE.MathUtils.smoothstep(ad, looseEdge, looseEdge + .08);
        }
        if (mountain && ad === skirt) y -= 55;
        if (!wild) {
          const rough = 1 - flat;
          if (rough) {
            if (tread === 'rut') {
              const gap = Math.abs(e - line);
              y += (gap < 0.15 ? -0.067 + gap * 0.35 : 0.026 * rand(i + j)) * rough;
            } else if (tread === 'blown') y += (0.12 * rand(i * 37 + j) - 0.08) * rough;
            else if (groove) y += bend * (bottom ? -0.045 : 0.014) * (0.7 + 0.6 * rand(i + j)) * rough;
            if (rush && !inPit && ad > edge && ad < looseEdge) {
              y -= 0.11 * rand(i * 17 + j) * shoulderWidth(x, d, c.trail) / RUSH.shoulder * rough;
            }
          }
        }
        if (uv && lateral) {
          lateral[i * cols.length + j] = e;
          const u = (i * cols.length + j) * 2;
          // Keep grit at the same scale across the rough instead of
          // stretching the old 75 cm strip over six metres.
          uv[u] = .5 + (wild && !onTrail ? Math.sign(d) * (edge + Math.abs(e) - ridingWidth(k, d, x, c.trail)) : d) / 8;
          if (mountain && ad > looseEdge) uv[u] += Math.sign(d) * Math.abs(y - height) / 8;
          uv[u + 1] = x / 16;
        }
        const slot = route && transferSlot(route, x, e);
        if (slot) y -= 2.4;
        pos[o] = pose.x - Math.sin(pose.h) * e;
        pos[o + 1] = y;
        pos[o + 2] = pose.z + Math.cos(pose.h) * e;
        if (onTrail) tmpc.copy(trail).lerp(tint, 0.12);
        else if (rush && Math.abs(d) <= looseEdge) {
          if (wild) tmpc.copy(ad === looseEdge ? dark : forest).lerp(cut, .12 + .68 * rand(seed * 73 + j));
          else tmpc.copy(gravel).lerp(Math.abs(d) === looseEdge ? dark : cut, 0.3 + 0.52 * rand(i * 73 + j));
        } else if (Math.abs(d) <= shoulder) tmpc.copy(cut);
        else tmpc.copy(forest).lerp(dark, Math.min(1, (Math.abs(d) - shoulder) / 28 + 0.15 * (1 + Math.sin(x * 0.37 + j))));
        if (onTrail && f && !mountain) tmpc.lerp(feat.set(FEATURE_COLOR[f.kind]!), 0.7);
        if (dug && ad <= shoulder) tmpc.lerp(dugDirt, 0.55);
        if (inPit && (onTrail || (rush && ad <= 12))) tmpc.set('#2e2419');
        if (rock) {
          if (onTrail && !rush) tmpc.set('#8e8b86');
          else if (Math.abs(d) < 14 && (!rush || Math.abs(d) > looseEdge)) tmpc.lerp(feat.set('#7d7a76'), 0.6);
        }
        if (mountain && ad > looseEdge) {
          // Change from snowy talus to mossy rock and duff below timberline.
          const bed = Math.sin(x * .8 + y * 2.8) + .65 * Math.sin(x * 2.12 - y * 1.34);
          const stone = THREE.MathUtils.smoothstep(bed, -.9, .88);
          tmpc.copy(forest).lerp(feat.copy(granite).lerp(shale, stone), Math.max(open, alpine, .19 + .37 * stone));
          const ice = THREE.MathUtils.smoothstep(bed + .18 * ad + .51 * Math.sin(.27 * x), .4, 1.7);
          tmpc.lerp(snow, winter ? .82 : ice * THREE.MathUtils.smoothstep(alpine, .59, .99) * (open ? .38 : .95));
          if (ad === skirt) tmpc.copy(valley).multiplyScalar(.56);
        } else if (rush && ad > looseEdge && !inPit) {
          // Slanted beds of rock, cooler and hazier on the distant side
          // of the drainage. Keep the packed edge a clean warm silhouette.
          const layers = Math.sin(0.93 * x + y * 3.1) + 0.5 * Math.sin(x * 2.1 - y * 1.4);
          if (ad < 9) {
            const bare = d < 0 ? Math.min(1, open + 0.56 * Math.max(0, 1 - (ad - 3) / 4)) :
              this.#canyonReturn ? canyonBluff(x, e) : open;
            tmpc.lerp(feat.copy(granite).lerp(shale, THREE.MathUtils.smoothstep(layers, -0.74, 0.9)), bare);
          }
          if (d > 4) tmpc.lerp(valley, open * THREE.MathUtils.smoothstep(d, 4, 32) * 0.8);
          if (winter || (area?.alpine && ad > 3 && layers + Math.sin(.14 * x) + .055 * ad > 1.15)) {
            tmpc.lerp(snow, winter ? .62 + .28 * Math.cos(layers) : ad > 6 ? .95 : .62);
          }
        }
        if (tread) {
          // Read from the same contact patch as the tyre, underneath the
          // repeating grit and canopy shadow. Vertex colours survive ink mode.
          switch (tread) {
            case 'hardpack':
              if (mountain) {
                const worn = Math.abs(d - .17 * Math.sin(.41 * x) - .08 * Math.sin(1.42 * x));
                tmpc.lerp(packed, .27 * alpine + .26 * (1 - THREE.MathUtils.smoothstep(worn, .1, .65)));
                tmpc.lerp(loam, THREE.MathUtils.smoothstep(ad, .52, edge) * (.34 + .48 * rand(seed + j)));
              } else if (groove) tmpc.multiplyScalar(1 + bend * (bottom ? -0.72 : 0.27));
              else if (bend && ad < edge / 2) tmpc.lerp(packed, bend * 0.55);
              break;
            case 'bumps':
              tmpc.copy(cut).lerp(packed, THREE.MathUtils.smoothstep(ridge, -0.04, 0.05));
              break;
            case 'marbles':
              if (mountain) tmpc.copy(granite).lerp(chalk, .14 + .68 * rand(seed * 17 + j));
              else tmpc.copy(gravel).lerp(chalk, 0.12 + 0.36 * rand(i * 17 + j));
              break;
            case 'roots':
              tmpc.copy(loam);
              break;
            case 'rut':
              tmpc.copy(loam).lerp(packed, THREE.MathUtils.smoothstep(Math.abs(e - line), 0.11, 0.19));
              break;
            case 'slab': {
              // Fractured blue-grey plates with pale quartz on the broken edges.
              const joint = Math.sin(x * 1.8 + e * 1.1 + 0.21 * Math.sin(e * 8 + x));
              if (reliefRock) {
                tmpc.copy(rubble).lerp(shale, .2 + .2 * joint);
                // Chalk from just before the lip to the foot of the drop.
                if (relief!.some(f => f.kind === 'ledge' && x <= f.x1 && x >= f.x1 - .12 * (f.x1 - f.x0) - .35 && Math.abs(e - f.d) <= f.half)) tmpc.lerp(chalk, .75);
              } else tmpc.copy(granite).lerp(shale, 0.4 + 0.48 * joint).lerp(chalk, Math.max(0, -joint - 0.67) * 1.8);
              break;
            }
            case 'granite':
              tmpc.copy(plate);
              break;
            case 'blown':
              if (reliefRock) tmpc.copy(hollow);
              else tmpc.copy(loam).lerp(gravel, mountain ? .14 + .58 * rand(seed * 37 + j) ** 2 : .68 * rand(i * 37 + j) ** 3);
              break;
          }
          if (pair !== undefined) {
            // Polished crowns, scooped dark troughs. Keep loose patches legible.
            tmpc.multiplyScalar(0.53 + 0.9 * (1 - THREE.MathUtils.smoothstep(crest, 0, 2.8)));
            if (crest < 0.48) tmpc.lerp(chalk, 0.5 * (1 - crest / 0.48));
          }
        }
        if (branch && split && onTrail && d * branch.side > 0) {
          if (ad === edge / 2) tmpc.lerp(forest, split);
          else if (ad > edge / 2) tmpc.lerp(ad === highRut ? cut : packed, 0.88 * split);
        }
        if (route && onLine(route, e) && route.kind !== 'storm') {
          // A worn entry fans into the fork; matching chalk on the two
          // downsides shows which crowns are reachable from the first lip.
          const fade = THREE.MathUtils.smoothstep(x, route.x0 - 4, route.x0);
          if (slot) tmpc.copy(loam).multiplyScalar(.37);
          else if (route.kind === 'triple' && x >= route.lip + 5) {
            const dx = Math.min(Math.abs(x - route.lip - 6), Math.abs(x - route.lip - 12));
            tmpc.lerp(dx < .47 ? chalk : packed, dx < .47 ? .9 : .46);
          } else if (route.kind === 'transfer' && Math.abs(x - route.lip - 8) < .6) tmpc.copy(chalk);
          else tmpc.lerp(packed, fade * .75);
        }
        if (onTrail && !inPit && Math.abs(e) > leaves && tread !== 'granite') tmpc.lerp(feat.setHex(0xe86a11), .25 + .55 * rand(i * 21 + j));
        if (winter && onTrail && !inPit) tmpc.lerp(snow, .15 + .33 * rand(i * 11 + j));
        if (onTrail && stripe) tmpc.copy(gold);
        if (c.detour && onTrail && e > .62) {
          for (const fork of FORKS) {
            const dx = fork.x0 - x;
            if (dx >= 0 && dx <= 18 && (dx < .7 || e < .83 || (dx + e) % 4 < .74)) tmpc.setHex(0x35f4dc);
          }
        }
        // End the racing stripe where the two packed plaza paths split.
        if (fadeRunout && ad <= looseEdge) tmpc.lerp(forest, fadeRunout);
        // Painted after the tread so a boulder never passes for a line.
        if (reliefRock && onBoulder(relief, x, d)) tmpc.copy(chalk).lerp(shale, .25 * rand(i * 13 + j));
        if (rush && !(onTrail && (stripe || reliefRock))) {
          // Broken patches of cool canopy shade are baked into the dirt; the
          // actual firs cast sharper moving-edged shadows on top.
          const light = Math.sin(x * 1.53 + d * 2.2) + Math.sin(x * 0.69 - d * 1.4) + 0.6 * Math.sin(x * 4.5 + d * 4);
          const beam = THREE.MathUtils.smoothstep(Math.sin(x * 0.41 + d * 0.62) + 0.28 * light, 0.54, 1.05);
          const shade = cover * (0.41 - 0.34 * beam);
          tmpc.r *= 1.18 - shade + 0.29 * beam;
          tmpc.g *= 1.15 - 0.86 * shade + 0.13 * beam;
          tmpc.b *= 1.12 - 0.48 * shade;
        }
        if (wild && ad === edge) tmpc.multiplyScalar(mountain ? .72 : .32);
        const jitter = tread === 'granite' ? .98 + .04 * rand(seed * 31 + j) : mountain ? .8 + .4 * rand(seed * 31 + j) : .94 + rand(seed * 31 + j) * .12;
        col[o] = tmpc.r * jitter;
        col[o + 1] = tmpc.g * jitter;
        col[o + 2] = tmpc.b * jitter;
      });
    };
    let r = 0;
    row(r++, start, g.height(start));
    for (let i = first + 1; i <= last; i++) {
      const x0 = station(i - 1);
      const dx = station(i) - x0;
      if (!dx) continue;
      const count = spanRows(x0, station(i));
      for (let j = 1; j < count; j++) {
        const x = x0 + dx * j / count;
        row(r++, x, g.height(x));
      }
      row(r++, station(i), i === last ? g.height(end) : g.ys[i]!);
    }
    const index = new Uint32Array((rows - 1) * (cols.length - 1) * 6);
    let n = 0;
    for (let r = 0; r < rows - 1; r++) {
      for (let j = 0; j < cols.length - 1; j++) {
        const a = r * cols.length + j;
        const b = a + 1;
        const cc = a + cols.length;
        const dd = cc + 1;
        index[n++] = a;
        index[n++] = cc;
        index[n++] = b;
        index[n++] = b;
        index[n++] = cc;
        index[n++] = dd;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    geo.computeVertexNormals();
    if (uv) geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (lateral) geo.setAttribute('lateral', new THREE.BufferAttribute(lateral, 1));
    return geo;
  }

  /** One two-sided strip for every rail and skinny, following the physical
   * offset and the rideable ramp at either end rather than the terrain UV. */
  #furniture(at: (x: number, d: number) => [number, number, number]) {
    const items = furniture(this.#course);
    if (!items.length) return;
    const pos: number[] = [], colors: number[] = [], index: number[] = [];
    const paint = new THREE.Color();
    for (const { x0, x1, d, kind } of items) {
      const rail = kind === 'rail';
      const half = rail ? .07 : .25;
      const n = Math.ceil((x1 - x0) * 4);
      for (let i = 0; i <= n; i++) {
        const x = THREE.MathUtils.lerp(x0, x1, i / n);
        const end = Math.min(x - x0, x1 - x);
        const up = .18 * Math.min(1, end);
        const top = end < 1 ? 0xffce31 : rail ? 0xc8eded : i % 3 ? 0xc3814c : 0x985a34;
        const base = pos.length / 3;
        for (const side of [-1, 1]) {
          const p = at(x, d + side * half);
          for (let j = 0; j < 2; j++) {
            const above = side < 0 ? j : 1 - j;
            pos.push(p[0], p[1] + (above ? up : -.09), p[2]);
            paint.setHex(above ? top : 0x322634);
            colors.push(paint.r, paint.g, paint.b);
          }
        }
        if (i) for (let j = base; j < base + 3; j++) index.push(j - 4, j, j + 1, j + 1, j - 3, j - 4);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(index);
    geo.computeVertexNormals();
    const batch = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }));
    batch.castShadow = batch.receiveShadow = true;
    batch.userData.inkNoHull = true;
    this.group.add(batch);
  }

  /** Plank decks (skinnies, bridges, wallride walls) on posts. A wall is a darker, wider deck: the 2D sim has no side wall to show. */
  #decks(): THREE.Object3D[] {
    const c = this.#course;
    const out: THREE.Object3D[] = [];
    const wood = new THREE.MeshStandardMaterial({ color: '#b98b52', roughness: 0.9, flatShading: true, side: THREE.DoubleSide });
    const wallWood = new THREE.MeshStandardMaterial({ color: '#8a5a2b', roughness: 0.9, flatShading: true, side: THREE.DoubleSide });
    const postMat = new THREE.MeshStandardMaterial({ color: '#6b4a2a', roughness: 1, flatShading: true });
    const posts: THREE.Matrix4[] = [];
    for (const deck of c.ground.decks) {
      const n = deck.xs.length;
      const w = deck.wall ? 1.4 : 1;
      const section: [number, number][] = [[-w, -0.35], [-w, 0], [w, 0], [w, -0.35]];
      const pos = new Float32Array(n * 4 * 3);
      deck.xs.forEach((x, i) => {
        const pose = c.plan.at(x);
        section.forEach(([d, dy], j) => {
          pos.set([pose.x - Math.sin(pose.h) * d, deck.ys[i]! + dy, pose.z + Math.cos(pose.h) * d], (i * 4 + j) * 3);
        });
      });
      const index: number[] = [];
      for (let r = 0; r < n - 1; r++) for (let j = 0; j < 3; j++) {
        const a = r * 4 + j;
        index.push(a, a + 4, a + 1, a + 1, a + 4, a + 5);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setIndex(index);
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, deck.wall ? wallWood : wood);
      m.castShadow = m.receiveShadow = true;
      m.userData.inkNoHull = true;
      out.push(m);
      if (c.trail?.id === 'cathedral') continue;
      for (let x = deck.xs[0]! + 1; x < deck.xs[n - 1]!; x += 2.2) {
        const i = deck.xs.findIndex((px) => px >= x);
        if (i < 0) break;
        const pose = c.plan.at(deck.xs[i]!);
        const ground = c.ground.height(deck.xs[i]!);
        const h = deck.ys[i]! - 0.35 - ground;
        if (h <= 0.05) continue;
        for (const d of [-0.85, 0.85]) {
          posts.push(new THREE.Matrix4().compose(V(pose.x - Math.sin(pose.h) * d, ground + h / 2, pose.z + Math.cos(pose.h) * d), new THREE.Quaternion(), V(0.1, h, 0.1)));
        }
      }
    }
    if (posts.length) {
      const inst = new THREE.InstancedMesh(CYL, postMat, posts.length);
      posts.forEach((m, i) => inst.setMatrixAt(i, m));
      inst.castShadow = true;
      out.push(inst);
    }
    return out;
  }

  /** Log cylinders on each bump of a logs feature (the profile's bumps are the collision; these are what they look like). */
  #logs(): THREE.Object3D[] {
    const g = this.#course.ground;
    const mat = new THREE.MeshStandardMaterial({ color: '#4a321c', roughness: 1, flatShading: true });
    const out: THREE.Object3D[] = [];
    for (const f of this.#course.features) {
      if (f.kind !== 'logs') continue;
      let last = -Infinity;
      for (let i = g.seg(f.x0) + 4; i < g.xs.length - 4 && g.xs[i]! < f.x1; i++) {
        const x = g.xs[i]!;
        const bump = g.ys[i]! - (g.ys[i - 4]! + g.ys[i + 4]!) / 2;
        if (bump < 0.08 || g.ys[i]! < g.ys[i - 1]! || g.ys[i]! < g.ys[i + 1]! || x - last < 3) continue;
        last = x;
        const pose = this.#course.plan.at(x);
        const m = new THREE.Mesh(CYL, mat);
        m.scale.set(0.3, 5, 0.3);
        m.position.set(pose.x, g.ys[i]! - 0.12, pose.z);
        m.rotation.order = 'YXZ';
        m.rotation.set(Math.PI / 2, -pose.h, 0);
        m.castShadow = m.receiveShadow = true;
        out.push(m);
      }
    }
    return out;
  }

  /** Feature signs and a billboard per repo, on the right of the route, facing the rider. */
  #signs(): THREE.Object3D[] {
    const c = this.#course;
    const out: THREE.Object3D[] = [];
    const post = new THREE.MeshStandardMaterial({ color: '#3a2a1a', roughness: 1 });
    const at = (x: number, d: number, up: number, plane: THREE.Mesh, poleTo: number): void => {
      const pose = c.plan.at(x);
      const base = racing ? V(...this.at(x, d)) : V(pose.x - Math.sin(pose.h) * d,
        this.#side(x, d, pose, c.ground.height(x), this.#bridged(x), 0), pose.z + Math.cos(pose.h) * d);
      // Stand the board proud of the post so its lettering isn't split by the mast.
      plane.position.copy(base);
      plane.position.y += up;
      if (!racing) plane.position.add(V(-Math.sin(pose.h) * 0.14, 0, Math.cos(pose.h) * 0.14));
      plane.rotation.y = -pose.h - (racing ? Math.PI / 2 : 0);
      if (racing) plane.position.add(V(-0.18 * Math.cos(pose.h), 0, -0.18 * Math.sin(pose.h)));
      const pole = new THREE.Mesh(CYL, post);
      pole.scale.set(0.07, poleTo, 0.07);
      pole.position.copy(base).add(V(0, poleTo / 2, 0));
      pole.castShadow = true;
      out.push(plane, pole);
    };
    const racing = c.trail?.downhill;
    if (racing) {
      // Read direction from the seeded plan, not a fixed left/right sequence.
      // Through linked corners, one small board on each outside wall is
      // enough. Don't put the next turn's advance board in the same sightline.
      const boards = new Map<number, THREE.Mesh>();
      const natural = c.trail?.track?.natural;
      if (c.detour) for (const fork of FORKS) {
        const board = textPlane(2.35, .96, (ctx, w, h) => {
          ctx.fillStyle = '#162937';
          ctx.fillRect(0, 0, w, h);
          ctx.font = `900 ${h * .31}px system-ui`;
          ctx.fillStyle = '#ffcd67';
          ctx.fillText(`↑ ${fork.direct.toUpperCase()}`, w * .06, h * .39);
          ctx.fillStyle = '#53eee1';
          ctx.fillText(`↗ ${fork.name.toUpperCase()}`, w * .06, h * .84);
        });
        at(fork.x0 - 13, 3.45, 2.1, board, 2);
      }
      const warnings = new Map<string, THREE.Mesh>();
      const warn = (x: number, side: number, label: 'BRAKE' | 'CLIFF') => {
        const key = label + side;
        const board = warnings.get(key) ?? textPlane(1.23, .71, (ctx, w, h) => {
          ctx.fillStyle = '#271f1a';
          ctx.fillRect(0, 0, w, h);
          ctx.fillStyle = label === 'BRAKE' ? '#ffbc37' : '#ff6429';
          ctx.fillRect(9, 9, w - 18, h - 18);
          ctx.fillStyle = ctx.strokeStyle = '#241e1a';
          ctx.textAlign = 'center';
          ctx.font = `900 ${h * .31}px system-ui`;
          ctx.fillText(label, w / 2, h * .89);
          ctx.translate(w / 2, h * .27);
          ctx.scale(side, 1);
          ctx.lineWidth = h * .072;
          ctx.beginPath();
          if (label === 'BRAKE') {
            // The board is on the outside; show the hook back the other way.
            ctx.moveTo(.15 * w, .22 * h);
            ctx.lineTo(.15 * w, .01 * h);
            ctx.bezierCurveTo(.15 * w, -.2 * h, -.11 * w, -.2 * h, -.11 * w, .01 * h);
          } else {
            ctx.moveTo(.21 * w, -.14 * h);
            ctx.lineTo(.21 * w, .01 * h);
            ctx.moveTo(-.28 * w, .01 * h);
            ctx.lineTo(.04 * w, .01 * h);
            ctx.lineTo(.04 * w, .25 * h);
          }
          ctx.stroke();
          const tip = label === 'BRAKE' ? -.11 * w : .21 * w;
          ctx.beginPath();
          ctx.moveTo(tip - .125 * w, 0);
          ctx.lineTo(tip + .125 * w, 0);
          ctx.lineTo(tip, .24 * h);
          ctx.fill();
        });
        warnings.set(key, board);
        at(x, side * (looseEdge - .04), 1.38, board.clone(), 1.48);
      };
      if (natural) for (const cut of natural.traverses) {
        if (!c.detour || cut.side < 0) warn(cut.x0 - 7, cut.side, 'CLIFF');
      }
      for (const turn of c.plan.turns) {
        if (natural && !isHairpin(turn)) continue;
        const dir = Math.sign(turn.to - turn.from);
        const board = boards.get(dir) ?? textPlane(1.75, 0.93, (ctx, w, h) => {
          ctx.fillStyle = '#152e33';
          ctx.fillRect(0, 0, w, h);
          ctx.fillStyle = '#ffad36';
          ctx.fillRect(10, 10, w - 20, h - 20);
          ctx.translate(w / 2, h / 2);
          ctx.scale(dir, 1);
          ctx.strokeStyle = '#152e33';
          ctx.lineWidth = h * 0.21;
          for (const x of [-0.28 * w, 0.04 * w]) {
            ctx.beginPath();
            ctx.moveTo(x, -0.31 * h);
            ctx.lineTo(x + 0.2 * w, 0);
            ctx.lineTo(x, 0.31 * h);
            ctx.stroke();
          }
        });
        boards.set(dir, board);
        const apex = turn.x0 + 0.45 * (turn.x1 - turn.x0);
        if (natural) {
          warn(turn.x0 - 11, -dir, 'BRAKE');
          const marker = board.clone();
          marker.scale.setScalar(.46);
          at(apex, -dir * looseEdge, .72, marker, .82);
          continue;
        }
        const linked = this.#inWeave(apex);
        const d = -dir * (looseEdge + (linked ? 0.55 : 1));
        if (!linked && !this.#inWeave(turn.x0 - 8) && !this.#reserved(turn.x0 - 8, d)) at(turn.x0 - 8, d, 1.6, board.clone(), 1.8);
        const marker = board.clone();
        if (linked) marker.scale.setScalar(0.62);
        if (!this.#reserved(apex, d) || apex > 54) at(apex, d, 1.2, marker, 1.4);
      }
      if (c.activity?.kind === 'freeride') return out;
      const branch = c.trail?.secret;
      if (branch) {
        const blaze = textPlane(1.35, 0.48, (ctx, w, h) => {
          ctx.fillStyle = '#214334';
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = ctx.fillStyle = '#ffe093';
          ctx.lineWidth = 8;
          ctx.strokeRect(9, 9, w - 18, h - 18);
          ctx.textAlign = 'center';
          ctx.font = `bold ${h * 0.45}px system-ui`;
          ctx.fillText(branch.name, w / 2, h * 0.66, w * 0.88);
        });
        at(branch.x0 - 5, branch.side * (looseEdge + 0.3), 1.05, blaze, 1.25);
      }
      for (const side of [-1, 1]) {
        const finish = textPlane(2.4, 1.2, (ctx, w, h) => {
          for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) {
            ctx.fillStyle = (i + j) % 2 ? '#152e33' : '#fff';
            ctx.fillRect(i * w / 8, j * h / 4, w / 8, h / 4);
          }
        });
        if (natural) finish.scale.setScalar(.62);
        at(c.ground.length - 5, side * (natural ? looseEdge : 3.8), 3, finish, 3.6);
      }
    }
    for (const f of c.features) {
      if (racing && f.kind === 'whoops') {
        const marker = textPlane(3.2, 1, (ctx, w, h) => {
          ctx.fillStyle = '#ffab43';
          ctx.fillRect(0, 0, w, h);
          ctx.fillStyle = '#152e33';
          ctx.font = `900 ${h * 0.48}px system-ui`;
          ctx.textAlign = 'center';
          ctx.fillText('CLEAR', w / 2, h * 0.67);
        });
        at(f.x1, -3, 2, marker, 2.5);
      }
      const label = LABEL[f.kind];
      if (!label || racing) continue;
      const sign = textPlane(4.4, 1.5, (ctx, w, h) => {
        ctx.fillStyle = label[1];
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#fff';
        ctx.font = `700 ${Math.round(h * 0.55)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label[0], w / 2, h / 2, w * 0.94);
      });
      at(f.x0 - 4, -4.6, 2.6, sign, 3.3);
    }
    if (racing) return out;
    for (const s of c.stretches) {
      const board = textPlane(11, 3.8, (ctx, w, h) => {
        ctx.fillStyle = 'rgba(255,255,255,0.93)';
        ctx.fillRect(0, 0, w, h);
        const wide = s.rating === 'double-black' || s.rating === 'pro';
        ratingMark(ctx, s.rating, h * 0.4, h * 0.42, h * (wide ? 0.15 : 0.2));
        const nameX = wide ? h * 1.05 : h * 0.8;
        ctx.fillStyle = `hsl(${s.view.hue} 50% 25%)`;
        ctx.font = `700 ${Math.round(h * 0.34)}px system-ui, sans-serif`;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillText(s.view.name, nameX, h * 0.36, w - nameX - h * 0.2);
        ctx.fillStyle = '#333';
        ctx.font = `${Math.round(h * 0.17)}px system-ui, sans-serif`;
        ctx.fillText(signText(s), h * 0.8, h * 0.75, w - h);
      });
      at(s.x0, -8.5, 6.2, board, 7.2);
    }
    return out;
  }

  /** Jointed basalt above the cut and broken pillars receding below it.
   * One batch, with a common grain running down each reach of the face. */
  #scarps(): THREE.InstancedMesh | null {
    const c = this.#course;
    const outcrops: number[] = [];
    for (let x = 0; x < c.ground.length; x += 1.4) if (exposure(x, c.trail)) outcrops.push(x);
    if (!outcrops.length) return null;
    const stone = new THREE.DodecahedronGeometry(1, 0);
    const mesh = new THREE.InstancedMesh(stone, new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), outcrops.length * 2);
    const part = new THREE.Object3D();
    const basalt = new THREE.Color('#41404a'), silver = new THREE.Color('#aca394');
    const tint = new THREE.Color();
    let n = 0;
    for (const x of outcrops) {
      const open = exposure(x, c.trail);
      const h = c.plan.at(x).h;
      const joint = 0.18 * Math.sin(x * 0.35);
      for (const side of [-1, 1]) {
        const below = side > 0;
        const q = rand(x * 4.3 + side);
        const d = below ? 4.2 + 5 * q : -3.08 - 0.66 * q;
        part.position.set(...this.at(x, d));
        part.position.y -= below ? 0 : 1.9 * open;
        part.rotation.set(below ? -0.15 : 0.09, -h + 0.22 * q, joint - 0.21, 'YXZ');
        part.scale.set(1 + q * 0.8, open * (below ? 3.2 + 6 * q : 3.6 + 1.9 * q), below ? 1.3 + q : 0.86 + q * 0.42);
        part.updateMatrix();
        mesh.setMatrixAt(n, part.matrix);
        mesh.setColorAt(n++, tint.copy(basalt).lerp(silver, rand(x * 7.3 + side) * (below ? 0.29 : 0.66)));
      }
    }
    mesh.receiveShadow = true;
    mesh.userData.inkNoHull = true;
    return mesh;
  }

  /** Granite outcrops at the cut, smaller loose stones on the downhill shoulder. */
  #rocks(): THREE.Object3D[] {
    const c = this.#course;
    const at = new Map<number, { x: number; y: number; z: number; s: number; q: number; clod?: boolean; grit?: boolean }[]>();
    const rush = !!c.trail?.downhill;
    const gaps = rush ? c.ground.pits : [];
    if (rush) {
      // A broken scatter across the actual loose line, plus chunks kicked up
      // between the clean inside cut and the high line on a torn-up bank.
      for (let x = 0; x < c.ground.length; x += 0.24) {
        if (gaps.some(p => x >= p.x0 && x <= p.x1)) continue;
        const k = c.plan.turn(x);
        for (const side of [-1, 1]) {
          const q = rand(x * 17 + side);
          const d = side * q * ridingWidth(k, side, x, c.trail);
          const tread = treadAt(x, d, k, c.trail, c.event);
          if (tread !== 'marbles' && tread !== 'blown') continue;
          const clod = tread === 'blown';
          const s = (clod ? 0.055 : 0.025) + rand(x * 51 + side) ** 2 * (clod ? 0.085 : 0.047);
          const [wx, y, z] = this.#atMetres(x, d, k);
          scatter(at, x, { x: wx, y: y - 0.36 * s, z, s, q: rand(x * 8 - side), clod, grit: true });
        }
      }
      // Broken flecks of scree inside the washout line, in the existing rock batch.
      for (let x = 0; x < c.ground.length; x += 0.52) {
        if (gaps.some(p => x > p.x0 - 1 && x < p.x1 + 1)) continue;
        const q = rand(x * 23);
        const d = edge + 0.12 + (RUSH.shoulder - 0.2) * rand(x * 9.2);
        const [wx, y, z] = this.at(x, q < 0.5 ? d : -d);
        scatter(at, x, { x: wx, y: y - 0.055, z, s: 0.035 + 0.066 * rand(x * 71), q, grit: true });
      }
    }
    for (let x = 0; x < c.ground.length; x += 1.9) {
      if (gaps.some(p => x > p.x0 - 2 && x < p.x1 + 2)) continue;
      const q = rand(x * 5.87);
      const side = q < 0.47 ? 1 : -1;
      if (rush && this.#reserved(x, side * 3)) continue;
      const s = side > 0 ? 0.14 + q * 0.65 : 0.25 + 1.1 * rand(x + 212);
      const setback = rush && this.#inWeave(x, 3) ? 1.6 : 0;
      const [wx, y, z] = this.at(x, side * ((rush ? looseEdge : shoulder) + setback + s + 2.2 * rand(x + 67)));
      scatter(at, x, { x: wx, y, z, s, q });
    }
    for (const r of c.ground.rocks) {
      for (let x = r.x0; x < r.x1; x += 2.2) {
        for (const side of [-1, 1]) {
          const q = rand(x * 1.7 + side * 5.3);
          if (q < 0.25 || (rush && this.#reserved(x, side * 4))) continue;
          const k = c.plan.turn(x);
          const d = this.#lat(x, side * (side > 0 ? 7 + q * 4 : 3.4 + q * 5), k);
          const pose = c.plan.at(x);
          const y = this.#side(x, d, pose, c.ground.height(x), this.#bridged(x), k);
          scatter(at, x, { x: pose.x - Math.sin(pose.h) * d, y, z: pose.z + Math.cos(pose.h) * d, s: 0.5 + q * 1.4, q });
        }
      }
    }
    if (!at.size) return [];
    const stone = new THREE.IcosahedronGeometry(1, 0);
    const material = new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true });
    const m = new THREE.Matrix4();
    const e = new THREE.Euler(), q = new THREE.Quaternion();
    const p = V(0, 0), scale = V(0, 0);
    const color = new THREE.Color();
    return Array.from(at.values(), section => {
      const mesh = new THREE.InstancedMesh(stone, material, section.length);
      section.forEach((b, i) => {
        m.compose(p.set(b.x, b.y + 0.3 * b.s, b.z), q.setFromEuler(e.set(b.q * 6, b.q * 11, b.q * 3)), scale.set(b.s * 1.2, b.s * 0.8, b.s));
        mesh.setMatrixAt(i, m);
        if (b.clod) color.setHSL(0.05, 0.5, 0.2 + b.q * 0.24, THREE.SRGBColorSpace);
        else if (b.grit) color.setHSL(0.08, 0.38, 0.29 + b.q * 0.45, THREE.SRGBColorSpace);
        else color.setHSL(0.08, 0.05, 0.42 + b.q * 0.2, THREE.SRGBColorSpace);
        mesh.setColorAt(i, color);
      });
      mesh.castShadow = mesh.receiveShadow = true;
      return mesh;
    });
  }

  /** A flag at each lip, so a jump reads from the side. */
  #flags(): THREE.Object3D[] {
    const c = this.#course;
    const out: THREE.Object3D[] = [];
    const post = new THREE.MeshStandardMaterial({ color: '#3a2a1a', roughness: 1 });
    for (const f of c.features) {
      if (f.lip === undefined) continue;
      const pose = c.plan.at(f.lip);
      const d = -3.2;
      const base = c.trail?.downhill ? V(...this.at(f.lip, -2.1)) :
        V(pose.x - Math.sin(pose.h) * d, this.#side(f.lip, d, pose, c.ground.height(f.lip), this.#bridged(f.lip), 0), pose.z + Math.cos(pose.h) * d);
      const mast = new THREE.Mesh(CYL, post);
      mast.scale.set(0.05, 2.4, 0.05);
      mast.position.copy(base).add(V(0, 1.2, 0));
      mast.castShadow = true;
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.7), new THREE.MeshBasicMaterial({ color: LABEL[f.kind]?.[1] ?? '#e8a33d', side: THREE.DoubleSide, fog: false }));
      flag.position.copy(base).add(V(Math.cos(pose.h) * 0.6, 2.05, Math.sin(pose.h) * 0.6));
      flag.rotation.y = -pose.h;
      if (c.trail?.downhill) {
        flag.rotation.y -= Math.PI / 2;
        flag.scale.y = f.kind === 'stepdown' ? 2 : 1;
        flag.position.copy(base).add(V(Math.sin(pose.h) * 0.6, 2.05, -Math.cos(pose.h) * 0.6));
      }
      out.push(mast, flag);
    }
    return out;
  }

  /** Exposed roots bending down the cut, and snapped limbs on the ground.
   * Sample in trail space so even the tips follow the pitches and bank. */
  #deadwood(bases: { x: number; d: number }[]) {
    const stakes: number[] = [];
    const trail = this.#course.trail;
    const roots = rootsFor(trail);
    for (let x = 0; x < this.#course.ground.length; x += 4.7) if (exposure(x, trail) > 0.08) stakes.push(x);
    const wood = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.7, 1, 1, 5),
      new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), bases.length * 10 + stakes.length * 3 + roots.length * 16);
    const segment = new THREE.Object3D();
    const bark = new THREE.Color();
    let n = 0;
    const stick = (a: THREE.Vector3, b: THREE.Vector3, radius: number) => {
      bone(segment, a, b, radius);
      segment.updateMatrix();
      wood.setMatrixAt(n, segment.matrix);
      wood.setColorAt(n++, bark);
    };
    const a = V(0, 0), b = V(0, 0), fork = V(0, 0);
    // Scuffed wood over dark soil. Trace the collision line in metres, not
    // UVs, including on the flared outside wall of the final linked turns.
    const plan = this.#course.plan;
    for (const { x, skew } of roots) {
      const point = (out: THREE.Vector3, d: number, dx = 0) => {
        const px = x + skew * d + dx;
        out.set(...this.#atMetres(px, d, plan.turn(px)));
      };
      const k = plan.turn(x);
      // The packed spur bypasses the obstacle instead of inheriting a longer
      // root when the side of the bench fans out.
      const s = trail?.secret;
      const split = s && x >= s.x0 && x <= s.x1;
      const rootWidth = trail?.track?.natural?.widthAt?.(x) ?? trail?.track?.width;
      const left = trail?.wild ? -rootWidth! : split && s.side < 0 ? -s.offset + .1 : -ridingWidth(k, -1, x, trail) - .24;
      const right = trail?.wild ? rootWidth! : split && s.side > 0 ? s.offset - .1 : ridingWidth(k, 1, x, trail) + .24;
      point(a, left);
      for (let j = 1; j <= 14; j++) {
        const u = j / 14;
        const d = THREE.MathUtils.lerp(left, right, u);
        point(b, d, trail?.wild ? 0 : 0.075 * (rand(x + j) - 0.5));
        if (!trail?.wild) b.y += 0.025 * rand(x - j);
        bark.setHex(j < 3 || j > 12 ? 0x71442c : rand(x * j) < 0.42 ? 0xac7040 : 0xd29a60);
        stick(a, b, trail?.wild ? .054 : 0.107 - 0.066 * u);
        if (j === 4 || j === 9) {
          point(fork, d + 0.32, j === 4 ? 0.22 : -0.22);
          stick(b, fork, 0.039);
        }
        a.copy(b);
      }
    }
    for (const { x, d } of bases) {
      const side = Math.sign(d);
      const run = rand(x) * 2.4 - 1.2;
      // Decorative roots stop on the shoulder; only playable roots cross the trail.
      const reach = Math.abs(d) - (edge + 0.18 + 0.58 * rand(x + 83));
      bark.set(rand(x + 19) < 0.5 ? '#704532' : '#513526');
      a.set(...this.at(x, d));
      a.y += 0.28;
      for (let j = 1; j <= 6; j++) {
        const u = j / 6;
        const px = x + run * u + 0.22 * (rand(x + j) - 0.5);
        const offset = d - side * reach * u;
        b.set(...this.at(px, offset));
        stick(a, b, 0.15 * (1 - u) + 0.024);
        if (j === 3) {
          fork.set(...this.at(px + 0.56, offset - 0.55 * side));
          stick(b, fork, 0.055);
        }
        a.copy(b);
      }
      const dx = x + 1.8, off = side * (looseEdge + 0.6 * rand(x + 43));
      a.set(...this.at(dx - 0.52, off + 0.45 * side));
      b.set(...this.at(dx, off));
      fork.set(...this.at(dx + 0.6, off - 0.18 * side));
      bark.set('#966040');
      stick(a, b, 0.072);
      stick(b, fork, 0.053);
      fork.set(...this.at(dx + 0.26, off + 0.36 * side));
      fork.y += 0.17;
      stick(b, fork, 0.032);
    }
    // Low, broken lengths of red-topped survey stake show the last usable
    // dirt and keep a speed reference in view where the trunks disappear.
    for (const x of stakes) {
      a.set(...this.at(x, looseEdge * (cliffSide(x, trail) || 1)));
      a.y -= 0.24;
      b.copy(a).add(tmp.set(0, 0.52 + 0.22 * rand(x), 0));
      bark.setHex(0x845337);
      stick(a, b, 0.054);
      a.copy(b);
      b.y += 0.09;
      bark.setHex(0xffefc2);
      stick(a, b, 0.043);
      a.copy(b);
      b.y += 0.14;
      bark.setHex(0xec4826);
      stick(a, b, 0.041);
    }
    wood.castShadow = wood.receiveShadow = true;
    // Keep specular highlights on wet roots even in the ink view.
    wood.userData.ink = true;
    return wood;
  }

  /** Tall firs on the uphill cut. Only the chase view has trees close on both sides. */
  #trees(air?: MountainAir): THREE.Object3D[] {
    const c = this.#course;
    const g = c.ground;
    const rush = !!c.trail?.downhill;
    const trees = new Map<number, { x: number; y: number; z: number; s: number; seed: number; width: number }[]>();
    const bases: { x: number; d: number }[] = [];
    const right = rush ? 4 : 20;
    const summit = hasLiftSummit(c);
    const plant = (x: number, d: number, seed: number, close: boolean, frameJump = false) => {
      // Leave the Summit hut and the view of the other trail open.
      if (summit && x >= 10 && ((d > 0 && d < 19 && x <= 53) || (d <= 0 && d > -7 && x <= 27))) return;
      let s = 0.65 + rand(seed + 71) * 1.15;
      let width = 0.7 + rand(seed + 43) * 0.8;
      if (rush) {
        const cover = this.#cover(x);
        const ad = Math.abs(d);
        if ((!frameJump && this.#reserved(x, d)) || g.pits.some(p => x > p.x0 - 1 && x < p.x1 + 1)) return;
        if (d > 0) {
          // Only the tops of the trees below the brink should break the view.
          if (ad < 6 && c.trail?.id === A_LINE_RUSH.id && x >= 68 && x <= 102) return;
          if (ad < 10 && (exposure(x, c.trail) || exposure(x + 4, c.trail) || exposure(x - 4, c.trail))) return;
        }
        if (!frameJump && cover < 1 && ad < 6 + 12 * (1 - cover)) return;
        if (ad < 5 && this.#inWeave(x, 3)) return;
        // Leave sky behind the takeoff flag on the blind approach.
        if (d < 0 && d > -8 && c.features.some(f => f.lip !== undefined && Math.abs(f.lip - x) < 5)) return;
        if (close) {
          // Wide skirts meet overhead in the tunnel. Lift them clear of the
          // chase camera even on the steep drop into the compression.
          const tunnel = cover - 1;
          width = 0.7 + 0.24 * rand(seed + 5) + 1.28 * tunnel;
          s = 1.75 + 0.75 * rand(seed + 8) + 1.65 * tunnel;
          bases.push({ x, d });
          this.rushTrees.push({ x, d: this.#lat(x, d, c.plan.turn(x)) });
        } else {
          s *= 0.55 + 0.62 * cover;
          if (ad < 5) width = Math.min(1.05, width);
        }
      }
      const [wx, y, z] = this.at(x, d);
      scatter(trees, x, { x: wx, y, z, seed, s, width });
    };
    for (const [near, far, spacing] of [[-3.6, -8, 5], [-9, -21, 3.2], [-21, -48, 4], [right, 48, 5], [right, right + 8, 4]] as const) {
      for (let x = -30; x < g.length + 30; x += spacing) {
        const seed = x * 7.7 + near;
        if (rand(seed) < 0.16) continue;
        const xx = x + spacing * rand(seed + 17);
        const d = near + (far - near) * rand(seed + 51);
        plant(xx, d, seed, false);
      }
    }
    if (rush) {
      for (const side of [-1, 1]) {
        for (let x = 30; x < g.length;) {
          const seed = x * 4.7 + side;
          const tunnel = this.#cover(x) > 1.4;
          const d = looseEdge + (tunnel ? 0.55 : 0.61) + (tunnel ? 0.32 : 0.82) * rand(seed);
          plant(x, side * d, seed, true);
          x += (tunnel ? 1.95 : 3.5) + rand(seed + 39) * (tunnel ? 1.3 : 3.7);
        }
      }
      // Two slim trunks frame the rider on the neighbouring jump.
      plant(21, 3.6, 154, false, true);
      plant(32, 3.6, 78, false, true);
      this.rushTrees.sort((a, b) => a.x - b.x);
      // Multiple rows at different depths give the drop parallax. Their
      // spacing follows contours below the road, not the camera.
      for (let x = 0; x < g.length; x += 1.6) {
        if (!exposure(x, c.trail)) continue;
        for (const bench of [11, 18, 28]) {
          const seed = x * 12.2 + bench;
          plant(x, bench + 3.7 * rand(seed), seed, false);
        }
      }
    }
    const area = rush ? signaturePalette(c) ?? district(c) : null;
    const tiers = [[0, 2.9], [1.85, 2.5], [0.8, 5.8], [1.55, 5.3], [0.5, 8.1], [1.1, 7.7], [0, 11]];
    const sides = rush ? 12 : 7;
    const fir = new THREE.LatheGeometry(tiers.map(([r, y]) => new THREE.Vector2(r, y)), sides);
    if (rush) {
      // Ragged tips and deep green undersides, repeated at different rotations.
      const p = fir.getAttribute('position');
      const tint = new THREE.BufferAttribute(new Float32Array(p.count * 3), 3);
      for (let i = 0; i < p.count; i++) {
        const tier = i % tiers.length;
        const seed = i % (sides * tiers.length);
        const tip = tier % 2 && (Math.floor(i / tiers.length) + (tier >> 1)) % 2;
        const radius = (tip ? 1.04 : .66) + .21 * rand(seed);
        const drop = tier % 2 ? (tip ? -.31 : .39) : 0;
        p.setXYZ(i, p.getX(i) * radius, p.getY(i) + drop + .47 * (rand(seed + 47) - .5), p.getZ(i) * radius);
        const frost = c.activity?.season === 'winter' && (tier === 6 || tip);
        const sun = frost ? 3.1 : tier === 6 ? 1.9 : tip ? 1.25 : tier % 2 ? .83 : .33;
        tint.setXYZ(i, sun * (tip ? 1.15 : .72), sun, sun * (tip ? .78 : 1.16));
      }
      fir.setAttribute('color', tint);
      fir.computeVertexNormals();
    }
    const foliage = new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true, vertexColors: rush });
    const trunk = new THREE.CylinderGeometry(.72, 1.47, 1, 8, 3);
    const bark = trunk.getAttribute('position');
    const tones = new THREE.BufferAttribute(new Float32Array(bark.count * 3), 3);
    for (let i = 0; i < bark.count; i++) {
      const stripe = .48 + .65 * rand(i % 9);
      const moss = THREE.MathUtils.smoothstep(-bark.getY(i), .24, .5);
      tones.setXYZ(i, stripe * (1 - .52 * moss), stripe * (.63 + .35 * moss), stripe * .51);
    }
    trunk.setAttribute('color', tones);
    const timber = new THREE.MeshStandardMaterial({ color: '#936f5c', vertexColors: true, roughness: 1 });
    const pine = new THREE.Color(area?.pine), light = new THREE.Color(area?.sun), needles = new THREE.Color();
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const position = V(0, 0), scale = V(0, 0);
    const out: THREE.Object3D[] = [];
    let depth: THREE.MeshDepthMaterial | undefined;
    if (air) {
      const wood = this.#deadwood(bases);
      depth = air.forest(foliage, wood.material);
      out.push(wood);
    }
    for (const section of trees.values()) {
      const crowns = new THREE.InstancedMesh(fir, foliage, section.length);
      const trunks = new THREE.InstancedMesh(trunk, timber, section.length);
      section.forEach(({ x, y, z, seed, s, width }, i) => {
        q.setFromAxisAngle(UP, seed);
        m.compose(position.set(x, y, z), q, scale.set(width, s, width));
        crowns.setMatrixAt(i, m);
        crowns.setColorAt(i, area ? needles.copy(pine).lerp(light, rand(seed + 3) ** 2) :
          srgb(0.39 + rand(seed + 2) * 0.08, 0.35, 0.16 + rand(seed + 3) * 0.15));
        m.compose(position.set(x, y + 1.5 * s, z), q, scale.set(0.22 * width, 4.5 * s, 0.22 * width));
        trunks.setMatrixAt(i, m);
      });
      crowns.castShadow = trunks.castShadow = true;
      crowns.receiveShadow = trunks.receiveShadow = rush;
      if (depth) {
        // A static outline would separate from the wind-blown tips.
        crowns.userData.inkNoHull = true;
        crowns.customDepthMaterial = depth;
      }
      out.push(crowns, trunks);
    }
    return out;
  }
}
