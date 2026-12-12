import * as THREE from 'three';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { COURSE, SCALE } from './terrain.ts';
import type { World } from './world.ts';
import { Perf } from './perf.ts';
import { quality } from './quality.ts';
import type { CamPose } from './ride-cam.ts';

/** The original (smaller) course's coordinates, grown to the current course and its taller hill. */
const place = (x: number, y: number, z: number): [number, number, number] => [x * COURSE, y * 1.45 * SCALE, z * COURSE];

/** Named viewpoints: the default overview plus close-ups, also handy for screenshots (`?cam=summit`). */
const VIEWS: Record<string, { at: [number, number, number]; from: [number, number, number] }> = {
  overview: { at: place(14, 3, 3), from: place(32, 40, 70) },
  summit: { at: place(0, 10.8, 0), from: place(7, 14, 11) },
  descent: { at: place(14, 1.5, -2), from: place(21, 6, 8) },
  lift: { at: place(20, 4, 3), from: place(32, 9, 14) },
  climb: { at: place(-20, 3, 6), from: place(-12, 8, 18) },
  pub: { at: place(32, 1, 9), from: place(24, 8, 22) },
  village: { at: [69, 2, 32], from: [84, 14, 54] },
};

/** Gaussian blur along one axis, strongest at the top and bottom of the frame: the miniature-diorama look. */
const TiltShift = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    direction: { value: new THREE.Vector2(1, 0) },
    resolution: { value: new THREE.Vector2(1, 1) },
    focus: { value: 0.52 },
    amount: { value: 2.4 },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform vec2 direction; uniform vec2 resolution; uniform float focus; uniform float amount;
    varying vec2 vUv;
    void main() {
      float blur = smoothstep(0.16, 0.55, abs(vUv.y - focus)) * amount;
      vec2 step = direction * blur / resolution;
      vec4 sum = texture2D(tDiffuse, vUv) * 0.2270270270;
      sum += (texture2D(tDiffuse, vUv + step * 1.3846153846) + texture2D(tDiffuse, vUv - step * 1.3846153846)) * 0.3162162162;
      sum += (texture2D(tDiffuse, vUv + step * 3.2307692308) + texture2D(tDiffuse, vUv - step * 3.2307692308)) * 0.0702702703;
      gl_FragColor = sum;
    }`,
};
/** Final grade in display space: gentle S-curve and saturation, cool shadows and warm highlights, and a soft vignette. */
const Grade = {
  uniforms: { tDiffuse: { value: null as THREE.Texture | null }, warmth: { value: 1 }, aspect: { value: 1 } },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float warmth; uniform float aspect;
    varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, 1.14);
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.28);
      c *= mix(vec3(0.94, 1.0, 1.07), vec3(1.0), smoothstep(0.0, 0.5, l));
      c += vec3(0.05, 0.028, -0.02) * warmth * smoothstep(0.45, 1.0, l);
      vec2 p = (vUv - 0.5) * vec2(aspect, 1.0);
      c *= 1.0 - 0.38 * smoothstep(0.35, 1.05, length(p));
      gl_FragColor = vec4(c, 1.0);
    }`,
};


/** Tilt-shift fades out as the camera closes in, so close-ups stay sharp. */
function smoothDistance(d: number): number {
  const t = Math.min(1, Math.max(0, (d - 18) / 50));
  return t * t * (3 - 2 * t);
}

export interface Stage {
  readonly renderer: THREE.WebGLRenderer;
  /** The `?perf` overlay, when asked for. */
  readonly perf: Perf | null;
  readonly camera: THREE.PerspectiveCamera;
  readonly labels: CSS2DRenderer;
  render(dt: number): void;
  /** Keep the camera's offset but centre on `p` (for `?follow=`). With `snap`, put the camera at `offset` from it first. */
  follow(p: THREE.Vector3, snap?: THREE.Vector3): void;
  /** Take the camera from the orbit controls and put it at `pose` this frame (the ride cam). */
  drive(pose: CamPose): void;
  /** Give the camera back to the orbit controls, where it was before `drive`. */
  release(): void;
}

