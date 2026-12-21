import * as THREE from 'three';
import type { Course } from './course.ts';
import { hash01, type Surface } from './ink.ts';
import type { Condition } from './mountain.ts';
import type { Pose } from './plan.ts';
import type { Run } from './run.ts';
import { exposure } from './rush.ts';
import { enhanced } from './pressure.ts';
import { reducedMotion } from './effects.ts';

// Keep the washes in Three's linear colour space. The same cloud drawing can
// then pick up both the cool shadow and the light on its windward edge.
function washes(zenith: number, middle: number, shadow: number, lit: number) {
  return { zenith: new THREE.Color(zenith), middle: new THREE.Color(middle),
    shadow: new THREE.Color(shadow), lit: new THREE.Color(lit) };
}

interface SkyPrint {
  zenith: THREE.Color; middle: THREE.Color; shadow: THREE.Color; lit: THREE.Color;
  disc: number; storm: number; stars: number;
}

interface Light {
  print: SkyPrint;
  horizon: number; ridge: number;
  sky: number; bounce: number; fill: number;
  sun: number; key: number; direction: THREE.Vector3;
  near: number; far: number; mist: number; shafts: number;
}

// All directions in fixed mountain coordinates: the rider turns into the sun,
// not the other way around. The distant unlit ridge needs its own colour grade.
const light: Record<Condition, Light> = {
  bluebird: {
    print: { ...washes(0x164a96, 0x4cb1de, 0x8fb6da, 0xfff6dc), disc: .039, storm: 0, stars: 0 },
    horizon: 0xffefcf, ridge: 0xffffff,
    sky: 0xb8dcff, bounce: 0x806783, fill: 1.43,
    sun: 0xffdfa6, key: 2.75, direction: new THREE.Vector3(-21, 39, 40),
    near: 54, far: 320, mist: 0.14, shafts: 0.19,
  },
  golden: {
    print: { ...washes(0x4a437e, 0xea805d, 0x9e5970, 0xffce7a), disc: .052, storm: 0, stars: 0 },
    horizon: 0xffd399, ridge: 0xffb98c,
    sky: 0xf6d2c6, bounce: 0x9a6982, fill: 1.34,
    sun: 0xffac50, key: 3.65, direction: new THREE.Vector3(64, 18, 21),
    near: 32, far: 210, mist: 0.22, shafts: 0.24,
  },
  overcast: {
    print: { ...washes(0x465166, 0x92a4af, 0x627389, 0xd1d7d6), disc: 0, storm: 1, stars: 0 },
    horizon: 0xd3d8d1, ridge: 0xc6d1d2,
    sky: 0xd6e7ed, bounce: 0x748276, fill: 1.93,
    sun: 0xd4e4ec, key: 0.42, direction: new THREE.Vector3(16, 56, -24),
    near: 24, far: 116, mist: 0.44, shafts: 0,
  },
  rain: {
    print: { ...washes(0x15344e, 0x478395, 0x304864, 0x90c1c4), disc: 0, storm: .85, stars: 0 },
    horizon: 0xb7ded2, ridge: 0x96c0c4,
    sky: 0xbad8de, bounce: 0x5a715e, fill: 1.65,
    sun: 0xd4f5ff, key: 1.64, direction: new THREE.Vector3(41, 35, -18),
    near: 21, far: 105, mist: 0.38, shafts: 0,
  },
  dusk: {
    print: { ...washes(0x171d51, 0x795492, 0x513a72, 0xf38386), disc: .041, storm: 0, stars: .32 },
    horizon: 0xf49b89, ridge: 0xae82a4,
    sky: 0xa8bbff, bounce: 0x625276, fill: 1.15,
    sun: 0xfca493, key: 0.94, direction: new THREE.Vector3(46, 12, -18),
    near: 14, far: 89, mist: 0.38, shafts: .07,
  },
  night: {
    print: { ...washes(0x03081c, 0x10284e, 0x101938, 0x345585), disc: -.05, storm: 0, stars: 1 },
    horizon: 0x346084, ridge: 0x304c78,
    sky: 0x8bafff, bounce: 0x24334c, fill: 0.39,
    sun: 0x89acfa, key: 0.38, direction: new THREE.Vector3(52, 16, 18),
    near: 12, far: 64, mist: 0.23, shafts: 0,
  },
};

