import { CANYON_OUTPOST, LIFT_LANDMARKS, LIFT_ORANGE, LIFT_PLAZA, LIFT_SUMMIT, LIFT_TRAIL_NAMES, MOUNTAIN_VILLAGE } from '@viz/core';
import * as THREE from 'three';
import { CANYON_CREEK, CANYON_OUTPOST_X, CANYON_RETURN } from './canyon-return.ts';
import type { Course } from './course.ts';
import { riverRibbon } from './descent-scenery.ts';
import { MEADOW_RUN } from './downhill.ts';
import { MEADOW_PLAZA } from './meadow-plaza-layout.ts';
import { gateSign, summitGateShot } from './gate-sign.ts';
import { cedar, gold, props, steel, timber, white } from './park-life.ts';
import { A_LINE_RUSH } from './rush.ts';

type Surface = (x: number, d: number) => [number, number, number];
type Board = (w: number, h: number, paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) => THREE.Mesh;

export interface LiftAnchor {
  x: number;
  d: number;
  yaw: number;
  up?: number;
}

/** Metres down and right of the native course, not the opposite slope's scenic stand-in. */
export const summitAnchor: LiftAnchor = { x: 24, d: -3.7, yaw: .13, up: .55 };
export const mergeFlagsAnchor: LiftAnchor = { x: 33, d: -4.3, yaw: -.18 };
export function bigTableAnchor(course: Course): LiftAnchor | undefined {
  const lip = course.features.find(f => f.kind === 'table' && f.lip !== undefined)?.lip;
  return lip === undefined ? undefined : { x: lip + 2.1, d: -4.15, yaw: 0 };
}

/** Uphill strand meets the terminal's loading bay here, in model coordinates. */
export const plazaGrip = { x: .66, y: 3.49, z: .33 } as const;

const hex = (color: string) => Number.parseInt(color.slice(1), 16);
const orange = hex(LIFT_ORANGE);
const point = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);
const merge = LIFT_LANDMARKS.trailhead, table = LIFT_LANDMARKS['a-line-rush'];
const trailhead = LIFT_TRAIL_NAMES.trailhead, aLine = LIFT_TRAIL_NAMES['a-line-rush'];
const signInk = '#15363b';

type Vertex = [number, number, number];

/** One flat-shaded batch for the silhouettes that aren't stock timbers. */
function facets(parent: THREE.Group) {
  const positions: number[] = [], colors: number[] = [];
  const tint = new THREE.Color();
  function put(p: Vertex) {
    positions.push(...p);
    colors.push(tint.r, tint.g, tint.b);
  }
  function face(color: number, a: Vertex, b: Vertex, c: Vertex, d?: Vertex) {
    tint.setHex(color);
    put(a); put(b); put(c);
    if (d) { put(a); put(c); put(d); }
  }
  function draw() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: .94, side: THREE.DoubleSide,
    }));
    mesh.castShadow = mesh.receiveShadow = mesh.userData.inkNoHull = true;
    parent.add(mesh);
  }
  return { face, draw };
}

function mountBoard(group: THREE.Group, mesh: THREE.Mesh, x: number, y: number, z = 0, yaw = 0) {
  mesh.position.set(x, y, z);
  mesh.rotation.y = -Math.PI / 2 + yaw;
  mesh.castShadow = false;
  group.add(mesh);
}

