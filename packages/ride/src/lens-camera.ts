import * as THREE from 'three';

/** An independent, horizon-level camera. Panning and walking must never be
 * an orbit around the rider: only framing explicitly aims at the subject. */
export class PhotoRig {
  readonly camera: THREE.PerspectiveCamera;
  readonly subject: THREE.Vector3;
  readonly #home: THREE.Vector3;
  readonly #ray = new THREE.Vector3();

  constructor(chase: THREE.PerspectiveCamera, subject: THREE.Vector3, heading: number) {
    this.subject = subject;
    this.camera = chase.clone();
    this.camera.rotation.order = 'YXZ';
    this.camera.near = .045;
    this.#home = chase.position.clone();
    if (this.#home.distanceToSquared(subject) < 3) {
      // A helmet camera would start inside the newly visible model.
      const c = Math.cos(heading), s = Math.sin(heading);
      this.#home.set(subject.x - 3.6 * c - 1.26 * s, subject.y + 1.38, subject.z - 3.6 * s + 1.26 * c);
    }
    this.reset();
  }

  reset(): void {
    this.camera.position.copy(this.#home);
    this.frame();
  }

  frame(): void {
    this.camera.lookAt(this.subject);
    this.camera.rotation.z = 0;
  }

  turn(yaw: number, pitch: number): void {
    const rotation = this.camera.rotation;
    rotation.y += yaw;
    rotation.x = THREE.MathUtils.clamp(rotation.x + pitch, -1.56, 1.56);
  }

  move(right: number, up: number, forward: number): void {
    this.camera.translateX(right);
    this.camera.position.y += up;
    this.camera.translateZ(-forward);
  }

  /** Depth is measured perpendicular to the film, not radially from the eye. */
  focus(): number {
    const direction = this.camera.getWorldDirection(this.#ray);
    return THREE.MathUtils.clamp(direction.dot(this.subject) - direction.dot(this.camera.position), .1, 200);
  }
}

/** Render linear colour and hardware depth together, then expose one clean
 * frame. The depth gate keeps distant foliage from bleeding over the rider. */
export class PhotoPrint {
  readonly #target: THREE.WebGLRenderTarget;
  readonly #pass: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  readonly #pixel = new THREE.Vector2();
  readonly #focus = { value: 1 };
  readonly #blur = { value: 0 };
  readonly #gain = { value: 1 };

  constructor(camera: THREE.PerspectiveCamera) {
    const depth = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.#target = new THREE.WebGLRenderTarget(1, 1, { depthTexture: depth });
    const paper = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: {
        film: { value: this.#target.texture }, depth: { value: depth }, pixel: { value: this.#pixel },
        nearZ: { value: camera.near }, farZ: { value: camera.far }, focus: this.#focus, aperture: this.#blur, gain: this.#gain,
      },
      vertexShader: /* glsl */ `
        varying vec2 coord;
        void main() { coord = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D film, depth;
        uniform vec2 pixel;
        uniform float nearZ, farZ, focus, aperture, gain;
        varying vec2 coord;
        float metres(vec2 p) {
          return nearZ * farZ / (farZ - texture2D(depth, p).r * (farZ - nearZ));
        }
        void main() {
          float z = metres(coord);
          float radius = aperture * min(1., abs(1. - focus / z));
          vec3 image = texture2D(film, coord).rgb;
          float weight = 1.;
          if (radius > .4) {
            // Even-area sunflower aperture. Reject samples much closer than
            // the focused plane when gathering the blurred background.
            vec2 axis = vec2(0., 1.);
            for (int i = 0; i < 24; i++) {
              axis = mat2(-.73737, .67549, -.67549, -.73737) * axis;
              vec2 sampleAt = coord + pixel * radius * sqrt((float(i) + .5) / 24.) * axis;
              float other = metres(sampleAt);
              float amount = z > focus ? smoothstep(.92, 1.12, other / focus) : 1.;
              image += texture2D(film, sampleAt).rgb * amount;
              weight += amount;
            }
          }
          gl_FragColor = vec4(gain * image / weight, 1.);
          #include <colorspace_fragment>
        }`,
    });
    this.#pass = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), paper);
    this.#pass.frustumCulled = false;
  }

  draw(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera,
    focus: number, blur: number, ev: number): void {
    renderer.getDrawingBufferSize(this.#pixel);
    this.#target.setSize(this.#pixel.x, this.#pixel.y);
    this.#blur.value = blur * this.#pixel.y * .00019;
    this.#pixel.set(1 / this.#pixel.x, 1 / this.#pixel.y);
    this.#focus.value = focus;
    this.#gain.value = 2 ** ev;
    const previous = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(this.#target);
      renderer.render(scene, camera);
    } finally {
      renderer.setRenderTarget(previous);
    }
    renderer.render(this.#pass, camera);
  }

  dispose(): void {
    this.#target.dispose();
    this.#pass.geometry.dispose();
    this.#pass.material.dispose();
  }
}
