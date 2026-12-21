import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CrashMotion, HoldMix, RiderTyre } from './rider-motion.ts';
import { forms } from './rider-shapes.ts';

it('sweeps only spokes, with a broader exposure near the rim than the axle', () => {
  const spokes = new THREE.Mesh(forms.spokes);
  const start = new THREE.Vector3(), end = new THREE.Vector3();
  for (let i = 0; i < spokes.geometry.attributes.position!.count; i++) {
    spokes.morphTargetInfluences![0] = 0;
    spokes.getVertexPosition(i, start);
    spokes.morphTargetInfluences![0] = 1;
    spokes.getVertexPosition(i, end);
    expect(end.z).toBe(start.z);
    expect(end.distanceTo(start) / start.length()).toBeCloseTo(0.1, 2);
    expect(end.length()).toBeLessThan(0.275);
  }
});

// Sample the actual morphed vertices in the wheel's coordinates, including
// the casing transform. Bounding boxes alone include all morph targets.
function profile(tyre: RiderTyre) {
  const vertices: THREE.Vector3[] = [];
  tyre.updateMatrixWorld();
  const mesh = tyre.rubber;
  for (let i = 0; i < mesh.geometry.getAttribute('position').count; i++) {
    vertices.push(mesh.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld));
  }
  const { min, max } = new THREE.Box3().setFromPoints(vertices);
  const sole = vertices.filter(v => v.y < min.y + 1e-5);
  return { floor: min.y, crown: max.y, width: max.z - min.z, patch: new THREE.Box3().setFromPoints(sole) };
}

describe('loaded tyre contact', () => {
  const paint = new THREE.MeshStandardMaterial();
  it('keeps the tread on the ground and the crown round across pressures and strokes', () => {
    const tyre = new RiderTyre(paint, paint);
    const round = profile(tyre);
    for (const psi of [22, 26, 31]) {
      let previous = 0;
      for (const stroke of [0.01, 0.08, 0.4, 1]) {
        const loss = tyre.load(stroke, psi, 0, 0);
        const loaded = profile(tyre);
        expect(loaded.floor - loss).toBeCloseTo(round.floor, 5);
        expect(loaded.floor).toBeGreaterThan(previous + round.floor);
        expect(loaded.crown).toBeCloseTo(round.crown, 5);
        expect(loaded.width).toBeGreaterThan(round.width);
        previous = loss;
      }
    }
    expect(tyre.load(0.5, 22, 0, 0)).toBeGreaterThan(tyre.load(0.5, 31, 0, 0));
  });

  it('flattens only the loaded wheel, flexes toward either berm and resets in the air', () => {
    const front = new RiderTyre(paint, paint), rear = new RiderTyre(paint, paint);
    const round = profile(rear);
    front.load(1, 22, 0, 0);
    const patch = profile(front).patch;
    expect(patch.max.x - patch.min.x).toBeGreaterThan(0.15);
    for (const side of [-1, 1]) {
      front.load(0.9, 26, 0, side);
      expect(profile(front).patch.getCenter(new THREE.Vector3()).z * side).toBeGreaterThan(0.01);
    }
    expect(profile(rear)).toEqual(round);
    front.load(0, 22, 1, -1);
    expect(profile(front)).toEqual(round);
  });
});

describe('seekable rider poses', () => {
  it('blends between fully extended holds without snapping to neutral or switching the outgoing side', () => {
    const mix = new HoldMix();
    const holds = ['superman', 'hands', 'table'] as const;
    for (const id of holds) for (const old of holds) {
      if (id === old) continue;
      for (const p of [0, 0.1, 0.5, 0.95, 1]) {
        mix.set({ id, dir: 1, tweak: 0.5, p, from: { id: old, dir: -1, tweak: 1 } });
        expect(mix[id]).toBeCloseTo(p);
        expect(mix[old]).toBeCloseTo((1 - p) * (old === 'table' ? -1 : 1));
        expect(mix.tableTweak + mix.handsTweak + mix.split).toBeCloseTo(p * 0.5 - (1 - p));
        expect(Math.abs(mix.table) + mix.hands + mix.superman).toBeCloseTo(1);
      }
    }
    mix.set(null);
    expect(mix).toEqual(new HoldMix());
  });

  it('separates before recovery and catches the bars before remounting, never on a final fall', () => {
    const shot = new CrashMotion();
    for (const t of [1, 0.2, 0.65, 0.84, 0.92, 0]) {
      shot.set(t, true);
      expect(shot.mount).toBeLessThanOrEqual(shot.grip);
      expect(shot.grip).toBeLessThanOrEqual(shot.collect);
      expect(shot.collect).toBeLessThanOrEqual(shot.release);
      if (t === 1) expect(shot.mount).toBe(1);
      if (t === 0.2) expect(shot.release - shot.collect).toBe(1);
      if (t === 0.84) expect(shot.grip).toBeGreaterThan(shot.mount);
      shot.set(t, false);
      expect(shot.brace + shot.rise + shot.collect + shot.grip + shot.mount).toBe(0);
    }
  });
});