/** One panoramic stencil, not a noise field: scalloped crowns, cut-in shadows,
 * flat bases and long torn streamers. R = coverage, G = light, B = bright rim.
 * Paint in that order so mip filtering also blends the edges correctly. */
function cloudPrint() {
  const c = document.createElement('canvas');
  c.width = 3072;
  c.height = 384;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, c.width, c.height);
  // Centre is straight down the first pitch. Y goes up from the horizon.
  ctx.translate(c.width / 2, c.height);
  ctx.scale(1, -1);
  const crown = new Path2D(`M-89 0 L-53 7 Q-53 28 -32 25 Q-42 39 -21 46
    C-15 79 29 81 39 53 L35 54 Q49 51 49 32 Q66 35 70 17 L66 18
    Q79 16 82 7 L120 4 L73 1 L81 -1 L-22 -4 L-11 -1 Z`);
  const flank = new Path2D(`M-87 0 L-41 11 Q-39 26 -21 24 L-25 27 Q-19 39 -4 36
    Q-8 59 14 62 L9 59 Q34 55 30 35 Q48 37 51 21 L44 24 Q65 19 71 8 L117 4 L45 -1 L-30 -3 Z`);
  const foot = new Path2D(`M-86 0 L-26 7 L-39 9 Q-29 17 -9 14 Q-10 30 12 36 L8 32
    Q28 35 36 16 L30 15 Q49 15 53 7 L99 2 L48 0 L64 -2 L-14 -4 Z`);
  const wisp = new Path2D('M-80 0 L-37 3 L-43 5 L6 8 L-2 5 L82 4 L47 2 L57 1 L-14 -1 Z');
  // Individual groups leave windows over the eastern saddles, rather than
  // spacing a row of identical clouds along the ridge.
  const groups = [
    [-1360, 133, 236, 75], [-1050, 205, 326, 92], [-810, 112, 204, 71],
    [-535, 146, 284, 131], [-287, 197, 184, 46], [-67, 106, 269, 91],
    [293, 122, 252, 111], [462, 199, 183, 39], [700, 111, 302, 96],
    [940, 216, 221, 76], [1180, 135, 316, 134], [1412, 124, 143, 52],
  ] as const;
  for (const [x, y, width, height] of groups) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(width / 300, height / 100);
    ctx.transform(1, 0, .08 + .25 * hash01(x), 1, 0, 0);
    for (let j = 0; j < 5; j++) {
      const q = hash01(x + j);
      ctx.save();
      ctx.translate((j - 2) * 47, 8 * q);
      ctx.scale(.54 + .5 * q, j === 2 ? 1.34 : (.54 + hash01(x - j - 9)) * (j % 2 ? .72 : .45));
      ctx.fillStyle = '#ffff00';
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.stroke(crown);
      ctx.fill(crown);
      ctx.fillStyle = '#ff6600';
      ctx.fill(flank);
      ctx.fillStyle = '#f00';
      ctx.fill(foot);
      ctx.restore();
    }
    for (let j = 0; j < 6; j++) {
      ctx.save();
      ctx.translate(260 * hash01(x + j + 53) - 130, j < 3 ? -14 + j * 10 : 45 + 92 * hash01(x - j));
      ctx.scale(.35 + hash01(x + j + 89), .32 + .65 * hash01(x + j + 11));
      ctx.fillStyle = j === 1 ? '#ff3800' : '#ffd100';
      ctx.fill(wisp);
      ctx.restore();
    }
    ctx.restore();
  }
  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  return map;
}

const skyVertex = /* glsl */ `
  uniform float clockTime;
  varying vec3 sky;
  varying float bearing;
  varying vec2 drift;
  void main() {
    sky = normalize(position);
    bearing = 1. - uv.x;
    // Translate the eye along the tangent to the bank. Heading changes are
    // already in the view matrix; only travel and wind change the painting.
    drift = vec2((dot(cameraPosition.xz, vec2(-sky.z, sky.x)) - 11. * clockTime) / 6.283185,
                 cameraPosition.y - sky.y * dot(cameraPosition.xz, sky.xz)) / 3800.;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    gl_Position.z = gl_Position.w;
  }
`;

