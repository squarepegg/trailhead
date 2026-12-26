import { LIFT_PLAZA } from '@viz/core';
import * as THREE from 'three';
import { hasPlazaRideOut } from './lift-plaza-layout.ts';
import { hasCanyonOutpost, hasLiftSummit } from './lift-scenery.ts';
import type { Course } from './course.ts';
import { highCountry, type Site } from './high-country.ts';
import { localName } from './locals.ts';
import { CREW } from './rivals.ts';
import { Audience, pressSide } from './park-events.ts';
import { bar, cedar, gold, props, red, startTraffic, steel, timber, white } from './park-life.ts';
import type { Run } from './run.ts';
import { A_LINE_RUSH, TUNNEL } from './rush.ts';

type Point = [number, number, number];
type Board = (w: number, h: number, paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) => THREE.Mesh;

/** Build in trail coordinates. Keep moving limbs out of the static scenery batch. */
export function raceVillage(course: Course, at: (x: number, d: number) => Point, board: Board, world: THREE.Group, sites: readonly Site[]) {
  const { ground, plan } = course;
  const batch = props();
  const { box, rail, bike, wheel, draw } = batch;
  const terrain = highCountry(world, course, at, sites, batch);
  const classic = course.trail?.id === A_LINE_RUSH.id;
  const plaza = hasPlazaRideOut(course);
  const point = (x: number, d: number, up: number) => {
    const p = new THREE.Vector3(...at(x, d));
    p.y += up;
    return p;
  };
  const traffic = startTraffic(world, point, course, sites.find(s => s.kind === 'lift')?.x);
  const local = (base: THREE.Vector3, h: number) => {
    const c = Math.cos(h), s = Math.sin(h);
    return (x: number, y: number, z = 0) => new THREE.Vector3(base.x + x * c - z * s, base.y + y, base.z + x * s + z * c);
  };
  function sign(x: number, d: number, up: number, width: number, name: string) {
    const m = board(width, width * 0.22, (ctx, w, h) => {
      ctx.fillStyle = '#132d31'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffaf2d'; ctx.fillRect(0, 0, w, h * 0.09);
      ctx.fillStyle = '#fff5db'; ctx.textAlign = 'center'; ctx.font = `italic 1000 ${h * 0.59}px system-ui`;
      ctx.fillText(name, w / 2, h * 0.75, w * 0.92);
    });
    m.position.copy(point(x, d, up));
    m.rotation.y = -plan.at(x).h - Math.PI / 2;
    world.add(m);
    return m;
  }
  const free = course.activity?.kind === 'freeride';
  const winter = course.activity?.season === 'winter';
  const trail = course.trail!;
  // Match the jersey, name and bike of the local riders in the lodge.
  const host = [...trail.id].reduce((seed, c) => seed + c.charCodeAt(0), 0);
  for (let i = 0; i < 2; i++) {
    const localRider = CREW[(host + i) % CREW.length]!;
    const x = free ? 11 + i * 3 : 16.9 + i * 3;
    const side = i === 0 ? -1 : 1;
    const kit = new THREE.Color().setHSL(localRider.hue / 360, .8, .52, THREE.SRGBColorSpace).getHex();
    const d = side * 2.65;
    const h = plan.at(x).h + .27 * side;
    const p = local(point(x, d, 0), h);
    bike(p(0, .02, -side * .42), h, kit, .24 * side);
    box(p(0, 1.1), .48, .68, .32, kit, h);
    box(p(0, 1.6), .33, .35, .32, 0xb87551, h);
    box(p(0, 1.76, -.04 * side), .43, .2, .47, kit, h);
    box(p(0, 1.61, -.16 * side), .38, .12, .12, steel, h);
    for (const s of [-1, 1]) {
      rail(p(s * .13, .84), p(s * .23, -.14), .165, steel);
      rail(p(s * .21, 1.34), p(s * .36, .96, -side * .36), .14, kit);
    }
    const name = sign(x, d, 2.18, 1.48, localName(localRider.name));
    name.castShadow = false;
  }
  // Stagger the buildings on piles instead of flattening the rideable
  // run-out. The signs face uphill above the crowd and the corral rails.
  function cabin(x: number, side: number, label: string, trim: number) {
    const d = side * 7.4;
    const h = plan.at(x).h;
    const p = local(point(x, d, .5), h);
    for (const a of [-2.2, 2.2]) for (const b of [-2.42, 2.42]) {
      box(p(a, -.88, b), .38, 3.2, .38, timber, h);
    }
    box(p(0, .24), 6, .44, 6.72, cedar, h);
    box(p(.74, 2.38), 4.5, 4.18, 5.56, timber, h);
    box(p(-1.58, 1.84, 1.64), .17, 2.77, 1.37, trim, h);
    for (const z of [-1.92, -.26]) {
      box(p(-1.55, 2, z), .14, 1.8, 1.42, 0xffc470, h);
      box(p(-1.65, 2, z), .12, .11, 1.5, timber, h);
      box(p(-1.65, 2, z), .12, 1.86, .09, timber, h);
    }
    box(p(.33, 4.54), 6.17, .44, 6.3, trim, h);
    box(p(.33, 4.89), 6.25, .31, 6.44, winter ? white : steel, h);
    for (const s of [-1, 1]) box(p(-2.45, 2.47, s * 2.66), .23, 4.21, .23, cedar, h);
    box(p(-2.55, 3.94), .19, 1.12, 5.63, steel, h);
    const panel = sign(x, d, 0, 4.77, label);
    panel.position.copy(p(-2.67, 3.97));
    return p;
  }
  if (!free || trail.id === 'lower-mountain') {
    const shopX = ground.length - 32;
    const shop = cabin(shopX, -1, 'BIKE SHOP', 0x1dade1);
    const stand = plan.at(shopX).h + Math.PI / 2;
    rail(shop(-2.12, .47), shop(-2.12, 1.66), .116, red);
    rail(shop(-2.12, 1.63), shop(-2.52, 1.63), .086, steel);
    for (const s of [-1, 1]) rail(shop(-2.12, .83), shop(-2.67, .44, s * .47), .09, steel);
    bike(shop(-2.51, .82), stand, red);
    bike(shop(-2.42, .51, 2), stand, gold, -.27);
    if (!plaza && !hasCanyonOutpost(course)) {
      const club = cabin(ground.length - 20, 1, 'CLUBHOUSE', red);
      const h = plan.at(ground.length - 20).h;
      for (let i = -2; i <= 2; i++) box(club(-2.82, 3.11, i * .99), .18, .55, .4, i % 2 ? red : white, h);
    }
    const press = cabin(ground.length - 9, -1, 'TRAIL PHOTOS', gold);
    const camera = plan.at(ground.length - 9).h;
    for (let i = 0; i < 3; i++) {
      const a = 2 * Math.PI * i / 3;
      rail(press(-2.28, 1.72), press(-2.28 + .57 * Math.cos(a), .46, .57 * Math.sin(a)), .063, steel);
    }
    box(press(-2.28, 1.93), .43, .38, .54, steel, camera);
    rail(press(-2.4, 1.97), press(-2.99, 2.05), .24, white);
    box(press(-3, 2.05), .16, .27, .27, steel, camera);
  }
  if (free) {
    draw(world);
    return (run: Run, time: number) => {
      terrain(run.bike.x, time);
      traffic(run.bike.x, time);
    };
  }
  const motion = props();
  const audience = new Audience(course);
  // The Summit sign needs an open sightline from the terrace to the timing banner.
  const openStart = hasLiftSummit(course);
  const gate = plan.at(8).h;
  // The prop offsets expand with the riding surface and shoulder on wider trails.
  const span = (x: number, d: number) => {
    const a = at(x, -d), b = at(x, d);
    return Math.hypot(a[0] - b[0], a[2] - b[2]);
  };
  for (const side of [-1, 1]) {
    for (const x of openStart ? [9] : [1, 5, 9]) box(point(x, side * 2.4, 2.8), 0.26, 6.4, 0.26, timber, gate);
    if (openStart) box(point(1, side * 2.36, .45), .22, 1.24, .22, timber, gate);
    for (let i = 0; i < 6; i++) rail(point(1, side * 2.36, i * 0.2), point(9, side * 2.36, i * 0.2), 0.18, i % 2 ? cedar : timber);
    if (!openStart) rail(point(5, side * 2.4, 3.3), point(9, side * 2.4, 5.5), 0.22, cedar);
  }
  if (openStart) box(point(9, 0, 5.7), .27, .27, span(9, 2.4) + .4, timber, gate);
  else box(point(5, 0, 5.7), 9.5, 0.27, span(5, 2.4) + 1.5, timber, gate);
  sign(8.8, 0, 4.9, 5.2, classic ? 'A-LINE   /   RUSH' : course.trail!.name.toUpperCase());
  bike(point(4.5, -1.95, 0.03), gate, 0x2bc2a3, -0.39);
  bike(point(7, 1.95, 0.03), gate, gold, 0.39);
  const timer = sign(8.7, -2.28, 1.85, 2.12, '00:00.0');
  const texture = (timer.material as THREE.MeshBasicMaterial).map!;
  const panel = texture.image as HTMLCanvasElement;
  const pen = panel.getContext('2d')!;

  const arms: { x: number; index: number; shoulder: THREE.Vector3; sign: number; h: number }[] = [];
  const flashes: { x: number; flash: THREE.Mesh }[] = [];
  const vest = 0xd2f734;
  function marshal(x: number, side: number) {
    const h = plan.at(x).h - side * 0.55;
    const p = local(point(x, side * 2.47, 0), h);
    for (const s of [-1, 1]) {
      rail(p(0, 0.87, 0.14 * s), p(0.12 * s, -0.15, 0.24 * s), 0.17, steel);
      box(p(0, 1.25, 0.16 * s), 0.37, 0.57, 0.045, white, h);
    }
    box(p(0, 1.14), 0.36, 0.72, 0.5, vest, h);
    box(p(0, 1.02), 0.38, 0.105, 0.52, white, h);
    box(p(0, 1.66), 0.33, 0.37, 0.33, 0x955d3e, h);
    box(p(-0.05, 1.86), 0.47, 0.16, 0.39, red, h);
    rail(p(0, 1.4, 0.24), p(-0.27, 1.54, 0.31), 0.16, steel);
    box(p(-0.28, 1.62, 0.31), 0.11, 0.27, 0.13, steel, h);
    rail(p(0, 1.4, -0.23), p(-0.42, 1.15, -0.39), 0.15, steel);
    rail(p(-0.42, 0.93, -0.39), p(-0.42, 2.29, -0.39), 0.045, timber);
    box(p(-0.42, 2.05, -0.73), 0.05, 0.5, 0.7, gold, h);
  }
  marshal(10.4, 1);

  // Kneeling at a detached wheel. The pump handle and both hands share one stroke.
  const repairH = plan.at(14).h - 0.74;
  const pitStop = local(point(14, -2.67, 0), repairH);
  bike(pitStop(0.94, 0, -0.54), repairH, red, -0.25, true);
  wheel(pitStop(-0.43, 0.36, 0.56), repairH, -0.14);
  box(pitStop(-0.82, 0.11, -0.09), 0.48, 0.23, 0.29, red, repairH);
  rail(pitStop(-0.52, 0.08, 0.58), pitStop(-0.55, 0.09, 0.17), 0.043, steel);
  rail(pitStop(-0.55, 0.06, 0.17), pitStop(-0.55, 0.51, 0.17), 0.085, gold);
  rail(pitStop(0.26, 0.48), pitStop(-0.04, 0.94), 0.4, 0x168b89);
  box(pitStop(-0.21, 1.08), 0.32, 0.33, 0.33, 0xbb7c50, repairH);
  box(pitStop(-0.27, 1.23), 0.46, 0.14, 0.37, steel, repairH);
  const handle = motion.rail(pitStop(-0.55, 0.7, 0), pitStop(-0.55, 0.7, 0.34), 0.063, steel);
  const piston = motion.rail(pitStop(-0.55, 0.48, 0.17), pitStop(-0.55, 0.7, 0.17), 0.045, white);
  const hands = [-1, 1].map(side => {
    rail(pitStop(0.3, 0.51, side * 0.15), pitStop(0.15, 0.12, side * 0.2), 0.2, steel);
    rail(pitStop(0.15, 0.12, side * 0.2), pitStop(0.63, 0.1, side * 0.22), 0.16, steel);
    const shoulder = pitStop(-0.05, 0.88, side * 0.2);
    const hand = pitStop(-0.55, 0.7, 0.17 + side * 0.17);
    return { index: motion.rail(shoulder, hand, 0.14, 0x168b89), shoulder, hand };
  });
  const pumpBase = pitStop(-0.55, 0.48, 0.17), pumpTop = pitStop(-0.55, 0.7, 0.17);

  function fans(area: number, side: number, press: boolean) {
    const kits = [red, 0x187b87, gold, 0x405164, 0x923b56, white];
    const fence = (x: number, y: number) => point(x, side * 2.04, y);
    for (let i = 0; i < 14; i++) {
      const x = area + (i - 6.5) * 1.28;
      const h = plan.at(x).h;
      box(fence(x, 0.4), 0.09, 1.2, 0.09, timber, h);
      if (i) for (const y of [0.46, 0.88]) rail(fence(x - 1.28, y), fence(x, y), 0.08, y > 0.5 ? gold : red);
      if (press && (i === 6 || i === 7)) continue;
      const limb = local(point(x, side * (2.56 + 0.22 * Math.sin(i * 4)), 0), h);
      const kit = kits[(i * 5 + 1) % kits.length]!;
      const height = 1.52 + 0.14 * Math.cos(i * 8);
      box(limb(0, height - 0.48), 0.47, 0.7, 0.34, kit, h);
      box(limb(0, height), 0.31, 0.35, 0.32, i % 3 ? 0xc88d61 : 0x794a36, h);
      box(limb(0, height + 0.16, -side * 0.04), 0.35, 0.16, 0.43, i % 4 ? steel : white, h);
      for (const s of [-1, 1]) {
        rail(limb(s * 0.13, height - 0.75), limb(s * 0.19, -0.14), 0.16, steel);
        const shoulder = limb(s * 0.18, height - 0.27);
        const index = motion.rail(shoulder, limb(s * 0.5, height - 0.6), 0.14, kit);
        arms.push({ x, index, shoulder, sign: s, h });
      }
    }
    if (!press) return;
    const h = plan.at(area).h - side * 2.65;
    const p = local(point(area, side * 2.45, 0), h);
    for (const s of [-1, 1]) {
      rail(p(0, 0.86, 0.14 * s), p(0.18 * s, -0.12, 0.19 * s), 0.17, steel);
      rail(p(0, 1.34, 0.22 * s), p(0.35, 1.56, 0.15 * s), 0.14, red);
    }
    box(p(0, 1.11), 0.36, 0.68, 0.51, red, h);
    box(p(0, 1.28), 0.37, 0.22, 0.52, white, h);
    box(p(0, 1.63), 0.31, 0.35, 0.34, 0xc88d61, h);
    box(p(0, 1.81), 0.34, 0.12, 0.39, steel, h);
    box(p(0.28, 1.64), 0.23, 0.3, 0.41, steel, h);
    rail(p(0.36, 1.64), p(0.86, 1.8), 0.21, white);
    rail(p(0.75, 1.77), p(0.91, 1.82), 0.245, steel);
    const flash = new THREE.Mesh(new THREE.OctahedronGeometry(0.23), new THREE.MeshBasicMaterial({ color: 0xfffdeb, fog: false }));
    flash.position.copy(p(0.91, 1.84));
    world.add(flash);
    flashes.push({ x: area, flash });
  }
  for (const x of audience.areas) {
    const side = pressSide(course, x);
    fans(x, side, true);
    if (x === ground.length - 15 || (classic && x > ground.length - 120)) fans(x, -side, false);
  }

  const bowl = plan.turns[0];
  if (classic && bowl) {
    box(point(bowl.x0 - 12.9, -2.45, 0.75), 0.12, 1.8, 0.12, cedar, gate);
    sign(bowl.x0 - 13, -2.45, 1.6, 3, 'DUST BOWL');
  }
  const pit = ground.pits[0];
  if (classic && pit) {
    const road = (pit.x0 + pit.x1) / 2;
    const h = plan.at(road).h;
    const asphalt = point(road, 0, 0.05);
    const p = local(asphalt, h);
    box(asphalt, 5, 0.12, 24, 0x414a50, h);
    for (let d = -11; d < 12; d += 2.6) box(p(0, 0.075, d), 0.15, 0.02, 1.6, gold, h);
    for (const s of [-1, 1]) box(p(2.15 * s, 0.075), 0.12, 0.02, 24, white, h);
  }
  if (classic) {
    const last = course.features.findLast(f => f.lip !== undefined)?.lip;
    const landmark = (x: number, name: string) => {
      box(point(x, -2.8, 0.9), 0.13, 2.2, 0.13, cedar, plan.at(x).h);
      sign(x - 0.1, -2.8, 1.9, 3.15, name);
    };
    if (pit) landmark(pit.x0 - 23, 'ROAD GAP');
    if (TUNNEL < ground.length) landmark(TUNNEL, 'THE TUNNEL');
    if (last !== undefined) landmark(last - 20, 'MONEY JUMP');
  }
  const finish = ground.length - 5;
  marshal(finish - 20.7, -1);
  for (const s of [-1, 1]) box(point(finish, s * 2.7, 2.6), 0.75, 6.7, 0.75, red, plan.at(finish).h);
  const gantry = span(finish, 2.7) + 0.9;
  box(point(finish, 0, 5.3), 0.8, 1.6, gantry, red, plan.at(finish).h);
  sign(finish - 0.44, 0, 5.3, Math.min(6, gantry - 0.3), plaza ? LIFT_PLAZA.toUpperCase() : 'FINISH');
  draw(world);
  const people = motion.draw(world);
  people.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const pose = new THREE.Matrix4(), hand = new THREE.Vector3();
  let shown = -1;
  return (run: Run, sceneTime: number) => {
    const { x, time } = run.bike;
    audience.update(run);
    traffic(x, sceneTime);
    terrain(x, sceneTime);
    for (const p of flashes) {
      p.flash.visible = p.x === audience.flashAt;
      if (p.flash.visible) p.flash.scale.setScalar(run.condition === 'night' ? 1.4 : 1);
    }
    let moved = false;
    if (x < 24) {
      const y = pumpBase.y + 0.24 + 0.17 * Math.sin(sceneTime * 8.5);
      pumpTop.y = y;
      for (const a of hands) {
        a.hand.y = y;
        people.setMatrixAt(a.index, bar(pose, a.shoulder, a.hand, 0.14));
      }
      people.setMatrixAt(handle, bar(pose, hands[0]!.hand, hands[1]!.hand, 0.063));
      people.setMatrixAt(piston, bar(pose, pumpBase, pumpTop, 0.045));
      moved = true;
    }
    for (const a of arms) {
      const dx = a.x - x;
      if (dx < -10 || dx > 54) continue;
      const near = 1 - THREE.MathUtils.smoothstep(Math.abs(dx), 7, 38);
      const wave = Math.sin(sceneTime * 9 + a.x * 4 + a.sign);
      const angle = -0.83 + near * (0.56 + 1.52 * audience.response + 0.42 * wave);
      const span = a.sign * 0.58 * Math.cos(angle);
      hand.set(Math.cos(a.h) * span, 0.58 * Math.sin(angle), Math.sin(a.h) * span).add(a.shoulder);
      people.setMatrixAt(a.index, bar(pose, a.shoulder, hand, 0.14));
      moved = true;
    }
    if (moved) people.instanceMatrix.needsUpdate = true;
    const tick = Math.floor(time * 10);
    if (x > 12 || tick === shown) return;
    shown = tick;
    pen.fillStyle = '#101919'; pen.fillRect(0, 0, panel.width, panel.height);
    pen.font = 'bold 94px monospace'; pen.fillStyle = time ? '#83ffac' : '#ff633f';
    pen.fillText(`00:${(tick / 10).toFixed(1).padStart(4, '0')}`, 256, 89);
    texture.needsUpdate = true;
  };
}
