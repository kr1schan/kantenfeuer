// The local player, the bots and the puppets of remote players.
import { brOn, zone, zoneOut } from '../modes/royale.js';
import { player, bind, STEP, viewPrev, _a, _b, SHOW_ZONES, camera, _o } from '../core.js';
import { held, keys } from '../ui/input.js';
import { collides, H, stepFighter, hasLOS, CROUCH_K, zonesFor, ZONE_NAMES, viewFrustum, _sph } from '../world/physics.js';
import { endProtection, moveK, skill, broadcast, shotFx, damage, spatial, authority } from './session.js';
import { tac, opsOn, hasItem } from '../modes/tactical.js';
import { WEAPONS, spawnProj } from './weapons.js';
import { buffs, loot } from './loot.js';
import { sfxStep, noiseBurst } from '../fx/audio.js';
import { fighters, mate, r2 } from './fighters.js';
import { findPath, walkable } from '../world/nav.js';
import { conqOn, conq } from '../modes/conquest.js';
import { story } from '../modes/campaign.js';
import { land } from '../world/world.js';
import { rand, clamp, V3, lerp } from '../util.js';
import * as THREE from 'three';
import { scene } from '../render/renderer.js';
import { smokes, smokeBetween, addPuff } from '../fx/effects.js';
import { gs } from '../state.js';

