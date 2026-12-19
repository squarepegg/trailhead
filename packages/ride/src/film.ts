import * as THREE from 'three';
import type { Course } from './course.ts';
import type { Pose } from './plan.ts';
import type { View } from './render.ts';

type Shot = 'chase' | 'trackside' | 'side';
interface Station {
  x: number;
  start: number;
  shot: Shot;
  position: THREE.Vector3;
}

/** Cut by distance, not elapsed time: slow motion, a pause or a checkpoint
 * restart must still get the same edit. The fixed-camera reel also covers
 * the intervals where the automatic edit rides along with the bike. */
function stations({ features, ground, plan }: Course, surface: Surface): Station[] {
  const reel: Station[] = [];
  function add(x: number, shot: Shot) {
    const prev = reel.at(-1);
    // Two consecutive dollies would snap from broadside back to the rear.
    if (prev?.shot === 'side' && shot === 'side') prev.shot = 'trackside';
    reel.push({ x, shot, start: prev ? (prev.x + x) / 2 : 0, position: new THREE.Vector3() });
  }
  function bridge(x: number) {
    const last = reel.at(-1)!.x;
    const count = Math.round((x - last) / 33);
    for (let i = 1; i < count; i++) add(last + (x - last) * i / count, reel.at(-1)!.shot === 'chase' ? 'side' : 'chase');
  }
  add(12, 'chase');
  let jumps = 0, bends = 0;
  for (const f of features) {
    if (f.lip !== undefined) {
      // The camera looks across the deck. Keep the cut outside the flight,
      // including on lines with a second takeoff straight after the landing.
      const x = f.lip + 5;
      bridge(x);
      add(x, ++jumps % 2 ? 'trackside' : 'side');
    } else if (f.kind === 'berm') {
      const x = (f.x0 + f.x1) / 2;
      bridge(x);
      add(x, ++bends % 2 ? 'trackside' : 'side');
    }
  }
  bridge(ground.length - 9);
  add(ground.length - 9, 'trackside');

  for (let i = 0; i < reel.length; i++) {
    const station = reel[i]!;
    const { x, start } = station;
    const end = reel[i + 1]?.start ?? ground.length;
    // Inside a berm the camera sees the rider against the raised bank. On
    // straightaways look in from the open valley, not through the rock cut.
    const d = plan.turn(x) < -0.01 ? -9 : 9;
    const pose = plan.at(x);
    let y = Math.max(ground.line(x) + 3, surface.heightAt(x, d) + 1.6);
    // Raise the tripod once, not as the rider passes. Project the sightline
    // over each intervening crest back to the tripod, including both sides
    // of a blind landing. Use the riding line across gaps, not the pit floor.
    for (let r = start; r < end + 1; r++) {
      const target = ground.line(r) + 0.55;
      const steps = Math.ceil(Math.abs(x - r));
      for (let j = 1; j < steps; j++) {
        const t = j / steps;
        y = Math.max(y, target + (ground.line(r + (x - r) * t) + 0.2 - target) / t);
      }
    }
    station.position.set(pose.x - Math.sin(pose.h) * d, y, pose.z + Math.cos(pose.h) * d);
  }
  return reel;
}

interface Surface {
  heightAt(x: number, d: number): number;
}

// Cull whole foreground props, not a slice of the hillside with the near
// plane. Evaluate at the instance origin so bark, branches and ink outlines
// leave the sightline together. The light still casts the tree's shadow.
const CLEAR_LENS = /* glsl */ `
#include <fog_vertex>
#ifdef USE_INSTANCING
  vec2 filmBase = (modelMatrix * instanceMatrix[3]).xz;
#else
  vec2 filmBase = modelMatrix[3].xz;
#endif
vec2 filmDelta = filmBase - filmSight.xy;
if (dot(filmDelta, filmSight.zw) > 0.28 && abs(dot(filmDelta, vec2(-filmSight.w, filmSight.z))) < 3.6) {
  gl_Position = vec4(2., 2., 2., 1.);
}
`;

/** One reel for the loaded world. Only the presentation pass sees the
 * sightline; the course, rider rig and instance buffers are never moved. */