/** Common Summit footprint and fascia, without putting anything across the tread. */
export function summitHut(group: THREE.Group, board: Board) {
  const { box, draw } = props();
  for (const x of [-1.03, 1.03]) for (const z of [-.87, .87]) {
    box(point(x, -1.02, z), .29, 2.69, .29, timber);
  }
  box(point(0, .32), 2.74, .19, 2.25, steel);
  box(point(0, 1.28), 2.49, 1.76, 2.11, cedar);
  box(point(-1.27, 1.27), .12, 1.55, 2.18, timber);
  // A lit side window remains identifiable as the lettering turns edge-on.
  box(point(.46, 1.38, -1.064), .92, .65, .044, timber);
  box(point(.46, 1.38, -1.092), .76, .47, .028, 0xffc579);
  box(point(.46, 1.38, -1.11), .055, .47, .03, timber);
  box(point(.41, 2.75, .73), .31, .87, .31, steel);
  box(point(.41, 3.19, .73), .4, .09, .4, steel);
  draw(group).userData.inkNoHull = true;

  const { face, draw: roof } = facets(group);
  const front: Vertex = [-1.5, 3.03, 0], back: Vertex = [1.5, 3.03, 0];
  face(timber, [-1.26, 2.12, -1.05], [-1.26, 2.12, 1.05], [-1.26, 2.98, 0]);
  face(timber, [1.26, 2.12, -1.05], [1.26, 2.12, 1.05], [1.26, 2.98, 0]);
  for (const side of [-1, 1]) {
    const z = side * 1.27;
    face(orange, front, back, [1.5, 2.14, z], [-1.5, 2.14, z]);
    face(steel, [-1.5, 2.14, z], [1.5, 2.14, z], [1.5, 2.05, z], [-1.5, 2.05, z]);
  }
  roof();

  const fascia = board(2.21, 1.46, (ctx, w, h) => {
    ctx.fillStyle = signInk;
    ctx.fillRect(0, 0, w, h);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = LIFT_ORANGE;
    ctx.font = `900 ${h * .25}px system-ui`;
    ctx.fillText(LIFT_SUMMIT.toUpperCase(), w * .5, h * .19, w * .91);
    ctx.font = `800 ${h * .24}px system-ui`;
    ctx.fillStyle = merge.color;
    ctx.fillText(`←  ${trailhead}`, w * .5, h * .48, w * .9);
    ctx.fillStyle = table.color;
    ctx.fillText(`${aLine}  →`, w * .5, h * .8, w * .9);
  });
  mountBoard(group, fascia, -1.334, 1.3);
}

