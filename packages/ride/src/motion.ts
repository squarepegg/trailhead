import * as THREE from 'three';

const LENGTH = 18;
const LIFE = .165;

/** The two strips are sketched between successive world-space wheel hubs.
 * Rebuild their thin edges toward the current lens, not yesterday's lens. */
export class WheelPaint {
  readonly #points = Array.from({ length: LENGTH * 2 }, () => new THREE.Vector3());
  readonly #when = new Float64Array(LENGTH);
  readonly #edge = new THREE.Vector3();
  readonly #eye = new THREE.Vector3();
  readonly #positions = new THREE.BufferAttribute(new Float32Array(LENGTH * 4 * 3), 3).setUsage(THREE.DynamicDrawUsage);
  readonly #uv = new THREE.BufferAttribute(new Float32Array(LENGTH * 4 * 2), 2).setUsage(THREE.DynamicDrawUsage);
  readonly mesh: THREE.Mesh;
  #head = 0;
  #count = 0;

  constructor() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', this.#positions);
    geo.setAttribute('uv', this.#uv);
    const indices = [];
    for (let i = 0; i < LENGTH - 1; i++) {
      for (let j = 4 * i; j < 4 * i + 4; j += 2) indices.push(j, j + 1, j + 4, j + 1, j + 5, j + 4);
    }
    geo.setIndex(indices);
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      side: THREE.DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false,
      vertexShader: `varying vec2 sheet;
        void main() {
          sheet = uv;
          gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: `varying vec2 sheet;
        void main() {
          float k = sheet.y;
          float side = abs(sheet.x + .06 * sin(27. * k) + .03 * sin(52. * k));
          float bristle = sin(side * 76. + 6. * k);
          float coverage = 1. - smoothstep(.74, .95, side + .13 * bristle + .15 * (1. - k));
          vec3 paint = mix(vec3(1., .21, .016), vec3(1., .89, .48), step(.32, side));
          if (side > .62) paint = vec3(.008, .019, .04);
          gl_FragColor = vec4(paint, .89 * coverage * smoothstep(.0, .72, k));
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.frustumCulled = this.mesh.visible = false;
  }

  clear(): void {
    this.mesh.visible = false;
    this.#count = 0;
  }

  update(time: number, paint: boolean, wheels: readonly THREE.Object3D[], camera: THREE.Camera): void {
    const times = this.#when, points = this.#points;
    if (this.#count && time < times[this.#head]!) this.clear();
    while (this.#count && time - times[(this.#head + this.#count - 1) % LENGTH]! >= LIFE) this.#count--;
    if (paint && (!this.#count || time - times[this.#head]! >= .008)) {
      this.#head = (this.#head + LENGTH - 1) % LENGTH;
      this.#count = Math.min(LENGTH, this.#count + 1);
      times[this.#head] = time;
      for (let w = 0; w < 2; w++) wheels[w]!.getWorldPosition(points[this.#head * 2 + w]!);
    }
    this.mesh.visible = this.#count >= 2;
    if (!this.mesh.visible) return;
    for (let i = 0; i < this.#count; i++) {
      const slot = (this.#head + i) % LENGTH;
      const k = 1 - (time - times[slot]!) / LIFE;
      for (let w = 0; w < 2; w++) {
        const p = points[slot * 2 + w]!;
        const next = points[((slot + 1) % LENGTH) * 2 + w]!;
        const prev = points[((slot + LENGTH - 1) % LENGTH) * 2 + w]!;
        const edge = this.#edge.subVectors(i ? prev : p, i + 1 < this.#count ? next : p)
          .cross(this.#eye.subVectors(camera.position, p)).setLength(.128 * k);
        const j = 4 * i + w * 2;
        this.#positions.setXYZ(j, p.x - edge.x, p.y - edge.y, p.z - edge.z);
        this.#positions.setXYZ(j + 1, p.x + edge.x, p.y + edge.y, p.z + edge.z);
        this.#uv.setXY(j, -1, k);
        this.#uv.setXY(j + 1, 1, k);
      }
    }
    this.#positions.needsUpdate = this.#uv.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, 12 * (this.#count - 1));
  }
}

/** A GPU-only copy of the resolved frame. The small side strips sample
 * toward the vanishing point; the rider and aiming area stay untouched. */
export class PeripheralBlur {
  readonly #size = new THREE.Vector2();
  readonly #frame = { value: new THREE.FramebufferTexture(1, 1) };
  readonly #speed = { value: 0 };
  readonly #pass: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

  constructor() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([
      -1,-1,0, -.51,-1,0, -.51,1,0, -1,1,0,
      .51,-1,0, 1,-1,0, 1,1,0, .51,1,0,
    ], 3));
    geo.setIndex([0,1,2, 0,2,3, 4,5,6, 4,6,7]);
    this.#pass = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: { frame: this.#frame, speed: this.#speed }, depthTest: false, depthWrite: false,
      vertexShader: `varying vec2 coord;
        void main() {
          coord = position.xy * .5 + .5;
          gl_Position = vec4(position, 1.);
        }`,
      // Already in display space; don't apply output conversion twice.
      fragmentShader: `uniform sampler2D frame;
        uniform float speed;
        varying vec2 coord;
        void main() {
          float fade = smoothstep(.255, .5, abs(coord.x - .5)) * speed;
          vec2 delta = (vec2(.5, .55) - coord) * fade * .008;
          vec4 c = texture2D(frame, coord);
          vec4 trail = vec4(0.);
          for (int i = 1; i <= 5; i++) trail += texture2D(frame, coord + float(i) * delta);
          gl_FragColor = mix(c, trail * .2, fade * .74);
        }`,
    }));
    this.#pass.frustumCulled = false;
  }

  dispose(): void {
    this.#frame.value.dispose();
    this.#pass.geometry.dispose();
    this.#pass.material.dispose();
  }

  draw(renderer: THREE.WebGLRenderer, camera: THREE.Camera, speed: number): void {
    const { x, y } = renderer.getDrawingBufferSize(this.#size);
    const frame = this.#frame;
    if (frame.value.image.width !== x || frame.value.image.height !== y) {
      frame.value.dispose();
      frame.value = new THREE.FramebufferTexture(x, y);
      frame.value.minFilter = frame.value.magFilter = THREE.LinearFilter;
    }
    this.#speed.value = speed;
    renderer.copyFramebufferToTexture(frame.value);
    const clear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.render(this.#pass, camera);
    renderer.autoClear = clear;
  }
}
