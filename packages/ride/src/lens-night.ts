import * as THREE from 'three';
import type { Course } from './course.ts';
import type { Surface } from './ink.ts';
import { pressSide } from './park-events.ts';

export type LightRace = (night: boolean, time: number, eye: THREE.Vector3) => void;

/** Race furniture stays in trail coordinates, including on a widened grid.
 * Only the nearest gate and flare cast real light; distant lights are cards. */
export function nightRace(course: Course, world: THREE.Group, at: Surface, crowds: readonly number[]): LightRace {
  const rig = new THREE.Group();
  const bars: THREE.Matrix4[] = [], colors: number[] = [];
  const cards: number[] = [], tints: number[] = [];
  const gates: THREE.Vector3[] = [], flares: THREE.Vector3[] = [];
  const aqua = 0x5bffef, mango = 0xffad49, pink = 0xff4167;
  const point = (x: number, d: number, up: number) => {
    const p = new THREE.Vector3(...at(x, d));
    p.y += up;
    return p;
  };
  const bar = new THREE.Object3D();
  const axis = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3(), tint = new THREE.Color();
  const tube = (a: THREE.Vector3, b: THREE.Vector3, color: number, width = .05) => {
    bar.position.lerpVectors(a, b, .5);
    dir.subVectors(b, a);
    bar.scale.set(width, dir.length(), width);
    bar.quaternion.setFromUnitVectors(axis, dir.normalize());
    bar.updateMatrix();
    bars.push(bar.matrix.clone());
    colors.push(color);
  };
  const glow = (p: THREE.Vector3, color: number, size: number) => {
    cards.push(p.x, p.y, p.z, size);
    tint.setHex(color);
    tints.push(tint.r, tint.g, tint.b);
  };
  const finish = course.ground.length - 5;
  if (crowds.length) for (const x of [8.5, finish - .47]) {
    const d = x === 8.5 ? 2.28 : 2.65;
    const left = point(x, -d, 0), right = point(x, d, 0);
    const y = course.ground.line(x) + 4.38;
    const a = left.clone().setY(y), b = right.clone().setY(y);
    tube(left, a, aqua, .115);
    tube(right, b, pink, .115);
    tube(a, b, 0xfffbaa, .1);
    gates.push(a.clone().lerp(b, .5));
    for (let i = 0; i <= 10; i++) glow(a.clone().lerp(b, i / 10), i % 2 ? aqua : mango, .77);
  }
  // Alternating guide sticks along the edge and brighter pairs at the lips.
  const marker = (x: number, side: number, height: number) => {
    const tip = point(x, side * 1.79, height);
    const color = side < 0 ? aqua : pink;
    tube(point(x, side * 1.79, -.09), tip, color, .056);
    glow(tip, color, .59);
  };
  for (let x = 14, side = -1; x < finish - 6; x += 7, side *= -1) {
    if (!course.ground.pits.some(p => x > p.x0 && x < p.x1)) marker(x, side, .79);
  }
  for (const { lip } of course.features) if (lip !== undefined) {
    marker(lip, -1, 1.55);
    marker(lip, 1, 1.55);
  }
  for (const x of crowds) {
    // Clip glow batons and flare pots to the crowd rails, clear of cameras.
    const side = pressSide(course, x);
    for (let i = 0; i < 14; i++) {
      const px = x + (i - 6.5) * 1.28;
      const flare = i === 3 || i === 11;
      const base = point(px, side * 2.04, .84);
      const tip = point(px, side * 2.04, flare ? 1.72 : 1.28);
      const color = flare ? 0xff4215 : i % 3 ? aqua : mango;
      tube(base, tip, color, flare ? .11 : .063);
      glow(tip, color, flare ? 2.55 : .46);
      if (flare) flares.push(tip);
    }
  }
  const rods = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), bars.length);
  for (let i = 0; i < bars.length; i++) {
    rods.setMatrixAt(i, bars[i]!);
    rods.setColorAt(i, tint.setHex(colors[i]!));
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0], 3));
  geo.setIndex([0,1,2, 2,3,0]);
  geo.setAttribute('bulb', new THREE.InstancedBufferAttribute(new Float32Array(cards), 4));
  geo.setAttribute('lightTint', new THREE.InstancedBufferAttribute(new Float32Array(tints), 3));
  geo.instanceCount = cards.length / 4;
  const clock = { value: 0 };
  const halos = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms: { clock }, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec4 bulb;
      attribute vec3 lightTint;
      varying vec2 xy;
      varying vec3 tint;
      varying float flame;
      void main() {
        xy = position.xy;
        vec4 eye = viewMatrix * vec4(bulb.xyz, 1.);
        flame = step(2., bulb.w);
        tint = lightTint * (1. - smoothstep(30., 69., -eye.z));
        eye.xy += bulb.w * xy;
        eye.z += .09;
        gl_Position = projectionMatrix * eye;
      }`,
    fragmentShader: /* glsl */ `
      uniform float clock;
      varying vec2 xy;
      varying vec3 tint;
      varying float flame;
      void main() {
        float r = length(xy);
        float shine = pow(max(0., 1. - r), 3.);
        float y = max(xy.y, 0.);
        float heat = sin(32. * y - clock * 13.) + .55 * sin(13. * y - clock * 7.);
        float wisp = length(vec2(6. * (xy.x - y * (.23 + .14 * heat)), xy.y));
        float fire = flame * smoothstep(-.09, .01, xy.y) * pow(max(0., 1. - wisp), 2.);
        gl_FragColor = vec4(tint * (.68 * shine + 2.4 * fire) + tint.r * fire * vec3(.4, .34, .1), 1.);
        #include <colorspace_fragment>
      }`,
  }));
  halos.frustumCulled = false;
  rods.userData.ink = halos.userData.ink = true;
  const gate = new THREE.PointLight(0x97fcff, 0, 12, 1.4);
  const fire = new THREE.PointLight(0xff461a, 0, 8, 1.2);
  rig.add(rods, halos, gate, fire);
  world.add(rig);
  const nearest = (list: THREE.Vector3[], light: THREE.PointLight, eye: THREE.Vector3, power: number) => {
    let best = Infinity;
    for (const source of list) {
      const d = eye.distanceToSquared(source);
      if (d < best) {
        best = d;
        light.position.copy(source);
      }
    }
    light.intensity = power * (1 - THREE.MathUtils.smoothstep(best, 144, 625));
  };
  return (night: boolean, time: number, eye: THREE.Vector3) => {
    rig.visible = night;
    if (!night) return;
    clock.value = time;
    nearest(gates, gate, eye, 22);
    nearest(flares, fire, eye, 13 + 1.8 * Math.sin(time * 14));
  };
}