export function updatePlayer(dt) {
  if (!player.alive) return;
  const f = (held('fwd') || keys.ArrowUp ? 1 : 0) - (held('back') || keys.ArrowDown ? 1 : 0);
  const s = (held('right') || keys.ArrowRight ? 1 : 0) - (held('left') || keys.ArrowLeft ? 1 : 0);
  let wx = -Math.sin(player.yaw) * f + Math.cos(player.yaw) * s;
  let wz = -Math.cos(player.yaw) * f - Math.sin(player.yaw) * s;
  const len = Math.hypot(wx, wz);
  if (len > 0) { wx /= len; wz /= len; }
  if (held('crouch') || (keys.ShiftLeft && !Object.values(bind).includes('ShiftLeft'))) player.crouch = true; else if (player.crouch && !collides(player.pos, H)) player.crouch = false; // stand up only where there is room
  if (player.prot && (len > 0 || held('jump'))) endProtection(player);
  const speed = len > 0 ? (player.crouch ? 0.5 : 1) * (tac() && player.legHit ? 0.6 : 1) * (gs.bandT > 0 ? 0.5 : 1) * 7.2 * WEAPONS[gs.cur].move * moveK() * (gs.charge > 0 ? 0.8 : 1) * (buffs.speed > 0 ? 1.25 : 1) * (1 - gs.ads * 0.4) : 0;
  for (gs.simAcc = Math.min(gs.simAcc + dt, 0.1); gs.simAcc >= STEP; gs.simAcc -= STEP) { viewPrev.copy(player.pos); stepFighter(player, wx, wz, speed, held('jump'), STEP); }
  const sp = Math.hypot(player.vel.x, player.vel.z);
  if (player.onGround && sp > 2 && (player.stepDist += sp * dt) > 2.5) { player.stepDist = 0; sfxStep(0.055); }
  gs.recoilPitch *= Math.exp(-9 * dt);
}
const enemiesOf = (b) => fighters.filter((o) => o !== b && o.active && o.alive && !mate(o, b));
function goTo(b, to, min = 0) { // plan a route; false if there is none
  const p = findPath(b.pos, to);
  if (!p || p.length <= min) return false;
  b.path = p; b.pathIdx = 0; b.goal = { x: to.x, z: to.z };
  return true;
}
// where to next? Bots do not wander about: they go where something is to be had or where the fighting is
function newGoal(b) {
  for (let i = 0; i < 6; i++) {
    let near = null, sp = 14;
    const r = Math.random(), foes = enemiesOf(b);
    if (brOn() && zoneOut(b.pos.x, b.pos.z, 0.85)) { near = zone; sp = zone.r * 0.4; } // get back inside
    else if (conqOn() && r < 0.75) { const open = conq.pts.filter((p) => p.own !== b.team); near = (open.length ? open : conq.pts)[(Math.random() * (open.length || conq.pts.length)) | 0]; sp = near.r * 0.6; }
    else if (b.story === 'ally' && r < 0.6) { // allies stay close to the people they fight for
      const humans = fighters.filter((f) => f.kind !== 'bot' && f.active && f.alive);
      if (humans.length) { near = humans[(Math.random() * humans.length) | 0].pos; sp = 7; }
    } else if (b.hp < 60 && r < 0.5 && !story.on) { // hurt: fetch a loot box
      const boxes = loot.filter((l) => l.active && !l.off && l.y < 0.5);
      if (boxes.length) { near = boxes.reduce((m, l) => (Math.hypot(l.x - b.pos.x, l.z - b.pos.z) < Math.hypot(m.x - b.pos.x, m.z - b.pos.z) ? l : m)); sp = 0.5; }
    } else if (foes.length && r < (opsOn() || story.on ? 0.85 : 0.6)) { // towards the enemy, roughly: nobody knows exactly where they are
      near = foes[(Math.random() * foes.length) | 0].pos; sp = land() ? 22 : 11;
    }
    if (!near && land()) near = gs.SPAWNS[(Math.random() * gs.SPAWNS.length) | 0]; // outdoors the bots stay around the bases and the village
    if (goTo(b, near ? { x: near.x + rand(-sp, sp), z: near.z + rand(-sp, sp) } : { x: rand(-gs.S + 2, gs.S - 2), z: rand(-gs.S + 2, gs.S - 2) }, near && sp < 1 ? 0 : 2)) return;
  }
  b.path = null; b.goal = null;
}
function pickTarget(b) {
  let best = null, bestD = 75;
  const fx = -Math.sin(b.yaw), fz = -Math.cos(b.yaw);
  for (const o of fighters) {
    if (o === b || !o.alive || !o.active || o.prot || mate(o, b)) continue;
    const dx = o.pos.x - b.pos.x, dz = o.pos.z - b.pos.z, d = Math.hypot(dx, dz);
    if (d >= bestD) continue;
    const inView = d < 9 || (dx * fx + dz * fz) / (d || 1) > 0.4 || (o === b.attacker && gs.now - b.attackerT < 3);
    if (inView && hasLOS(b, o)) { best = o; bestD = d; }
  }
  return best;
}
function botShoot(b, t, dist) {
  const tSpeed = Math.hypot(t.vel.x, t.vel.z);
  const chance = clamp(0.6 - dist * 0.011, 0.1, 0.6) * (tSpeed > 5 ? 0.75 : 1) * (t.onGround ? 1 : 0.8) * skill();
  const hit = Math.random() < chance;
  const head = hit && Math.random() < 0.06, leg = !head && Math.random() < 0.25;
  _a.set(b.pos.x - Math.sin(b.yaw) * 0.7, b.pos.y + 1.25, b.pos.z - Math.cos(b.yaw) * 0.7);
  _b.set(t.pos.x, t.pos.y + 1.1, t.pos.z);
  if (!hit) { _b.x += rand(-1, 1); _b.y += rand(-0.3, 1.2); _b.z += rand(-1, 1); _b.sub(_a).multiplyScalar(1.4).add(_a); }
  b.protectUntil = 0;
  const m = { t: 'shot', id: b.id, a: _a.toArray().map(r2), b: _b.toArray().map(r2) };
  broadcast(m);
  shotFx(m);
  if (hit) damage(t, b, (head ? 18 : leg ? 7 : 11) * (b.dmgMul || 1), head, head ? 0 : leg ? 2 : 1);
}
export function botAI(b, dt) {
  b.thinkT -= dt; b.repathT -= dt; b.fireCd -= dt; b.pauseT -= dt; b.strafeT -= dt; b.huntT = (b.huntT || 0) - dt; b.fleeT = (b.fleeT || 0) - dt;
  let think = false;
  if (b.blindT > 0) { b.blindT -= dt; b.target = null; b.seeT = 0; } // flashed: sees nothing
  else if (b.thinkT <= 0) { b.thinkT = 0.25; b.target = pickTarget(b); think = true; }
  const t = b.target && b.target.alive && b.target.active ? b.target : null;
  let wx = 0, wz = 0, speed = b.speedT > 0 ? 6.8 : 5.4, desiredYaw = b.yaw;

  if (t) {
    const dx = t.pos.x - b.pos.x, dz = t.pos.z - b.pos.z, dist = Math.hypot(dx, dz) || 1;
    desiredYaw = Math.atan2(-dx, -dz);
    b.seeT += dt;
    b.seen = { x: t.pos.x, z: t.pos.z }; b.huntT = 7; // remember where the enemy was: that is where to look when they slip away
    let diff = desiredYaw - b.yaw;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    b.rocketCd = (b.rocketCd || 0) - dt;
    if (t.inVeh && t.inVeh.kind === 'tank') { // bullets are useless against armour: answer with a rocket now and then
      if (b.seeT > 0.8 / skill() && Math.abs(diff) < 0.3 && b.rocketCd <= 0 && dist < 60 && dist > 7) {
        b.rocketCd = rand(5, 7.5) / skill();
        b.protectUntil = 0;
        const from = new V3(b.pos.x - Math.sin(b.yaw) * 0.8, b.pos.y + 1.4, b.pos.z - Math.cos(b.yaw) * 0.8);
        const vel = new V3(t.pos.x + rand(-1.6, 1.6) / skill(), t.pos.y + 1.1 + rand(-0.5, 0.9), t.pos.z + rand(-1.6, 1.6) / skill()).sub(from).normalize().multiplyScalar(52);
        spawnProj('r', b, from, vel, true);
        broadcast({ t: 'proj', k: 'r', id: b.id, p: from.toArray().map(r2), v: vel.toArray().map(r2) });
        const sp = spatial(from.x, from.z, 70);
        noiseBurst(sp.vol * 0.5, 1400, 300, 0.5, sp.pan);
      }
    } else if (b.seeT > 0.45 / skill() && Math.abs(diff) < 0.3 && b.fireCd <= 0 && b.pauseT <= 0) {
      botShoot(b, t, dist);
      b.fireCd = 0.115;
      if (--b.burst <= 0) { b.burst = 3 + ((Math.random() * 4) | 0); b.pauseT = rand(0.45, 1.0); }
    }
    if (b.hp < 32 && b.fleeT <= 0 && b.story !== 'boss' && !opsOn() && think) { // badly hurt: break off, out of sight, and come back healed
      let best = null, bestD = 0;
      for (let k = 0; k < 5; k++) { const sp = gs.SPAWNS[(Math.random() * gs.SPAWNS.length) | 0], d = Math.hypot(sp.x - t.pos.x, sp.z - t.pos.z) - Math.hypot(sp.x - b.pos.x, sp.z - b.pos.z) * 0.5; if (d > bestD) { bestD = d; best = sp; } }
      if (best && goTo(b, best, 2)) b.fleeT = 5;
    }
    if (b.fleeT > 0) { /* keeps running along its route, shooting over the shoulder */ }
    else if (dist < 14) { // close combat: circle the enemy, but never into a wall
      if (b.strafeT <= 0) { b.strafeT = rand(0.6, 1.5); b.strafeDir = Math.random() < 0.5 ? -1 : 1; }
      let sx = (-dz / dist) * b.strafeDir, sz = (dx / dist) * b.strafeDir;
      if (!walkable(b.pos.x, b.pos.z, b.pos.x + sx * 1.3, b.pos.z + sz * 1.3)) { b.strafeDir *= -1; sx = -sx; sz = -sz; if (!walkable(b.pos.x, b.pos.z, b.pos.x + sx * 1.3, b.pos.z + sz * 1.3)) sx = sz = 0; }
      const adv = dist > 7 ? 0.4 : dist < 4 ? -0.6 : 0, ok = adv === 0 || walkable(b.pos.x, b.pos.z, b.pos.x + dx / dist * Math.sign(adv) * 1.2, b.pos.z + dz / dist * Math.sign(adv) * 1.2);
      wx = sx + (ok ? dx / dist * adv : 0); wz = sz + (ok ? dz / dist * adv : 0);
      speed = 4.4; b.path = null; b.goal = null;
      if (wx === 0 && wz === 0) { wx = 1e-6; } // boxed in: stand and fight
    } else if (b.repathT <= 0) { b.repathT = 1.2; goTo(b, t.pos); }
  } else {
    b.seeT = 0;
    if (think) {
      const a = b.attacker && b.attacker.alive && gs.now - b.attackerT < 2.5 ? b.attacker : null; // shot from somewhere unseen: go and look
      let heard = null, hd = 38; // gunfire nearby gives its position away
      if (!a) for (const o of fighters) { if (o === b || !o.alive || !o.active || mate(o, b) || gs.now - (o.shotT ?? -99) > 1.2) continue; const d = Math.hypot(o.pos.x - b.pos.x, o.pos.z - b.pos.z); if (d < hd) { hd = d; heard = o; } }
      const src = a || heard;
      if (src && b.fleeT <= 0 && (b.huntT <= 5 || !b.path)) { b.seen = { x: src.pos.x, z: src.pos.z }; b.huntT = 7; b.hunting = false; }
      if (b.huntT > 0 && b.seen && !b.hunting && b.fleeT <= 0) { b.hunting = goTo(b, b.seen); if (!b.hunting) b.huntT = 0; }
    }
    if (b.huntT <= 0) b.hunting = false;
  }
  if (t) b.hunting = false;

  if (wx === 0 && wz === 0) {
    if (!b.path || b.pathIdx >= b.path.length) { b.hunting = false; b.huntT = Math.min(b.huntT, 0); newGoal(b); }
    if (b.path && b.pathIdx < b.path.length) {
      let n = b.path[b.pathIdx];
      const last = b.pathIdx === b.path.length - 1;
      if (Math.hypot(n.x - b.pos.x, n.z - b.pos.z) < (last ? 0.5 : 0.75)) { if (++b.pathIdx < b.path.length) n = b.path[b.pathIdx]; }
      else if (think && !last && walkable(b.pos.x, b.pos.z, b.path[b.pathIdx + 1].x, b.path[b.pathIdx + 1].z)) n = b.path[++b.pathIdx]; // the corner after next is already in reach
      wx = n.x - b.pos.x; wz = n.z - b.pos.z;
      if (!t) desiredYaw = Math.atan2(-wx, -wz);
    }
  }
  let len = Math.hypot(wx, wz);
  if (len > 1e-3) { wx /= len; wz /= len; } else { wx = wz = len = 0; }
  if (len > 0) for (const o of fighters) { // do not walk into each other
    if (o === b || !o.alive || !o.active) continue;
    const ox = b.pos.x - o.pos.x, oz = b.pos.z - o.pos.z, d = Math.hypot(ox, oz);
    if (d < 1.1 && d > 0.01 && Math.abs(o.pos.y - b.pos.y) < 1.5) { wx += ox / d * (1.1 - d) * 1.6; wz += oz / d * (1.1 - d) * 1.6; }
  }

  const sp = Math.hypot(b.vel.x, b.vel.z);
  b.stuckT = len > 0 && sp < 0.6 ? b.stuckT + dt : 0;
  if (sp > 2.5) b.stuckN = 0;
  let jump = false;
  if (b.stuckT > 0.45) { // something is in the way: hop first, then find another way round, then give the place up
    b.stuckT = 0; jump = true; b.strafeDir *= -1;
    b.stuckN = (b.stuckN || 0) + 1;
    if (b.stuckN >= 4 || !b.goal) { b.path = null; b.goal = null; b.stuckN = 0; b.hunting = false; b.huntT = 0; }
    else if (b.stuckN >= 2 && !goTo(b, b.goal)) { b.path = null; b.goal = null; }
  }

  let diff = desiredYaw - b.yaw;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  b.yaw += clamp(diff, -7 * dt, 7 * dt);
  stepFighter(b, wx, wz, len > 0 ? speed : 0, jump, dt);
  b.animSpeed = sp;
}
// fighters simulated elsewhere: glide towards the last position received over the network
export function setNetTarget(f, x, y, z, yaw) {
  const n = f.net;
  if (n.has) f.vel.set((x - n.x) / 0.066, 0, (z - n.z) / 0.066); else f.vel.set(0, 0, 0);
  f.onGround = Math.abs(y - n.y) < 0.02;
  if (!n.has || Math.hypot(x - n.x, z - n.z) > 6) { n.buf = []; f.pos.set(x, y, z); f.yaw = yaw; } // spawned or teleported: no blending
  (n.buf ||= []).push({ t: performance.now(), x, y, z, yaw });
  if (n.buf.length > 8) n.buf.shift();
  n.x = x; n.y = y; n.z = z; n.yaw = yaw; n.has = true;
}
export function updatePuppet(f, dt) {
  const n = f.net, buf = n.buf;
  if (!n.has || !f.alive || !buf || !buf.length) { f.animSpeed = 0; return; }
  const rt = performance.now() - (gs.mode === 'host' ? 70 : 100);
  let a = buf[0], b = buf[buf.length - 1];
  for (let i = buf.length - 1; i > 0; i--) if (buf[i - 1].t <= rt) { a = buf[i - 1]; b = buf[i]; break; }
  const k = clamp((rt - a.t) / Math.max(b.t - a.t, 1), 0, 1.25); // a late packet is bridged by a little extrapolation
  const ox = f.pos.x, oz = f.pos.z;
  f.pos.set(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k);
  f.yaw = a.yaw + Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw)) * Math.min(k, 1);
  f.animSpeed = Math.hypot(f.pos.x - ox, f.pos.z - oz) / Math.max(dt, 1e-4);
}
export function animate(f, dt) {
  const m = f.mesh;
  if (f.inVeh && f.alive) { m.group.visible = false; return; }
  if (!f.alive) {
    f.deadT += dt;
    const k = Math.max(0, 1 - f.deadT / 0.2); // the body collapses into the cubes spawned by onKill
    m.group.visible = k > 0;
    m.group.scale.set(1 + (1 - k) * 0.5, k, 1 + (1 - k) * 0.5);
    m.tag.visible = m.mark.visible = false; m.shield.visible = false; m.flash.visible = false;
    return;
  }
  { const z = f.size || 1; m.group.scale.set(z, (f.crouch ? CROUCH_K : 1) * z, z); }
  if (SHOW_ZONES) { // test view: the hit zones as wire boxes
    f.zoneView ||= [0xff5050, 0xffe050, 0x50a0ff].map((c) => { const w = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: c, wireframe: true, depthTest: false })); w.renderOrder = 20; scene.add(w); return w; });
    const Z = zonesFor(f), s = f.size || 1, ky = s * (f.crouch ? CROUCH_K : 1), c = Math.cos(f.yaw), sn = Math.sin(f.yaw);
    f.zoneView.forEach((w, k) => { const q = Z[ZONE_NAMES[k]], lx = (q.x0 + q.x1) / 2 * s, lz = (q.z0 + q.z1) / 2 * s; w.position.set(f.pos.x + lx * c + lz * sn, f.pos.y + (q.y0 + q.y1) / 2 * ky, f.pos.z - lx * sn + lz * c); w.rotation.y = f.yaw; w.scale.set((q.x1 - q.x0) * s, (q.y1 - q.y0) * ky, (q.z1 - q.z0) * s); w.visible = f.alive; });
  }
  m.shield.visible = f.prot;
  m.flash.visible = (f.flashT = (f.flashT || 0) - dt) > 0;
  m.group.visible = true;
  m.mark.visible = mate(f, player);
  m.tag.visible = mate(f, player) || !smokes.length || !smokeBetween(camera.position, _a.set(f.pos.x, f.pos.y + 1.2, f.pos.z));
  m.group.position.copy(f.pos);
  m.group.rotation.set(0, f.yaw, 0);
  f.walkPhase += f.animSpeed * dt * 1.9;
  if (f.animSpeed > 2.5 && (f.stepDist += f.animSpeed * dt) > 2.4) { // audible, locatable footsteps
    f.stepDist = 0;
    const sp = spatial(f.pos.x, f.pos.z, 34);
    if (!hasItem(f, 3)) sfxStep(sp.vol * 1.1, sp.pan);
    addPuff(f.pos.x, f.pos.y + 0.08, f.pos.z, rand(-0.3, 0.3), 0.35, rand(-0.3, 0.3), 0.15, 0.6, 0.5, 0xb8a890, 0.3);
  }
  const swing = Math.sin(f.walkPhase) * 0.7 * Math.min(f.animSpeed / 5, 1);
  if (m.fig) {
    if (f.kind === 'bot' && authority()) { const t = f.target; f.pitch = t && t.alive ? Math.atan2(t.pos.y - f.pos.y, Math.hypot(t.pos.x - f.pos.x, t.pos.z - f.pos.z) || 1) : 0; }
    f.lookUp = lerp(f.lookUp || 0, f.pitch || 0, Math.min(1, dt * 12));
    const seen = viewFrustum.intersectsSphere(_sph.set(_o.set(f.pos.x, f.pos.y + 1, f.pos.z), 6)); // generous, so shadows falling into view stay
    m.fig.root.visible = seen;
    f.animAcc = (f.animAcc || 0) + dt;
    if (seen && (camera.position.distanceToSquared(f.pos) < 900 || (gs.frameNo + fighters.indexOf(f)) % 2 === 0)) { m.fig.update(f.animAcc, f.animSpeed, !f.onGround && !f.grounded, f.lookUp); f.animAcc = 0; }
    else if (f.animAcc > 0.25) f.animAcc = 0.25;
  }
  else { m.legs[0].rotation.x = swing; m.legs[1].rotation.x = -swing; }
}
