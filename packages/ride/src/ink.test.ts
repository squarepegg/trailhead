import { Demo } from '@viz/core';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildCourse, type Course } from './course.ts';
import { groundStrokes, hash01, Ink, INK, nextPhase, STROKE, strokeGeometry, type Surface } from './ink.ts';
import { R3 } from './render3d.ts';

const course = buildCourse(new Demo().snapshot());

/** A stand-in for the terrain mesh: the trail at the sim's height, the banks 0.1 m above it. */
const surfaceOf = (c: Course): Surface => (x, d) => {
  const p = c.plan.at(x);
  return [p.x - Math.sin(p.h) * d, c.ground.height(x) + (Math.abs(d) <= R3.trailHalf ? 0 : 0.1), p.z + Math.cos(p.h) * d];
};

describe('ink strokes on the ground', () => {
  const strokes = groundStrokes(course, surfaceOf(course), R3.trailHalf);

  it('are the same every time for the same course, and leave the course as it was', () => {
    const ys = [...course.ground.ys];
    const again = groundStrokes(course, surfaceOf(course), R3.trailHalf);
    expect(again).toEqual(strokes);
    expect([...course.ground.ys]).toEqual(ys);
  });

  it('edge the trail on both sides from top to bottom, as overlapping strokes', () => {
    const edges = strokes.filter((s) => s.kind === 'edge');
    for (const side of [-1, 1]) {
      const mine = edges.filter((s) => Math.sign(s.seed) === side);
      expect(mine.length).toBeGreaterThan(course.ground.length / 14);
      // Every metre of the trail is under some stroke on this side.
      const plan = course.plan;
      const covered = (x: number) => mine.some((s) => {
        const first = plan.at(x);
        for (let i = 0; i < s.pts.length; i += 3) if (Math.hypot(s.pts[i]! - first.x, s.pts[i + 2]! - first.z) < R3.trailHalf + 1) return true;
        return false;
      });
      for (let x = 10; x < course.ground.length - 10; x += 97) expect(covered(x)).toBe(true);
    }
  });

  it('draw a line across every jump lip', () => {
    const lips = course.features.filter((f) => f.lip !== undefined);
    expect(lips.length).toBeGreaterThan(0);
    for (const f of lips) expect(strokes.some((s) => s.kind === 'lip' && s.seed === 7000 + f.lip!)).toBe(true);
    // And lines where the profile breaks on its own (crests and landings).
    expect(strokes.filter((s) => s.kind === 'crest').length).toBeGreaterThan(10);
    expect(strokes.filter((s) => s.kind === 'sag').length).toBeGreaterThan(10);
  });

  it('sit just above the surface they were drawn on', () => {
    const flat: Surface = (x, d) => [x, 0, d];
    const onFlat = groundStrokes(course, flat, R3.trailHalf).filter((s) => s.kind !== 'deck');
    expect(onFlat.length).toBeGreaterThan(500);
    for (const s of onFlat) for (let i = 1; i < s.pts.length; i += 3) expect(s.pts[i]).toBeCloseTo(STROKE.lift, 9);
  });

  it('make ribbon geometry with two vertices per point and no holes', () => {
    const geo = strokeGeometry(strokes);
    const pts = strokes.reduce((n, s) => n + s.pts.length / 3, 0);
    expect(geo.getAttribute('position').count).toBe(2 * pts);
    const t = geo.getAttribute('aT').array;
    for (let i = 0; i < t.length; i++) expect(t[i]! >= 0 && t[i]! <= 1).toBe(true);
    const pos = geo.getAttribute('position').array;
    for (let i = 0; i < pos.length; i++) expect(Number.isFinite(pos[i]!)).toBe(true);
    expect(geo.index!.count).toBe(6 * strokes.reduce((n, s) => n + s.pts.length / 3 - 1, 0));
  });
});

describe('the drawing clock', () => {
  it('redraws faster the faster you ride, up to a cap', () => {
    const at = (speed: number) => nextPhase(0, 1, speed);
    expect(at(0)).toBe(INK.fps);
    expect(at(10)).toBeGreaterThan(at(0));
    expect(at(1000)).toBe(INK.fpsMax);
  });

  it('hashes positions, not a random source', () => {
    expect(hash01(12.5)).toBe(hash01(12.5));
    expect(hash01(12.5)).not.toBe(hash01(12.6));
  });
});

describe('dressing a scene in ink', () => {
  it('swaps materials and shows outlines only while on, and an instanced outline shares its solid\'s instances', () => {
    const scene = new THREE.Scene();
    const solid = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: '#ff0000' }));
    const trees = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 2, 6), new THREE.MeshStandardMaterial(), 5);
    trees.count = 3;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(10, 10, 4, 4), new THREE.MeshStandardMaterial());
    ground.userData.inkNoHull = true;
    scene.add(solid, trees, ground);
    const plain = solid.material;
    const ink = new Ink(scene);
    ink.set(true);
    ink.dress(scene, ink.group(1, 1));
    expect(solid.material).toBeInstanceOf(THREE.MeshToonMaterial);
    // A crash tint on the plain material shows in ink: they share the colour.
    expect((solid.material as THREE.Material as THREE.MeshToonMaterial).color).toBe(plain.color);
    const hull = trees.children[0] as THREE.InstancedMesh;
    expect(hull.instanceMatrix).toBe(trees.instanceMatrix);
    ink.update(1 / 60, 0, new THREE.Vector2(800, 600), 1);
    expect(hull.count).toBe(3);
    // A plane gets a drawn frame, not an outline.
    expect(ground.children).toHaveLength(1);
    expect(solid.children[0]!.visible).toBe(true);
    ink.set(false);
    expect(solid.material).toBe(plain);
    expect(solid.children[0]!.visible).toBe(false);
    // Dressing twice does not add a second outline.
    ink.dress(scene, ink.group(1, 1));
    expect(solid.children).toHaveLength(1);
  });
});
