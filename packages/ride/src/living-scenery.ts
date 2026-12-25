import * as THREE from 'three';
import type { Course } from './course.ts';
import { descentScenery } from './descent-scenery.ts';
import { hasLiftSummit } from './lift-scenery.ts';
import { trailState } from './living-data.ts';
import { cedar, gold, props, red, steel, timber, white } from './park-life.ts';
import type { Run } from './run.ts';

const mint = 0x42d69d;

/** Shoulder dressing shares the actual survey's table lips and riding width. */
export function livingScenery(group: THREE.Group, course: Course, at: (x: number, d: number) => THREE.Vector3):
  ((run: Run, time: number) => void) | undefined {
  const t = course.activity?.living;
  if (!t) return;
  const { rail, box, draw } = props();
  const state = trailState(t), edge = course.trail!.track!.width;
  const color = state === 'Under construction' ? gold : state === 'Overgrown' ? 0xa1b544 : mint;
  const point = (x: number, d: number, up: number) => {
    const p = at(x, d);
    p.y += up;
    return p;
  };
  const heading = (x: number) => course.plan.at(x).h;
  const gate = (x: number, d: number, height: number) => {
    const y = course.ground.height(x) + height;
    const end = (side: number) => at(x, side * d).setY(y);
    for (const side of [-1, 1]) rail(point(x, side * d, -.4), end(side), .22, timber);
    rail(end(-1), end(1), .26, cedar);
    return at(x, 0).setY(y);
  };
  // A single printed trailhead beam, facing the rider at the drop-in.
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#122f32'; ctx.fillRect(0, 0, 1024, 192);
  ctx.fillStyle = `#${color.toString(16)}`; ctx.fillRect(0, 176, 1024, 16);
  ctx.textAlign = 'center'; ctx.font = 'italic 1000 88px system-ui';
  ctx.fillStyle = '#fff3d2'; ctx.fillText(t.repo.toUpperCase(), 512, 94, 965);
  ctx.font = 'bold 44px system-ui'; ctx.fillStyle = '#ffda74';
  const source = t.demo ? 'SIMULATION' : t.edition ? 'PREVIEW' : `${t.commits} COMMITS`;
  ctx.fillText(t.race ? `${t.release!.tag} CUP` : `${state.toUpperCase()}  /  ${source}`, 512, 155, 960);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 1.35), new THREE.MeshBasicMaterial({ map }));
  // At the shared Summit this leaves the hut and the valley visible below the beam.
  const summit = hasLiftSummit(course);
  const gateX = summit ? 14 : 18;
  sign.position.copy(gate(gateX, 3.5, summit ? 5.5 : 3.7));
  sign.rotation.y = -heading(gateX) - Math.PI / 2;
  sign.position.addScaledVector(sign.getWorldDirection(new THREE.Vector3()), .16);
  group.add(sign);

  const sides = [-1, 1];
  if (state === 'Under construction') {
    for (const side of sides) for (let x = 26; x < course.ground.length - 20; x += 26) {
      const d = side * (edge + .85);
      for (const leg of [-1, 1]) rail(point(x + leg * .63, d, -.16), point(x + leg * .63, d, 1.13), .11, steel);
      for (let i = -3; i <= 3; i++) {
        box(point(x + i * .28, d, .86), .29, .38, .15, i % 2 ? white : red, heading(x));
      }
      box(point(x, d, 1.18), .2, .22, .17, gold, heading(x));
    }
  } else if (state === 'Overgrown') {
    for (const side of sides) for (let x = 21; x < course.ground.length - 14; x += 2.3) {
      if (course.ground.pits.some(p => x > p.x0 - 1 && x < p.x1 + 1)) continue;
      const d = side * (edge + .42 + .28 * Math.sin(x));
      const foot = point(x, d, -.09);
      for (let blade = -1; blade <= 1; blade++) {
        const tip = point(x + blade * .45, d - side * .53, .57 + .38 * Math.cos(x + blade));
        rail(foot, tip, .15, blade === 0 ? 0x346339 : 0x769534);
      }
    }
  } else if (state === 'Restored') {
    for (let x = 27; x < course.ground.length - 18; x += 22) {
      const d = (x % 4 === 1 ? -1 : 1) * (edge + 1.1);
      for (let i = 0; i < 3; i++) {
        const z = d + (i - 1) * .3;
        rail(point(x, z, .16), point(x + 3, z, .16), .29, cedar);
        box(point(x - .02, z, .16), .045, .23, .23, 0xffc787, heading(x));
      }
      rail(point(x + 1, d, .44), point(x + 1, d, 1.6), .08, timber);
      box(point(x + 1, d, 1.4), .08, .38, .52, mint, heading(x));
    }
  }
  for (const f of course.features) if (f.kind === 'table') {
    // A branch and its merge on both sides of each take-off.
    for (const side of sides) {
      const x = f.lip!, d = side * (edge + .55);
      rail(point(x, d, -.24), point(x, d, 1.6), .085, steel);
      const joint = point(x, d + side * .39, 1.27);
      rail(point(x, d, .83), joint, .09, mint);
      rail(joint, point(x, d, 1.6), .09, mint);
      box(point(x, d, 1.62), .17, .17, .17, gold);
    }
  }
  if (t.race) {
    const x = course.stretches[0]!.sections.at(-2)!.x0 + 4;
    const post = gate(x, 3.5, 4.1), h = heading(x);
    for (let i = -7; i <= 7; i++) for (let j = 0; j < 2; j++) {
      box(at(x, i * .46).setY(post.y + .27 + .46 * j), .21, .46, .46, (i + j) % 2 ? white : steel, h);
    }
  }
  if (t.descent) descentScenery(group, course, at, { rail, box });
  draw(group);
  // The two trailhead beacons pulse together on worksites, alternate on race day.
  const beacons = new THREE.Group();
  for (const side of sides) {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(.17, 8, 6), new THREE.MeshBasicMaterial({ color: t.race ? gold : color }));
    lamp.position.copy(at(gateX, side * 3.46)).setY(sign.position.y + .87);
    beacons.add(lamp);
  }
  group.add(beacons);
  return (run, time) => {
    beacons.visible = run.bike.x < 38;
    if (!beacons.visible) return;
    const scale = .85 + .25 * Math.sin(time * 6);
    beacons.children[0]!.scale.setScalar(scale);
    beacons.children[1]!.scale.setScalar(t.race ? 1.7 - scale : scale);
  };
}
