import * as THREE from 'three';

/** Shared with every material's fog: where the sun is and what colour its scattered light is (black at night). */
export const atmosphere = {
  sunDir: { value: new THREE.Vector3(0, 1, 0) },
  sunTint: { value: new THREE.Color(0, 0, 0) },
};

const FOG_PARS_VERTEX = `#include <fog_pars_vertex>
#ifdef USE_FOG
  varying vec3 vFogDir;
#endif`;

const FOG_VERTEX = `#include <fog_vertex>
#ifdef USE_FOG
  vFogDir = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;
#endif`;

const FOG_PARS_FRAGMENT = `#include <fog_pars_fragment>
#ifdef USE_FOG
  varying vec3 vFogDir;
  uniform vec3 fogSunDir;
  uniform vec3 fogSunTint;
#endif`;

/** Exponential fog that thins with height and glows towards the sun, so distant ridges fade into warm blue haze. */
const FOG_FRAGMENT = `#ifdef USE_FOG
  float fogHeight = max(cameraPosition.y + vFogDir.y, 0.0);
  float fogThick = fogDensity * vFogDepth * (0.4 + 0.6 * exp(-fogHeight * 0.03));
  float fogAmount = 1.0 - exp(-fogThick * fogThick);
  float fogSun = pow(max(dot(normalize(vFogDir), fogSunDir), 0.0), 5.0);
  vec3 fogTint = mix(fogColor, fogSunTint, clamp(fogSun * 0.65, 0.0, 1.0));
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogTint, clamp(fogAmount, 0.0, 1.0));
#endif`;

/** Swap the stock fog chunks for the atmosphere ones in a material's shader. Needs `scene.fog` to be a FogExp2. */
export function patchFog(shader: { vertexShader: string; fragmentShader: string; uniforms: Record<string, { value: unknown }> }): void {
  if (!shader.fragmentShader.includes('#include <fog_fragment>')) return;
  shader.vertexShader = shader.vertexShader.replace('#include <fog_pars_vertex>', FOG_PARS_VERTEX).replace('#include <fog_vertex>', FOG_VERTEX);
  shader.fragmentShader = shader.fragmentShader.replace('#include <fog_pars_fragment>', FOG_PARS_FRAGMENT).replace('#include <fog_fragment>', FOG_FRAGMENT);
  shader.uniforms.fogSunDir = atmosphere.sunDir;
  shader.uniforms.fogSunTint = atmosphere.sunTint;
}

/** Every material gets the atmosphere unless it brings its own onBeforeCompile (those call `patchFog` themselves). */
THREE.Material.prototype.onBeforeCompile = patchFog;
