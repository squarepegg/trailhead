import { CANYON_OUTPOST, LIFT_LANDMARKS, LIFT_ORANGE, LIFT_PLAZA, LIFT_SUMMIT, LIFT_TRAIL_NAMES, MOUNTAIN_VILLAGE } from '@viz/core';
import * as THREE from 'three';
import { CANYON_CREEK, CANYON_OUTPOST_X, CANYON_RETURN } from './canyon-return.ts';
import { chairCarrier } from './chair-model.ts';
import type { Course } from './course.ts';
import { riverRibbon } from './descent-scenery.ts';
import { gateSign, summitGateShot } from './gate-sign.ts';
import { LIFT_PLAZA_LAYOUT } from './lift-plaza-layout.ts';
import { cedar, gold, props, steel, timber, white } from './park-life.ts';
import { plazaGround, villagePaint } from './plaza-ground.ts';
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
export const plazaGrip = { x: .66, y: 3.49, z: -1.45 } as const;
export const plazaBullwheelX = 2.72;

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

/** The vista animates the queue; the race uses the same bay with a parked carrier. */
export function liftPlaza(terminal: THREE.Group, board: Board, parked = true) {
  terminal.name = LIFT_PLAZA;
  const { box, rail, draw } = props();
  const surfaces = facets(terminal);
  const { x: entry, y: ropeY, z: uphill } = plazaGrip;
  const radius = -uphill, axle = plazaBullwheelX;
  const graphite = 0x2d363b, zinc = 0x839497, enamel = 0xbd5127, safety = 0xffbc54;
  const deckY = .085;

  // A flush loading apron, rather than a wall or gate across either bay.
  box(point(1.63, -.72), 5.05, 1.4, 5.77, 0x716b5e);
  const apron = [
    [-1.57, .013, 2.42], [-.61, deckY, 2.91], [3.87, deckY, 2.91], [4.23, .018, 2.68],
  ] as const;
  for (let i = 1; i < apron.length; i++) {
    const [x0, y0, z0] = apron[i - 1]!, [x1, y1, z1] = apron[i]!;
    surfaces.face(0x4f5b5c, [x0, y0, -z0], [x0, y0, z0], [x1, y1, z1], [x1, y1, -z1]);
    for (const side of [-1, 1]) {
      surfaces.face(0x3b4243, [x0, y0, side * z0], [x1, y1, side * z1],
        [x1, -.22, side * z1], [x0, -.22, side * z0]);
    }
  }
  box(point(-.46, deckY + .005), .115, .008, 5.54, safety);
  for (const z of [uphill, radius]) {
    const chevronX = -.17, y = deckY + .005;
    surfaces.face(0xffe4a4, [chevronX + .12, y, z], [chevronX - .12, y, z + .24],
      [chevronX - .12, y, z + .14], [chevronX + .035, y, z]);
    surfaces.face(0xffe4a4, [chevronX + .12, y, z], [chevronX + .035, y, z],
      [chevronX - .12, y, z - .14], [chevronX - .12, y, z - .24]);
  }

  // The pylons carry the crosshead outside the sweep of the two chairs.
  for (const side of [-1, 1]) {
    const z = side * 2.85;
    box(point(2.64, .14, z), .66, .14, .37, 0x696b64);
    rail(point(2.68, .17, z), point(1.96, 3.78, z), .31, graphite);
    rail(point(2.34, 1.86, z), point(3.14, 3.75, z), .13, graphite);
    rail(point(2.49, .37, z), point(2.35, 1.05, z), .105, safety);
    box(point(2.59, .23, z), .48, .09, .32, zinc);
  }
  box(point(2.03, 3.74), .47, .22, 5.94, graphite);

  // A capsule in plan, with a hem, shoulders and flattened crown.
  const shoulder = [[.40, -1.84], [.55, -2.26], [.95, -2.68], [1.37, -2.88],
    [3.07, -2.88], [3.69, -2.64], [4.15, -2.13], [4.34, -1.23]] as const;
  const outline = [...shoulder, ...shoulder.slice().reverse().map(([x, z]) => [x, -z] as const)];
  const profile = [
    [3.69, .952, graphite], [3.77, 1, graphite], [3.89, 1, 0x6f3526],
    [3.95, 1.014, 0xa14426], [4.30, 1, enamel], [4.61, .916, 0xd26c37],
    [4.77, .753, 0xdc8248],
  ] as const;
  const rings = profile.map(([y, scale]) => outline.map(([x, z]): Vertex => [2.37 + (x - 2.37) * scale, y, z * scale]));
  const top = rings[rings.length - 1]!, bottom = rings[0]!;
  for (let j = 0; j < outline.length; j++) {
    const k = (j + 1) % outline.length;
    for (let i = 1; i < rings.length; i++) {
      const lower = rings[i - 1]!, upper = rings[i]!;
      surfaces.face(profile[i]![2], lower[j]!, upper[j]!, upper[k]!, lower[k]!);
    }
    surfaces.face(0xe18b50, [2.37, 4.77, 0], top[k]!, top[j]!);
    surfaces.face(graphite, [2.37, 3.69, 0], bottom[j]!, bottom[k]!);
  }
  const rib = 0xb85a32;
  for (const x of [1.76, 2.13, 2.50, 2.87]) {
    const crown = 2.88 * .753, shoulderZ = 2.88 * .916;
    rail(point(x, 4.781, -crown), point(x, 4.781, crown), .037, rib);
    for (const side of [-1, 1]) {
      const seam = point(x, 4.621, side * shoulderZ);
      rail(point(x, 4.781, side * crown), seam, .037, rib);
      rail(seam, point(x, 4.31, side * 2.89), .037, rib);
    }
  }
  for (const side of [-1, 1]) {
    box(point(2.78, 4.15, side * 2.91), .46, .23, .036, 0x7f3d29);
    for (const y of [4.10, 4.15, 4.20]) box(point(2.78, y, side * 2.935), .35, .017, .024, graphite);
  }

  // Open-bottom guide cheeks leave the hanger clear and give both ropes the same entry.
  for (const z of [uphill, radius]) {
    for (const side of [-1, 1]) {
      box(point(entry + .08, ropeY + .12, z + .17 * side), .69, .26, .085, graphite);
      box(point(entry - .27, ropeY + .068, z + .17 * side), .045, .12, .075, zinc);
    }
    box(point(entry + .08, ropeY + .24, z), .69, .085, .44, graphite);
  }
  const rim = (a: number, r: number, y: number): Vertex => [axle + r * Math.sin(a), y, r * Math.cos(a)];
  for (let i = 0; i < 24; i++) {
    const a = i * Math.PI / 12, b = (i + 1) * Math.PI / 12;
    const low = ropeY - .105, high = ropeY + .09, outer = radius - .025, inner = radius - .17;
    surfaces.face(graphite, rim(a, outer, low), rim(b, outer, low), rim(b, outer, high), rim(a, outer, high));
    surfaces.face(zinc, rim(a, outer, low), rim(a, inner, low), rim(b, inner, low), rim(b, outer, low));
  }
  box(point(axle, ropeY, 0), .43, .42, .43, graphite, Math.PI / 4);
  for (let i = 0; i < 6; i++) {
    rail(point(axle, ropeY - .054), point(...rim(i * Math.PI / 3, radius - .14, ropeY - .054)), .085, graphite);
  }

  box(point(.44, 4.115), .16, .57, 3.7, graphite);
  const fascia = board(3.57, .49, (ctx, w, h) => {
    ctx.fillStyle = '#243137';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = LIFT_ORANGE;
    ctx.fillRect(0, 0, w, h * .09);
    ctx.fillRect(w * .038, h * .24, h * .59, h * .59);
    ctx.fillStyle = '#243137';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${h * .36}px system-ui`;
    ctx.fillText('01', w * .038 + h * .295, h * .55);
    ctx.fillStyle = '#fffbed';
    ctx.textAlign = 'left';
    ctx.font = `900 ${h * .51}px system-ui`;
    ctx.fillText(LIFT_PLAZA.toUpperCase(), w * .15, h * .43, w * .81);
    ctx.fillStyle = '#d9dcd6';
    ctx.font = `750 ${h * .21}px system-ui`;
    ctx.fillText('DETACHABLE TRIPLE  /  SUMMIT', w * .153, h * .81, w * .81);
  });
  mountBoard(terminal, fascia, .358, 4.115);

  if (parked) {
    // Both race-only stubs terminate in an outboard cantilever's sheave housings.
    const leadX = -5.16, leadY = 4.72, mastZ = 3.19;
    box(point(leadX, -.23, mastZ), .74, .66, .78, 0x716b5e);
    rail(point(leadX + .25, -.11, mastZ), point(leadX, leadY + .23, mastZ), .3, graphite);
    box(point(leadX, leadY + .23, (mastZ - radius) / 2), .31, .18, mastZ + radius + .34, graphite);
    rail(point(leadX, leadY - .75, mastZ), point(leadX, leadY + .23, radius), .118, graphite);
    for (const z of [uphill, radius]) {
      rail(point(leadX, leadY, z), point(entry, ropeY, z), .06, steel);
      rail(point(entry, ropeY, z), point(axle, ropeY, z), .06, steel);
      box(point(leadX, leadY, z), .51, .23, .34, graphite);
      box(point(leadX, leadY + .113, z), .47, .044, .36, enamel);
    }
    for (let i = 0; i < 12; i++) {
      rail(point(...rim(i * Math.PI / 12, radius, ropeY)), point(...rim((i + 1) * Math.PI / 12, radius, ropeY)), .06, steel);
    }
    const chair = chairCarrier();
    chair.position.set(entry, ropeY, uphill);
    chair.rotation.y = Math.PI / 2;
    chair.userData.inkNoHull = true;
    terminal.add(chair);
  }
  surfaces.draw();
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

/** One loose apron surrounds the two packed lines, so the split has no cut-out edges. */
function plazaTracks(world: THREE.Group, at: Surface, finish: number) {
  const { chair, village, stop, end, width } = LIFT_PLAZA_LAYOUT;
  const { lerp, smoothstep } = THREE.MathUtils;
  const start = stop - 2, entry = start - 3;
  const ground = plazaGround((s, d) => at(finish + s, d));
  function line(s: number, target: typeof chair | typeof village) {
    const split = smoothstep(s, start, target.x);
    return lerp(Math.sign(target.d) * .78 * smoothstep(s, entry, start), target.d, split);
  }
  ground.surface(entry, end, -width - 2, width + 2, (s, d, sample) => {
    const flare = lerp(3, width + 1.3, smoothstep(s, start, stop + 7));
    const verge = Math.abs(d) + .25 * Math.sin(s * 2.3 + d) + .14 * Math.sin(s * 5.2 - d * 3);
    sample.alpha = (1 - smoothstep(verge, flare - 1.7, flare)) *
      smoothstep(s, entry, start + 1) * (1 - smoothstep(s, end - 3, end));
    const dock = smoothstep(s, chair.x - 4, chair.x - 1);
    const edge = 1.45 + .8 * dock + .12 * Math.sin(s * 2.6 + d * 4);
    const distance = Math.min(Math.abs(d - line(s, village)), Math.abs(d - line(s, chair)));
    sample.pack = (1 - smoothstep(distance, .47 + dock, edge)) * (1 - smoothstep(s, chair.x + 1, end - 1));
  });
  for (const [target, paint] of [[village, villagePaint], [chair, orange]] as const) {
    for (const s of [stop + 3.4, stop + 6.9]) {
      ground.arrow(s, line(s, target), (line(s + .2, target) - line(s - .2, target)) / .4, paint);
    }
    // The platform and board are already at the portals; leave the bar on the open apron in front.
    ground.stopBar(target.x - 2.25, target.d, 1.18, paint);
  }
  ground.draw(world, 'Lift Plaza gravel and wayfinding');
}

/** One terminal design in each run's local frame. Nothing is added to the survey or to the racing line. */
export function liftScenery(course: Course, at: Surface, board: Board, world: THREE.Group, plazaFinish: number): void {
  const transfer = course.trail?.id === CANYON_RETURN.id;
  const outpost = hasCanyonOutpost(course);
  const summit = hasLiftSummit(course);
  const plaza = Number.isFinite(plazaFinish);
  if (!transfer && !outpost && !plaza && !summit) return;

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
  if (plaza) {
    const { chair, village } = LIFT_PLAZA_LAYOUT;
    plazaTracks(world, at, plazaFinish);
    liftPlaza(frame(LIFT_PLAZA, { x: plazaFinish + chair.x, d: chair.d, yaw: .25 }), board);
    villageBoard(frame(MOUNTAIN_VILLAGE, { x: plazaFinish + village.x, d: village.d, yaw: -.25 }), board);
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
