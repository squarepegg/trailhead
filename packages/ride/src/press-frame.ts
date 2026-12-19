import { PerspectiveCamera } from 'three';
import type { Run } from './run.ts';

// A finished rival stays parked at the line. Only its clock can tell us
// whether we were close. A chaser, conversely, has no finish time yet.
export interface Duel {
  index: number;
  margin: { seconds: number } | { metres: number };
}

export function photoFinish(run: Run): Duel | undefined {
  if (!run.over || run.dead || run.party || run.practice || run.bike.x < run.finishX) return;
  let closest = Infinity;
  let duel: Duel | undefined;
  for (let i = 0; i < run.rivals.length; i++) {
    const other = run.rivals[i]!.run;
    if (other.dead || other.rush?.wipeout || other.bike.crashed) continue;
    const gap = other.over ? run.bike.time - other.bike.time : run.finishX - other.bike.x;
    const fraction = gap / (other.over ? .12 : 2);
    if (fraction < 0 || fraction > 1 || fraction >= closest) continue;
    if (other.over && other.bike.x < run.finishX) continue;
    closest = fraction;
    duel = { index: i, margin: other.over ? { seconds: gap } : { metres: gap } };
  }
  return duel;
}

/** Shoot from inside the gate: the banner is directly overhead and both
 * uprights would cut through a conventional camera on the shoulder. */
export function pressCamera(run: Run, aspect: number, duel?: Duel): PerspectiveCamera {
  const { bike, course } = run;
  const station = course.plan.at(duel ? run.finishX : bike.x);
  const c = Math.cos(station.h), s = Math.sin(station.h);
  const d = run.rush!.offset;
  const camera = new PerspectiveCamera(65, aspect, .08, 1500);
  if (duel) {
    const other = run.rivals[duel.index]!.run;
    const lane = other.rush!.offset;
    const across = (lane + d) / 2;
    const height = (bike.y + other.bike.y) / 2;
    // The entire timing plane projects onto one vertical line, even if the
    // two bikes are in different lanes. Shift the crop towards the chaser.
    // Dual slalom lanes can be over ten metres apart. As the spread
    // increases, open the lens and look down through the gate instead.
    const spread = Math.abs(lane - d);
    const side = across + Math.max(.04, 1.7 - spread * .83);
    camera.fov = Math.max(60, 360 / Math.PI * Math.atan((spread / 2 + .46) / 1.6));
    camera.position.set(station.x - s * side, height + 3.2, station.z + c * side);
    camera.lookAt(station.x - s * across, height, station.z + c * across);
    const shift = Math.max(0, run.finishX - other.bike.x) / 10;
    camera.setViewOffset(aspect, 1, -shift * aspect, 0, aspect, 1);
  } else {
    const x = station.x - s * d, z = station.z + c * d;
    const side = d > .45 ? -1.7 : 1.7;
    camera.position.set(x + 2.05 * c - side * s, bike.y + .74, z + 2.05 * s + side * c);
    camera.lookAt(x, bike.y + .08, z);
  }
  camera.updateMatrixWorld();
  return camera;
}
