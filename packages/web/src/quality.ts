import { parseTier, pickTier, settingsFor, type Settings, type Tier } from './tiers.ts';

export interface Quality extends Settings {
  readonly tier: Tier;
  /** Benchmark result in ms per full-screen layer, or null when the tier was forced with `?q=`. */
  readonly bench: number | null;
}

const VERTEX = `#version 300 es
void main() { gl_Position = vec4(float((gl_VertexID << 1) & 2) * 2.0 - 1.0, float(gl_VertexID & 2) * 2.0 - 1.0, 0.0, 1.0); }`;

/** Value-noise octaves like the terrain shader's, drawn as translucent full-screen layers so it loads both the ALUs and the blend units. */
const FRAGMENT = `#version 300 es
precision highp float;
uniform float t;
out vec4 color;
float h(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  vec2 p = gl_FragCoord.xy * 0.01 + t;
  float s = 0.0; float a = 0.5;
  for (int i = 0; i < 24; i++) { s += a * vn(p); p = p * 2.03 + 17.1; a *= 0.93; }
  color = vec4(vec3(s * 0.1), 0.5);
}`;

/**
 * Milliseconds one full-screen 1080p shader layer takes on this GPU; Infinity without WebGL 2. Blocks for a few frames.
 * Readback has a fixed latency (a whole frame in some browsers), so it times the difference between 10 layers and 2.
 */
export function benchmark(): number {
  const canvas = document.createElement('canvas');
  canvas.width = 1920;
  canvas.height = 1080;
  const gl = canvas.getContext('webgl2', { antialias: false, powerPreference: 'high-performance' });
  if (!gl) return Infinity;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  gl.useProgram(program);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  const t = gl.getUniformLocation(program, 't');
  const pixel = new Uint8Array(4);
  const run = (layers: number): number => {
    const start = performance.now();
    for (let layer = 0; layer < layers; layer++) {
      gl.uniform1f(t, layer);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); // forces the GPU to finish
    return performance.now() - start;
  };
  const median = (layers: number): number => [run(layers), run(layers), run(layers)].sort((a, b) => a - b)[1]!;
  run(1); // compiles the shader
  const perLayer = (median(10) - median(2)) / 8;
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return Math.max(perLayer, 0.001);
}

/** `?q=low|med|high` forces a tier, otherwise the benchmark picks one for this GPU and window. Settings can be overridden by name (see `settingsFor`). */
const params = new URLSearchParams(location.search);
const forced = parseTier(params.get('q'));
const bench = forced ? null : benchmark();
const tier = forced ?? pickTier(bench!, innerWidth, innerHeight, devicePixelRatio);

export const quality: Quality = { tier, bench, ...settingsFor(tier, params) };