const skyFragment = /* glsl */ `
  struct SkyPrint {
    vec3 zenith, middle, shadow, lit;
    float disc, storm, stars;
  };
  uniform SkyPrint ink;
  uniform sampler2D clouds;
  uniform vec3 horizon, toSun, sunlight;
  varying vec3 sky;
  varying float bearing;
  varying vec2 drift;

  vec3 bank(vec3 back, vec2 coord, float opacity, float glow) {
    vec3 mask = texture2D(clouds, coord).rgb;
    vec3 shade = mix(ink.shadow, ink.lit, .34 * glow);
    vec3 cloud = shade * (mask.r - mask.g) + ink.lit * (mask.g + .5 * mask.b);
    return back * (1. - opacity * mask.r) + opacity * cloud;
  }

  void main() {
    vec3 ray = normalize(sky);
    float h = ray.y;
    vec3 tint = mix(horizon, ink.middle, smoothstep(.02, .34, h));
    tint = mix(tint, ink.zenith, smoothstep(.23, .77, h));
    if (ink.stars > 0.) {
      vec2 cell = vec2(bearing * 360., h * 64.);
      float star = fract(sin(dot(floor(cell), vec2(42.7, 17.9))) * 43758.54);
      vec2 p = abs(fract(cell) - .5);
      float sparkle = 1. - smoothstep(.015, .13, length(p));
      sparkle += step(.996, star) * (1. - smoothstep(.03, .26, max(p.x, p.y) + 4. * min(p.x, p.y)));
      tint += ink.stars * vec3(.65, .78, 1.) * step(.975, star) * sparkle * smoothstep(.12, .48, h);
    }

    // The disc and nimbus share the sky's depth, behind every peak and tree.
    // A negative radius cuts a crescent out of the moon.
    vec3 delta = ray - toSun;
    float d = length(delta);
    float glow = (1. - smoothstep(0., .72, d)) * (1. - ink.storm);
    if (ink.disc != 0.) {
      float r = abs(ink.disc);
      float core = 1. - smoothstep(r - .0015, r + .0015, d);
      float halo = 1. - smoothstep(r, r * 3.8, d);
      float ring = 1. - smoothstep(.001, .003, abs(d - r * 1.42));
      if (ink.disc < 0.) {
        core *= smoothstep(r, r + .002, length(delta + vec3(.01, -.014, -.027)));
        tint += sunlight * (.035 * glow + .1 * halo + .05 * ring);
        tint = mix(tint, vec3(.75, .94, 1.), core);
      } else {
        tint += sunlight * (.54 * glow * glow + .44 * halo + .24 * ring);
        tint = mix(tint, vec3(1., 1., .84), core);
      }
    }

    // Distant shelf first; the storm deck hangs lower and closes the gaps.
    vec2 farUv = vec2(2. * bearing + .18, 2.1 * h) + .74 * drift;
    vec2 nearUv = vec2(bearing, 1.25 * h) + drift;
    tint = bank(tint, farUv, .55 + .36 * ink.storm, glow);
    if (ink.storm > 0.) {
      tint = bank(tint, vec2(.72 - bearing, .9 * h) + vec2(-1.6, 1.6) * drift, .94 * ink.storm, glow);
      nearUv.y += .08 * ink.storm;
    }
    tint = bank(tint, nearUv, .97 - .37 * ink.stars, glow);
    gl_FragColor = vec4(tint, 1.);
    #include <colorspace_fragment>
  }
`;

/** A splat sticks to the glass, not the bars. Keep the centre of the lens clear. */
function visor() {
  const c = document.createElement('canvas');
  c.width = 768;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  for (let i = 0; i < 11; i++) {
    const left = i % 2 === 0;
    const x = 8 + hash01(i + 7) * 98, y = 95 + hash01(i + 71) * 440;
    ctx.save();
    ctx.translate(left ? x : c.width - x, y);
    ctx.rotate((left ? 1 : -1) * (0.15 + 0.7 * hash01(i)));
    for (let j = 0; j < 26; j++) {
      const seed = 97 * i + j;
      const r = 0.9 + 11 * hash01(seed + 8) ** 2 * (1 - j / 26);
      ctx.fillStyle = j % 3 ? '#39261cef' : '#6d4731ce';
      ctx.beginPath();
      ctx.ellipse((hash01(seed) - 0.5) * (10 + j * 2), (hash01(seed + 67) - 0.44) * (18 + j * 6), r, r * 1.48, 0, 0, 2 * Math.PI);
      ctx.fill();
    }
    ctx.restore();
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map,
    transparent: true, fog: false, depthTest: false, depthWrite: false }));
  mesh.renderOrder = 100;
  return mesh;
}

