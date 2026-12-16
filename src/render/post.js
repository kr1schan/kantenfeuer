// Post-processing and picture style.
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { composer, renderer, aoPass } from '../core.js';
import { worldTex } from '../world/world.js';
import { $ } from '../util.js';
import { resize, sun } from './renderer.js';
import { applyAtmosphere } from '../fx/effects.js';
import { gs } from '../state.js';

export const bloomPass = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.2, 0.5, 1.05); // a hint of glow around the really bright things only
// retro: the picture is reduced to 32 steps per colour channel ("High Color") with an ordered dither pattern.
// uMosaic > 1 turns it into big blocks (respawn, death, explosions); uHurt lets red pixels creep in from the edges.
export const retroPass = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uRes: { value: new THREE.Vector2(640, 480) }, uMosaic: { value: 1 }, uHurt: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 uRes; uniform float uMosaic, uHurt; varying vec2 vUv;
    float b2(vec2 a){ a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
    float b4(vec2 a){ return b2(0.5 * a) * 0.25 + b2(a); }
    void main(){
      vec2 cell = floor(vUv * uRes / uMosaic);
      vec3 c = texture2D(tDiffuse, (cell + 0.5) * uMosaic / uRes).rgb;
      if (uHurt > 0.0) {
        vec2 e = abs(vUv - 0.5) * 2.0, blk = floor(vUv * uRes / 4.0);
        if (max(e.x, e.y) + (b4(blk) - 0.5) * 0.3 > 1.08 - uHurt * 0.42) c = mix(c, vec3(0.86, 0.07, 0.1), 0.8);
      }
      gl_FragColor = vec4(floor(c * 31.0 + b4(cell)) / 31.0, 1.0);
    }`,
});
export function resizeFx() {
  composer.renderTarget1.samples = composer.renderTarget2.samples = gs.retro ? 0 : renderer.getPixelRatio() >= 1.5 ? 2 : 4; // dense screens need less smoothing of edges; retro wants its staircases
  retroPass.enabled = gs.retro; renderer.getDrawingBufferSize(retroPass.uniforms.uRes.value);
  composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(innerWidth, innerHeight);
}
export function applyStyle() {
  document.body.classList.toggle('retro', gs.retro);
  for (const t of worldTex) { t.magFilter = gs.retro ? THREE.NearestFilter : THREE.LinearFilter; t.needsUpdate = true; }
  for (const b of $('style').children) b.classList.toggle('on', (b.dataset.v === '1') === gs.retro);
  resize(); resizeFx();
  if (gs.state === 'menu') $('msub').textContent = subTitle();
}
export const subTitle = () => (gs.retro ? 'Arena-Shooter · wie auf der LAN-Party 1998' : 'Arena-Shooter · Jede Runde eine neue Karte');
export function markGfx() {
  for (const b of $('fps').children) b.classList.toggle('on', +b.dataset.v === gs.fpsCap);
  for (const b of $('res').children) b.classList.toggle('on', +b.dataset.v === gs.resScale);
  for (const b of $('shadow').children) b.classList.toggle('on', (b.dataset.v === '1') === sun.castShadow);
}
export function markFx() { for (const b of $('fx').children) b.classList.toggle('on', +b.dataset.v === gs.fxLevel); aoPass.enabled = gs.fxLevel >= 2; applyAtmosphere(); }
