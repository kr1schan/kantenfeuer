// Movement, collision and ray tests.
import { boxes, groundH } from './world.js';
import { fighters } from '../game/fighters.js';
import { vehicles, VSPEC } from '../game/vehicles.js';
import { tac } from '../modes/tactical.js';
import { tone } from '../fx/audio.js';
import { fellOut } from '../game/session.js';
import { zonesOf } from '../figures.js';
import * as THREE from 'three';
import { _o, _d, _a } from '../core.js';
import { smokes, smokeBetween } from '../fx/effects.js';
import { gs } from '../state.js';

export const R = 0.4, H = 1.8, EYE = 1.6, G = 22, JUMP = 7.6, HC = 1.05, EYEC = 0.9, CROUCH_K = 0.6; // crouched: height, eye height, model scale
// crouched: height, eye height, model scale
export function collides(p, h = H) {
  for (const b of boxes) {
    if (p.x + R > b.min.x && p.x - R < b.max.x && p.y + h > b.min.y && p.y < b.max.y && p.z + R > b.min.z && p.z - R < b.max.z) return b;
  }
  return null;
}
function moveAxis(e, axis, d) {
  if (d === 0) return;
  e.pos[axis] += d;
  for (let i = 0; i < 4; i++) {
    const b = collides(e.pos, e.h);
    if (!b) break;
    if (axis === 'y') {
      if (d < 0) { e.pos.y = b.max.y; e.onGround = true; } else e.pos.y = b.min.y - e.h - 1e-3;
      e.vel.y = 0;
    } else {
      if (e.grounded && b.max.y - e.pos.y <= 0.55) { // step up small ledges / stairs
        const oy = e.pos.y;
        e.pos.y = b.max.y;
        if (!collides(e.pos, e.h)) break;
        e.pos.y = oy;
      }
      e.pos[axis] = d > 0 ? b.min[axis] - R - 1e-4 : b.max[axis] + R + 1e-4;
      e.vel[axis] = 0;
    }
  }
}
function accelerate(v, wx, wz, wishSpeed, cap, a, dt) {
  const add = Math.min(wishSpeed, cap) - (v.x * wx + v.z * wz);
  if (add <= 0) return;
  const s = Math.min(a * wishSpeed * dt, add);
  v.x += wx * s; v.z += wz * s;
}
// quake-style movement shared by player and bots
export function stepFighter(e, wx, wz, speed, jump, dt) {
  e.h = e.crouch ? HC : H;
  const ox = e.pos.x, oz = e.pos.z, og = groundH(ox, oz);
  if (e.onGround) e.coyote = 0.1; else e.coyote = (e.coyote || 0) - dt;
  if (!e.onGround && jump && e.coyote > 0 && e.vel.y <= 0) { e.vel.y = JUMP; e.coyote = 0; }
  if (e.onGround) {
    if (jump) { e.vel.y = JUMP; e.onGround = false; e.coyote = 0; }
    else {
      const sp = Math.hypot(e.vel.x, e.vel.z);
      if (sp > 0) { const k = Math.max(sp - Math.max(sp, 2) * 8 * dt, 0) / sp; e.vel.x *= k; e.vel.z *= k; }
    }
  }
  if (e.onGround) accelerate(e.vel, wx, wz, speed, Infinity, 10, dt);
  else accelerate(e.vel, wx, wz, speed, 0.9, 14, dt);
  if (e.padT > 0) { // in the flight of a jump pad: it carries you all the way, also past the wall you rise along
    e.padT -= dt;
    if (e.onGround && e.padT < e.pad.T - 0.25) e.padT = 0; else { e.vel.x = e.pad.vx; e.vel.z = e.pad.vz; }
  }
  const sp = Math.hypot(e.vel.x, e.vel.z);
  if (sp > 15) { e.vel.x *= 15 / sp; e.vel.z *= 15 / sp; }
  e.vel.y -= G * dt;
  e.grounded = e.onGround;
  moveAxis(e, 'x', e.vel.x * dt);
  moveAxis(e, 'z', e.vel.z * dt);
  if (gs.mapKind === 'land') { // cliffs are too steep to walk up
    const run = Math.hypot(e.pos.x - ox, e.pos.z - oz), ng = groundH(e.pos.x, e.pos.z);
    if (run > 1e-5 && ng > e.pos.y && (ng - og) / run > 1.25) { e.pos.x = ox; e.pos.z = oz; e.vel.x *= 0.5; e.vel.z *= 0.5; }
  }
  e.onGround = false;
  moveAxis(e, 'y', e.vel.y * dt);
  if (gs.mapKind === 'land') {
    const g = groundH(e.pos.x, e.pos.z);
    if (e.pos.y <= g || (!e.onGround && e.grounded && e.vel.y <= 0 && e.pos.y - g < 0.4)) { e.pos.y = g; if (e.vel.y < 0) e.vel.y = 0; e.onGround = true; } // stand on (and stick to) the slope
  }
  for (const o of fighters) { // fighters are solid for each other
    if (o === e || !o.alive || !o.active || o.inVeh) continue;
    const dx = e.pos.x - o.pos.x, dz = e.pos.z - o.pos.z, d2 = dx * dx + dz * dz;
    if (d2 >= 0.64 || d2 < 1e-6 || Math.abs(e.pos.y - o.pos.y) > 1.6) continue;
    const d = Math.sqrt(d2), px = e.pos.x, pz = e.pos.z;
    e.pos.x += dx / d * (0.8 - d); e.pos.z += dz / d * (0.8 - d);
    if (collides(e.pos, e.h)) { e.pos.x = px; e.pos.z = pz; }
  }
  for (const v of vehicles) { // vehicles are solid too: walk around them or stand on top
    if (!v.alive || v.air || e.inVeh === v) continue;
    const s = VSPEC[v.kind], dx = e.pos.x - v.pos.x, dz = e.pos.z - v.pos.z, d = Math.hypot(dx, dz), top = v.pos.y + s.h - 0.5;
    if (d >= s.r + R || e.pos.y > top + 0.4 || e.pos.y + e.h < v.pos.y) continue;
    if (e.pos.y > top - 0.45 && e.vel.y <= 0) { e.pos.y = top; e.vel.y = 0; e.onGround = true; continue; }
    if (d > 1e-4) { const px = e.pos.x, pz = e.pos.z; e.pos.x = v.pos.x + dx / d * (s.r + R); e.pos.z = v.pos.z + dz / d * (s.r + R); if (collides(e.pos, e.h)) { e.pos.x = px; e.pos.z = pz; } }
  }
  if (e.onGround && !tac()) for (const p of gs.pads) {
    if (Math.abs(e.pos.x - p.x) < 1.3 && Math.abs(e.pos.z - p.z) < 1.3 && e.pos.y < 0.2) {
      e.vel.set(p.vx, p.vy, p.vz); e.onGround = false; e.pad = p; e.padT = p.T; // thrown towards the roof this pad belongs to
      if (e.isPlayer) tone(220, 880, 0.25, 0.25, 'sine');
    }
  }
  if (e.pos.y < -30) fellOut(e);
}
// ray vs AABB (slab test); returns distance or Infinity
export function rayBox(o, d, x0, y0, z0, x1, y1, z1) {
  let tmin = 0, tmax = Infinity;
  for (let i = 0; i < 3; i++) {
    const oo = i === 0 ? o.x : i === 1 ? o.y : o.z, dd = i === 0 ? d.x : i === 1 ? d.y : d.z;
    const lo = i === 0 ? x0 : i === 1 ? y0 : z0, hi = i === 0 ? x1 : i === 1 ? y1 : z1;
    if (Math.abs(dd) < 1e-9) { if (oo < lo || oo > hi) return Infinity; continue; }
    let t1 = (lo - oo) / dd, t2 = (hi - oo) / dd;
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return Infinity;
  }
  return tmin;
}
// ---- where a fighter can be hit: exactly the boxes of their figure (figures.js), turned with them, scaled when crouched or big
export const ZONE_NAMES = ['head', 'body', 'legs'];
// which part the last rayFighter call hit: 0 head, 1 body, 2 legs
export const zonesFor = (f) => zonesOf(f.cos ? f.cos[0] : 0);
export const _lo = new THREE.Vector3(), _ld = new THREE.Vector3();
export function rayFighter(o, d, f, fat = 0) { // fat: extra size for things thicker than a bullet
  const Z = zonesFor(f), s = f.size || 1, ky = s * (f.crouch ? CROUCH_K : 1), c = Math.cos(f.yaw), sn = Math.sin(f.yaw), ox = o.x - f.pos.x, oz = o.z - f.pos.z;
  _lo.set((ox * c - oz * sn) / s, (o.y - f.pos.y) / ky, (ox * sn + oz * c) / s); // the ray as the figure sees it: then its boxes are axis-aligned
  _ld.set((d.x * c - d.z * sn) / s, d.y / ky, (d.x * sn + d.z * c) / s);
  let best = Infinity;
  for (let k = 0; k < 3; k++) {
    const q = Z[ZONE_NAMES[k]], t = rayBox(_lo, _ld, q.x0 - fat, q.y0 - (k === 2 ? 0 : fat), q.z0 - fat, q.x1 + fat, q.y1 + (k === 0 ? fat : 0), q.z1 + fat);
    if (t < best) { best = t; gs.hitZone = k; }
  }
  return best;
}
// index of the box the last rayWorld call hit
export function rayWorld(o, d) {
  let best = Infinity;
  gs.rayHitBox = -1;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i], t = rayBox(o, d, b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z);
    if (t < best) { best = t; gs.rayHitBox = i; }
  }
  if (gs.mapKind === 'land') { // march along the ray until it dips under the ground, then refine
    const limit = Math.min(best, 420);
    for (let t = 1.5, last = 0; last < limit; last = t, t += 1.5) {
      const y = o.y + d.y * t;
      if (y > gs.terrainTop && d.y >= 0) break;
      if (y < groundH(o.x + d.x * t, o.z + d.z * t)) {
        let a = last, b = t;
        for (let k = 0; k < 6; k++) { const m = (a + b) / 2; if (o.y + d.y * m < groundH(o.x + d.x * m, o.z + d.z * m)) b = m; else a = m; }
        if (b < best) { best = b; gs.rayHitBox = 0; }
        break;
      }
    }
  }
  return best;
}
export const viewFrustum = new THREE.Frustum(), _sph = new THREE.Sphere(), _pm = new THREE.Matrix4();
export function hasLOS(a, b) {
  _o.set(a.pos.x, a.pos.y + EYE, a.pos.z);
  _d.set(b.pos.x - _o.x, b.pos.y + (b.crouch ? 0.7 : 1.1) - _o.y, b.pos.z - _o.z);
  const dist = _d.length();
  _d.multiplyScalar(1 / dist);
  if (rayWorld(_o, _d) < dist) return false;
  return !smokes.length || !smokeBetween(_o, _a.set(b.pos.x, b.pos.y + 1.1, b.pos.z));
}
