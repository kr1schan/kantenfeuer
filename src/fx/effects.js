// Visual effects: tracers, sparks, smoke, debris, decals, weather, lights.
import { rand, clamp, lerp, $ } from '../util.js';
import * as THREE from 'three';
import { puffs, puffSize, puffPos, puffCol, chunks, chunkMesh, decalMesh, decalBox, _b, casings, camera, player, casingMesh, gunLights, otherFlashes, _o, _d, bots, _a, roofData, ROOF_N, roofTex, blocked, poolMat, weather, weatherMat, fogMat, pmrem } from '../core.js';
import { _col, groundH, _m4, boxes, land, S_MAX, glowDefs, unitBox } from '../world/world.js';
import { noiseBurst, tone } from './audio.js';
import { spatial, authority } from '../game/session.js';
import { rayWorld, EYE } from '../world/physics.js';
import { cellOf } from '../world/nav.js';
import { scene, vmScene } from '../render/renderer.js';
import { gs } from '../state.js';

export const tracers = [];
let tracerIdx = 0;
export function addTracer(from, to, color = 0xffe9a8, life = 0.08, width = 0.022) {
  const tr = tracers[tracerIdx = (tracerIdx + 1) % tracers.length];
  const len = from.distanceTo(to);
  tr.mesh.position.copy(from).lerp(to, 0.5);
  tr.mesh.scale.set(width, width, len);
  tr.mesh.lookAt(to);
  tr.mesh.material.color.setHex(color).multiplyScalar(1.7); // HDR so the bloom picks it up
  tr.mesh.visible = true;
  tr.life = tr.max = life;
}
export const sparks = [];
let sparkIdx = 0;
export function addSparks(p, color, n = 5, boost = 1, speed = 1) {
  for (let i = 0; i < n; i++) {
    const s = sparks[sparkIdx = (sparkIdx + 1) % sparks.length];
    s.mesh.position.copy(p);
    s.mesh.material.color.setHex(color).multiplyScalar(boost);
    s.vel.set(rand(-3, 3), rand(1, 5), rand(-3, 3)).multiplyScalar(speed);
    s.life = rand(0.25, 0.5);
    s.mesh.visible = true;
  }
}
export function updateEffects(dt) {
  for (const t of tracers) if (t.life > 0) { t.life -= dt; t.mesh.material.opacity = clamp(t.life / t.max, 0, 1); if (t.life <= 0) t.mesh.visible = false; }
  for (const s of sparks) if (s.life > 0) {
    s.life -= dt; s.vel.y -= 14 * dt;
    s.mesh.position.addScaledVector(s.vel, dt);
    if (s.life <= 0) s.mesh.visible = false;
  }
}
const _dummy = new THREE.Object3D();
// ---- billboard puffs: dust, smoke
export const PUFFS = 420;
export const puffGeo = new THREE.InstancedBufferGeometry();
let puffIdx = 0;
export function addPuff(x, y, z, vx, vy, vz, s0, s1, life, color, alpha) {
  const p = puffs[puffIdx = (puffIdx + 1) % PUFFS];
  _col.setHex(color);
  Object.assign(p, { life, max: life, x, y, z, vx, vy, vz, s0, s1, r: _col.r, g: _col.g, b: _col.b, a: alpha });
}
export function dustBurst(x, y, z, n, spread, size, color = 0xb8a890, alpha = 0.5, life = 1.6) {
  for (let i = 0; i < n; i++) addPuff(x + rand(-spread, spread), y + rand(0, spread * 0.6), z + rand(-spread, spread), rand(-1, 1), rand(0.2, 1), rand(-1, 1), size * 0.4, size * rand(0.9, 1.4), life * rand(0.7, 1.2), color, alpha);
}
function updatePuffs(dt) {
  for (let i = 0; i < PUFFS; i++) {
    const p = puffs[i];
    if (p.life <= 0) { puffSize[i] = 0; continue; }
    p.life -= dt;
    const k = 1 - Math.max(p.life, 0) / p.max, drag = Math.exp(-1.6 * dt);
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    p.vx *= drag; p.vy *= drag; p.vz *= drag;
    puffPos[i * 3] = p.x; puffPos[i * 3 + 1] = p.y; puffPos[i * 3 + 2] = p.z;
    puffSize[i] = p.life > 0 ? lerp(p.s0, p.s1, 1 - (1 - k) * (1 - k)) : 0;
    puffCol[i * 4] = p.r; puffCol[i * 4 + 1] = p.g; puffCol[i * 4 + 2] = p.b;
    puffCol[i * 4 + 3] = p.a * Math.min(1, k * 12) * Math.min(1, (1 - k) * 3.5);
  }
  for (const n of ['iPos', 'iCol', 'iSize']) puffGeo.getAttribute(n).needsUpdate = true;
}
// ---- debris chunks: what is left of walls (and fighters) for a few seconds
export const CHUNKS = 150;
let chunkIdx = 0;
export function addChunks(min, max, color, n, speed = 1, size = 0.3) {
  const cx = (min.x + max.x) / 2, cy = (min.y + max.y) / 2, cz = (min.z + max.z) / 2;
  for (let k = 0; k < n; k++) {
    const i = chunkIdx = (chunkIdx + 1) % CHUNKS, c = chunks[i];
    c.p.set(rand(min.x, max.x), rand(min.y, max.y), rand(min.z, max.z));
    c.v.set(c.p.x - cx, 0, c.p.z - cz).normalize().multiplyScalar(rand(0.5, 3.5) * speed); c.v.y = rand(1, 5) * speed + (c.p.y - cy) * 0.5;
    c.spin.set(rand(-8, 8), rand(-8, 8), rand(-8, 8)); c.rot.set(rand(0, 6), rand(0, 6), rand(0, 6));
    c.s = size * rand(0.5, 1.3); c.life = rand(3, 4.5);
    chunkMesh.setColorAt(i, _col.setHex(color).multiplyScalar(rand(0.7, 1.05)));
  }
  chunkMesh.instanceColor.needsUpdate = true;
}
function updateChunks(dt) {
  for (let i = 0; i < CHUNKS; i++) {
    const c = chunks[i];
    if (c.life <= 0) continue;
    c.life -= dt;
    c.v.y -= 18 * dt;
    c.p.addScaledVector(c.v, dt);
    const gy = groundH(c.p.x, c.p.z) + c.s / 2;
    if (c.p.y < gy) { // rest on the ground: bounce a little, then lie still
      c.p.y = gy;
      if (Math.abs(c.v.y) > 1.2) { c.v.y *= -0.35; c.v.x *= 0.6; c.v.z *= 0.6; c.spin.multiplyScalar(0.5); } else { c.v.set(0, 0, 0); c.spin.set(0, 0, 0); }
    }
    c.rot.x += c.spin.x * dt; c.rot.y += c.spin.y * dt; c.rot.z += c.spin.z * dt;
    _dummy.position.copy(c.p); _dummy.rotation.copy(c.rot); _dummy.scale.setScalar(c.life > 0 ? c.s * Math.min(1, c.life * 2) : 0);
    _dummy.updateMatrix();
    chunkMesh.setMatrixAt(i, _dummy.matrix);
  }
  chunkMesh.instanceMatrix.needsUpdate = true;
}
// ---- decals: bullet holes and scorch marks
export const DECALS = 200;
let decalIdx = 0;
export function clearDecals() { for (let i = 0; i < DECALS; i++) { decalMesh.setMatrixAt(i, _m4.makeScale(0, 0, 0)); decalMesh.setColorAt(i, _col.setHex(0)); decalBox[i] = -1; } decalMesh.instanceMatrix.needsUpdate = true; decalMesh.instanceColor.needsUpdate = true; }
export function addDecal(p, boxIdx, size, color = 0x050505) {
  const b = boxes[boxIdx];
  if (!b) return;
  // which face of the box was hit: the one the point is closest to
  const d = [p.x - b.min.x, b.max.x - p.x, p.y - b.min.y, b.max.y - p.y, p.z - b.min.z, b.max.z - p.z];
  let f = 0;
  for (let k = 1; k < 6; k++) if (Math.abs(d[k]) < Math.abs(d[f])) f = k;
  const n = _b.set(f === 0 ? -1 : f === 1 ? 1 : 0, f === 2 ? -1 : f === 3 ? 1 : 0, f === 4 ? -1 : f === 5 ? 1 : 0);
  const i = decalIdx = (decalIdx + 1) % DECALS;
  _dummy.up.set(0, Math.abs(n.y) > 0.5 ? 0 : 1, Math.abs(n.y) > 0.5 ? 1 : 0);
  _dummy.position.copy(p).addScaledVector(n, 0.015);
  _dummy.lookAt(_dummy.position.x + n.x, _dummy.position.y + n.y, _dummy.position.z + n.z);
  _dummy.rotateZ(Math.random() * 6.28);
  _dummy.scale.set(size, size, 1);
  _dummy.updateMatrix();
  decalMesh.setMatrixAt(i, _dummy.matrix);
  decalMesh.setColorAt(i, _col.setHex(color));
  decalBox[i] = boxIdx;
  decalMesh.instanceMatrix.needsUpdate = true; decalMesh.instanceColor.needsUpdate = true;
}
export function dropDecalsOf(boxIdx) {
  for (let i = 0; i < DECALS; i++) if (decalBox[i] === boxIdx) { decalMesh.setMatrixAt(i, _m4.makeScale(0, 0, 0)); decalBox[i] = -1; }
  decalMesh.instanceMatrix.needsUpdate = true;
}
// ---- shell casings
export const CASINGS = 24;
let casingIdx = 0;
export function ejectCasing() {
  const c = casings[casingIdx = (casingIdx + 1) % CASINGS];
  c.p.set(0.24 * (1 - gs.ads), -0.13, -0.42).applyQuaternion(camera.quaternion).add(camera.position);
  c.v.set(rand(1.6, 2.6), rand(1.6, 2.6), rand(-0.4, 0.4)).applyQuaternion(camera.quaternion).add(player.vel);
  c.rot.set(rand(0, 6), rand(0, 6), rand(0, 6));
  c.life = 1.8; c.floor = player.pos.y + 0.012; c.hit = false;
}
function updateCasings(dt) {
  for (let i = 0; i < CASINGS; i++) {
    const c = casings[i];
    if (c.life <= 0) continue;
    c.life -= dt;
    c.v.y -= 16 * dt;
    c.p.addScaledVector(c.v, dt);
    if (c.p.y < c.floor) {
      c.p.y = c.floor; c.v.y *= -0.4; c.v.x *= 0.5; c.v.z *= 0.5;
      if (!c.hit) { c.hit = true; noiseBurst(0.05, 5200, 3000, 0.03, 0, 'bandpass'); }
    }
    c.rot.x += 14 * dt * (c.hit ? 0.2 : 1); c.rot.z += 9 * dt * (c.hit ? 0.2 : 1);
    _dummy.position.copy(c.p); _dummy.rotation.copy(c.rot); _dummy.scale.setScalar(c.life > 0 ? 1 : 0);
    _dummy.updateMatrix();
    casingMesh.setMatrixAt(i, _dummy.matrix);
  }
  casingMesh.instanceMatrix.needsUpdate = true;
}
let gunLightIdx = 0, otherFlashIdx = 0;
export function muzzleLight(p, own) {
  const l = gunLights[gunLightIdx = (gunLightIdx + 1) % gunLights.length];
  l.position.copy(p); l.intensity = own ? 26 : 34;
  if (own) return;
  const m = otherFlashes[otherFlashIdx = (otherFlashIdx + 1) % otherFlashes.length];
  m.position.copy(p); m.scale.setScalar(rand(0.2, 0.32)); m.rotation.set(rand(0, 3), rand(0, 3), rand(0, 3));
  m.visible = true; m.userData.t = 0.055;
}
// ---- smoke and flash grenades
export const smokes = []; // {x, y, z, r, t} clouds that block sight (also for bots)
// {x, y, z, r, t} clouds that block sight (also for bots)
export function smokeBetween(a, b) { // does the straight line from a to b pass through a smoke cloud?
  for (const s of smokes) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, len2 = dx * dx + dy * dy + dz * dz || 1e-6;
    const k = clamp(((s.x - a.x) * dx + (s.y - a.y) * dy + (s.z - a.z) * dz) / len2, 0, 1);
    if (Math.hypot(a.x + dx * k - s.x, a.y + dy * k - s.y, a.z + dz * k - s.z) < s.r) return true;
  }
  return false;
}
export function smokeCloud(pos) {
  smokes.push({ x: pos.x, y: pos.y + 1.2, z: pos.z, r: 3.6, t: 13, emit: 0, n: 0 });
  const sp = spatial(pos.x, pos.z, 45);
  noiseBurst(sp.vol * 0.5, 900, 2600, 0.9, sp.pan, 'bandpass');
}
let blindAmp = 0;
// the local player's flash blindness
export function flashBang(pos) {
  const sp = spatial(pos.x, pos.z, 70);
  noiseBurst(sp.vol * 1.1, 6000, 500, 0.35, sp.pan);
  tone(1800, 600, 0.25, sp.vol * 0.5, 'square');
  const l = gunLights[gunLightIdx = (gunLightIdx + 1) % gunLights.length];
  l.position.copy(pos); l.intensity = 420;
  addSparks(pos, 0xffffff, 16, 4, 1.4);
  // everybody works out their own blindness: in sight? looking at it? how far away?
  const blind = (eye, yaw, limit) => {
    _o.copy(eye); _d.copy(pos).sub(eye);
    const dist = _d.length();
    if (dist > limit) return 0;
    _d.multiplyScalar(1 / (dist || 1));
    if (rayWorld(_o, _d) < dist - 0.3 || smokeBetween(eye, pos)) return 0;
    const facing = -Math.sin(yaw) * _d.x - Math.cos(yaw) * _d.z;
    return (0.3 + 0.7 * Math.max(facing, 0)) * clamp(1.25 - dist / limit, 0, 1);
  };
  if (player.alive) {
    const k = blind(camera.position, player.yaw, 30);
    if (k > 0.05) { blindAmp = Math.max(blindAmp, k); gs.blindT = Math.max(gs.blindT, 1.2 + k * 3); tone(3300, 3300, 1 + k * 2.5, 0.1 * k, 'sine'); }
  }
  if (authority()) for (const b of bots) {
    if (!b.alive || !b.active) continue;
    const k = blind(_a.set(b.pos.x, b.pos.y + EYE, b.pos.z), b.yaw, 24);
    if (k > 0.2) b.blindT = 1 + k * 3;
  }
}
// ---- weather: particles in a box that follows the camera (rain, snow, drifting embers)
const WEATHER = { dust: { vel: [1.3, -0.15, 0.5], size: 0.16, color: [1, 0.86, 0.62], alpha: 0.4, streak: 0, sway: 1.2, add: false },
  ash: { vel: [0.5, 0.45, 0.25], size: 0.2, color: [2.4, 0.95, 0.3], alpha: 0.85, streak: 0, sway: 0.9, add: true },
  rain: { vel: [1.6, -27, 0.6], size: 1.0, color: [0.72, 0.82, 1], alpha: 0.42, streak: 1, sway: 0, add: false },
  snow: { vel: [0.7, -1.7, 0.35], size: 0.24, color: [1, 1, 1], alpha: 0.85, streak: 0, sway: 0.7, add: false } };