function landmarkBoard(group: THREE.Group, board: Board, landmark: { name: string; color: string }, route: string,
  remote: boolean, x: number, y: number, z: number, yaw: number) {
  const panel = board(3.2, .82, (ctx, w, h) => {
    ctx.fillStyle = signInk;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = landmark.color;
    ctx.fillRect(0, 0, w, h * .09);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${h * .27}px system-ui`;
    ctx.fillText(remote ? `${route.toUpperCase()} · ACROSS THE VALLEY` : route.toUpperCase(), w / 2, h * .32, w * .94);
    ctx.font = `900 ${h * .51}px system-ui`;
    ctx.fillText(landmark.name.toUpperCase(), w / 2, h * .72, w * .9);
  });
  mountBoard(group, panel, x, y, z, yaw);
}

/** Three swallowtails on a single shoulder, not gates flanking a possible fork. */
export function mergeFlags(group: THREE.Group, board: Board, remote = false) {
  const { box, draw } = props();
  const cloth = facets(group);
  const color = hex(merge.color);
  const footing = remote ? -3.2 : -1.7;
  for (const [x, z, y] of [[.31, -1.34, 3.12], [.59, -.34, 3.51], [.84, .66, 3.22]] as const) {
    box(point(x, (y + footing) / 2, z), .10, y - footing, .10, steel);
    box(point(x, y - .04, z), .13, .12, .13, white);
    cloth.face(color, [x, y - .06, z], [x + .04, y - .12, z + .85],
      [x + .11, y - .42, z + .57], [x, y - .69, z]);
    cloth.face(color, [x, y - .69, z], [x + .11, y - .42, z + .57], [x + .04, y - .68, z + .85]);
  }
  for (const z of [-1.1, 1.1]) box(point(-.14, (1.73 + footing) / 2, z), .13, 1.73 - footing, .13, timber);
  box(point(-.15, 1.44), .16, .9, 3.29, steel);
  draw(group).userData.inkNoHull = true;
  cloth.draw();
  landmarkBoard(group, board, merge, trailhead, remote, -.24, 1.44, 0, 0);
}

/** Ice coping picks out the same rise, flat deck and downslope in both views. */
export function bigTable(group: THREE.Group, board: Board, remote = false) {
  const { face, draw } = facets(group);
  const edge: readonly [number, number][] = [[-4.15, .08], [-1.8, 2.35], [1.6, 2.35], [4.15, .08]];
  const half = remote ? 1.07 : .61;
  const ice = hex(table.color);
  for (let i = 1; i < edge.length; i++) {
    const [a, y] = edge[i - 1]!, [b, end] = edge[i]!;
    face(0x977053, [a, y, -half + .17], [a, y, half - .17], [b, end, half - .17], [b, end, -half + .17]);
    for (const side of [-1, 1]) {
      const z = side * half;
      face(timber, [a, -3.4, z], [b, -3.4, z], [b, end - .27, z], [a, y - .27, z]);
      face(ice, [a, y - .27, z], [b, end - .27, z], [b, end, z], [a, y, z]);
      face(ice, [a, y, z], [b, end, z], [b, end, z - side * .17], [a, y, z - side * .17]);
    }
  }
  for (const x of [-4.15, 4.15]) face(timber, [x, -3.4, -half], [x, -3.4, half], [x, .08, half], [x, .08, -half]);
  draw();
  if (remote) {
    landmarkBoard(group, board, table, aLine, true, -.72, 1.61, half + .012, Math.PI / 2);
  } else {
    const { box, draw: supports } = props();
    const yaw = .84, x = -4.18, z = .25;
    for (const side of [-1, 1]) {
      box(point(x + side * .95 * Math.sin(yaw), .19, z + side * .95 * Math.cos(yaw)), .15, 2.94, .15, timber);
    }
    supports(group).userData.inkNoHull = true;
    landmarkBoard(group, board, table, aLine, false, x - .047, 1.44, z + .052, yaw);
  }
}

export function hasLiftSummit(course: Course): boolean {
  const survey = course.activity?.kind === 'living' ? course.activity.living : undefined;
  return course.trail?.id === A_LINE_RUSH.id || !!(survey?.descent &&
    survey.owner.toLowerCase() === 'squarepegg' && survey.repo.toLowerCase() === 'trailhead');
}

export function hasLiftPlaza(course: Course): boolean {
  return course.trail?.id === MEADOW_RUN.id || hasLiftSummit(course);
}

export function hasCanyonOutpost(course: Course): boolean {
  const survey = course.activity?.living;
  return !!(survey?.descent && survey.owner.toLowerCase() === 'squarepegg' && survey.repo.toLowerCase() === 'event-flow');
}

/** The same wayside shelter marks both ends of the handoff. */
function canyonOutpost(group: THREE.Group, board: Board) {
  const { box, rail, draw } = props();
  const teal = 0x248c88;
  box(point(.3, -.07), 3.82, .25, 3.58, cedar);
  for (const x of [-1.32, 1.85]) for (const z of [-1.55, 1.55]) {
    box(point(x, .92, z), .23, 3.54, .23, timber);
  }
  box(point(1.79, 1.39), .17, 2.41, 3.1, cedar);
  box(point(.74, 1.41, 1.53), 2.1, 2.35, .14, timber);
  box(point(.19, 2.91), 4.2, .22, 3.92, teal);
  box(point(-1.94, 2.77), .17, .62, 3.87, steel);
  box(point(-1.97, 3.03), .15, .1, 3.91, gold);
  box(point(1.37, .55), .55, .12, 2.66, cedar);
  for (const z of [-1, 1]) rail(point(1.37, .1, z), point(1.37, .53, z), .14, steel);
  draw(group).userData.inkNoHull = true;
  mountBoard(group, board(3.66, .5, (ctx, w, h) => {
    ctx.fillStyle = signInk;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#e4fbf6';
    ctx.font = `900 ${h * .73}px system-ui`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(CANYON_OUTPOST.toUpperCase(), w / 2, h * .53, w * .91);
  }), -2.034, 2.76);
}

/** The overview runs a real queue through the loading bay; the race has a static chair and cable stub. */
export function liftPlaza(terminal: THREE.Group, board: Board, parked = true) {
  terminal.name = LIFT_PLAZA;
  const { box, rail, draw } = props();
  box(point(1.35, -.67), 5.85, 1.56, 3.94, 0x675e50);
  box(point(1.36, .16), 5.9, .16, 3.97, steel);
  box(point(-1.06, .25), .13, .04, 3.82, orange);
  for (const z of [-1.62, 1.62]) for (const x of [.92, 3.73]) box(point(x, 2.2, z), .29, 4.1, .29, steel);
  box(point(3.67, 1.91), .22, 3.36, 3.15, 0x35616a);
  box(point(2.29, 4.28), 3.55, .46, 4.42, orange);
  box(point(2.35, 4.59), 3.12, .2, 3.99, orange);
  box(point(.54, 4.03), .18, .69, 4.08, steel);
  const fascia = board(3.54, .62, (ctx, width, height) => {
    ctx.fillStyle = signInk;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = LIFT_ORANGE;
    ctx.fillRect(0, 0, width, height * .11);
    ctx.fillStyle = '#fffbed';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${height * .65}px system-ui`;
    ctx.fillText(LIFT_PLAZA.toUpperCase(), width / 2, height * .56, width * .91);
  });
  mountBoard(terminal, fascia, .44, 4.03, -.19);
  if (parked) {
    // Keep the tower and the return strand on the outside of the station.
    const grip = point(plazaGrip.x, plazaGrip.y, plazaGrip.z), tower = point(-5.7, 5.57, 3.25);
    rail(grip, tower, .055, steel);
    rail(point(1.5, 3.57, 1.45), point(-5.7, 5.57, 3.95), .055, steel);
    rail(point(-5.7, -1.68, 3.78), point(-5.7, 5.57, 3.78), .28, steel);
    box(point(-5.7, 5.48, 3.59), .36, .2, 1.31, orange);
    rail(grip, point(.66, 2.9, .33), .11, steel);
    for (const z of [-.53, 1.19]) {
      rail(point(.66, 2.9, .33), point(.69, 2.65, z), .079, steel);
      rail(point(.69, 2.65, z), point(.68, 1.63, z), .079, steel);
    }
    box(point(.38, 1.65, .33), .78, .16, 1.8, orange);
    box(point(.72, 2.06, .33), .12, .72, 1.8, orange);
    box(point(.65, 2.36, .33), .05, .085, 1.63, white);
  }
  draw(terminal).userData.inkNoHull = true;
}

