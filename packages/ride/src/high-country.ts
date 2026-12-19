import * as THREE from 'three';
import type { Course } from './course.ts';
import { hash01, type Surface } from './ink.ts';
import type { TrailLine } from './lines.ts';
import { cedar, gold, props, red, steel, white } from './park-life.ts';
import { exposure } from './rush.ts';
import { treadAt } from './tread.ts';

interface Blocks {
  box(position: THREE.Vector3, width: number, height: number, depth: number, tint: number, heading: number): void;
}
export type Site = { x: number; kind: 'creek' | 'crew' | 'elk' | 'lift' };

/** Survey the shoulders before placing trunks or boulders. Especially on
 * short custom runs, omit a site rather than cover a jump or a fork. */
export function survey(c: Course, crowds: readonly number[], lines: readonly TrailLine[]): Site[] {
  const { trail, plan, ground } = c;
  const sites: Site[] = [];
  if (!trail?.downhill) return sites;
  const end = ground.length - (c.activity?.kind === 'freeride' ? 76 : 51);
  const branch = trail.secret;
  const design = c.activity?.blueprint;
  const authored = design && c.stretches[0]!.sections.filter((_, i) => design.pieces[i]?.decor.length);
  function place(kind: Site['kind'], fraction: number) {
    const target = Math.round(fraction * ground.length);
    for (let i = 0; i < end; i++) {
      const x = target + (i % 2 ? i + 1 : -i);
      if (x < 68 || x > end || exposure(x, trail) || exposure(x - 5, trail) || exposure(x + 5, trail)) continue;
      if (sites.some(s => Math.abs(s.x - x) < 25) || crowds.some(cx => Math.abs(cx - x) < 15)) continue;
      if (authored?.some(s => x > s.x0 - 5 && x < s.x1 + 5)) continue;
      if (ground.pits.some(p => x > p.x0 - 7 && x < p.x1 + 7) || (branch && x > branch.x0 - 15 && x < branch.x1 + 15)) continue;
      if (lines.some(l => x > l.x0 - 5 && x < l.x1 + 5) || c.features.some(f => f.lip !== undefined && x > f.lip - 6 && x < f.lip + 14)) continue;
      if (kind === 'creek') {
        if (Math.abs(plan.turn(x)) > .012 || Math.abs(ground.slope(x)) > .32) continue;
        if (ground.decks.some(d => x > d.xs[0]! - 3 && x < d.xs[d.xs.length - 1]! + 3) ||
            c.furniture?.some(f => x > f.x0 - 3 && x < f.x1 + 3)) continue;
        if (treadAt(x, 0, plan.turn(x), trail, c.event) !== 'hardpack') continue;
      }
      sites.push({ kind, x });
      return;
    }
  }
  place('creek', .35);
  place('lift', .61);
  place('crew', .21);
  place('elk', .78);
  return sites;
}

/** A narrow fall, broken ledge, plunge pool and shallow ford share one
 * continuous ribbon. V is distance down the water, not down the race line. */
function creek(world: THREE.Group, at: Surface, x: number, rocks: Blocks, h: number) {
  const position: number[] = [], uv: number[] = [], index: number[] = [];
  const across = 10;
  function row(d: number, rise: number, width: number, v: number) {
    for (let j = 0; j <= across; j++) {
      const u = j / across;
      const s = x + (u - .5) * width + .16 * Math.sin(.91 * d);
      const p = at(s, d);
      const i = position.length / 3;
      position.push(p[0], p[1] + rise, p[2]);
      uv.push(u, v);
      if (i > across && j) index.push(i - across - 2, i - 1, i, i - across - 2, i, i - across - 1);
    }
  }
  row(-6, 4.7, 1.3, 0);
  row(-4.4, 5.05, 1.6, 1);
  row(-3.86, 4.72, 1.74, 1.5);
  row(-3.55, 2.1, 1.96, 4);
  row(-3.18, 1.97, 2.5, 4.5);
  row(-2.85, .22, 2.85, 6.5);
  row(-2.5, .13, 3, 7);
  row(-2.05, .08, 2.4, 7.45);
  for (let i = -9; i <= 9; i++) {
    const d = i * .2;
    row(d, .034, 1.85 + .27 * Math.sin(3 * d), 9.5 + d);
  }
  for (const d of [1.85, 2.05, 2.5, 3.1, 4.3, 6, 9, 12, 18]) row(d, .07, 1.9 + .36 * Math.sin(d), 9.5 + d);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const t = { value: 0 };
  const mat = new THREE.MeshStandardMaterial({ color: 0x42b4bd, roughness: .28, side: THREE.DoubleSide, transparent: true, opacity: .76 });
  mat.onBeforeCompile = shader => {
    shader.uniforms.streamTime = t;
    shader.vertexShader = '#define USE_UV\n' + shader.vertexShader;
    shader.fragmentShader = '#define USE_UV\nuniform float streamTime;\n' + shader.fragmentShader.replace('#include <color_fragment>', /* glsl */ `
      #include <color_fragment>
      float flow = vUv.y - 3.6 * streamTime;
      float strand = sin(vUv.x * 42. + sin(3. * flow)) + .52 * sin(139. * vUv.x + 1.7 * flow);
      float foam = smoothstep(.56, 1.5, strand + .6 * sin(5. * flow + strand));
      float pool = 1. - smoothstep(.1, .83, abs(vUv.y - 6.72));
      float froth = min(1., foam + .57 * pool + .24 * (1. - smoothstep(6., 7., vUv.y)));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.88, .97, 1.), froth);
      diffuseColor.a = mix(.61, 1., froth);
    `);
  };
  mat.forceSinglePass = true;
  const water = new THREE.Mesh(geometry, mat);
  water.receiveShadow = true;
  water.userData.ink = true;
  world.add(water);
  for (let i = -5; i <= 5; i++) {
    const p = new THREE.Vector3(...at(x + .95 * i, -5.45));
    const height = 4.83 - .14 * i * i + (i ? .75 * hash01(i) : 0);
    p.y += .5 * height - .38;
    rocks.box(p, 1.34, height + .68, 2.8 + hash01(i + 13) * .32, i % 2 ? 0x51606a : 0x677577, h + .09 * Math.sin(i));
    if (Math.abs(i) > 1) {
      p.set(...at(x + .94 * i, -3.77));
      rocks.box(p, 1.38, .85 * height, 1.47, 0x47515e, h - .3 * Math.sin(i));
    }
  }
  return (time: number) => { t.value = time; };
}