export const weatherGeo = new THREE.BufferGeometry();
export function buildRoofMap() { // per square metre: how high is the lowest thing with air underneath it (roofs, decks, lintels)?
  roofData.fill(0);
  if (!land()) for (let i = 5; i < boxes.length; i++) {
    const b = boxes[i];
    if (b.dead || b.off || b.min.y < 1.5) continue;
    for (let z = Math.max(0, Math.floor(b.min.z + S_MAX)); z < Math.min(ROOF_N, Math.ceil(b.max.z + S_MAX)); z++) for (let x = Math.max(0, Math.floor(b.min.x + S_MAX)); x < Math.min(ROOF_N, Math.ceil(b.max.x + S_MAX)); x++) {
      roofData[z * ROOF_N + x] = Math.max(roofData[z * ROOF_N + x], b.max.y);
    }
  }
  roofTex.needsUpdate = true;
}
export const skyOnly = new THREE.Scene();
let skyEnv = null;
const puddleMat = new THREE.MeshStandardMaterial({ color: 0x1b2634, metalness: 1, roughness: 0.07, envMapIntensity: 1.6, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
export const puddleGroup = new THREE.Group(), puddleGeo = new THREE.CircleGeometry(1, 22);
export function makePuddles(on) {
  puddleGroup.clear();
  if (!on) return;
  puddleMat.envMap = skyEnv.texture; puddleMat.needsUpdate = true;
  for (let i = 0, made = 0; i < 400 && made < 16; i++) {
    const x = rand(-gs.S + 1.5, gs.S - 1.5), z = rand(-gs.S + 1.5, gs.S - 1.5);
    if (blocked[cellOf(z) * gs.N + cellOf(x)] || blocked[cellOf(z + 1) * gs.N + cellOf(x)] || blocked[cellOf(z) * gs.N + cellOf(x + 1)]) continue;
    const m = new THREE.Mesh(puddleGeo, puddleMat);
    m.rotation.x = -Math.PI / 2; m.rotation.z = rand(0, 3);
    m.position.set(x, 0.014, z); m.scale.set(rand(0.6, 1.3), rand(0.4, 0.9), 1);
    m.receiveShadow = true; m.renderOrder = 2;
    puddleGroup.add(m); made++;
  }
}
// ---- lanterns and lit windows: glowing boxes (picked up by the bloom) and pools of light on the ground
let glowBoxes = null, glowPools = null;
const glowMat = new THREE.MeshBasicMaterial({ fog: false });
export function buildGlows() {
  for (const m of [glowBoxes, glowPools]) if (m) { scene.remove(m); m.dispose(); }
  const lamps = glowDefs.filter((g) => g.pool);
  glowBoxes = new THREE.InstancedMesh(unitBox, glowMat, Math.max(glowDefs.length, 1));
  glowPools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), poolMat, Math.max(lamps.length, 1));
  glowBoxes.frustumCulled = glowPools.frustumCulled = false; glowPools.renderOrder = 3;
  glowDefs.forEach((g, i) => glowBoxes.setColorAt(i, _col.setRGB(g.c[0], g.c[1], g.c[2])));
  lamps.forEach((g, i) => { g.poolSlot = i; glowPools.setColorAt(i, _col.setRGB(g.c[0] * 0.16, g.c[1] * 0.16, g.c[2] * 0.16)); });
  scene.add(glowBoxes, glowPools);
}
export function refreshGlows() { // a light goes out with the wall it hangs on
  if (!glowBoxes) return;
  glowDefs.forEach((g, i) => {
    const b = boxes[g.parent], on = b && !b.dead && !b.off;
    glowBoxes.setMatrixAt(i, _m4.makeScale(on ? g.w : 0, on ? g.h : 0, on ? g.d : 0).setPosition(g.x, g.y, g.z));
    if (g.pool) {
      _dummy.position.set(g.pool[0], 0.02, g.pool[1]); _dummy.rotation.set(-Math.PI / 2, 0, 0); _dummy.scale.setScalar(on ? 5.5 : 0);
      _dummy.updateMatrix();
      glowPools.setMatrixAt(g.poolSlot, _dummy.matrix);
    }
  });
  glowBoxes.instanceMatrix.needsUpdate = true; glowPools.instanceMatrix.needsUpdate = true;
  if (glowBoxes.instanceColor) glowBoxes.instanceColor.needsUpdate = true;
}
export function applyAtmosphere() {
  const w = WEATHER[gs.COL.weather], show = gs.fxLevel > 0;
  weather.visible = show;
  const u = weatherMat.uniforms;
  u.uVel.value.fromArray(w.vel); u.uSize.value = w.size; u.uColor.value.fromArray(w.color); u.uAlpha.value = w.alpha; u.uStreak.value = w.streak; u.uSway.value = w.sway;
  weatherMat.blending = w.add ? THREE.AdditiveBlending : THREE.NormalBlending;
  scene.fog.near = land() ? 150 : 45; scene.fog.far = land() ? 640 : 170;
  for (const f of fogMat) { f.plane.visible = show && gs.COL.mist > 0 && !land(); f.m.uniforms.uAlpha.value = gs.COL.mist * 0.55; f.m.uniforms.uColor.value.setHex(gs.COL.fog).lerp(_col.setHex(0xffffff), 0.12); }
  if (skyEnv) skyEnv.dispose(); // the sky lights and reflects in everything
  skyEnv = pmrem.fromScene(skyOnly, 0, 1, 1000);
  scene.environment = vmScene.environment = skyEnv.texture;
  scene.environmentIntensity = 0.42; vmScene.environmentIntensity = 0.35;
  gs.sunRays = gs.COL.rays;
  makePuddles(gs.COL.weather === 'rain' && !land());
  buildRoofMap();
}
export function updateFx(dt) {
  updatePuffs(dt); updateChunks(dt); updateCasings(dt);
  for (const l of gunLights) if (l.intensity > 0) l.intensity = l.intensity < 0.5 ? 0 : l.intensity * Math.exp(-38 * dt);
  for (const m of otherFlashes) if (m.visible && (m.userData.t -= dt) <= 0) m.visible = false;
  for (let i = smokes.length - 1; i >= 0; i--) {
    const s = smokes[i];
    s.t -= dt;
    for (s.emit += dt; s.emit > 0.07 && s.n < 46; s.emit -= 0.07, s.n++) { // the cloud builds up over the first seconds
      addPuff(s.x + rand(-1.6, 1.6), s.y + rand(-0.9, 1.3), s.z + rand(-1.6, 1.6), rand(-0.35, 0.35), rand(0, 0.25), rand(-0.35, 0.35), 1.6, rand(3.6, 5.2), Math.max(s.t - rand(0, 1.5), 1), 0xc9ccd4, 0.9);
    }
    if (s.t <= 0) smokes.splice(i, 1);
  }
  if (gs.blindT > 0) gs.blindT -= dt;
  $('flash').style.opacity = gs.blindT > 0 ? Math.min(1, blindAmp * Math.min(1, gs.blindT / 1.2) * 1.15) : 0;
  if (gs.blindT <= 0) blindAmp = 0;
}
