import * as THREE from 'three';
import type { Run } from './run.ts';

/** Print straight onto the trail, including banked turns and the sides of
 * ruts. A short history indexed by distance, not frames, gives a skid the
 * same length at any refresh rate. No decals floating over a jump. */
export function tyreInk(ground: THREE.MeshStandardMaterial) {
  const wheels = new THREE.Vector4();
  const touch = new THREE.Vector3();
  const history = new Float32Array(16 * 2);
  // A moving window on the persistent cuts. Keep the deepest two lines at
  // each station so a second pass can run beside the first, not erase it.
  const cuts = new Float32Array(64 * 4);
  const start = { value: 0 };
  const mark = (x: number, offset: number, depth: number) => {
    const i = (Math.floor(x) - start.value) * 4;
    if (i < 0 || i >= cuts.length) return;
    if (depth > cuts[i + 1]!) {
      cuts[i + 2] = cuts[i]!;
      cuts[i + 3] = cuts[i + 1]!;
      cuts[i] = offset;
      cuts[i + 1] = depth;
    } else if (depth > cuts[i + 3]!) {
      cuts[i + 2] = offset;
      cuts[i + 3] = depth;
    }
  };
  const wet = ground.onBeforeCompile;
  const key = ground.customProgramCacheKey();
  ground.customProgramCacheKey = () => `${key}:tyre-ink`;
  ground.onBeforeCompile = (shader, renderer) => {
    wet.call(ground, shader, renderer);
    shader.uniforms.wheels = { value: wheels };
    shader.uniforms.touch = { value: touch };
    shader.uniforms.tyreLine = { value: history };
    shader.uniforms.ruts = { value: cuts };
    shader.uniforms.rutStart = start;
    shader.vertexShader = `attribute float lateral; varying vec2 groundPoint;\n` + shader.vertexShader.replace('#include <uv_vertex>', `
      #include <uv_vertex>
      groundPoint = vec2(uv.y * 16., lateral);
    `);
    shader.fragmentShader = `varying vec2 groundPoint;
      uniform vec4 wheels;
      uniform vec3 touch;
      uniform vec2 tyreLine[16];
      uniform vec4 ruts[64];
      uniform float rutStart;
      float rutCut(vec2 cut) {
        float d = abs(groundPoint.y - cut.x);
        float edge = .065 + .08 * cut.y;
        float trench = 1. - smoothstep(.38 * edge, edge, d);
        float rim = 1. - smoothstep(.0, .033, abs(d - edge));
        return cut.y * (.44 * rim - .84 * trench);
      }
      float rutShade(vec4 pair) {
        return rutCut(pair.xy) + rutCut(pair.zw);
      }
      float contactInk(vec2 delta) {
        vec2 p = delta * vec2(2.4, 6.);
        return 1. - smoothstep(.08, 1., dot(p, p));
      }\n` + shader.fragmentShader.replace('#include <color_fragment>', /* glsl */ `
      #include <color_fragment>
      float stationX = groundPoint.x - rutStart - .5;
      if (stationX >= 0. && stationX < 63.) {
        int row = int(stationX);
        float shade = mix(rutShade(ruts[row]), rutShade(ruts[row + 1]), smoothstep(.2, .8, fract(stationX)));
        diffuseColor.rgb *= 1. + max(-.85, shade) * (1. - smoothstep(52., 63., stationX));
      }
      float behind = wheels.x - groundPoint.x;
      if (behind > -2. && behind < 7.) {
        float occlusion = touch.x * contactInk(groundPoint - wheels.xy) + touch.y * contactInk(groundPoint - wheels.zw);
        diffuseColor.rgb *= 1. - .77 * occlusion;
        if (behind > 0.) {
          float station = groundPoint.x * 2.;
          int i = int(mod(floor(station), 16.));
          bool newest = floor(station) == floor(wheels.x * 2.);
          vec2 next = newest ? vec2(wheels.y, touch.z) : tyreLine[(i + 1) % 16];
          float fraction = newest ? fract(station) / max(.001, fract(wheels.x * 2.)) : fract(station);
          vec2 stamp = mix(tyreLine[i], next, fraction);
          float width = .042 + .085 * stamp.y;
          float d = abs(groundPoint.y - stamp.x);
          float cut = 1. - smoothstep(.48 * width, width, d);
          float lip = 1. - smoothstep(0., .024, abs(d - width));
          diffuseColor.rgb *= 1. + (.4 * lip - .83 * cut) * stamp.y * (1. - smoothstep(3., 7., behind));
        }
      }
    `);
  };

  let last: Run | undefined, crash = 0;
  return (run: Run) => {
    const { bike, crashSeq } = run;
    const rush = run.rush!;
    start.value = Math.floor(bike.x) - 12;
    cuts.fill(0);
    rush.handling.ruts.visit(start.value, start.value + 64, mark);
    const { wheelbase, wheelDrop, wheelRadius } = bike.tuning;
    const x = bike.x + (wheelDrop + wheelRadius) * Math.sin(bike.angle);
    const dx = .5 * wheelbase * Math.cos(bike.angle);
    const dz = .5 * wheelbase * Math.sin(rush.heading - rush.drift);
    const rear = x - dx, offset = rush.offset - dz;
    const active = !rush.wipeout && !run.dead;
    const pressure = active && bike.rearOn && bike.surface === 'dirt' ? Math.min(1, .18 + rush.slip + .45 * rush.braking) : 0;
    if (run !== last || crash !== crashSeq || rear < wheels.x - .5 || rear > wheels.x + 7) {
      history.fill(0);
      last = run;
      crash = crashSeq;
    } else {
      for (let i = Math.floor(2 * wheels.x) + 1; i <= rear * 2; i++) {
        const u = (.5 * i - wheels.x) / (rear - wheels.x);
        const slot = (i & 15) * 2;
        history[slot] = THREE.MathUtils.lerp(wheels.y, offset, u);
        history[slot + 1] = THREE.MathUtils.lerp(touch.z, pressure, u);
      }
    }
    wheels.set(rear, offset, x + dx, rush.offset + dz);
    touch.set(Number(active && bike.rearOn), Number(active && bike.frontOn), pressure);
  };
}
