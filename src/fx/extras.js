// Reflections of everything that glows, light cones under lanterns, water, streaks behind fast projectiles.
import * as THREE from 'three';
import { camera, renderer } from '../core.js';
import { scene, uTime, uCloud, REFL, REFL_GLSL, CLOUD_GLSL } from '../render/renderer.js';
import { glowDefs, boxes, groundH, land, instGroup, LAKES, WATER_Y } from '../world/world.js';
import { gs } from '../state.js';

// ---- planar reflection: a second camera, mirrored at the floor (or the water level), sees only what glows (layer 1);
// the world is drawn black into the same picture first (layer 2), so that a lantern behind a wall is not mirrored in front of it
export const GLOW_LAYER = 1, MASK_LAYER = 2;
const reflRT = new THREE.WebGLRenderTarget(640, 360, { type: THREE.HalfFloatType, depthBuffer: true });
REFL.tRefl.value = reflRT.texture;
const reflCam = new THREE.PerspectiveCamera(), black = new THREE.MeshBasicMaterial({ color: 0x000000, fog: false });
const _p = new THREE.Vector3(), _f = new THREE.Vector3(), _u = new THREE.Vector3(), _bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
export function renderReflection() {
  const y = land() ? WATER_Y : 0;
  camera.updateMatrixWorld();
  _p.setFromMatrixPosition(camera.matrixWorld);
  if (_p.y < y + 0.05 || REFL.uReflK.value <= 0) return;
  _f.set(0, 0, -1).applyQuaternion(camera.quaternion); _u.set(0, 1, 0).applyQuaternion(camera.quaternion);
  reflCam.position.set(_p.x, 2 * y - _p.y, _p.z);
  reflCam.up.set(_u.x, -_u.y, _u.z);
  reflCam.lookAt(_p.x + _f.x, 2 * y - _p.y - _f.y, _p.z + _f.z);
  reflCam.projectionMatrix.copy(camera.projectionMatrix); reflCam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
  reflCam.updateMatrixWorld();
  REFL.uReflM.value.copy(_bias).multiply(reflCam.projectionMatrix).multiply(reflCam.matrixWorldInverse);
  const target = renderer.getRenderTarget(), auto = renderer.autoClear, fog = scene.fog;
  renderer.setRenderTarget(reflRT); renderer.autoClear = false; scene.fog = null;
  renderer.setClearColor(0x000000, 1); renderer.clear();
  scene.overrideMaterial = black; reflCam.layers.set(MASK_LAYER); renderer.render(scene, reflCam);
  scene.overrideMaterial = null; reflCam.layers.set(GLOW_LAYER); renderer.render(scene, reflCam);
  renderer.setRenderTarget(target); renderer.autoClear = auto; scene.fog = fog;
}
export function maskWorld() { for (const m of instGroup.children) m.layers.enable(MASK_LAYER); } // called whenever the boxes were rebuilt

// ---- light cones: the air under a lantern glows, more so in mist
let cones = null;
const coneGeo = new THREE.CylinderGeometry(0.16, 1, 1, 24, 1, true).translate(0, -0.5, 0);
const coneMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false, uniforms: { uTime, uK: { value: 0.2 } },
  vertexShader: `attribute vec3 iCol; varying vec3 vCol; varying vec3 vN; varying vec3 vV; varying float vH; varying vec3 vW;
    void main(){ vCol = iCol; vH = -position.y; vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0); vW = wp.xyz; vec4 mv = viewMatrix * wp; vV = -mv.xyz;
      vN = normalize(mat3(viewMatrix) * mat3(modelMatrix) * mat3(instanceMatrix) * vec3(normal.x, 0.35, normal.z)); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform float uTime, uK; varying vec3 vCol; varying vec3 vN; varying vec3 vV; varying float vH; varying vec3 vW;
    void main(){ float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.2); // bright where you look through the middle of the cone, nothing at its rim
      float dustv = 0.8 + 0.2 * sin(vW.y * 9.0 - uTime * 0.7 + vW.x * 5.0) * sin(vW.z * 7.0 + uTime * 0.5);
      float a = edge * (1.0 - vH) * (1.0 - vH) * smoothstep(0.0, 0.06, vH) * dustv * uK;
      gl_FragColor = vec4(vCol * a, 1.0); }`,
});
export function buildCones() {
  if (cones) { scene.remove(cones); cones.geometry.dispose(); cones.dispose(); }
  const lamps = glowDefs.filter((g) => g.pool && g.y - groundH(g.x, g.z) > 2.4), geo = coneGeo.clone(), col = new Float32Array(Math.max(lamps.length, 1) * 3);
  lamps.forEach((g, i) => col.set(g.c, i * 3));
  geo.setAttribute('iCol', new THREE.InstancedBufferAttribute(col, 3));
  cones = new THREE.InstancedMesh(geo, coneMat, Math.max(lamps.length, 1));
  cones.frustumCulled = false; cones.renderOrder = 4; cones.userData.lamps = lamps;
  scene.add(cones);
  refreshCones();
}
const _m = new THREE.Matrix4();
export function refreshCones() {
  if (!cones) return;
  coneMat.uniforms.uK.value = (0.1 + gs.COL.mist * 0.5) * (gs.COL.stars > 0 ? 1 : 0.45) * (gs.fxLevel > 0 ? 1 : 0);
  cones.visible = cones.userData.lamps.length > 0;
  cones.userData.lamps.forEach((g, i) => { const b = boxes[g.parent], on = b && !b.dead && !b.off && !b.split, h = g.y - groundH(g.x, g.z); cones.setMatrixAt(i, _m.makeScale(on ? 2.7 : 0, on ? h : 0, on ? 2.7 : 0).setPosition(g.x, g.y, g.z)); });
  cones.instanceMatrix.needsUpdate = true;
}

