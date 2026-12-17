// Loot boxes and destructible boxes.
import { addBuilt, digTrench, resetDigging } from './build.js';
import * as THREE from 'three';
import { lootBoxGeo, _a, player, ammo, bots, puffs } from '../core.js';
import { fits, boxes, tintBox, seatBox } from '../world/world.js';
import { broadcast, fighterById, spatial, banner, profile, RELAY, PID, onXp, setProfile, authority, sendHost } from './session.js';
import { addSparks, addChunks, dustBurst, dropDecalsOf, refreshGlows, refreshDecor, emberRim, buildRoofMap, clearDecals, smokes, applyAtmosphere } from '../fx/effects.js';
import { tone, noiseBurst } from '../fx/audio.js';
import { esc, fighters, r2 } from './fighters.js';
import { $, clamp } from '../util.js';
import { WEAPONS, special, clearProjs } from './weapons.js';
import { tac } from '../modes/tactical.js';
import { uTime } from '../render/renderer.js';
import { buildNav } from '../world/nav.js';
import { drawMap } from '../ui/hud.js';
import { setupVehicles } from './vehicles.js';
import { buildWater } from '../fx/extras.js';
import { brOn, brGrant } from '../modes/royale.js';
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
  if (brOn()) brGrant();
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
// ---- destructible environment: the shooter reports damage, the authority decides what breaks and announces it.
// Damage at a known spot bites a small cuboid out of the box: the box is replaced by the (up to six) cuboids around the hole.
// What is left of a box collapses when too little remains, and pieces that hang in the air come down.
const BITE = 0.6, GRID = 0.3, SLIVER = 0.25, MAX_EXTRA = 2600;
const volOf = (b) => (b.home.max.x - b.home.min.x) * (b.home.max.y - b.home.min.y) * (b.home.max.z - b.home.min.z);
const rootOf = (i) => (boxes[i].root === undefined ? i : boxes[i].root);
export function hitBox(i, dmg, at = null) {
  const b = boxes[i];
  if (!b || !(b.hp > 0) || b.dead || b.split) return;
  if (!boxes[rootOf(i)].solid) tintBox(b, 0.95); // small things look battered; on massive ones the holes speak for themselves
  const p = at ? [r2(at.x), r2(at.y), r2(at.z)] : undefined;
  if (gs.mode === 'client') sendHost({ t: 'bhit', i, d: r2(dmg), p }); else boxDamage(i, dmg, p);
}
export function boxDamage(i, dmg, p) { // authority only
  const b = boxes[i];
  if (!b || !(b.hp > 0) || b.dead || b.split) return;
  const root = boxes[rootOf(i)];
  if (!p || gs.baseBoxes + MAX_EXTRA < boxes.length) { // no spot known (rammed), or the world is in enough pieces already: the whole thing takes it
    if (root.solid) return;
    b.hp -= dmg * (b.root === undefined ? 1 : 4);
    if (b.hp <= 0) worldOp([i]);
    return;
  }
  b.acc = (b.acc || 0) + dmg;
  const cost = clamp(root.hp0 * 0.22, 25, 110);
  if (b.acc < cost) return;
  const h = clamp(BITE / 2 * Math.sqrt(b.acc / cost), BITE / 2, 1.6), o = root.home.min; // a bigger bang takes a bigger bite
  for (const [k, a] of [['x', 0], ['y', 1], ['z', 2]]) p[a] = b.max[k] - b.min[k] > 2 * h ? clamp(p[a], b.min[k] + h, b.max[k] - h) : (b.min[k] + b.max[k]) / 2; // the bite goes into the box, not half into the air
  const snap = (v, o0, up) => r2(o0 + (up ? Math.ceil((v - o0) / GRID - 1e-6) : Math.floor((v - o0) / GRID + 1e-6)) * GRID);
  b.acc = 0;
  worldOp([i, snap(p[0] - h, o.x), snap(p[1] - h, o.y), snap(p[2] - h, o.z), snap(p[0] + h, o.x, 1), snap(p[1] + h, o.y, 1), snap(p[2] + h, o.z, 1)]);
}
// one change to the world, the same on every machine and in the same order: [box] destroys it, [box, x0, y0, z0, x1, y1, z1] cuts a hole
export function worldOp(op, quiet = false, remote = false) {
  const nums = Array.isArray(op) && op.slice(1).every(Number.isFinite), built = nums && op[0] === 'a' && op.length === 6, trench = nums && op[0] === 't' && op.length === 4; // ['a', piece, x, y, z, axis] builds, ['t', x, z, axis] digs
  if (!built && !trench && (!Array.isArray(op) || !Number.isInteger(op[0]) || !(op.length === 1 || (op.length === 7 && nums)))) return;
  gs.worldOps.push(op);
  if (!remote) broadcast({ t: 'wop', o: op });
  if (built) addBuilt(op[1], op[2], op[3], op[4], op[5], quiet); else if (trench) digTrench(op[1], op[2], op[3], quiet);
  else if (op.length === 1) destroyBox(op[0], quiet); else cutBox(op[0], op.slice(1), quiet);
}
function rubble(min, max, color, quiet, loud = 1) {
  if (quiet) return;
  const vol = (max.x - min.x) * (max.y - min.y) * (max.z - min.z), k = Math.cbrt(vol);
  _a.addVectors(min, max).multiplyScalar(0.5);
  addSparks(_a, color, clamp(Math.round(vol * 6), 3, 10), 1, 1.6);
  addChunks(min, max, color, clamp(Math.round(vol * 2.2), 3, 34), 1, clamp(k * 0.22, 0.12, 0.5));
  dustBurst(_a.x, min.y + 0.3, _a.z, clamp(Math.round(vol * 0.9), 2, 16), Math.min(2.2, k * 0.6), clamp(k * 1.1, 0.7, 3.6));
  const sp = spatial(_a.x, _a.z, 45);
  noiseBurst(sp.vol * clamp(0.25 + k * 0.25, 0.3, 0.7) * loud, 1100, 110, clamp(k * 0.22, 0.12, 0.4), sp.pan);
}
function retire(i, quiet) { // a box or a piece of one is gone
  const b = boxes[i];
  b.dead = true;
  rubble(b.home.min, b.home.max, b.color, quiet);
  seatBox(b);
  dropDecalsOf(i);
}
const _lo = new THREE.Vector3(), _hi = new THREE.Vector3();
function cutBox(i, c, quiet) {
  const b = boxes[i];
  if (!b || b.dead || b.split || !b.inst || !(b.hp > 0)) return;
  const ri = rootOf(i), root = boxes[ri], m = b.home.min, M = b.home.max;
  _lo.set(Math.max(c[0], m.x), Math.max(c[1], m.y), Math.max(c[2], m.z)); _hi.set(Math.min(c[3], M.x), Math.min(c[4], M.y), Math.min(c[5], M.z));
  if (_hi.x - _lo.x < 0.01 || _hi.y - _lo.y < 0.01 || _hi.z - _lo.z < 0.01) return;
  for (const k of ['x', 'y', 'z']) { if (_lo[k] - m[k] < SLIVER) _lo[k] = m[k]; if (M[k] - _hi[k] < SLIVER) _hi[k] = M[k]; } // no slivers: thin walls are shot right through
  // the cuboids around the hole: slabs along one axis after the other. The axis the bite came in by goes last, so that the
  // piece behind the hole is exactly as large as the hole: it becomes its dark floor
  const oneFace = (k) => (_lo[k] === m[k]) !== (_hi[k] === M[k]), order = ['y', 'x', 'z'].sort((p, q) => oneFace(p) - oneFace(q)), parts = [];
  const a = { x: m.x, y: m.y, z: m.z }, z = { x: M.x, y: M.y, z: M.z };
  for (const k of order) {
    if (_lo[k] > m[k]) parts.push([a.x, a.y, a.z, k === 'x' ? _lo.x : z.x, k === 'y' ? _lo.y : z.y, k === 'z' ? _lo.z : z.z, k === order[2] && oneFace(k)]);
    if (_hi[k] < M[k]) parts.push([k === 'x' ? _hi.x : a.x, k === 'y' ? _hi.y : a.y, k === 'z' ? _hi.z : a.z, z.x, z.y, z.z, k === order[2] && oneFace(k)]);
    a[k] = _lo[k]; z[k] = _hi[k];
  }
  if (b.inst.count + parts.length > b.inst.instanceMatrix.count) return root.solid && ri === i ? undefined : destroyBox(i, quiet); // no room for more pieces of this surface
  rubble(_lo, _hi, b.color, quiet, 0.7);
  if (!quiet && b.surf !== 'plaster') emberRim(_lo, _hi, clamp((_hi.x - _lo.x) * (_hi.y - _lo.y) * (_hi.z - _lo.z) / 2, 0, 1));
  if (ri === i) { root.split = true; root.pieces = []; } else b.dead = true;
  seatBox(b);
  dropDecalsOf(i);
  for (const q of parts) {
    const min = new THREE.Vector3(q[0], q[1], q[2]), max = new THREE.Vector3(q[3], q[4], q[5]);
    const n = { min, max, home: { min: min.clone(), max: max.clone() }, ext: b.ext, off: b.off, hide: false, hp: root.hp0, hp0: root.hp0, color: b.color, needs: null, surf: b.surf, tint: q[6] ? Math.max(0.4, b.tint * 0.62) : b.tint, inst: b.inst, slot: b.inst.count++, dead: false, root: ri };
    boxes.push(n); root.pieces.push(boxes.length - 1);
    n.inst.setColorAt(n.slot, _col.setHex(n.color).multiplyScalar(n.tint)); n.inst.instanceColor.needsUpdate = true;
    seatBox(n);
  }
  settleRoot(ri, quiet);
  gs.worldDirty = true;
}
const _col = new THREE.Color();
const touching = (a, b) => { // do two pieces share a face?
  const ox = Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x), oy = Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y), oz = Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z);
  return (ox > -0.01 && oy > 0.02 && oz > 0.02) || (oy > -0.01 && ox > 0.02 && oz > 0.02) || (oz > -0.01 && ox > 0.02 && oy > 0.02);
};
function settleRoot(ri, quiet) { // after a cut: what hangs in the air falls, and a box that has lost most of itself gives up
  const root = boxes[ri];
  if (root.dead) return;
  let live = root.pieces.filter((k) => !boxes[k].dead);
  const held = new Set(live.filter((k) => boxes[k].home.min.y <= root.home.min.y + 0.01)), todo = [...held];
  while (todo.length) { const a = boxes[todo.pop()]; for (const k of live) if (!held.has(k) && touching(a.home, boxes[k].home)) { held.add(k); todo.push(k); } }
  for (const k of live) if (!held.has(k)) retire(k, quiet);
  live = live.filter((k) => held.has(k));
  if (!root.solid && live.reduce((v, k) => v + volOf(boxes[k]), 0) < volOf(root) * 0.4) destroyBox(ri, quiet);
}
export function destroyBox(i, quiet = false) {
  const b = boxes[i];
  if (!Number.isInteger(i) || !b || b.dead || !b.inst) return;
  if (b.root !== undefined) { retire(i, quiet); settleRoot(b.root, quiet); gs.worldDirty = true; return; }
  if (b.split) { b.dead = true; for (const k of b.pieces) if (!boxes[k].dead) retire(k, quiet); } else retire(i, quiet);
  gs.worldDirty = true;
  for (let k = 5; k < boxes.length; k++) { // whatever rested on it comes down too (same result on every machine)
    const o = boxes[k];
    if (!o.dead && o.needs && o.needs.of.filter((j) => !boxes[j].dead).length < o.needs.min) destroyBox(k, quiet);
  }
}
let dirtyT = 0;
export function updateWorld(dt) { // lights, roofs, routes and the map follow a changed world, a few times a second at most
  dirtyT -= dt;
  if (!gs.worldDirty || dirtyT > 0) return;
  gs.worldDirty = false; dirtyT = 0.25;
  refreshGlows(); refreshDecor();
  buildRoofMap();
  buildNav();
  drawMap();
  for (const bot of bots) bot.path = null;
}
export function onMapBuilt() { // called by buildMap once the world exists
  gs.worldOps = []; gs.worldDirty = false; gs.baseBoxes = boxes.length;
  buildWater(); resetDigging();
  for (const b of boxes) b.hp0 = b.hp;
  drawMap();
  setupLoot();
  clearProjs();
  setupVehicles();
  setupConq();
  clearDecals(); smokes.length = 0;
  for (const p of puffs) p.life = 0;
  applyAtmosphere();
}
