// Loot boxes and destructible boxes.
import * as THREE from 'three';
import { lootBoxGeo, _a, player, ammo, bots, puffs } from '../core.js';
import { fits, boxes, tintBox, seatBox } from '../world/world.js';
import { broadcast, fighterById, spatial, banner, profile, RELAY, PID, onXp, setProfile, authority, sendHost } from './session.js';
import { addSparks, addChunks, dustBurst, dropDecalsOf, refreshGlows, buildRoofMap, clearDecals, smokes, applyAtmosphere } from '../fx/effects.js';
import { tone, noiseBurst } from '../fx/audio.js';
import { esc, fighters, r2 } from './fighters.js';
import { $, clamp } from '../util.js';
import { WEAPONS, special, clearProjs } from './weapons.js';
import { tac } from '../modes/tactical.js';
import { uTime } from '../render/renderer.js';
import { buildNav } from '../world/nav.js';
import { drawMap } from '../ui/hud.js';
import { setupVehicles } from './vehicles.js';
import { setupConq } from '../modes/conquest.js';
import { gs } from '../state.js';

// floating crates on the map; walking into one opens it and gives a random item. The authority rolls the loot.
const LOOT = { heal: ['Verbandskasten', 0, '+60 Gesundheit'], ammo: ['Munitionskiste', 0, 'Magazine und Granaten voll'],
  armor: ['Panzerweste', 1, '+50 Gesundheit über das Maximum'], speed: ['Tempo-Schub', 1, '12 Sekunden schneller'], dmg: ['Doppelschaden', 2, '12 Sekunden doppelter Schaden'] };
const TIERS = [['Gewöhnlich', 0xdfe6f5], ['Selten', 0x5aa2ff], ['Episch', 0xc77dff]];
export const loot = [];
export const buffs = { dmg: 0, speed: 0 }; // remaining seconds, for the local player's HUD and movement
// remaining seconds, for the local player's HUD and movement
export const lootGroup = new THREE.Group();
const lootGeo = { box: new THREE.BoxGeometry(0.8, 0.8, 0.8), trim: new THREE.BoxGeometry(0.87, 0.1, 0.87), ring: new THREE.RingGeometry(0.72, 0.95, 36) };
export const lootMats = [new THREE.Color(1.8, 1.3, 0.5), new THREE.Color(1.5, 0.6, 1.8)].map((c) => ({ trim: new THREE.MeshBasicMaterial({ color: c }),
  ring: new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }) }));
