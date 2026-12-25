import { LIFT_LANDMARKS, LIFT_ORANGE, LIFT_TRAIL_NAMES, type LiftTrailId } from '@viz/core';
import * as THREE from 'three';
import { props, timber } from './park-life.ts';

/** The same metre-scale chase framing on either side of the handoff. */
export const summitGateShot = {
  gateAhead: 3.8,
  back: 7.6,
  up: 4.5,
  ahead: 14,
  side: 2.4,
  aimUp: -.6,
  fov(aspect: number): number {
    // Preserve a horizontal sightline to the board on narrow phones.
    return Math.max(60, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(22)) / aspect)));
  },
} as const;

/** Local +z is the front. Both views use the same physical dimensions and art. */
export function gateSign(id: LiftTrailId): THREE.Group {
  const name = LIFT_TRAIL_NAMES[id], { name: landmark, color } = LIFT_LANDMARKS[id];
  const gate = new THREE.Group();
  gate.name = `${name} · ${landmark}`;
  const orange = Number.parseInt(LIFT_ORANGE.slice(1), 16);
  const frame = props(), point = new THREE.Vector3();
  for (const side of [-1, 1]) {
    frame.box(point.set(side * 2.13, 1.56, -.15), .24, 4.42, .29, timber);
    frame.box(point.set(side * 2.13, .42, -.15), .29, .22, .33, orange);
  }
  frame.box(point.set(0, 3.53, -.15), 4.96, 2.92, .24, timber);
  frame.draw(gate).userData.inkNoHull = true;

  const canvas = document.createElement('canvas');
  const panelWidth = 4.85, panelHeight = 2.78;
  const w = canvas.width = 512, h = canvas.height = Math.round(w * panelHeight / panelWidth);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#15363b';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, h * .045);
  if (id === 'trailhead') {
    for (const f of [.36, .54]) {
      ctx.fillRect(f * w, .14 * h, .028 * w, .40 * h);
      ctx.beginPath();
      ctx.moveTo((f + .028) * w, .14 * h);
      ctx.lineTo((f + .15) * w, .22 * h);
      ctx.lineTo((f + .118) * w, .25 * h);
      ctx.lineTo((f + .15) * w, .31 * h);
      ctx.lineTo((f + .028) * w, .28 * h);
      ctx.closePath();
      ctx.fill();
    }
  } else {
    ctx.beginPath();
    ctx.moveTo(.24 * w, .51 * h);
    ctx.lineTo(.40 * w, .20 * h);
    ctx.lineTo(.60 * w, .20 * h);
    ctx.lineTo(.76 * w, .51 * h);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#91aabd';
    ctx.fillRect(.40 * w, .37 * h, .20 * w, .14 * h);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.font = `900 ${h * .25}px system-ui`;
  ctx.fillText(name.toUpperCase(), w / 2, h * .66, w * .94);
  ctx.fillStyle = '#fff3d2';
  ctx.font = `750 ${h * .18}px system-ui`;
  ctx.fillText(landmark, w / 2, h * .87, w * .94);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(panelWidth, panelHeight), new THREE.MeshBasicMaterial({ map }));
  panel.position.set(0, 3.53, -.02);
  gate.add(panel);
  return gate;
}
