// Renderer, camera and resizing.
import * as THREE from 'three';
import { renderer, camera } from '../core.js';
import { gs } from '../state.js';

// 0 = as fast as the screen
export const pxRatio = () => (gs.retro ? Math.min(480 / innerHeight, Math.min(devicePixelRatio, 2)) : Math.min(devicePixelRatio, 2)) * gs.resScale;
export const scene = new THREE.Scene();
export const uTime = { value: 0 }; // shared clock for animated shaders
// cloud shadows: big soft patches of shade drifting over everything, the same pattern in every material
export const uCloud = { value: 0.3 };
export const CLOUD_GLSL = `uniform float uCloudK; uniform float uCloudT;
  float cHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float cNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(cHash(i), cHash(i + vec2(1.0, 0.0)), f.x), mix(cHash(i + vec2(0.0, 1.0)), cHash(i + vec2(1.0, 1.0)), f.x), f.y); }
  float cloudShade(vec2 xz){ vec2 p = xz * 0.02 + uCloudT * vec2(0.035, 0.02); float n = cNoise(p) * 0.6 + cNoise(p * 2.3 + 7.0) * 0.3 + cNoise(p * 5.1) * 0.1; return 1.0 - uCloudK * smoothstep(0.42, 0.7, n); }`;
// mirror image of everything that glows, rendered by fx/extras.js; wet floors, puddles and water add it on top
export const REFL = { tRefl: { value: null }, uReflM: { value: new THREE.Matrix4() }, uReflK: { value: 0 } };
// let a standard material take part in the cloud shadows. extraVertex may move the vertex (wind);
// refl: a number (or a uniform) for how strongly the surface mirrors the glow
export function withClouds(m, extraVertex = '', uniforms = {}, refl = null) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uCloudK: uCloud, uCloudT: uTime }, uniforms);
    if (refl !== null) Object.assign(sh.uniforms, { tRefl: REFL.tRefl, uReflM: REFL.uReflM, uReflK: typeof refl === 'number' ? { value: refl } : refl });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCloudW; uniform float uCloudT; attribute float aSway;')
      .replace('#include <project_vertex>', `vec4 mvPosition = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
        #endif
        mvPosition = modelMatrix * mvPosition;
        ${extraVertex}
        vCloudW = mvPosition.xyz;
        mvPosition = viewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`);
    if (!extraVertex) sh.vertexShader = sh.vertexShader.replace(' attribute float aSway;', '');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vCloudW;\n' + CLOUD_GLSL + (refl !== null ? REFL_GLSL : ''))
      .replace('#include <map_fragment>', '#include <map_fragment>\n  diffuseColor.rgb *= cloudShade(vCloudW.xz);');
    if (refl !== null) sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += mirrorGlow(vCloudW, normal, vViewPosition);');
  };
  return m;
}
export const REFL_GLSL = `uniform sampler2D tRefl; uniform mat4 uReflM; uniform float uReflK;
  vec3 mirrorGlow(vec3 wp, vec3 n, vec3 viewPos){ // the bumps of the surface smear the mirror image
    vec4 r = uReflM * vec4(wp, 1.0); vec2 uv = r.xy / r.w + n.xy * 0.035;
    vec3 c = texture2D(tRefl, uv).rgb * 0.4 + (texture2D(tRefl, uv + vec2(0.006, 0.0)).rgb + texture2D(tRefl, uv - vec2(0.006, 0.0)).rgb + texture2D(tRefl, uv + vec2(0.0, 0.012)).rgb + texture2D(tRefl, uv - vec2(0.0, 0.012)).rgb) * 0.15;
    float fres = 0.25 + 0.75 * pow(1.0 - clamp(dot(normalize(viewPos), n), 0.0, 1.0), 2.0);
    return c * uReflK * fres * step(0.0, r.w);
  }`;
// viewmodel is rendered in its own pass so it never clips into walls
export const vmScene = new THREE.Scene();
export const vmCamera = new THREE.PerspectiveCamera(58, 1, 0.01, 10);
export const vmSun = new THREE.DirectionalLight(0xffd0a8, 1.5);
export function resize() {
  renderer.setPixelRatio(pxRatio());
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = vmCamera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  vmCamera.updateProjectionMatrix();
}
export const hemi = new THREE.HemisphereLight(0xa9b4ff, 0x5a3a4a, 1.7);
export const sun = new THREE.DirectionalLight(0xffc49a, 3.1);
