import { LIFT_ORANGE, LIFT_PLAZA, LIFT_SUMMIT } from '@viz/core';
import * as THREE from 'three';
import type { Course } from './course.ts';
import { props, steel, white } from './park-life.ts';
import { A_LINE_RUSH } from './rush.ts';

type Surface = (x: number, d: number) => [number, number, number];
type Board = (w: number, h: number, paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) => THREE.Mesh;

const orange = Number.parseInt(LIFT_ORANGE.slice(1), 16);
const point = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);

export function hasLiftPlaza(course: Course): boolean {
  const survey = course.activity?.kind === 'living' ? course.activity.living : undefined;
  return course.trail?.id === A_LINE_RUSH.id || !!(survey?.descent &&
    survey.owner.toLowerCase() === 'squarepegg' && survey.repo.toLowerCase() === 'trailhead');
}

/** One terminal design in each run's local frame. Nothing is added to the survey or to the racing line. */
export function liftScenery(course: Course, at: Surface, board: Board, world: THREE.Group): void {
  if (!hasLiftPlaza(course)) return;

  function frame(name: string, x: number, d: number, yaw: number) {
    const group = new THREE.Group();
    group.name = name;
    group.position.set(...at(x, d));
    group.rotation.y = -course.plan.at(x).h - yaw;
    world.add(group);
    return group;
  }
  function sign(group: THREE.Group, w: number, h: number, x: number, y: number, z = 0) {
    const mesh = board(w, h, (ctx, width, height) => {
      ctx.fillStyle = '#15363b';
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = LIFT_ORANGE;
      ctx.fillRect(0, 0, width, height * .11);
      ctx.fillStyle = '#fffbed';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${height * .65}px system-ui`;
      ctx.fillText(group.name.toUpperCase(), width / 2, height * .56, width * .91);
    });
    mesh.position.set(x, y, z);
    mesh.rotation.y = -Math.PI / 2;
    mesh.castShadow = false;
    group.add(mesh);
  }

  // Right of the run-out and before the timing gate, so it reads from the saddle.
  const plaza = frame(LIFT_PLAZA, course.ground.length - 18, 5.8, .25);
  const { box, rail, draw } = props();
  box(point(1.35, -.67), 5.85, 1.56, 3.94, 0x675e50);
  box(point(1.36, .16), 5.9, .16, 3.97, steel);
  box(point(-1.06, .25), .13, .04, 3.82, orange);
  for (const z of [-1.62, 1.62]) for (const x of [.92, 3.73]) box(point(x, 2.2, z), .29, 4.1, .29, steel);
  box(point(3.67, 1.91), .22, 3.36, 3.15, 0x35616a);
  box(point(2.29, 4.28), 3.55, .46, 4.42, orange);
  box(point(2.35, 4.59), 3.12, .2, 3.99, orange);
  box(point(.54, 4.03), .18, .69, 4.08, steel);
  sign(plaza, 3.54, .62, .44, 4.03, -.19);

  // A parked, empty chair in the loading bay and the uphill cable. Keep
  // the tower and the return strand on the outside of the station.
  const grip = point(.66, 3.49, .33), tower = point(-5.7, 5.57, 3.25);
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
  draw(plaza).userData.inkNoHull = true;

  // A shoulder blaze, not another arch over the existing start signage.
  const summit = frame(LIFT_SUMMIT, 14.6, 3.2, .13);
  const marker = props();
  marker.box(point(0, .83), .15, 1.86, .18, steel);
  marker.box(point(0, 1.67), .105, .42, 1.64, steel);
  sign(summit, 1.6, .38, -.055, 1.67);
  marker.draw(summit).userData.inkNoHull = true;
}