/** Wind travels between neighbouring trees. The same displacement runs in
 * the shadow pass, so the moving branches move the light on the dirt too. */
function sway(material: THREE.Material, clock: THREE.IUniform<number>, wake: THREE.IUniform<THREE.Vector3>, grass: boolean) {
  material.customProgramCacheKey = () => grass ? 'bent-grass' : 'swaying-fir';
  material.onBeforeCompile = shader => {
    shader.uniforms.uWindTime = clock;
    shader.uniforms.uWake = wake;
    shader.vertexShader = `uniform float uWindTime; uniform vec3 uWake;\n` + shader.vertexShader.replace('#include <begin_vertex>', /* glsl */ `
      #include <begin_vertex>
      float phase = dot(instanceMatrix[3].xz, vec2(.24, .32)) + 1.83 * uWindTime;
      float gust = sin(phase) + .33 * sin(phase * 1.73 + position.y + uWindTime);
      vec2 gap = instanceMatrix[3].xz - uWake.xy;
      gust += uWake.z * (1. - smoothstep(4., 36., dot(gap, gap))) * sin(27. * uWindTime + phase);
      transformed.xz += vec2(.76, .65) * gust * ${grass ? '.36 * max(0., position.y)' : '(.016 * position.y + .037 * length(position.xz))'};
    `);
  };
}

// Wet films and small, ragged pools use the terrain's own trail-space UVs.
// This keeps them on the bank without coplanar decals or a reflection pass.
function wetSurface(material: THREE.MeshStandardMaterial, rain: THREE.IUniform<number>, clock: THREE.IUniform<number>) {
  material.customProgramCacheKey = () => 'wet-tread';
  material.onBeforeCompile = shader => {
    shader.uniforms.uWet = rain;
    shader.uniforms.uWaterTime = clock;
    shader.fragmentShader = `uniform float uWet, uWaterTime;\n` + shader.fragmentShader.replace('#include <normal_fragment_maps>', /* glsl */ `
      #include <normal_fragment_maps>
      if (uWet > .5) {
        diffuseColor.rgb *= .68;
        #ifndef TOON
          roughnessFactor = .49;
        #endif
        vec2 trail = (vMapUv - vec2(.5, 0.)) * vec2(8., 16.);
        float up = inverseTransformDirection(normal, viewMatrix).y;
        if (abs(trail.x) < 1.06 && up > .91) {
          float cell = floor(trail.y / 8.5);
          float side = .59 * sin(cell * 4.71 + 2.);
          vec2 p = vec2((trail.x - side) * 2.9, mod(trail.y, 8.5) - 4.25 - 1.4 * cos(cell * 3.));
          float shore = dot(p,p) + .22 * sin(9. * p.x + 4. * p.y) + .11 * cos(15. * p.y);
          float pool = (1. - smoothstep(.91, 1., shore)) * smoothstep(.91, .97, up);
          float glint = pow(.5 + .5 * sin(p.y * 32. + p.x * 4. + 2. * uWaterTime), 12.);
          float fresnel = 1. - abs(dot(normal, normalize(vViewPosition)));
          totalEmissiveRadiance += pool * vec3(.36,.58,.65) * (.14 + .65 * fresnel + .21 * glint);
          diffuseColor.rgb *= 1. - .8 * pool;
          #ifndef TOON
            roughnessFactor -= .36 * pool;
          #endif
        }
      }
    `);
  };
}

/** One draw for pockets of mist, sunlight and falling drops. Anchor each to
 * a gap or branch in the course, not a volume parented to the moving eye. */