/** Enclosed valley gondolas. All cars are identical so translating an
 * entire row by one pitch hides the wrap at the edge of the forest. */
function gondolas(root: THREE.Group) {
  const cars = new THREE.Group();
  const towers = props(), cabs = props();
  const p = (d: number, up: number, dx = 0) => new THREE.Vector3(dx, 11 - .19 * d + up, d);
  towers.rail(p(-80, 0), p(80, 0), .095, steel);
  for (const d of [-23, 23]) {
    towers.rail(p(d, .3, 2.4), p(d, -27, 2.4), .54, steel);
    towers.rail(p(d, .3, 2.4), p(d, .3), .42, steel);
    towers.box(p(d, .16), .7, .31, 3.7, steel);
  }
  for (let d = -60; d <= 60; d += 20) {
    cabs.rail(p(d, 0), p(d, -1.36), .16, steel);
    cabs.box(p(d, -1.4), 2.66, .28, 3.2, red);
    cabs.box(p(d, -2.22), 2.43, 1.42, 2.97, 0x24455a);
    cabs.box(p(d, -3.18), 2.53, .61, 3.1, red);
    cabs.box(p(d, -2.91), 2.56, .13, 3.16, white);
    for (const side of [-1, 1]) {
      cabs.box(p(d + side * 1.44, -2.16), 2.5, 1.48, .096, steel);
      cabs.box(p(d, -2.16, side * 1.22), .09, 1.52, .12, steel);
    }
  }
  towers.draw(root);
  cabs.draw(cars);
  root.add(cars);
  return (time: number) => {
    const d = -(time * 5.5 % 20);
    cars.position.set(0, -.19 * d, d);
  };
}

function builder(root: THREE.Group) {
  const team = props(), pick = props();
  const p = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);
  for (const side of [-1, 1]) {
    team.rail(p(0, .82, side * .16), p(side * .25, -.11, side * .24), .19, steel);
    team.rail(p(.18, 1.25, side * .24), p(.4, 1, side * .14), .16, cedar);
    team.box(p(-1, .31, side * .34), .55, .58, .09, red);
  }
  team.rail(p(0, .74), p(.23, 1.31), .48, 0xb3da30);
  team.box(p(.11, 1.02), .54, .1, .5, white);
  team.box(p(.35, 1.52), .32, .33, .36, 0x9d6244);
  team.box(p(.38, 1.7), .48, .15, .41, gold);
  team.box(p(-1, .28), .54, .41, .65, steel);
  team.rail(p(-1.4, -.1), p(-1.4, 1.66), .07, cedar);
  team.box(p(-1.4, .21), .12, .54, .39, steel);
  const tool = new THREE.Group();
  tool.position.copy(p(.4, 1));
  pick.rail(p(-.1, 0), p(1.34, 0), .077, cedar);
  pick.box(p(1.34, 0), .115, .52, .16, steel);
  pick.box(p(1.34, -.23), .17, .07, .37, steel);
  for (const side of [-1, 1]) pick.rail(p(0, 0, .14 * side), p(.24 + side * .14, 0), .125, steel);
  team.draw(root);
  pick.draw(tool);
  root.add(tool);
  return (time: number) => { tool.rotation.z = -.96 + .71 * (1 + Math.cos(4.1 * time)); };
}