export class Film {
  readonly #reel: Station[];
  readonly #sight = { value: new THREE.Vector4(0, 0, 0, 0) };
  readonly #reset: (() => void)[] = [];

  constructor(course: Course, surface: Surface, world: THREE.Group) {
    this.#reel = stations(course, surface);
    const seen = new Set<THREE.Material>();
    const dress = (mat: THREE.Material) => {
      if (seen.has(mat)) return;
      seen.add(mat);
      const compile = mat.onBeforeCompile, cache = mat.customProgramCacheKey;
      const key = `film:${cache.call(mat)}`;
      mat.customProgramCacheKey = () => key;
      mat.onBeforeCompile = (shader, renderer) => {
        compile.call(mat, shader, renderer);
        shader.uniforms.filmSight = this.#sight;
        shader.vertexShader = 'uniform vec4 filmSight;\n' + shader.vertexShader.replace('#include <fog_vertex>', CLEAR_LENS);
      };
      mat.needsUpdate = true;
      this.#reset.push(() => {
        mat.onBeforeCompile = compile;
        mat.customProgramCacheKey = cache;
        mat.needsUpdate = true;
      });
    };
    world.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      if (!(o instanceof THREE.InstancedMesh || o.geometry instanceof THREE.PlaneGeometry || o.geometry instanceof THREE.CylinderGeometry)) return;
      dress(o.material);
      for (const child of o.children) if (child instanceof THREE.Mesh && child.userData.ink) dress(child.material);
    });
  }

  close(): void {
    for (const restore of this.#reset) restore();
  }

  /** False hands the frame to the riding chase camera, including its
   * dedicated rescue angles looking into a pit or over a cliff. */
  frame(cam: THREE.PerspectiveCamera, v: View, here: Pose, rider: THREE.Vector3, fallen: boolean): boolean {
    const { bike, course } = v.run;
    const { x } = bike;
    const sight = this.#sight.value;
    sight.set(0, 0, 0, 0);
    if (fallen || v.film === 'chase') return false;
    const station = this.#reel.findLast(s => x >= s.start) ?? this.#reel[0]!;
    const shot = v.film === 'trackside' ? 'trackside' : station.shot;
    if (shot === 'chase') return false;

    const c = Math.cos(here.h), s = Math.sin(here.h);
    const side = shot === 'side';
    if (side) {
      // A travelling low three-quarter shot. Drift from behind the rear
      // wheel towards broadside; don't rise one-for-one with a big whip.
      const back = 1.8 - 1.6 * Math.tanh((x - station.x) / 10);
      // When looking across the outside wall, crane up before it can
      // cover a rider taking the inside line.
      const wall = THREE.MathUtils.smoothstep(-course.plan.turn(x - back), 0, 0.03);
      const air = Math.max(0, rider.y - course.ground.line(x) - 0.7);
      const y = Math.max(course.ground.line(x - back) + 2.1 + 2.9 * wall, rider.y + 1.25 - 0.5 * air);
      cam.position.set(rider.x - 6.4 * s - back * c, y, rider.z + 6.4 * c - back * s);
    } else cam.position.copy(station.position);

    const dx = cam.position.x - rider.x, dz = cam.position.z - rider.z;
    const horizontal = Math.hypot(dx, dz);
    sight.set(rider.x, rider.z, dx / horizontal, dz / horizontal);
    const lead = (side ? 0.85 : 0.5) * Math.min(1, cam.aspect);
    cam.lookAt(rider.x + c * lead, rider.y + 0.2, rider.z + s * lead);
    // A partial zoom keeps the run-in legible while allowing the rider to
    // swell in frame on the pass. Reserve room for a sideways bike in portrait.
    const distance = cam.position.distanceTo(rider);
    const halfHeight = Math.max((side ? 1.75 : 2.1) + 0.085 * distance, 1.95 / cam.aspect);
    cam.fov = 2 * THREE.MathUtils.radToDeg(Math.atan2(halfHeight, distance));
    cam.updateProjectionMatrix();
    return true;
  }
}
