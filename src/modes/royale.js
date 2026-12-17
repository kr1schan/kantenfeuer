// Battle Royale: everybody for themselves, one life, a zone that closes in; weapons are found, not given.
import * as THREE from 'three';
import { player } from '../core.js';
import { fighters } from '../game/fighters.js';
import { announce, broadcast, damage, running } from '../game/session.js';
import { endMatch } from '../game/flow.js';
import { refreshWeaponHud } from '../ui/hud.js';
import { WEAPONS } from '../game/weapons.js';
import { scene, uTime } from '../render/renderer.js';
import { land, groundH } from '../world/world.js';
import { perk, earn } from '../shop.js';
import { $, clamp, lerp, rand } from '../util.js';
import { tone } from '../fx/audio.js';
import { gs } from '../state.js';

export const brOn = () => gs.gameMode === 'br';
export const zone = { x: 0, z: 0, r: 999, tx: 0, tz: 0, t: 0, over: 0 };
const HOLD = 25, SHRINK = 215; // seconds the zone waits, then takes to close
const startR = () => (land() ? 205 : gs.S * 1.5), endR = () => (land() ? 9 : 4);
export const zoneOut = (x, z, k = 1) => Math.hypot(x - zone.x, z - zone.z) > zone.r * k;
export function resetRoyale() { // authority, at the start of a match
  const a = rand(0, 6.283), d = land() ? rand(0, 60) : rand(0, gs.S * 0.4);
  zone.tx = Math.sin(a) * d; zone.tz = Math.cos(a) * d; zone.x = zone.z = 0; zone.r = startR(); zone.t = 0; zone.over = 0;
}
export function updateRoyale(dt) { // authority only
  if (!brOn() || !running()) return;
  if (zone.over > 0) { if ((zone.over -= dt) <= 0) { zone.over = 0; endMatch(); } return; }
  zone.t += dt;
  const k = clamp((zone.t - HOLD) / SHRINK, 0, 1);
  zone.r = lerp(startR(), endR(), k); zone.x = zone.tx * k; zone.z = zone.tz * k;
  let n = 0, alive = 0, last = null;
  for (const f of fighters) {
    if (!f.active) continue;
    n++;
    if (!f.alive) continue;
    if (zoneOut(f.pos.x, f.pos.z) && !f.prot) { // outside: it hurts, more so the later it gets
      f.hp -= (4 + 12 * k) * dt; f.lastHitT = gs.now;
      if (f.hp <= 1) { f.hp = 0.5; f.protectUntil = 0; damage(f, f, 5, false); }
    }
    if (f.alive) { alive++; last = f; }
  }
  if (n > 1 && alive <= 1) { // the last one standing takes the round
    if (last) last.score += 500;
    if (last === player) earn(200);
    const note = last ? `${last.name} gewinnt das Battle Royale!` : 'Niemand überlebt.';
    announce(note); broadcast({ t: 'note', m: note });
    zone.over = 4;
  }
}
// ---- what a player carries: pistol and knife to begin with, everything else comes out of loot boxes and from kills
const POOL = [8, 9, 10, 11, 12, 13, 4];
export function brStart() { gs.brSlots = perk('starter') ? [POOL[(Math.random() * 5) | 0], 5, 3] : [5, 3]; return gs.brSlots; }
export function brGrant() {
  const open = POOL.filter((w) => !gs.slots.includes(w));
  if (!open.length || !player.alive) return;
  const w = open[(Math.random() * open.length) | 0];
  gs.slots = gs.brSlots = [...gs.slots.filter((s) => s !== 5 && s !== 3), w, 5, 3];
  announce(`Gefunden: ${WEAPONS[w].short}`);
  tone(660, 990, 0.12, 0.2, 'triangle');
  refreshWeaponHud();
}
// ---- the wall of the zone, and the line under the clock
const wall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 96, 1, true), new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false, uniforms: { uTime },
  vertexShader: 'varying vec2 vUv; varying float vY; void main(){ vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vY = wp.y; gl_Position = projectionMatrix * viewMatrix * wp; }',
  fragmentShader: `uniform float uTime; varying vec2 vUv; varying float vY;
    void main(){ float bars = smoothstep(0.42, 0.5, abs(fract(vUv.x * 240.0) - 0.5)), rows = smoothstep(0.4, 0.5, abs(fract(vY * 0.25 - uTime * 0.3) - 0.5));
      float a = (0.1 + 0.25 * max(bars, rows)) * smoothstep(110.0, 10.0, vY);
      gl_FragColor = vec4(vec3(1.0, 0.36, 0.22) * a, 1.0); }`,
}));
wall.frustumCulled = false; wall.renderOrder = 6; wall.visible = false;
let warnT = 0, zoneTxt = '';
export function zoneSet(a) { zone.x = a[0]; zone.z = a[1]; zone.r = a[2]; } // what the host says
export function updateZoneFx(dt) {
  if (!wall.parent) scene.add(wall);
  const on = brOn() && gs.state !== 'menu' && zone.r < 900;
  wall.visible = on;
  let txt = '';
  if (on) {
    wall.position.set(zone.x, groundH(zone.x, zone.z) + 40, zone.z); wall.scale.set(zone.r, 160, zone.r);
    const alive = fighters.filter((f) => f.active && f.alive).length, out = player.alive && zoneOut(player.pos.x, player.pos.z);
    txt = `${alive} am Leben · Zone ${Math.round(zone.r)} m` + (out ? ' · DU BIST AUSSERHALB!' : '');
    if (out && (warnT -= dt) <= 0) { warnT = 1; tone(240, 180, 0.12, 0.18, 'square'); }
  }
  if (txt !== zoneTxt) { zoneTxt = txt; $('zone').textContent = txt; $('zone').classList.toggle('out', txt.includes('AUSSERHALB')); }
}