export function createStage(app: HTMLElement, world: World, params: URLSearchParams): Stage {
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, quality.dpr));
  renderer.shadowMap.enabled = quality.shadow > 0;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  app.append(renderer.domElement);

  const labels = new CSS2DRenderer();
  labels.domElement.id = 'labels';
  app.append(labels.domElement);

  const camera = new THREE.PerspectiveCamera(32, 1, 1, 1500 * SCALE);
  const view = VIEWS[params.get('cam') ?? 'overview'] ?? VIEWS.overview!;
  camera.position.set(...view.from);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(...view.at);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.minDistance = 6;
  controls.maxDistance = 260 * SCALE;
  controls.maxPolarAngle = Math.PI * 0.47; // never under the ground
  controls.update();

  // Post: MSAA scene, soft bloom (lit windows at night), tilt-shift, then tone mapping and the grade. Tiers switch passes off.
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: quality.samples });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(world.scene, camera));
  // Depth of field for the ride cam only: the focus follows what the director is looking at.
  const dof = new BokehPass(world.scene, camera, { focus: 10, aperture: 0.0004, maxblur: 0.012 });
  dof.enabled = false;
  composer.addPass(dof);
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.35, 0.6, 0.92);
  bloom.enabled = quality.bloom;
  composer.addPass(bloom);
  const tiltX = new ShaderPass(TiltShift);
  const tiltY = new ShaderPass(TiltShift);
  tiltY.uniforms.direction!.value.set(0, 1);
  tiltX.enabled = tiltY.enabled = quality.tilt;
  composer.addPass(tiltX);
  composer.addPass(tiltY);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(Grade);
  grade.enabled = quality.grade;
  composer.addPass(grade);

  function resize(): void {
    const w = innerWidth;
    const h = innerHeight;
    renderer.setSize(w, h);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
    labels.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    grade.uniforms.aspect!.value = w / h;
    for (const pass of [tiltX, tiltY]) pass.uniforms.resolution!.value.set(w * renderer.getPixelRatio(), h * renderer.getPixelRatio());
  }
  addEventListener('resize', resize);
  resize();

  const fog = new THREE.FogExp2(0xffffff, 0.0026 / SCALE);
  world.scene.fog = fog;

  let driven = false;
  const lookAt = new THREE.Vector3();
  const before = { fov: camera.fov, near: camera.near, position: new THREE.Vector3(), target: new THREE.Vector3() };

  const perf = params.has('perf') ? new Perf(renderer, quality) : null;

  return {
    renderer,
    perf,
    camera,
    labels,
    follow(p, snap) {
      if (snap) camera.position.copy(p).add(snap);
      const delta = p.clone().sub(controls.target);
      controls.target.add(delta);
      camera.position.add(delta);
    },
    drive(pose) {
      if (!driven) {
        driven = true;
        controls.enabled = false;
        before.fov = camera.fov;
        before.near = camera.near;
        before.position.copy(camera.position);
        before.target.copy(controls.target);
      }
      camera.position.copy(pose.position);
      camera.up.set(0, 1, 0);
      camera.lookAt(pose.target);
      lookAt.copy(pose.target);
      camera.rotateZ(pose.roll);
      if (camera.fov !== pose.fov || camera.near !== pose.near) {
        camera.fov = pose.fov;
        camera.near = pose.near;
        camera.updateProjectionMatrix();
      }
    },
    release() {
      if (!driven) return;
      driven = false;
      controls.enabled = true;
      camera.fov = before.fov;
      camera.near = before.near;
      camera.updateProjectionMatrix();
      camera.up.set(0, 1, 0);
      camera.position.copy(before.position);
      controls.target.copy(before.target);
      controls.update();
    },
    render() {
      dof.enabled = driven && quality.dof;
      if (dof.enabled) (dof.uniforms as { focus: { value: number } }).focus.value = camera.position.distanceTo(lookAt);
      // Orbit controls would clamp the close, low ride-cam positions, so they sit out while driven.
      if (!driven) controls.update();
      fog.color.copy(world.horizon);
      world.updateEnvironment(renderer);
      grade.uniforms.warmth!.value = world.day;
      const focus = driven ? lookAt : controls.target;
      world.focus(focus, camera.position.distanceTo(focus));
      world.lod(camera.position);
      renderer.toneMappingExposure = 0.95
      const blur = driven ? 0 : 1.6 * smoothDistance(camera.position.distanceTo(controls.target));
      tiltX.uniforms.amount!.value = blur;
      tiltY.uniforms.amount!.value = blur;
      if (perf) perf.gpu(() => composer.render());
      else composer.render();
      labels.render(world.scene, camera);
    },
  };
}