function elk(root: THREE.Group) {
  const herd = props();
  const p = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);
  herd.box(p(0, 1), 1.24, .56, .43, 0xb97943);
  herd.box(p(-.58, 1.05), .24, .36, .44, white);
  herd.rail(p(.49, 1.06), p(.79, 1.66), .36, 0x79462c);
  herd.box(p(.87, 1.64), .44, .32, .3, cedar);
  herd.box(p(1.13, 1.57), .18, .16, .21, steel);
  for (const s of [-1, 1]) {
    for (const x of [-.44, .44]) herd.rail(p(x, .83, s * .14), p(x + s * .1, -.13, s * .18), .099, 0x61372a);
    herd.rail(p(.74, 1.74, s * .09), p(.42, 2.28, s * .54), .067, white);
    herd.rail(p(.54, 2.02, s * .38), p(.75, 2.36, s * .46), .046, white);
    herd.box(p(.96, 1.7, s * .15), .061, .056, .03, steel);
    herd.rail(p(.75, 1.76, s * .09), p(.57, 1.9, s * .32), .108, cedar);
  }
  herd.draw(root);
  const y = root.position.y, heading = root.rotation.y;
  return (time: number, distance: number) => {
    const alert = 1 - THREE.MathUtils.smoothstep(distance, 7, 30);
    root.position.y = y + .039 * Math.sin(time * 2);
    root.rotation.y = heading - alert * 1.2;
  };
}

/** A single flock flushes from the edge of the trail. Drive the escape by
 * distance so a pause, rewind or a slow approach cannot miss the flight. */
function ravens(world: THREE.Group, course: Course, at: Surface) {
  const station = course.trail?.track?.cuts?.[0] ?? Math.min(44, course.ground.length - 19);
  const vertices: number[] = [], indices: number[] = [];
  for (let i = 0; i < 6; i++) {
    const x = .61 * i, y = hash01(i) * .76, z = 1.5 * hash01(i + 8);
    const n = vertices.length / 3;
    vertices.push(x, y, z - .29, x, y, z + .31, x + .29, y, z, x - .29, y, z,
      x + .75, y, z - .13, x - .75, y, z - .13);
    indices.push(n, n + 1, n + 2, n, n + 3, n + 1, n + 1, n + 2, n + 4, n + 1, n + 3, n + 5);
  }
  const geo = new THREE.BufferGeometry();
  const wings = new THREE.Float32BufferAttribute(vertices, 3).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', wings);
  geo.setIndex(indices);
  const flock = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x1b2431, side: THREE.DoubleSide }));
  flock.userData.inkNoHull = true;
  const [x, y, z] = at(station, 0);
  const h = course.plan.at(station).h;
  flock.rotation.y = -h;
  world.add(flock);
  return (rider: number, time: number) => {
    const flight = THREE.MathUtils.smoothstep(rider, station - 34, station + 9);
    flock.visible = flight > 0 && flight < 1;
    if (!flock.visible) return;
    const d = -11 + flight * 27;
    flock.position.set(x - d * Math.sin(h), y + 5.4 + flight * 4, z + d * Math.cos(h));
    for (let i = 0; i < 6; i++) {
      const tip = wings.getY(i * 6) + .33 * Math.sin(i * 3.2 + time * (9 + .45 * i));
      wings.setY(i * 6 + 4, tip);
      wings.setY(i * 6 + 5, tip);
    }
    wings.needsUpdate = true;
  };
}

export function highCountry(world: THREE.Group, course: Course, at: Surface, sites: readonly Site[], batch: Blocks) {
  const flock = ravens(world, course, at);
  const clocks = sites.map(({ x, kind }) => {
    if (kind === 'creek') {
      const flow = creek(world, at, x, batch, course.plan.at(x).h);
      return (_station: number, time: number) => flow(time);
    }
    const root = new THREE.Group();
    const d = kind === 'lift' ? 0 : kind === 'elk' ? -3.43 : -2.87;
    root.position.set(...at(x, d));
    root.rotation.y = -course.plan.at(x).h + (kind === 'elk' ? -.54 : 0);
    world.add(root);
    const update = kind === 'lift' ? gondolas(root) : kind === 'crew' ? builder(root) : elk(root);
    return (station: number, time: number) => {
      root.visible = station > x - 145 && station < x + 35;
      if (root.visible) update(time, x - station);
    };
  });
  return (station: number, time: number) => {
    flock(station, time);
    for (const tick of clocks) tick(station, time);
  };
}
