import * as THREE from 'three';
import type { Course } from './course.ts';
import { idleDays, isQuiet } from './descent.ts';
import { hash01 } from './ink.ts';
import { cedar, gold, red, steel, timber, white, type props } from './park-life.ts';

type At = (x: number, d: number) => THREE.Vector3;
type Props = Pick<ReturnType<typeof props>, 'rail' | 'box'>;

/** What a rider reads from the saddle: how long it has been quiet, where the boards stop, how deep the canyon is. Drawing only. */
export function descentScenery(group: THREE.Group, course: Course, at: At, { rail, box }: Props): void {
  const t = course.activity!.living!;
  const heading = (x: number) => course.plan.at(x).h;
  const point = (x: number, d: number, up: number) => {
    const p = at(x, d);
    p.y += up;
    return p;
  };

  /** A beam across the trail with one big line on it, facing the rider. */
  function gantry(x: number, title: string, note: string, paint: string) {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#17282d'; ctx.fillRect(0, 0, 1024, 256);
    ctx.fillStyle = paint; ctx.fillRect(0, 0, 1024, 14); ctx.fillRect(0, 242, 1024, 14);
    ctx.textAlign = 'center';
    ctx.font = 'italic 1000 138px system-ui'; ctx.fillStyle = '#fff3d2'; ctx.fillText(title, 512, 142, 980);
    ctx.font = 'bold 54px system-ui'; ctx.fillStyle = paint; ctx.fillText(note, 512, 212, 980);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const y = course.ground.height(x) + 5.4, half = 4;
    for (const side of [-1, 1]) {
      rail(point(x, side * half, -.6), at(x, side * half).setY(y + 1.1), .3, timber);
      rail(point(x + 1.5, side * half, -.4), at(x, side * half).setY(y - .3), .16, cedar);
    }
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2 * half, 2), new THREE.MeshBasicMaterial({ map }));
    sign.position.copy(at(x, 0)).setY(y);
    sign.rotation.y = -heading(x) - Math.PI / 2;
    group.add(sign);
  }

  const choice = course.trail?.choice;
  if (choice) {
    const { line, approach, safe } = choice;
    gantry(approach + 3, `${safe.toUpperCase()} ↑`,
      `${line.d > 0 ? '↗' : '↖'} ${line.name.toUpperCase()} · FAST`, '#78e3ba');
  }

  for (const [i, pit] of course.ground.pits.entries()) {
    const chute = course.features.find(f => f.kind === 'chute' && f.x1 < pit.x0 && f.x1 > pit.x0 - 70);
    if (!i && chute) gantry(chute.x0 + 6, `${idleDays(t).toLocaleString('en-US')} DAYS`, 'SINCE THE LAST PUSH', '#ff8338');
    river(pit.x0, pit.x1);
    // The old crossing: anchors on both walls and ropes that gave up in the middle.
    for (const side of [-1, 1]) for (const [x, way] of [[pit.x0 - 1.2, 1], [pit.x1 + 1.4, -1]] as const) {
      const top = point(x, side * 2.7, 2.6);
      rail(point(x, side * 2.7, -.8), top, .26, timber);
      let last = top;
      for (let j = 1; j <= 6; j++) {
        const next = at(x, side * 2.7).setY(top.y - .28 * j * j);
        next.lerp(at(x + way * 4, side * 2.7).setY(next.y), j / 6);
        rail(last, next, .07, steel);
        if (j > 2) box(next, .5, .07, .24, cedar, heading(x) + j);
        last = next;
      }
    }
  }

  for (const o of course.trail!.wild?.obstacles ?? []) if (o.kind === 'drop') {
    // Where the deck used to go: posts that carry nothing, either side of where the rider flies.
    for (let j = 0; j < 4; j++) for (const side of [-1, 1]) {
      const x = o.x1 + 2 + 4.2 * j, d = o.d + side * (o.half + .25), up = o.rise * (1.05 - .2 * j) - .5 * hash01(x + side);
      rail(point(x, d, -.4), point(x + .5 * hash01(x * side), d + .3 * side * hash01(x), up), .17, timber);
    }
    for (const side of [-1, 1]) {
      rail(point(o.x0 - 2, o.d + side * (o.half + .2), -.2), point(o.x0 - 2, o.d + side * (o.half + .2), 2.1), .16, timber);
      box(point(o.x0 - 2, o.d + side * (o.half + .2), 1.75), .1, .5, .62, side < 0 ? red : white, heading(o.x0));
    }
  }

  // Race gates make the lips and the way onto the landing legible before the rider reaches them.
  if (!isQuiet(t)) {
    const sections = course.stretches[0]!.sections;
    const firstMerge = sections.find(s => s.pullRequest);
    if (firstMerge) gantry(11, t.repo.toUpperCase(), `${Math.min(t.merges, 6)} MERGE JUMPS`, '#78e3ba');
    for (const f of course.features) if (f.lip !== undefined) {
      for (const [x, material] of [[f.lip - 3, gold], [f.zone?.x0 ?? f.x1, white]] as const) {
        const h = heading(x);
        for (const side of [-1, 1]) {
          const d = side * 2.35;
          rail(point(x, d, -.25), point(x, d, 2.5), .13, steel);
          box(point(x, d, 2.14), .1, .62, .78, material, h);
        }
      }
    }
    const last = sections.at(-2)!;
    const colours = [gold, white, red, 0x42d69d];
    for (let x = last.x0 + 4, i = 0; x < course.ground.length - 8; x += 7, i++) for (const side of [-1, 1]) {
      const d = side * 4.4;
      rail(point(x, d, -.3), point(x, d, 3.6), .07, steel);
      box(point(x, d + side * .4, 3.05), .05, .85, .74, colours[(i + (side > 0 ? 2 : 0)) % 4]!, heading(x) + Math.PI / 2);
    }
    gantry(last.x0 + 3, t.repo.toUpperCase(), t.race ? `${t.release!.tag} CUP` : `${t.merges} PULL REQUESTS MERGED`, '#ffda74');
  }

  function river(x0: number, x1: number) {
    const height = course.ground.height((x0 + x1) / 2) + 2.6;
    riverRibbon(group, 26, 14, (u, v, noise) =>
      at(x0 + 1.5 + (x1 - x0 - 3) * u, (v - .5) * 31.2).setY(height + .3 * noise));
  }
}

/** Faceted water and foam in one static batch, readable even in the canyon's shadow. */
export function riverRibbon(group: THREE.Group, rows: number, cols: number,
  at: (u: number, v: number, noise: number) => THREE.Vector3): void {
  const xyz: number[] = [], rgb: number[] = [], index: number[] = [], tint = new THREE.Color();
  for (let row = 0; row <= rows; row++) for (let col = 0; col <= cols; col++) {
    const i = xyz.length / 3, noise = hash01(i + 91);
    const p = at(col / cols, row / rows, noise);
    const edge = col < 2 || col > cols - 2, foam = edge || noise > .84;
    xyz.push(p.x, p.y, p.z);
    tint.setHex(foam ? 0xe4fbf6 : 0x12a7b8).multiplyScalar(.75 + .4 * noise).toArray(rgb, i * 3);
    if (row && col) index.push(i - cols - 2, i, i - cols - 1, i - cols - 2, i - 1, i);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
  geometry.setIndex(index);
  const water = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  water.userData.inkNoHull = true;
  group.add(water);
}