const fieldVertex = /* glsl */ `
  attribute vec4 spot;
  uniform vec3 haze, toSun, sunlight;
  uniform float clockTime, mist, shafts, wet, snow;
  varying vec4 tint;
  varying vec2 local, layer;
  void main() {
    float seed = fract(spot.x * 17.93 + spot.z * .37);
    float phase = 6.28 * seed;
    vec3 anchor = spot.xyz;
    local = position.xy;
    layer = vec2(spot.w, seed - .5);
    vec2 size;
    if (spot.w < .5) {
      layer.y = sin(phase + .31 * clockTime);
      anchor.x += 1.6 * layer.y;
      anchor.y += .4 * sin(phase + .46 * clockTime);
      size = vec2(6. + 4. * seed, 1.5 + seed);
      tint = vec4(haze, mist);
    } else if (spot.w < 1.5) {
      anchor += (position.y + 1.) * toSun * 6.;
      size = vec2((.6 + seed) * (1. - .33 * position.y), 0.);
      tint = vec4(sunlight, shafts * (.82 + .18 * sin(clockTime * 1.8 + phase)));
    } else if (spot.w < 2.5) {
      if (snow > .0) {
        float t = fract(clockTime * (.17 + .09 * seed) + seed);
        anchor.y += 6. * (1. - t);
        anchor.xz += vec2(1.6 * t + sin(phase + clockTime), .7 * cos(phase + clockTime * 1.4));
        size = vec2(.034 + .024 * seed);
        tint = vec4(.91, .96, 1., snow);
      } else {
        float t = fract(clockTime * .84 + seed);
        anchor.y += 5. * (1. - t*t);
        size = vec2(.016, .04 + t * .1);
        tint = vec4(.76, .93, 1., wet * .83);
      }
    } else {
      // Low cloud fills the drainage but never sits on the riding line.
      layer.y = sin(.15 * clockTime + phase);
      anchor.z += 2.8 * layer.y;
      size = vec2(23., 5. + 4. * seed);
      tint = vec4(mix(haze, sunlight, shafts), mist * (.38 + mist));
    }
    vec4 view = viewMatrix * vec4(anchor, 1.);
    view.xy += size * position.xy;
    // Cull the whole card together, even for a shaft angled towards the eye.
    float range = distance(spot.xyz, cameraPosition);
    float fade = spot.w > 2.5 ? smoothstep(49., 103., range) : smoothstep(32., 68., range);
    tint.a *= smoothstep(1.5, 5., range) * (1. - fade);
    gl_Position = tint.a > .001 ? projectionMatrix * view : vec4(2., 2., 2., 1.);
  }
`;
const fieldFragment = /* glsl */ `
  varying vec4 tint;
  varying vec2 local, layer;
  void main() {
    float a = max(0., 1. - dot(local,local));
    a *= a;
    vec3 colour = tint.rgb;
    if (layer.x < .5 || layer.x > 2.5) {
      // A wind-sheared lip catches light over a cooler, deeper pocket.
      float y = local.y + local.x * (.34 * layer.y + .55 * local.x);
      float lip = 1. - smoothstep(.03, .19, abs(y - .18));
      a *= .41 + .55 * (1. - smoothstep(.08, .44, y)) + .36 * lip;
      colour *= mix(vec3(.66, .76, .86), vec3(1.14), smoothstep(-.6, .16, y));
    } else if (layer.x < 1.5) {
      // Narrow strips of direct light inside the softer mass of a shaft.
      float edge = local.x + .46 * layer.y;
      a *= .56 + .65 * (1. - smoothstep(.17, .28, abs(edge)))
               + .54 * (1. - smoothstep(.02, .08, abs(edge - .39)));
    }
    gl_FragColor = vec4(colour, tint.a * a);
    #include <colorspace_fragment>
  }
`;

/** Scene-lifetime light rig. Course-lifetime batches are added to the world
 * and disposed with it; a retry changes only uniforms and transforms. */
export class MountainAir {
  readonly #sun: THREE.DirectionalLight;
  readonly #sky: THREE.HemisphereLight;
  readonly #fog: THREE.Fog;
  readonly #range: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  readonly #root = new THREE.Group();
  readonly #print = { value: { ...washes(0, 0, 0, 0), disc: 0, storm: 0, stars: 0 } };
  readonly #to = new THREE.Color();
  readonly #wake = { value: new THREE.Vector3() };
  #branchPass?: THREE.Vector4;
  readonly #drizzle = { value: 0 };
  readonly #snow = { value: 0 };
  readonly #lamp = new THREE.SpotLight(0xfff1cc, 24, 41, 0.53, 0.7, 0.48);
  readonly #time = { value: 0 };
  readonly #rain = { value: 0 };
  readonly #shafts = { value: 0 };
  readonly #mist = { value: 0 };
  readonly #direction = new THREE.Vector3();
  readonly #dome: THREE.Mesh;
  #wood?: THREE.MeshStandardMaterial;
  #mud?: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  #splat = -Infinity;
  #lastImpact = 0;
  #lastPatch = 0;
  #lastRun?: Run;

