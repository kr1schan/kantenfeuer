// Tanks and planes of the outdoor map.
import * as THREE from 'three';
import { unitBox, mat, groundH, vehicleDefs, boxes, slopeAt, TS } from '../world/world.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { colourBox, TEAM_COL, fighters, mate, r2 } from './fighters.js';
import { V3, clamp, lerp, rand } from '../util.js';
import { player, viewPrev, _o, _d, _b } from '../core.js';
import { input, held, keys } from '../ui/input.js';
import { sendHost, running, announce, broadcast, damage, authority } from './session.js';
import { story } from '../modes/campaign.js';
import { addChunks, muzzleLight, dustBurst, addTracer, addSparks, addDecal } from '../fx/effects.js';
import { explode, immune, hitFeedback, dealDamage, launch } from './weapons.js';
import { rayBox, rayWorld } from '../world/physics.js';
import { hitBox } from './loot.js';
import { sfxBoom, sfxShot, tone } from '../fx/audio.js';
import { gs } from '../state.js';

// Like a fighter's position, a vehicle is simulated by whoever drives it; the authority owns its hit points.
export const VSPEC = { tank: { name: 'Panzer', hp: 700, r: 1.9, h: 2.5 }, plane: { name: 'Flugzeug', hp: 260, r: 2.4, h: 2.2 } };
export const BIG_SHELL = { r: 7, dmg: 170, veh: 150 }, BIG_BOMB = { r: 9.5, dmg: 220, veh: 260 };
export const vehicles = [];
// the vehicle the local player sits in
export const vGroup = new THREE.Group();
export const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));
function vbox(parent, w, h, d, x, y, z, color) {
  const m = new THREE.Mesh(unitBox, mat(color));
  m.scale.set(w, h, d); m.position.set(x, y, z); m.castShadow = true;
  parent.add(m);
  return m;
}
const vehMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
function fuse(parent, keep = null) { // all boxes hanging directly on this part become one mesh
  const list = parent.children.filter((c) => c.isMesh && c !== keep && c.geometry === unitBox);
  if (list.length < 2) return;
  const m = new THREE.Mesh(mergeGeometries(list.map((c) => colourBox(c.scale.x, c.scale.y, c.scale.z, c.position.x, c.position.y, c.position.z, c.material.color))), vehMat);
  m.castShadow = true;
  for (const c of list) parent.remove(c);
  parent.add(m);
}
function makeVehicle(def, i) {
  const g = new THREE.Group();
  g.rotation.order = 'YXZ';
  const tc = TEAM_COL[def.team], body = def.kind === 'tank' ? 0x5f6e4c : 0x8a94a6, dark = 0x2a2d33;
  const v = { id: 'v' + i, kind: def.kind, team: def.team, spawn: def, pos: new V3(), yaw: 0, pitch: 0, roll: 0, tyaw: 0, gpitch: 0, hp: 0, alive: true, air: false,
    driver: null, speed: 0, fireCd: 0, bombCd: 0, respawnT: 0, group: g, net: null };
  if (def.kind === 'tank') {
    vbox(g, 3.0, 0.9, 4.8, 0, 1.0, 0, body); vbox(g, 0.7, 0.9, 5.2, -1.5, 0.45, 0, dark); vbox(g, 0.7, 0.9, 5.2, 1.5, 0.45, 0, dark); vbox(g, 3.0, 0.12, 0.5, 0, 1.5, 2.0, tc);
    v.turret = new THREE.Group(); v.turret.position.y = 1.45; g.add(v.turret);
    vbox(v.turret, 2.0, 0.75, 2.3, 0, 0.38, 0.1, body); vbox(v.turret, 0.5, 0.3, 0.5, 0.5, 0.9, 0.3, dark);
    v.gun = new THREE.Group(); v.gun.position.set(0, 0.4, -0.9); v.turret.add(v.gun);
    vbox(v.gun, 0.26, 0.26, 3.2, 0, 0, -1.6, dark); vbox(v.gun, 0.36, 0.36, 0.5, 0, 0, -3.1, dark);
  } else {
    vbox(g, 0.95, 1.0, 5.6, 0, 1.2, 0, body); vbox(g, 9.2, 0.14, 1.7, 0, 1.25, -0.5, body); vbox(g, 3.2, 0.12, 0.9, 0, 1.4, 2.4, body); vbox(g, 0.12, 1.2, 1.0, 0, 2.0, 2.4, tc);
    vbox(g, 9.2, 0.15, 0.3, 0, 1.26, -1.2, tc); vbox(g, 0.7, 0.5, 1.2, 0, 1.85, -0.6, 0x1c2430);
    vbox(g, 0.2, 0.7, 0.2, -1.2, 0.35, -0.6, dark); vbox(g, 0.2, 0.7, 0.2, 1.2, 0.35, -0.6, dark);
    v.prop = vbox(g, 2.3, 0.14, 0.1, 0, 1.2, -2.9, dark);
  }
  fuse(g, v.prop); if (v.turret) { fuse(v.turret); fuse(v.gun); }
  vGroup.add(g);
  resetVehicle(v);
  return v;
}
function resetVehicle(v) {
  const d = v.spawn;
  v.pos.set(d.x, groundH(d.x, d.z), d.z);
  v.yaw = v.tyaw = d.yaw; v.pitch = v.roll = v.gpitch = 0;
  v.hp = VSPEC[v.kind].hp; v.alive = true; v.air = false; v.speed = 0; v.driver = null; v.net = null;
}
export function setupVehicles() {
  vGroup.clear();
  vehicles.length = 0;
  stopDriving();
  for (const f of fighters) f.inVeh = null;
  vehicleDefs.forEach((d, i) => vehicles.push(makeVehicle(d, i)));
}
// ---- engine sound for the driver
let engine = null;
function engineSound(on) {
  if (!gs.actx) return;
  if (!engine) {
    const osc = gs.actx.createOscillator(), lp = gs.actx.createBiquadFilter(), g = gs.actx.createGain();
    osc.type = 'sawtooth'; lp.type = 'lowpass'; lp.frequency.value = 320; g.gain.value = 0;
    osc.connect(lp).connect(g).connect(gs.master); osc.start();
    engine = { osc, g };
  }
  engine.g.gain.setTargetAtTime(on ? 0.085 : 0, gs.actx.currentTime, 0.08);
}
// ---- getting in and out
export function startDriving(v) {
  gs.driving = v;
  player.yaw = v.kind === 'tank' ? v.tyaw : v.yaw; gs.pitch = v.kind === 'tank' ? -0.1 : 0;
  player.crouch = false; input.fire = input.ads = false;
  engineSound(true);
}
export function stopDriving() { if (gs.driving) engineSound(false); gs.driving = null; }
export function seat(v, f) { v.driver = f; f.inVeh = v; f.protectUntil = 0; v.net = null; if (f === player) startDriving(v); } // authority
// authority
export function unseat(v) { // authority
  const f = v.driver;
  v.driver = null; v.speed = 0; v.net = null;
  if (f) f.inVeh = null;
  if (v.air) destroyVehicle(v, null); // nobody at the controls
}
export function nearVehicle() {
  let best = null, bd = 5;
  for (const v of vehicles) {
    if (!v.alive || v.driver) continue;
    const d = Math.hypot(v.pos.x - player.pos.x, v.pos.z - player.pos.z);
    if (d < bd && Math.abs(v.pos.y - player.pos.y) < 4) { bd = d; best = v; }
  }
  return best;
}
export function useVehicle() { // E: get in / get out
  if (!player.alive || gs.state !== 'playing') return;
  if (gs.driving) {
    const v = gs.driving, sx = v.pos.x - Math.cos(v.yaw) * 3.3, sz = v.pos.z + Math.sin(v.yaw) * 3.3; // step out on the left
    stopDriving(); gs.exitGrace = performance.now() + 1200;
    player.pos.set(sx, Math.max(groundH(sx, sz), v.air ? v.pos.y : 0) + 0.1, sz); player.vel.set(0, 0, 0); viewPrev.copy(player.pos);
    if (gs.mode === 'client') { player.inVeh = null; sendHost({ t: 'exit' }); } else unseat(v);
    return;
  }
  const v = nearVehicle();
  if (!v) return;
  if (gs.mode === 'client') sendHost({ t: 'enter', v: v.id }); else seat(v, player);
}
// ---- damage
export function vehicleDamage(v, attacker, dmg) { // authority only
  if (!v.alive || !running() || !(dmg > 0)) return;
  if (v.driver && attacker && mate(attacker, v.driver)) return;
  v.hp -= dmg;
  if (v.hp <= 0) destroyVehicle(v, attacker);
}
export function destroyVehicle(v, attacker) { // authority only
  if (!v.alive) return;
  const d = v.driver, m = { t: 'vdes', id: v.id, p: v.pos.toArray().map(r2) };
  v.driver = null; v.respawnT = 22;
  if (story.on && v.team === 1) { story.wrecks++; if (story.wrecks < story.goal && story.m.type === 'wreck') { const note = `Fahrzeug ${story.wrecks} von ${story.goal} zerstört`; announce(note); broadcast({ t: 'note', m: note }); } }
  broadcast(m);
  vdesFx(m);
  if (d) { d.inVeh = null; d.protectUntil = 0; damage(d, attacker && !mate(attacker, d) ? attacker : d, 9999, false); } // whoever sat in it goes down with it
}
export function vdesFx(m) {
  const v = vehicles.find((x) => x.id === m.id);
  if (!v) return;
  v.alive = false; v.hp = 0; v.group.visible = false;
  if (v === gs.driving) stopDriving();
  const p = new V3().fromArray(m.p);
  addChunks(_o.set(p.x - 1.5, p.y + 0.3, p.z - 1.5), _d.set(p.x + 1.5, p.y + 2.2, p.z + 1.5), v.kind === 'tank' ? 0x5f6e4c : 0x8a94a6, 26, 1.8, 0.5);
  p.y += 1;
  explode(p, null, false, BIG_SHELL);
}
export const vehHitBy = (owner, v, dmg) => (owner === player || !owner ? vehHit(v, dmg) : vehicleDamage(v, owner, dmg));
export function vehHit(v, dmg) { // the local player damaged a vehicle
  if (gs.mode === 'client') sendHost({ t: 'vhit', v: v.id, dmg: r2(dmg) }); else vehicleDamage(v, player, dmg);
}
export const vehBox = (o, d, v) => { const s = VSPEC[v.kind]; return rayBox(o, d, v.pos.x - s.r, v.pos.y, v.pos.z - s.r, v.pos.x + s.r, v.pos.y + s.h, v.pos.z + s.r); };
// ---- driving (runs on the driver's machine)
function vehicleBlocked(v, x, z, r, h) { // is there something solid in the way? destructible things get rammed instead
  const g = Math.max(groundH(x, z), v.pos.y);
  let block = false;
  for (let i = 1; i < boxes.length; i++) {
    const b = boxes[i];
    if (x + r > b.min.x && x - r < b.max.x && z + r > b.min.z && z - r < b.max.z && g + h > b.min.y && g + 0.35 < b.max.y) {
      block = true;
      if (b.hp > 0 && v.kind === 'tank' && Math.abs(v.speed) > 1) hitBox(i, 26); // a tank pushes through walls
    }
  }
  for (const o of vehicles) { // other vehicles
    if (o === v || !o.alive || o.air !== v.air) continue;
    if (Math.hypot(o.pos.x - x, o.pos.z - z) < r + VSPEC[o.kind].r * 0.8 && Math.abs(o.pos.y - v.pos.y) < 3) block = true;
  }
  return block;
}
export function updateDrive(dt) {
  const v = gs.driving, th = (held('fwd') || keys.ArrowUp ? 1 : 0) - (held('back') || keys.ArrowDown ? 1 : 0), st = (held('right') || keys.ArrowRight ? 1 : 0) - (held('left') || keys.ArrowLeft ? 1 : 0);
  v.fireCd -= dt; v.bombCd -= dt;
  let fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
  if (v.kind === 'tank') {
    v.speed += clamp(th * (th > 0 ? 9 : 5) - v.speed, -11 * dt, 9 * dt);
    v.yaw -= st * 1.15 * dt * (v.speed < -0.5 ? -1 : 1);
    fx = -Math.sin(v.yaw); fz = -Math.cos(v.yaw);
    const nx = v.pos.x + fx * v.speed * dt, nz = v.pos.z + fz * v.speed * dt;
    const steep = slopeAt(nx, nz) > 0.8 && groundH(nx, nz) > v.pos.y + 0.02;
    if (!steep && !vehicleBlocked(v, nx, nz, 1.6, 2.2)) { v.pos.x = nx; v.pos.z = nz; } else v.speed *= 0.6;
    v.pos.y = lerp(v.pos.y, groundH(v.pos.x, v.pos.z), 1 - Math.exp(-14 * dt));
    const k = 1 - Math.exp(-8 * dt);
    v.pitch = lerp(v.pitch, Math.atan2(groundH(v.pos.x + fx * 2.2, v.pos.z + fz * 2.2) - groundH(v.pos.x - fx * 2.2, v.pos.z - fz * 2.2), 4.4), k);
    v.roll = lerp(v.roll, Math.atan2(groundH(v.pos.x + fz * -1.5, v.pos.z + fx * 1.5) - groundH(v.pos.x + fz * 1.5, v.pos.z - fx * 1.5), 3), k);
    if (Math.abs(v.speed) > 3) for (const f of fighters) { // anybody in the way of a moving tank gets run over
      if (f === player || !f.alive || !f.active || f.inVeh || immune(f) || performance.now() < (f.runT || 0)) continue;
      if (Math.hypot(f.pos.x - v.pos.x, f.pos.z - v.pos.z) < 2.1 && Math.abs(f.pos.y - v.pos.y) < 2) { f.runT = performance.now() + 700; hitFeedback(200, false); dealDamage(f, 200, false, 'tank'); }
    }
    v.tyaw += clamp(wrapPi(player.yaw - v.tyaw), -1.9 * dt, 1.9 * dt); // the turret follows the view
    v.gpitch = clamp(gs.pitch + 0.1, -0.12, 0.45);
    if (input.fire && v.fireCd <= 0) {
      v.fireCd = 2.8;
      const c = Math.cos(v.gpitch), dir = new V3(-Math.sin(v.tyaw) * c, Math.sin(v.gpitch), -Math.cos(v.tyaw) * c);
      const muzzle = new V3(v.pos.x, v.pos.y + 1.9, v.pos.z).addScaledVector(dir, 4.2);
      launch('t', muzzle, dir.clone().multiplyScalar(95));
      muzzleLight(muzzle, false);
      dustBurst(muzzle.x, muzzle.y, muzzle.z, 6, 0.6, 1.6, 0x8a8478, 0.45, 1.2);
      sfxBoom(0.55); gs.camShake = Math.min(1.8, gs.camShake + 0.7);
    }
  } else if (!v.air) { // plane on the ground: roll, steer, take off at speed
    v.speed += clamp((th > 0 ? 38 : 0) - v.speed, -(th < 0 ? 16 : 5) * dt, 11 * dt);
    v.yaw -= st * 0.9 * dt * Math.min(1, v.speed / 5);
    fx = -Math.sin(v.yaw); fz = -Math.cos(v.yaw);
    const nx = v.pos.x + fx * v.speed * dt, nz = v.pos.z + fz * v.speed * dt;
    if (vehicleBlocked(v, nx, nz, 1.4, 2) || slopeAt(nx, nz) > 0.7) { if (v.speed > 14) return vehHit(v, 99999); v.speed = 0; } else { v.pos.x = nx; v.pos.z = nz; }
    v.pos.y = groundH(v.pos.x, v.pos.z); v.pitch = lerp(v.pitch, 0, 0.2); v.roll = 0;
    if (v.speed > 23) { v.air = true; v.pitch = 0.25; player.yaw = v.yaw; gs.pitch = 0.32; announce('Abgehoben – die Maus steuert, W/S regelt das Tempo'); }
  } else { // flying: the plane turns towards where the pilot looks
    v.speed += clamp((th > 0 ? 56 : th < 0 ? 27 : 40) - v.speed, -9 * dt, 9 * dt) - Math.sin(v.pitch) * 8 * dt;
    let wantYaw = player.yaw, wantPitch = clamp(gs.pitch, -1.15, 1.15);
    if (Math.max(Math.abs(v.pos.x), Math.abs(v.pos.z)) > TS - 26) wantYaw = Math.atan2(v.pos.x, v.pos.z); // turn back before the mountains
    if (v.pos.y > 150) wantPitch = Math.min(wantPitch, -0.2);
    const yr = clamp(wrapPi(wantYaw - v.yaw) * 2.6, -1.5, 1.5);
    v.yaw += yr * dt;
    v.pitch += clamp((wantPitch - v.pitch) * 3.2, -1.4, 1.4) * dt;
    v.roll = lerp(v.roll, yr * 0.7, 1 - Math.exp(-4 * dt));
    const c = Math.cos(v.pitch), dir = _b.set(-Math.sin(v.yaw) * c, Math.sin(v.pitch), -Math.cos(v.yaw) * c).clone();
    v.pos.addScaledVector(dir, v.speed * dt);
    const g = groundH(v.pos.x, v.pos.z);
    if (v.pos.y <= g + 0.05) { // touched the ground: a shallow, slow approach is a landing, anything else a crash
      if (v.pitch > -0.3 && v.speed < 46 && slopeAt(v.pos.x, v.pos.z) < 0.35) { v.air = false; v.pos.y = g; v.pitch = 0; v.roll = 0; gs.pitch = 0; } else return vehHit(v, 99999);
    } else if (vehicleBlocked(v, v.pos.x, v.pos.z, 1.3, 1.6)) return vehHit(v, 99999);
    { // look ahead: warn when the current course meets the ground within about a second and a half
      const t = rayWorld(_o.copy(v.pos).setY(v.pos.y + 0.5), _d.copy(dir));
      v.warn = t < v.speed * 1.5 && !(v.pitch > -0.3 && v.speed < 46 && t > 6);
    }
    if (input.fire && v.fireCd <= 0) { // machine guns
      v.fireCd = 0.085;
      _d.copy(dir); _d.x += rand(-0.012, 0.012); _d.y += rand(-0.012, 0.012); _d.z += rand(-0.012, 0.012); _d.normalize();
      const from = new V3(v.pos.x, v.pos.y + 1.2, v.pos.z).addScaledVector(dir, 3.4);
      let best = rayWorld(from, _d), victim = null, hv = null;
      const wall = gs.rayHitBox;
      for (const f of fighters) {
        if (f === player || !f.alive || !f.active || f.inVeh) continue;
        const t = rayBox(from, _d, f.pos.x - 0.45, f.pos.y, f.pos.z - 0.45, f.pos.x + 0.45, f.pos.y + 1.9, f.pos.z + 0.45);
        if (t < best) { best = t; victim = f; }
      }
      for (const o of vehicles) { if (o === v || !o.alive) continue; const t = vehBox(from, _d, o); if (t < best) { best = t; hv = o; victim = null; } }
      const end = from.clone().addScaledVector(_d, Math.min(best, 260));
      addTracer(from, end, 0xffe9a8, 0.1, 0.05);
      muzzleLight(from, false);
      sfxShot(0.3, 0.8);
      if (hv) { addSparks(end, 0xffd9a0, 5, 2); if (hv.kind !== 'tank') { vehHit(hv, 22); hitFeedback(22, false); } }
      else if (victim) { addSparks(end, victim.color, 4); if (!immune(victim)) { hitFeedback(26, false); dealDamage(victim, 26, false, ''); } }
      else if (best < 260) { addSparks(end, 0xffd9a0, 3); addDecal(end, wall, rand(0.15, 0.25)); hitBox(wall, 26); }
    }
    if ((input.ads || held('jump')) && v.bombCd <= 0) { // bomb
      v.bombCd = 2.2;
      launch('b', new V3(v.pos.x, v.pos.y - 0.6, v.pos.z), dir.clone().multiplyScalar(v.speed * 0.22).setY(-16)); // bombs drop: they keep only a little of the plane's speed
      tone(900, 500, 0.12, 0.2, 'triangle');
    }
  }
  player.pos.copy(v.pos); player.vel.set(0, 0, 0); player.onGround = true;
  viewPrev.copy(player.pos);
  if (engine) engine.osc.frequency.setTargetAtTime(v.kind === 'tank' ? 42 + Math.abs(v.speed) * 4 : 60 + v.speed * 2.6, gs.actx.currentTime, 0.05);
}
export function updateVehicles(dt) {
  for (const v of vehicles) {
    if (!v.alive) {
      v.group.visible = false;
      if (authority() && (v.respawnT -= dt) <= 0) resetVehicle(v);
      continue;
    }
    v.group.visible = true;
    if (authority()) { // left standing somewhere with nobody in it: back to the base after a while
      const away = !v.driver && Math.hypot(v.pos.x - v.spawn.x, v.pos.z - v.spawn.z) > 4;
      v.idleT = away ? (v.idleT || 0) + dt : 0;
      if (v.idleT > 40) { resetVehicle(v); v.idleT = 0; }
    }
    if (v !== gs.driving) {
      const n = v.net;
      if (n && v.driver) { // somebody else drives: glide to what we were told
        const k = 1 - Math.exp(-12 * dt);
        v.pos.set(lerp(v.pos.x, n[0], k), lerp(v.pos.y, n[1], k), lerp(v.pos.z, n[2], k));
        v.yaw += wrapPi(n[3] - v.yaw) * k; v.pitch = lerp(v.pitch, n[4], k); v.roll = lerp(v.roll, n[5], k); v.tyaw += wrapPi(n[6] - v.tyaw) * k; v.gpitch = lerp(v.gpitch, n[7], k);
      } else if (n) { v.pos.set(n[0], n[1], n[2]); v.yaw = n[3]; v.pitch = n[4]; v.roll = n[5]; v.tyaw = n[6]; v.gpitch = n[7]; }
    }
    v.group.position.copy(v.pos);
    v.group.rotation.set(v.pitch, v.yaw, v.roll);
    if (v.turret) { v.turret.rotation.y = v.tyaw - v.yaw; v.gun.rotation.x = v.gpitch - v.pitch; }
    if (v.prop && v.driver) v.prop.rotation.z += dt * 40;
  }
}
export const vehState = (v) => [r2(v.pos.x), r2(v.pos.y), r2(v.pos.z), r2(v.yaw), r2(v.pitch), r2(v.roll), r2(v.tyaw), r2(v.gpitch)];