const lootBoxMat = new THREE.MeshBasicMaterial({ vertexColors: true });
function setupLoot() {
  lootGroup.clear();
  loot.length = 0;
  for (const s of gs.lootSpots) {
    const m = lootMats[s.rich ? 1 : 0], g = new THREE.Group();
    g.add(new THREE.Mesh(lootBoxGeo[s.rich ? 1 : 0], lootBoxMat)); // crate and glowing trims in one piece
    const ring = new THREE.Mesh(lootGeo.ring, m.ring);
    ring.rotation.x = -Math.PI / 2; ring.position.set(s.x, s.y + 0.05, s.z);
    lootGroup.add(g, ring);
    loot.push({ x: s.x, y: s.y, z: s.z, rich: s.rich, ext: s.ext, off: !fits(s), active: true, respawnT: 0, mesh: g, ring });
  }
}
function openLoot(i, f) { // authority only
  const b = loot[i], r = Math.random();
  const tier = b.rich ? (r < 0.55 ? 1 : 2) : r < 0.6 ? 0 : r < 0.92 ? 1 : 2;
  const keys = Object.keys(LOOT).filter((k) => LOOT[k][1] === tier), k = keys[(Math.random() * keys.length) | 0];
  b.respawnT = 18;
  if (k === 'heal') f.hp = Math.max(f.hp, Math.min(100, f.hp + 60));
  if (k === 'armor') f.hp = Math.min(150, f.hp + 50);
  if (k === 'dmg') f.dmgT = 12;
  if (k === 'speed') f.speedT = 12;
  const m = { t: 'loot', b: i, id: f.id, k };
  broadcast(m);
  lootFx(m);
}
export function lootFx(m) { // presentation + effects that live on the opener's own machine
  const b = loot[m.b], f = fighterById(m.id), def = LOOT[m.k];
  if (!b || !f || !def) return;
  const tier = TIERS[def[1]];
  b.active = false;
  addSparks(_a.set(b.x, b.y + 0.9, b.z), tier[1], 20, 2.4, 1.7);
  const sp = spatial(b.x, b.z, 30);
  for (let n = 0; n <= def[1] + 1; n++) tone(520 * 1.26 ** n, 520 * 1.26 ** n, 0.1, (f === player ? 0.25 : sp.vol * 0.15), 'triangle', n * 0.07);
  const row = document.createElement('div');
  row.innerHTML = `<b${f.isPlayer ? ' class="me"' : ''}>${esc(f.name)}</b><em>◆</em>${def[0]}`;
  if (f.isPlayer) row.className = 'mine';
  $('feed').prepend(row);
  setTimeout(() => row.remove(), 5000);
  while ($('feed').children.length > 5) $('feed').lastChild.remove();
  if (f !== player) return;
  banner(`Lootbox · ${tier[0]}`, def[0], def[2]);
  if (profile.ok) fetch(`${RELAY.replace(/^ws/, 'http')}/api/find?pid=${PID}`).then((r) => (r.ok ? r.json() : null)).then((m) => { if (m && m.find >= 100) setTimeout(() => onXp(m), 1800); else if (m) setProfile(m); }).catch(() => {}); // the server rolls whether the box also held a piece of clothing
  if (m.k === 'ammo') { for (let i = 0; i < WEAPONS.length; i++) ammo[i] = WEAPONS[i].mag; gs.nades = 2; special.s = special.f = 1; gs.reloadT = 0; }
  if (m.k === 'speed') buffs.speed = 12;
  if (m.k === 'dmg') buffs.dmg = 12;
}
export function updateLoot(dt) {
  for (let i = 0; i < loot.length; i++) {
    const b = loot[i];
    b.mesh.visible = b.ring.visible = b.active && !b.off && !tac();
    if (b.off || tac()) continue;
    if (b.active) { b.mesh.rotation.y += dt * 1.6; b.mesh.position.set(b.x, b.y + 0.9 + Math.sin(uTime.value * 2.4 + i) * 0.12, b.z); }
    if (!authority()) continue;
    if (!b.active) { if ((b.respawnT -= dt) <= 0) b.active = true; continue; }
    for (const f of fighters) {
      if (f.alive && f.active && Math.abs(f.pos.x - b.x) < 1.1 && Math.abs(f.pos.z - b.z) < 1.1 && Math.abs(f.pos.y - b.y) < 1.4) { openLoot(i, f); break; }
    }
  }
}
// destructible environment: the shooter reports damage, the authority keeps the hit points and announces destruction
export function hitBox(i, dmg) {
  const b = boxes[i];
  if (!b || !(b.hp > 0) || b.dead) return;
  tintBox(b, 0.95);
  if (gs.mode === 'client') sendHost({ t: 'bhit', i, d: r2(dmg) }); else boxDamage(i, dmg);
}
export function boxDamage(i, dmg) { // authority only
  const b = boxes[i];
  if (!b || !(b.hp > 0) || b.dead) return;
  b.hp -= dmg;
  if (b.hp <= 0) { broadcast({ t: 'bdes', i }); destroyBox(i); }
}
export function destroyBox(i, quiet = false) {
  const b = boxes[i];
  if (!Number.isInteger(i) || !b || b.dead || !b.inst) return;
  b.dead = true;
  if (!quiet) {
    const vol = (b.max.x - b.min.x) * (b.max.y - b.min.y) * (b.max.z - b.min.z);
    _a.addVectors(b.min, b.max).multiplyScalar(0.5);
    addSparks(_a, b.color, 10, 1, 1.6);
    addChunks(b.home.min, b.home.max, b.color, clamp(Math.round(vol * 2.2), 6, 34), 1, clamp(Math.cbrt(vol) * 0.22, 0.18, 0.5));
    dustBurst(_a.x, b.home.min.y + 0.3, _a.z, clamp(Math.round(vol * 0.9), 4, 16), Math.min(2.2, Math.cbrt(vol) * 0.6), clamp(Math.cbrt(vol) * 1.1, 1.2, 3.6));
    const sp = spatial(_a.x, _a.z, 45);
    noiseBurst(sp.vol * 0.7, 1100, 110, 0.4, sp.pan);
  }
  seatBox(b);
  dropDecalsOf(i);
  refreshGlows();
  buildRoofMap();
  buildNav();
  drawMap();
  for (const bot of bots) bot.path = null;
  for (let k = 5; k < boxes.length; k++) { // whatever rested on it comes down too (same result on every machine)
    const o = boxes[k];
    if (!o.dead && o.needs && o.needs.of.filter((j) => !boxes[j].dead).length < o.needs.min) destroyBox(k, quiet);
  }
}
export function onMapBuilt() { // called by buildMap once the world exists
  drawMap();
  setupLoot();
  clearProjs();
  setupVehicles();
  setupConq();
  clearDecals(); smokes.length = 0;
  for (const p of puffs) p.life = 0;
  applyAtmosphere();
}