  constructor(scene: THREE.Scene, sun: THREE.DirectionalLight, sky: THREE.HemisphereLight, range: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>) {
    this.#sun = sun;
    this.#sky = sky;
    this.#fog = scene.fog as THREE.Fog;
    this.#range = range;
    const clouds = cloudPrint();
    const skyMat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false,
      uniforms: { horizon: { value: this.#fog.color }, ink: this.#print, clouds: { value: clouds },
        toSun: { value: this.#direction }, sunlight: { value: sun.color }, clockTime: this.#time },
      vertexShader: skyVertex, fragmentShader: skyFragment,
    });
    skyMat.addEventListener('dispose', () => clouds.dispose());
    this.#dome = new THREE.Mesh(new THREE.SphereGeometry(1350, 64, 24), skyMat);
    this.#dome.renderOrder = 20; // Shade just the openings left by opaque geometry.
    this.#root.add(this.#dome, this.#lamp, this.#lamp.target);
    scene.add(this.#root);
  }

  hide(fog: THREE.ColorRepresentation) {
    this.#root.visible = false;
    this.#fog.color.set(fog);
    this.#fog.near = 70;
    this.#fog.far = 360;
    this.#range.material.color.setHex(0xffffff);
    this.#wood = undefined;
    this.#lastRun = undefined;
  }

  forest(foliage: THREE.MeshStandardMaterial, wood: THREE.MeshStandardMaterial) {
    this.#wood = wood;
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    sway(foliage, this.#time, this.#wake, false);
    sway(depth, this.#time, this.#wake, false);
    return depth;
  }

  banks(course: Course, at: Surface, trees: readonly { x: number; d: number }[], terrain: THREE.MeshStandardMaterial, world: THREE.Group) {
    wetSurface(terrain, this.#rain, this.#time);
    this.#branchPass = enhanced ? world.children.find(o => o.userData.branchPass)?.userData.branchPass : undefined;
    const { ground, plan, trail } = course;
    const season = course.activity?.season;
    const grass = new THREE.BufferGeometry();
    const blades: number[] = [];
    for (let j = 0; j < 9; j++) {
      const x = .4 * hash01(j + 10) - .2, z = .35 * hash01(j + 40) - .175;
      blades.push(x - .03, 0, z - .015, x + .03, 0, z + .015, x * 1.7, .21 + .29 * hash01(j + 12), z * 1.7);
    }
    grass.setAttribute('position', new THREE.Float32BufferAttribute(blades, 3));
    grass.computeVertexNormals();
    // The long trails have metres of rideable duff rather than a wall of
    // tall grass. Place sparse clumps across it, not on the packed surface.
    const spacing = trail?.wild ? 2.5 : .5;
    const tufts = new THREE.InstancedMesh(grass, new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), Math.ceil(ground.length / spacing));
    const tint = new THREE.Color(), part = new THREE.Object3D();
    let n = 0;
    for (let x = 16; x < ground.length - 20; x += spacing) {
      if (exposure(x, trail) || ground.pits.some(gap => x >= gap.x0 - 2 && x <= gap.x1 + 2)) continue;
      const q = hash01(x * 5.1);
      // Alternate tight banks and open glades without adding more blades.
      const bank = enhanced && !trail?.wild ? Math.cos(x * .091) : 0;
      const d = trail?.wild ? 1.16 + hash01(x * 7.1) * .69 : 1.95 - .46 * bank + hash01(x * 7.1) ** 2 * (1.7 - bank);
      part.position.set(...at(x, (q > .5 ? -1 : 1) * d));
      part.position.y -= .065;
      part.rotation.y = q * 11;
      part.scale.setScalar((.52 + hash01(x * 3.3) * .79) * (1 + .3 * bank));
      part.updateMatrix();
      tufts.setMatrixAt(n, part.matrix);
      const hue = season === 'winter' ? .57 : season === 'autumn' ? .047 + q * .077 : .17 + q * .12;
      tufts.setColorAt(n++, tint.setHSL(hue, .48, (season === 'winter' ? .63 : .29) + .24 * hash01(x * 19), THREE.SRGBColorSpace));
    }
    tufts.count = n;
    tufts.receiveShadow = true;
    tufts.userData.inkNoHull = true;
    sway(tufts.material, this.#time, this.#wake, true);
    world.add(tufts);

    const spots: number[] = [];
    // A precipitation curtain in the gaps as well as drips from the firs.
    for (let x = 0; x < ground.length; x += .54) {
      const p = plan.at(x);
      const d = 10 * hash01(x * 23) - 5;
      spots.push(p.x - d * Math.sin(p.h), ground.line(x), p.z + d * Math.cos(p.h), 2);
    }
    for (let x = 22; x < ground.length; x += 19) {
      const p = plan.at(x);
      const d = 31 + 8 * hash01(x);
      spots.push(p.x - d * Math.sin(p.h), ground.line(x) + 5 * hash01(x + 24), p.z + d * Math.cos(p.h), 3);
    }
    for (const { x, d } of trees) {
      const q = hash01(x * 3.1);
      if (q < .16) {
        for (let i = 0; i < 3; i++) {
          const p = at(x + i * 3.2, Math.sign(d) * (2.3 + i * 1.9));
          spots.push(p[0], p[1] + 1.2 + q * i, p[2], 0);
        }
      } else if (q > .74) {
        spots.push(...at(x, 2 * q - 1.6), 1, ...at(x + .97, .23), 1);
      }
      // rushTrees already stores metres; the outer tips hang over the shoulder.
      const p = plan.at(x);
      for (let i = 0; i < 3; i++) {
        const tip = d - Math.sign(d) * (.56 + i * .43);
        spots.push(p.x - Math.sin(p.h) * tip + i * .44, ground.line(x), p.z + Math.cos(p.h) * tip, 2);
      }
    }
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0], 3));
    geo.setIndex([0,1,2, 2,3,0]);
    geo.setAttribute('spot', new THREE.InstancedBufferAttribute(new Float32Array(spots), 4));
    geo.instanceCount = spots.length / 4;
    const field = new THREE.Mesh(geo, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { haze: { value: this.#fog.color }, toSun: { value: this.#direction }, sunlight: { value: this.#sun.color },
        clockTime: this.#time, mist: this.#mist, shafts: this.#shafts, wet: this.#drizzle, snow: this.#snow },
      vertexShader: fieldVertex, fragmentShader: fieldFragment,
    }));
    field.material.forceSinglePass = true;
    field.frustumCulled = false;
    field.userData.ink = true;
    world.add(field);
  }

  update(run: Run, camera: THREE.PerspectiveCamera, time: number, helmet: boolean, here: Pose, rise: number, clear: number, shade: number) {
    const { condition, bike: b, course } = run;
    // The cloud front advances with ride time, never wall time. A seek or
    // restart restores the same light, and passing showers can't change grip.
    const l = light[condition];
    const { lerp, smoothstep } = THREE.MathUtils;
    const front = smoothstep(Math.sin(.217 * b.time - 1.2), -.67, .86);
    const sunset = condition === 'golden' || condition === 'dusk';
    const burn = 1 - smoothstep(b.time, 1, 22);
    const to = sunset ? (condition === 'golden' ? light.dusk : light.night) :
      condition === 'overcast' ? light.rain : light.overcast;
    const blend = sunset ? smoothstep(b.time, 0, 52) * (condition === 'golden' ? .84 : .49) :
      condition === 'night' ? 0 : condition === 'rain' ? .68 * (1 - front) : front * (condition === 'bluebird' ? .36 : .86);
    const morning = !sunset && condition !== 'night' ? burn : 0;
    this.#root.visible = true;
    this.#time.value = time;
    const lively = enhanced && !reducedMotion();
    const d = lively ? run.rush?.offset ?? 0 : 0;
    this.#wake.value.set(d ? here.x - d * Math.sin(here.h) : here.x, d ? here.z + d * Math.cos(here.h) : here.z,
      (lively && b.grounded ? 3.45 : 2.2) * smoothstep(b.speed, 9, 21));
    this.#branchPass?.set(this.#wake.value.x, b.y + .9, this.#wake.value.y, lively ? smoothstep(b.speed, 5, 17) : 0);
    this.#fog.color.setHex(l.horizon).lerp(this.#to.setHex(to.horizon), blend);
    this.#fog.near = lerp(l.near, to.near, blend) * (1 - .42 * morning);
    this.#fog.far = lerp(l.far, to.far, blend) * (1 - .38 * morning);
    this.#range.material.color.setHex(l.ridge).lerp(this.#to.setHex(to.ridge), blend).lerp(this.#fog.color, .32 * morning);
    const ink = this.#print.value;
    ink.zenith.copy(l.print.zenith).lerp(to.print.zenith, blend);
    ink.middle.copy(l.print.middle).lerp(to.print.middle, blend);
    ink.shadow.copy(l.print.shadow).lerp(to.print.shadow, blend);
    ink.lit.copy(l.print.lit).lerp(to.print.lit, blend);
    ink.stars = lerp(l.print.stars, to.print.stars, blend);
    ink.storm = lerp(l.print.storm, to.print.storm, blend);
    ink.disc = l.print.disc * (sunset ? 1 : 1 - .45 * blend);
    this.#dome.position.copy(camera.position);
    this.#direction.copy(l.direction);
    if (sunset) {
      this.#direction.z -= blend * 42;
      this.#direction.y -= blend * 12;
    }
    this.#sun.position.set(here.x, b.y, here.z).add(this.#direction);
    this.#direction.normalize();
    this.#sun.color.setHex(l.sun).lerp(this.#to.setHex(to.sun), blend);
    this.#sun.intensity = lerp(l.key, to.key, blend) * (1 + .55 * clear - .85 * shade);
    this.#sky.color.setHex(l.sky).lerp(this.#to.setHex(to.sky), blend);
    this.#sky.groundColor.setHex(l.bounce).lerp(this.#to.setHex(to.bounce), blend);
    this.#sky.intensity = lerp(l.fill, to.fill, blend) * (1 - .28 * shade + .1 * clear);
    this.#shafts.value = lerp(l.shafts, to.shafts, blend) * (1 - .76 * shade) * (1 + .8 * (1 - clear));
    this.#mist.value = lerp(l.mist, to.mist, blend) + .22 * morning;
    this.#rain.value = condition === 'rain' ? 1 : 0;
    this.#drizzle.value = condition === 'rain' ? .23 + .77 * front : condition === 'overcast' ? .85 * front : 0;
    this.#snow.value = course.activity?.season === 'winter' ? .72 + .28 * front : 0;
    if (this.#wood) {
      this.#wood.color.setScalar(this.#rain.value ? .71 : 1);
      this.#wood.roughness = this.#rain.value ? .21 : 1;
    }

    this.#lamp.visible = condition === 'night';
    if (this.#lamp.visible) {
      // Keep the light on the landing during tricks. It still tracks steering,
      // bank height and suspension rather than the offset chase camera.
      const { offset, carve, heading, compression } = run.rush!;
      const yaw = here.h + heading, d = offset + .42 * carve;
      this.#lamp.position.set(here.x + .48 * Math.cos(yaw) - d * Math.sin(here.h), b.y + rise + .37 - .13 * compression,
        here.z + .48 * Math.sin(yaw) + d * Math.cos(here.h));
      const lead = 9 + Math.min(5, b.speed * .22);
      const ahead = course.plan.at(b.x + lead);
      const line = course.trail?.wild ? offset + Math.sin(heading) * lead * .75 :
        .54 * offset + Math.sin(heading) * 2.3 + .74 * carve;
      this.#lamp.target.position.set(ahead.x - Math.sin(ahead.h) * line, course.ground.line(b.x + lead), ahead.z + Math.cos(ahead.h) * line);
    }
    if (this.#mud) this.#mud.visible = false;
    if (helmet && this.#rain.value) {
      if (!this.#mud) {
        this.#mud = visor();
        this.#root.add(this.#mud);
      }
      const patch = Math.floor((b.x + 16) / 38);
      if (this.#lastRun !== run || b.time < this.#splat) this.#splat = -Infinity;
      else if (b.frontOn && b.speed > 5 && (patch !== this.#lastPatch || b.impactSeq !== this.#lastImpact)) this.#splat = b.time;
      if (b.frontOn) this.#lastPatch = patch;
      this.#lastImpact = b.impactSeq;
      this.#lastRun = run;
      const age = b.time - this.#splat;
      this.#mud.visible = age < 2.65;
      if (this.#mud.visible) {
        this.#mud.material.opacity = .86 * (1 - THREE.MathUtils.smoothstep(age, .35, 2.65));
        this.#mud.position.copy(camera.position);
        this.#mud.quaternion.copy(camera.quaternion);
        this.#mud.translateZ(-.1);
        const h = .1 * Math.tan(camera.fov * Math.PI / 360);
        this.#mud.scale.set(h * camera.aspect * (patch % 2 ? -1 : 1), h, 1);
      }
    } else this.#lastRun = undefined;
  }
}
