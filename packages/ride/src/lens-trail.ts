import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import type { Course } from './course.ts';
import { hash01, type Surface } from './ink.ts';
import type { Run } from './run.ts';
import { WATER_CROSSINGS, wetCrossing } from './signature.ts';
import { ridingWidth, shoulderWidth } from './rush.ts';
import { reducedMotion } from './effects.ts';
import { enhanced } from './pressure.ts';

/** Low fir sprays rooted on the actual near trunks. Bend the soft tips out
 * of the last metre of the lens rather than blocking the rider's outline. */
export function brush(course: Course, trees: readonly { x: number; d: number }[], at: Surface) {
  const geometry = new THREE.BufferGeometry();
  const positions: number[] = [], colors: number[] = [];
  const tint = new THREE.Color();
  function blade(x: number, y: number, z: number, dx: number, dy: number, dz: number, r: number, color: number) {
    positions.push(x, y - r, z - r, x, y + r, z + r, x + dx, y + dy, z + dz);
    tint.setHex(color);
    for (let i = 0; i < 3; i++) colors.push(tint.r, tint.g, tint.b);
  }
  blade(0, 0, 0, 1, -.2, 0, .038, 0x493520);
  const winter = course.activity?.season === 'winter';
  for (let i = 0; i < 27; i++) {
    const x = i / 29;
    const side = i % 2 ? 1 : -1;
    const length = .09 + .3 * (1 - x);
    blade(x, -.2 * x, 0, .16, -.18 * hash01(i), side * length, .056,
      winter && i % 3 ? 0xe5faff : i % 5 ? 0x174231 : 0x6c983f);
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  material.onBeforeCompile = shader => {
    shader.uniforms.uPass = pass;
    shader.vertexShader = 'uniform vec4 uPass;\n' + shader.vertexShader.replace('#include <begin_vertex>', /* glsl */ `
      #include <begin_vertex>
      vec3 gap = (instanceMatrix * vec4(position, 1.)).xyz - uPass.xyz;
      float brushBack = uPass.w * (1. - smoothstep(.16, 4., dot(gap, gap))) * position.x;
      transformed.x -= .28 * brushBack;
      transformed.y += .38 * brushBack;
    `);
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', /* glsl */ `
      #include <project_vertex>
      float flex = (1. - smoothstep(.12, 1.65, -mvPosition.z)) * position.x;
      mvPosition.x += sign((modelViewMatrix * instanceMatrix[3]).x) * .54 * flex;
      mvPosition.y += .25 * flex;
      gl_Position = projectionMatrix * mvPosition;
    `);
  };
  const boughs = new THREE.InstancedMesh(geometry, material, trees.length);
  boughs.userData.ink = true;
  const pass = { value: new THREE.Vector4(0, 0, 0, 0) };
  boughs.userData.branchPass = pass.value;
  boughs.count = 0;
  const part = new THREE.Object3D();
  for (const { x, d } of trees) {
    if (hash01(17 * x) < .46) continue;
    const h = course.plan.at(x).h;
    const reach = Math.abs(d) - .63 * ridingWidth(course.plan.turn(x), d, x, course.trail);
    part.position.set(...at(x, d));
    part.position.y = Math.max(part.position.y + .45, course.ground.line(x) + 1.43 + hash01(x + 9) * 1.24);
    part.rotation.y = -h + Math.sign(d) * (Math.PI / 2 - .16);
    part.scale.set(reach, 1.24, 1.17);
    part.updateMatrix();
    boughs.setMatrixAt(boughs.count++, part.matrix);
  }
  return boughs;
}

/** One shallow, rippled mirror, reused between fords. A reflected scene pass
 * runs only on approach and only while the sheet is actually in the frustum. */
function reflection(world: THREE.Group, course: Course, creek?: number) {
  const crossings: { x0: number; x1: number }[] = course.trail?.id === 'waterworks' ? [...WATER_CROSSINGS] : [];
  if (creek !== undefined) crossings.push({ x0: creek - .86, x1: creek + .86 });
  if (!crossings.length) return;
  const mirror = new Reflector(new THREE.PlaneGeometry(), {
    textureWidth: 320, textureHeight: 192, multisample: 0, clipBias: .002,
    shader: {
      uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, clock: { value: 0 } },
      vertexShader: /* glsl */ `
        uniform mat4 textureMatrix;
        varying vec4 reflected;
        varying vec2 local;
        void main() {
          local = position.xy;
          reflected = textureMatrix * vec4(position, 1.);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform float clock;
        varying vec4 reflected;
        varying vec2 local;
        void main() {
          vec2 uv = reflected.xy / reflected.w;
          float ripple = sin(local.x * 94. + local.y * 33. - clock * 4.) + .54 * sin(local.y * 71. + clock * 6.);
          vec3 image = texture2D(tDiffuse, uv + vec2(.0015, .004) * ripple).rgb;
          vec2 shore = smoothstep(vec2(.29), vec2(.49), abs(local) + .018 * ripple);
          gl_FragColor = vec4(image * vec3(.78, .97, 1.1), .62 * (1. - max(shore.x, shore.y)));
          #include <colorspace_fragment>
        }`,
    },
  });
  const material = mirror.material as THREE.ShaderMaterial;
  material.transparent = true;
  material.depthWrite = false;
  material.addEventListener('dispose', () => mirror.getRenderTarget().dispose());
  mirror.userData.ink = true;
  mirror.renderOrder = 1;
  mirror.visible = false;
  world.add(mirror);
  let active: (typeof crossings)[number] | undefined;
  return (x: number, time: number) => {
    const site = crossings.find(p => x >= p.x0 - 19 && x <= p.x1 + 9);
    mirror.visible = !!site;
    if (!site) return;
    material.uniforms.clock!.value = time;
    if (site === active) return;
    active = site;
    const mid = (site.x0 + site.x1) / 2;
    const p = course.plan.at(mid);
    const slope = course.ground.slope(mid);
    const along = new THREE.Vector3(Math.cos(p.h), slope, Math.sin(p.h)).normalize();
    const across = new THREE.Vector3(Math.sin(p.h), 0, -Math.cos(p.h));
    const up = new THREE.Vector3().crossVectors(along, across);
    mirror.position.set(p.x, course.ground.line(mid) + .056, p.z);
    mirror.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(along, across, up));
    mirror.scale.set((site.x1 - site.x0) * Math.hypot(1, slope), 4, 1);
  };
}

/** Low split bamboo with amber tips. The last three beats bunch up, then
 * leave the entire feature and its catch open. One static strip batch. */
function approaches(world: THREE.Group, course: Course, at: Surface) {
  const pos: number[] = [], colors: number[] = [];
  const tint = new THREE.Color();
  let clear = 2;
  for (const f of course.features) {
    if (f.lip === undefined && f.limit === undefined && f.kind !== 'slab' && f.kind !== 'skinny' &&
        f.kind !== 'logs' && f.kind !== 'drop' && f.kind !== 'bigdrop' && f.kind !== 'gap') continue;
    for (const lead of [24, 15, 8.5, 4, 1.5]) {
      const x = f.x0 - lead;
      if (x < clear || course.ground.pits.some(p => x >= p.x0 - 1 && x <= p.x1 + 1)) continue;
      const turn = course.plan.turn(x), h = course.plan.at(x).h;
      for (const side of [-1, 1]) {
        const width = course.trail?.downhill ? ridingWidth(turn, side, x, course.trail) + shoulderWidth(x, side, course.trail) : 1.4;
        const [u, y, v] = at(x, side * (width + .1 + lead * .035));
        const band = (low: number, high: number, color: number) => {
          tint.setHex(color);
          const a = .064 * Math.sin(h), b = .064 * Math.cos(h);
          pos.push(u-a,y+low,v+b, u+a,y+low,v-b, u-a,y+high,v+b,
            u+a,y+low,v-b, u+a,y+high,v-b, u-a,y+high,v+b);
          for (let i = 0; i < 6; i++) colors.push(tint.r, tint.g, tint.b);
        };
        band(-.1, .39, 0x50331f);
        band(.39, .6, 0xffad23);
        band(.6, .68, 0xfff6d5);
      }
    }
    clear = Math.max(clear, f.x1 + 1);
  }
  if (!pos.length) return;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const marks = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  marks.userData.ink = true;
  world.add(marks);
}

/** Landing clods and rooster tails originate at both contacts. Keep the
 * strikes in world space as the frame moves away, even during slow motion. */
export function tyreSpray(world: THREE.Group, course: Course, at: Surface, creek?: number) {
  const reflect = reflection(world, course, creek);
  if (enhanced) approaches(world, course, at);
  const batch = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0),
    new THREE.MeshLambertMaterial({ flatShading: true }), 96);
  batch.userData.ink = true;
  batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  batch.frustumCulled = batch.visible = false;
  world.add(batch);
  const shots = Array.from({ length: 4 }, () => ({
    start: -Infinity, wet: false, leaf: false, speed: 0, force: 0, yaw: 0,
    wheels: [new THREE.Vector3(), new THREE.Vector3()],
  }));
  const part = new THREE.Object3D(), tint = new THREE.Color();
  let last: Run | undefined, seen = -1, lastTime = -1, spray = -Infinity, head = 0, debris = -Infinity;
  return (run: Run, time: number) => {
    const { bike: b, rush } = run;
    reflect?.(b.x, time);
    if (last !== run || b.time < lastTime) {
      for (const shot of shots) shot.start = -Infinity;
      seen = b.impactSeq;
      spray = debris = -Infinity;
      last = run;
    }
    lastTime = b.time;
    const d = rush?.offset ?? 0;
    const lively = enhanced && !reducedMotion();
    const ford = creek !== undefined && b.grounded && Math.abs(b.x - creek) < 3 &&
      Math.abs(b.x - creek - .16 * Math.sin(.91 * d)) < b.tuning.wheelbase * .5 + .925 + .135 * Math.sin(3 * d);
    const wet = ford || wetCrossing(course.trail?.id, b.x, !b.grounded);
    const land = seen !== b.impactSeq && b.impact >= 3.8 && b.surface === 'dirt';
    seen = b.impactSeq;
    const leaf = lively && !wet && !land && b.grounded && b.time - debris > .24 &&
      b.speed > 11 && b.surface === 'dirt' && course.activity?.season !== 'winter';
    if (land || leaf || (wet && b.speed > 2 && b.time - spray >= .062)) {
      if (leaf) debris = b.time;
      if (wet) spray = b.time;
      const shot = shots[head]!;
      head = (head + 1) % shots.length;
      const yaw = (rush?.heading ?? 0) - (rush?.drift ?? 0);
      shot.start = b.time;
      shot.wet = wet;
      shot.speed = b.speed;
      shot.leaf = leaf;
      shot.force = leaf ? Math.min(6, b.speed * .31) : wet ? Math.min(9, 3 + b.speed * .34) : Math.min(12, b.impact);
      shot.yaw = course.plan.at(b.x).h + yaw;
      for (let i = 0; i < (leaf ? 1 : 2); i++) {
        const axle = (i - .5) * b.tuning.wheelbase;
        const dx = axle * Math.cos(b.angle) + (b.tuning.wheelRadius + b.tuning.wheelDrop) * Math.sin(b.angle);
        const wheel = shot.wheels[i]!;
        wheel.set(...at(b.x + dx * Math.cos(yaw), d + dx * Math.sin(yaw)));
        if (!b.grounded && wet) wheel.y = b.y + axle * Math.sin(b.angle) - b.tuning.wheelDrop * Math.cos(b.angle);
      }
    }
    let n = 0;
    for (const shot of shots) {
      const age = b.time - shot.start;
      if (age > .48 || (shot.leaf && !lively)) continue;
      const cos = Math.cos(shot.yaw), sin = Math.sin(shot.yaw);
      const fan = lively && shot.wet;
      for (let i = 0; i < (shot.leaf ? 5 : 24); i++) {
        const seed = i + 71 * shot.start;
        const q = hash01(seed), side = i % 4 < 2 ? -1 : 1;
        const forward = age * (.32 * shot.speed + (q - .6) * shot.force);
        const lateral = side * (.055 + age * shot.force * ((fan || shot.leaf ? .48 : .2) + .47 * hash01(seed + 3)));
        const up = age * (shot.force * ((fan ? .29 : .2) + .43 * hash01(seed + 9)) - 6 * age);
        if (up < -.12) continue;
        const wheel = shot.wheels[shot.leaf ? 0 : i % 2]!;
        part.position.set(wheel.x + cos * forward - sin * lateral, wheel.y + .07 + up, wheel.z + sin * forward + cos * lateral);
        const r = (.026 + .065 * q) * (1 - age / .48);
        part.scale.set(r, r * (shot.leaf ? .16 : fan ? 2.85 : shot.wet ? 2.24 : .73), r * (shot.leaf ? .51 : .84));
        part.rotation.set(side * age * 11, seed, age * 7);
        part.updateMatrix();
        batch.setMatrixAt(n, part.matrix);
        batch.setColorAt(n++, tint.setHex(shot.leaf ? i % 2 ? 0xd79937 : 0x826127 :
          shot.wet ? i % 3 ? 0xacebff : 0xffffff : i % 3 ? 0x65351e : 0xbd7438));
      }
    }
    batch.count = n;
    batch.visible = n > 0;
    if (n) {
      batch.instanceMatrix.needsUpdate = true;
      batch.instanceColor!.needsUpdate = true;
    }
  };
}