// ---- water: two small lakes on the outdoor map. Waves in the normal, foam along the shore, clear where it is shallow
const waterGroup = new THREE.Group();
const waterMat = new THREE.MeshStandardMaterial({ color: 0x1f6670, roughness: 0.07, metalness: 0.55, transparent: true, envMapIntensity: 1.5 });
waterMat.onBeforeCompile = (sh) => {
  Object.assign(sh.uniforms, { uCloudK: uCloud, uCloudT: uTime, tRefl: REFL.tRefl, uReflM: REFL.uReflM, uReflK: { value: 1.4 } });
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aDepth; varying float vDepth; varying vec3 vWw;')
    .replace('#include <project_vertex>', '#include <project_vertex>\n  vDepth = aDepth; vWw = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vDepth; varying vec3 vWw;\n' + CLOUD_GLSL + REFL_GLSL)
    .replace('#include <map_fragment>', `#include <map_fragment>
      if (vDepth < -0.02) discard;
      float lap = sin(uCloudT * 1.4 + vWw.x * 1.1 + vWw.z * 0.8) * 0.05 + sin(uCloudT * 2.3 - vWw.x * 2.9 + vWw.z * 3.7) * 0.03;
      float foam = (1.0 - smoothstep(0.02, 0.2, vDepth + lap)) + 0.5 * (1.0 - smoothstep(0.0, 0.06, abs(vDepth + lap * 2.0 - 0.34))); // at the shore, and a second line a little further out
      diffuseColor.rgb = mix(mix(vec3(0.36, 0.62, 0.6), diffuseColor.rgb, smoothstep(0.0, 0.75, vDepth)), vec3(0.94, 0.97, 0.96), clamp(foam, 0.0, 1.0) * 0.85) * cloudShade(vWw.xz);
      diffuseColor.a = max(mix(0.45, 0.94, smoothstep(0.0, 0.7, vDepth)), clamp(foam, 0.0, 1.0) * 0.9);`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { vec2 wv = vec2(cos(vWw.x * 1.7 + uCloudT * 1.3) + cos(vWw.z * 2.3 - uCloudT * 1.1 + vWw.x * 0.9) + 0.5 * cos(vWw.x * 6.1 - uCloudT * 2.6), cos(vWw.z * 1.9 + uCloudT * 1.6) + cos(vWw.x * 2.7 + uCloudT * 0.9 - vWw.z * 0.7) + 0.5 * cos(vWw.z * 5.3 + uCloudT * 2.2)) * 0.05;
        normal = normalize(normal + (viewMatrix * vec4(wv.x, 0.0, wv.y, 0.0)).xyz); }`)
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += mirrorGlow(vWw, normal, vViewPosition);');
};
export function buildWater() {
  if (!waterGroup.parent) scene.add(waterGroup);
  for (const m of [...waterGroup.children]) { waterGroup.remove(m); m.geometry.dispose(); }
  if (!land()) return;
  for (const [x, z, r] of LAKES) {
    const size = (r + 12) * 2, geo = new THREE.PlaneGeometry(size, size, 44, 44).rotateX(-Math.PI / 2).translate(x, WATER_Y, z), pos = geo.getAttribute('position'), dep = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) dep[i] = WATER_Y - groundH(pos.getX(i), pos.getZ(i));
    geo.setAttribute('aDepth', new THREE.BufferAttribute(dep, 1));
    const m = new THREE.Mesh(geo, waterMat);
    m.receiveShadow = true; m.renderOrder = 2;
    waterGroup.add(m);
  }
}

// ---- streaks: a fast projectile drags a smear of light behind it, as long as it is fast
const streakGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0, 0.5);
const streakMats = { hot: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.1, 0.4), transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
  pale: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, depthWrite: false, fog: false }) };
export function addStreak(p, hot, width) {
  const m = new THREE.Mesh(streakGeo, streakMats[hot ? 'hot' : 'pale']);
  m.matrixAutoUpdate = false; m.frustumCulled = false; m.userData.w = width;
  if (hot) m.layers.enable(GLOW_LAYER);
  p.mesh.add(m); p.streak = m;
}
const _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _z = new THREE.Vector3(0, 0, 1), _world = new THREE.Matrix4(), _inv = new THREE.Matrix4();
export function updateStreaks(projs) {
  for (const p of projs) {
    if (!p.streak) continue;
    const sp = p.vel.length(), len = p.stuck ? 0 : THREE.MathUtils.clamp((sp - 6) * 0.045, 0, 3.2), w = p.streak.userData.w;
    p.streak.visible = len > 0.05;
    if (!p.streak.visible) continue;
    _f.copy(p.vel).multiplyScalar(-1 / sp); // the smear points back along the flight path, whatever the projectile itself is doing
    _world.compose(p.pos, _q.setFromUnitVectors(_z, _f), _s.set(w, w, len));
    p.mesh.updateMatrixWorld();
    p.streak.matrix.copy(_inv.copy(p.mesh.matrixWorld).invert()).multiply(_world);
    p.streak.matrixWorldNeedsUpdate = true;
  }
}
