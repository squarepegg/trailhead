import * as THREE from 'three';
import type { Course, Stretch } from './course.ts';
import { cedar, gold, props, red, steel, timber, white } from './park-life.ts';
import { buildingJumps, stretchCondition } from './trail-condition.ts';

/** A canvas-textured board (render3d's `textPlane`). */
export type TextPlane = (w: number, h: number, draw: (ctx: CanvasRenderingContext2D, cw: number, ch: number) => void) => THREE.Mesh;

/** Half the riding width the props stand clear of (render3d's `R3.trailHalf` plus a little). */
const CLEAR = 1.5;

/**
 * Dress each run of a repo lap for its repo's trail condition (docs/TRAIL-CONDITIONS.md): tape and a CLOSED sign at a closed run's
 * drop-in, a start arch and flags on race day, stakes and string on the jumps under construction, ferns and deadfall beside an overgrown
 * run. Drawing only: nothing here is in the ground or the features, so the sim never sees it. Still rideable: the tape is snapped.
 */
export function conditionScenery(group: THREE.Group, course: Course, at: (x: number, d: number) => THREE.Vector3, textPlane: TextPlane): void {
  const { rail, box, draw } = props();
  const point = (x: number, d: number, up: number) => at(x, d).add(new THREE.Vector3(0, up, 0));
  const heading = (x: number) => course.plan.at(x).h;
  /** A board on the far side of the run, facing across it to the camera (which rides to the right, as `#signs` does), on a post. */
  const board = (x: number, d: number, up: number, plane: THREE.Mesh, post = true) => {
    const h = heading(x);
    plane.position.copy(point(x, d, up)).add(new THREE.Vector3(-Math.sin(h) * 0.14, 0, Math.cos(h) * 0.14));
    plane.rotation.y = -h;
    group.add(plane);
    if (post) rail(point(x, d, -0.1), point(x, d, up - 0.2), 0.08, timber);
  };
  /** Red and white tape from a to b, sagging in the middle. */
  const tape = (a: THREE.Vector3, b: THREE.Vector3, sag: number, pieces = 8) => {
    for (let i = 0; i < pieces; i++) {
      const p = (t: number) => a.clone().lerp(b, t).add(new THREE.Vector3(0, -sag * 4 * t * (1 - t), 0));
      rail(p(i / pieces), p((i + 1) / pieces), 0.05, i % 2 ? white : red);
    }
  };
  let any = false;
  for (const s of course.stretches) {
    const condition = stretchCondition(s);
    if (condition === 'open') continue;
    any = true;
    if (condition === 'closed') closed(s);
    else if (condition === 'race') race(s);
    else if (condition === 'building') building(s);
    else overgrown(s);
  }
  if (!any) return;
  draw(group);

  function building(s: Stretch): void {
    const jumps = buildingJumps(course, s);
    for (const side of [-1, 1]) {
      let last: THREE.Vector3 | null = null;
      for (const f of jumps) {
        for (const x of [f.x0 - 1, f.x1 + 1]) {
          const d = side * CLEAR;
          rail(point(x, d, -0.1), point(x, d, 0.75), 0.06, cedar);
          box(point(x, d, 0.78), 0.12, 0.08, 0.12, gold, heading(x));
          const top = point(x, d, 0.62);
          if (last) rail(last, top, 0.02, gold);
          last = top;
        }
      }
    }
    const first = jumps[0];
    if (!first) return;
    const n = jumps.length;
    board(first.x0 - 5, -3.2, 1.3, textPlane(2.6, 1.1, (ctx, w, h) => {
      ctx.fillStyle = '#ffb62c';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#152e33';
      ctx.textAlign = 'center';
      ctx.font = `900 ${h * 0.3}px system-ui`;
      ctx.fillText('TRAIL WORK', w / 2, h * 0.42, w * 0.9);
      ctx.font = `700 ${h * 0.2}px system-ui`;
      ctx.fillText(`${n} ${n === 1 ? 'jump' : 'jumps'} being built`, w / 2, h * 0.75, w * 0.9);
    }));
  }

  function closed(s: Stretch): void {
    const x = s.x0 + 4;
    const posts = [-1, 1].map((side) => {
      rail(point(x, side * 2.4, -0.1), point(x, side * 2.4, 1.1), 0.1, timber);
      return point(x, side * 2.4, 0.95);
    });
    // Snapped in the middle: the run is closed, and still rideable.
    for (const [i, top] of posts.entries()) {
      const side = i === 0 ? -1 : 1;
      tape(top, point(x, side * 0.7, 0.25), 0.12, 6);
    }
    // Tape along the shoulders past the drop-in.
    for (const side of [-1, 1]) tape(point(x, side * 2.4, 0.95), point(x + 14, side * 2.4, 0.95), 0.25);
    const failed = s.view.health?.ci?.failed ?? [];
    board(s.x0 + 1.5, -3.4, 1.5, textPlane(2.6, 1.3, (ctx, w, h) => {
      ctx.fillStyle = '#b8261a';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#fff3d2';
      ctx.lineWidth = h * 0.05;
      ctx.strokeRect(h * 0.06, h * 0.06, w - h * 0.12, h - h * 0.12);
      ctx.fillStyle = '#fff3d2';
      ctx.textAlign = 'center';
      ctx.font = `900 ${h * 0.34}px system-ui`;
      ctx.fillText('CLOSED', w / 2, h * 0.48, w * 0.86);
      ctx.font = `600 ${h * 0.16}px system-ui`;
      ctx.fillText(failed.length ? `CI: ${failed.join(', ')}` : 'build failing', w / 2, h * 0.76, w * 0.86);
    }));
  }

  function race(s: Stretch): void {
    const x = s.x0 + 3;
    const tops = [-1, 1].map((side) => {
      rail(point(x, side * 2.8, -0.1), point(x, side * 2.8, 4.2), 0.18, steel);
      return point(x, side * 2.8, 4.2);
    });
    rail(tops[0]!, tops[1]!, 0.22, steel);
    const tag = s.view.health?.release?.tag;
    // The arch reads edge-on from the camera, so the banner hangs on the far side between two poles, facing it.
    for (const bx of [x + 1, x + 6.5]) rail(point(bx, -3, -0.1), point(bx, -3, 3.1), 0.08, steel);
    board(x + 3.75, -3, 2.8, textPlane(5, 0.8, (ctx, w, h) => {
      for (let i = 0; i < 20; i++) {
        ctx.fillStyle = i % 2 ? '#152e33' : '#fff3d2';
        ctx.fillRect((i * w) / 20, 0, w / 20, h * 0.16);
      }
      ctx.fillStyle = '#152e33';
      ctx.fillRect(0, h * 0.16, w, h * 0.84);
      ctx.fillStyle = '#ffda74';
      ctx.textAlign = 'center';
      ctx.font = `italic 900 ${h * 0.5}px system-ui`;
      ctx.fillText(tag ? `RACE DAY · ${tag}` : 'RACE DAY', w / 2, h * 0.75, w * 0.92);
    }), false);
    // Flags down the run.
    const colours = [gold, white, red];
    for (let fx = s.x0 + 12, i = 0; fx < s.x1 - 6; fx += 14, i++) {
      for (const side of [-1, 1]) {
        const d = side * 2.6;
        rail(point(fx, d, -0.1), point(fx, d, 2.4), 0.05, steel);
        box(point(fx, d + side * 0.25, 2.15), 0.05, 0.4, 0.5, colours[(i + (side > 0 ? 1 : 0)) % colours.length]!, heading(fx) + Math.PI / 2);
      }
    }
  }

  function overgrown(s: Stretch): void {
    for (const side of [-1, 1]) {
      for (let x = s.x0 + 2; x < s.x1 - 2; x += 1.7) {
        const wobble = Math.sin(x * 1.7 + side);
        const d = side * (CLEAR - 0.1 + 0.3 * wobble);
        const foot = point(x, d, -0.05);
        for (let blade = -1; blade <= 1; blade++) {
          const tip = point(x + blade * 0.35, d + side * (0.45 + 0.1 * blade), 0.45 + 0.3 * Math.cos(x + blade));
          rail(foot, tip, 0.1, blade === 0 ? 0x346339 : 0x769534);
        }
      }
      // Deadfall: a trunk lying beside the line now and then.
      for (let x = s.x0 + 9 + (side > 0 ? 7 : 0); x < s.x1 - 8; x += 18) {
        rail(point(x, side * (CLEAR + 0.9), 0.18), point(x + 5, side * (CLEAR + 2.2), 0.22), 0.3, timber);
      }
    }
  }
}