function villageBoard(group: THREE.Group, board: Board) {
  const { box, draw } = props();
  box(point(0, 1.7), .19, 1.1, 3.28, cedar);
  for (const z of [-1.43, 1.43]) box(point(0, .96, z), .18, 2.23, .18, timber);
  draw(group).userData.inkNoHull = true;
  mountBoard(group, board(3.13, .98, (ctx, w, h) => {
    const accent = LIFT_LANDMARKS.trailhead.color;
    ctx.fillStyle = signInk;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, w, h * .09);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${h * .44}px system-ui`;
    ctx.fillText(`←  ${MOUNTAIN_VILLAGE.toUpperCase()}`, w * .5, h * .39, w * .91);
    ctx.fillStyle = '#fffbed';
    ctx.font = `800 ${h * .24}px system-ui`;
    ctx.fillText('MAIN STREET', w * .5, h * .76, w * .91);
  }), -.1, 1.7);
}

/** The two packed lines peel off the straight run-out, after the timing gate. */
function meadowTracks(world: THREE.Group, at: Surface, finish: number) {
  const pos: number[] = [], colors: number[] = [], indices: number[] = [];
  const center = new THREE.Color('#d59d6d'), edge = new THREE.Color('#946341');
  const color = new THREE.Color();
  const steps = 30;
  const start = MEADOW_PLAZA.stop - 2;
  for (const target of [MEADOW_PLAZA.village, MEADOW_PLAZA.chair]) {
    const sign = Math.sign(target.d);
    for (let row = 0; row <= steps; row++) {
      const t = row / steps;
      const x = THREE.MathUtils.lerp(start, target.x, t);
      const d = THREE.MathUtils.lerp(sign * .78, target.d, THREE.MathUtils.smoothstep(t, 0, 1));
      const half = .75 + .07 * Math.sin(row * 1.48) * Math.min(1, t * 5);
      const i = pos.length / 3;
      for (const lateral of [-1, -.72, .72, 1]) {
        const [px, y, pz] = at(finish + x, d + half * lateral);
        pos.push(px, y + .025, pz);
        color.copy(Math.abs(lateral) === 1 ? edge : center).multiplyScalar(.96 + .04 * Math.sin(i * 2.1 + lateral));
        colors.push(color.r, color.g, color.b);
      }
      if (row) for (let j = i; j < i + 3; j++) indices.push(j - 4, j - 3, j, j - 3, j + 1, j);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const tracks = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  tracks.receiveShadow = tracks.userData.inkNoHull = true;
  world.add(tracks);
}

/** One terminal design in each run's local frame. Nothing is added to the survey or to the racing line. */
export function liftScenery(course: Course, at: Surface, board: Board, world: THREE.Group): void {
  const transfer = course.trail?.id === CANYON_RETURN.id;
  const outpost = hasCanyonOutpost(course);
  const meadow = course.trail?.id === MEADOW_RUN.id;
  const summit = hasLiftSummit(course);
  if (!transfer && !outpost && !meadow && !summit) return;

  function frame(name: string, { x, d, yaw, up = 0 }: LiftAnchor) {
    const group = new THREE.Group();
    group.name = name;
    group.position.set(...at(x, d));
    group.position.y += up;
    group.rotation.y = -course.plan.at(x).h - yaw;
    world.add(group);
    return group;
  }

  if (outpost || transfer) canyonOutpost(frame(CANYON_OUTPOST, {
    x: transfer ? CANYON_OUTPOST_X : course.ground.length - 11, d: 5.35, yaw: .25,
  }), board);
  if (transfer) riverRibbon(world, 76, 8, (u, v, noise) => {
    const x = CANYON_CREEK.from + (CANYON_CREEK.to - CANYON_CREEK.from) * v;
    const width = 2.2 + .28 * Math.sin(x * .74);
    const d = 6.75 + .32 * Math.sin(x * .39) + (u - .5) * width;
    return point(...at(x, d)).setY(course.ground.height(x) + CANYON_CREEK.height + .035 * noise);
  });
  if (!transfer && !meadow && !summit) return;

  if (meadow) {
    const finish = course.ground.length - 5;
    const { chair, village } = MEADOW_PLAZA;
    meadowTracks(world, at, finish);
    liftPlaza(frame(LIFT_PLAZA, { x: finish + chair.x, d: chair.d, yaw: .25 }), board);
    villageBoard(frame(MOUNTAIN_VILLAGE, { x: finish + village.x, d: village.d, yaw: -.25 }), board);
  } else {
    liftPlaza(frame(LIFT_PLAZA, { x: course.ground.length - (transfer ? 11 : 18), d: 5.8, yaw: .25 }), board);
  }
  if (!summit) return;

  const aLineGate = course.trail?.id === A_LINE_RUSH.id;
  const gate = gateSign(aLineGate ? 'a-line-rush' : 'trailhead');
  // At the ranked roll-in, negative d is screen left (x forward, z right).
  // The sign belongs only to the scene, not to the course's ground or obstacles.
  const gateX = 2 + summitGateShot.gateAhead;
  gate.position.set(...at(gateX, -3.35));
  gate.rotation.y = -course.plan.at(gateX).h - Math.PI / 2;
  world.add(gate);

  // Past the timing shelter and away from the right-hand marshal and side deck.
  summitHut(frame(LIFT_SUMMIT, summitAnchor), board);
  if (aLineGate) {
    // Raise the marker above the foreground side deck on the steep drop-in.
    const distant = frame(merge.name, { x: 48, d: 6, yaw: .09, up: 3.3 });
    distant.scale.setScalar(1.45);
    mergeFlags(distant, board, true);
    const tableAnchor = bigTableAnchor(course);
    if (tableAnchor) bigTable(frame(table.name, tableAnchor), board);
  } else {
    mergeFlags(frame(merge.name, mergeFlagsAnchor), board);
    const distant = frame(table.name, { x: 46, d: 6.35, yaw: 1.08, up: 1.1 });
    distant.scale.setScalar(1.2);
    bigTable(distant, board, true);
  }
}
