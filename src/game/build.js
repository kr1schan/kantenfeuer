// Building: sandbags, walls and steps anywhere, trenches outdoors. The builder proposes, the authority turns it into a world operation.
import * as THREE from 'three';
import { player, camera, heights, TG, TSTEP, terrainGeo, _d } from '../core.js';
import { boxes, groundH, land, TS, SURF_MAT, instGroup, seatBox, _col } from '../world/world.js';
import { fighters, r2 } from './fighters.js';
import { sendHost, announce, spatial } from './session.js';
import { worldOp } from './loot.js';
import { rayWorld } from '../world/physics.js';
import { dustBurst } from '../fx/effects.js';
import { noiseBurst, tone } from '../fx/audio.js';
import { scene } from '../render/renderer.js';
import { perk } from '../shop.js';
import { $, clamp } from '../util.js';
import { gs } from '../state.js';

// long side, height, thickness, surface, colour, hit points
export const PIECES = [{ name: 'Sandsäcke', l: 2.4, h: 1.0, t: 0.7, surf: 'concrete', c: 0xb9a27a, hp: 200 }, { name: 'Mauer', l: 2.4, h: 2.6, t: 0.4, surf: 'brick', c: 0x8f96a8, hp: 320 },
  { name: 'Podest', l: 1.6, h: 0.6, t: 1.6, surf: 'wood', c: 0xb08a5a, hp: 120 }, { name: 'Graben', trench: true, l: 6, t: 2.6 }];
const maxMats = () => (perk('trowel') ? 24 : 12);
gs.build = false; gs.buildK = 0; gs.mats = 12;
let regen = 0, spot = null, bar = '';
const ghost = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0x5ee0d0, transparent: true, opacity: 0.35, depthWrite: false, fog: false }));
ghost.visible = false; ghost.renderOrder = 7;
export function toggleBuild(on = !gs.build) { gs.build = on && player.alive && !gs.driving; if (gs.build) tone(420, 620, 0.05, 0.1, 'square'); }
export function pickPiece(k) { gs.buildK = ((k % PIECES.length) + PIECES.length) % PIECES.length; tone(500, 500, 0.03, 0.08, 'square'); }
const dims = (k, ax) => { const p = PIECES[k]; return ax ? [p.t, p.l] : [p.l, p.t]; }; // ax 1: the long side runs along z
function support(x, z, top) { // the highest thing under this spot that is not above the builder's reach
  let y = groundH(x, z);
  for (let i = 5; i < boxes.length; i++) { const b = boxes[i]; if (x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z && b.max.y <= top && b.max.y > y) y = b.max.y; }
  return y;
}
function free(k, x, y, z, ax) { // nobody may be walled in
  const p = PIECES[k], [w, d] = dims(k, ax);
  if (Math.max(Math.abs(x), Math.abs(z)) > gs.S - 1.5) return false;
  if (p.trench) return land();
  for (const f of fighters) if (f.active && f.alive && Math.abs(f.pos.x - x) < w / 2 + 0.45 && Math.abs(f.pos.z - z) < d / 2 + 0.45 && f.pos.y < y + p.h && f.pos.y + 1.8 > y) return false;
  for (let i = 5; i < boxes.length; i++) { const b = boxes[i]; if (x + w / 2 - 0.05 > b.min.x && x - w / 2 + 0.05 < b.max.x && z + d / 2 - 0.05 > b.min.z && z - d / 2 + 0.05 < b.max.z && y + p.h - 0.05 > b.min.y && y + 0.05 < b.max.y) return false; }
  return true;
}
export function updateBuild(dt) {
  if (!ghost.parent) scene.add(ghost);
  if (gs.mats < maxMats() && (regen -= dt * (perk('trowel') ? 2 : 1)) <= 0) { gs.mats++; regen = 5; }
  if (gs.build && (!player.alive || gs.driving || gs.state !== 'playing')) gs.build = false;
  ghost.visible = gs.build; spot = null;
  let txt = '';
  if (gs.build) {
    const k = gs.buildK, p = PIECES[k];
    _d.set(0, 0, -1).applyQuaternion(camera.quaternion);
    const t = rayWorld(camera.position, _d), reach = Math.min(t, 6.5) - (t < 6.5 && Math.abs(_d.y) < 0.75 ? 0.45 : 0); // not into the wall you are looking at
    const ax = Math.abs(_d.x) > Math.abs(_d.z) ? 1 : 0, x = r2(camera.position.x + _d.x * reach), z = r2(camera.position.z + _d.z * reach);
    const y = p.trench ? groundH(x, z) : r2(support(x, z, player.pos.y + 1.4)), ok = gs.mats > 0 && free(k, x, y, z, ax), [w, d] = dims(k, ax);
    ghost.scale.set(w, p.trench ? 0.12 : p.h, d); ghost.position.set(x, y + (p.trench ? 0.1 : p.h / 2), z);
    ghost.material.color.setHex(ok ? 0x5ee0d0 : 0xff5a4a);
    if (ok) spot = [k, x, y, z, ax];
    txt = 'BAUEN · ' + PIECES.map((q, i) => `${i === k ? '▶' : ''}${i + 1} ${q.name}`).join(' · ') + ` · Material ${gs.mats}/${maxMats()}` + (p.trench && !land() ? ' · Graben nur im Gelände' : '') + ' · Klick baut';
  }
  if (txt !== bar) { bar = txt; $('buildbar').textContent = txt; }
}
export function buildClick() {
  if (!spot) { tone(200, 150, 0.06, 0.12, 'square'); return; }
  gs.mats--; regen = Math.max(regen, 2);
  if (gs.mode === 'client') sendHost({ t: 'build', b: spot }); else placeBuild(player, spot);
}
export function placeBuild(f, b) { // authority: check what was asked for, then announce it
  if (!Array.isArray(b) || b.length !== 5 || !b.every(Number.isFinite) || !f.alive) return;
  const [k, x, y, z, ax] = b, now = performance.now();
  if (!PIECES[k] || (ax !== 0 && ax !== 1) || Math.hypot(x - f.pos.x, z - f.pos.z) > 11 || Math.abs(y - f.pos.y) > 6 || now < (f.buildT || 0) || !free(k, x, y, z, ax)) return;
  f.buildT = now + 180;
  worldOp(PIECES[k].trench ? ['t', r2(x), r2(z), ax] : ['a', k, r2(x), r2(y), r2(z), ax]);
}
// ---- the two world operations of the builder (run on every machine, in the same order)
export function addBuilt(k, x, y, z, ax, quiet) {
  const p = PIECES[k], [w, d] = dims(k, ax);
  const inst = instGroup.children.find((m) => m.material === SURF_MAT[p.surf] && m.count < m.instanceMatrix.count) || instGroup.children.find((m) => m.count < m.instanceMatrix.count);
  if (!inst || p.trench) return;
  const min = new THREE.Vector3(x - w / 2, y, z - d / 2), max = new THREE.Vector3(x + w / 2, y + p.h, z + d / 2);
  const b = { min, max, home: { min: min.clone(), max: max.clone() }, ext: 0, off: false, hide: false, hp: p.hp, hp0: p.hp, solid: false, color: p.c, needs: null, surf: p.surf, tint: 1, inst, slot: inst.count++, dead: false, built: true };
  boxes.push(b);
  inst.setColorAt(b.slot, _col.setHex(b.color)); inst.instanceColor.needsUpdate = true;
  seatBox(b);
  gs.worldDirty = true;
  if (quiet) return;
  dustBurst(x, y + 0.2, z, 6, 0.8, 1.2, 0xb8a890, 0.3, 0.7);
  const sp = spatial(x, z, 30); noiseBurst(sp.vol * 0.4, 500, 160, 0.14, sp.pan);
}
let baseH = null, dug = null;
export function resetDigging() { baseH = land() ? heights.slice() : null; dug = land() ? new Float32Array(heights.length) : null; }
export function digTrench(x, z, ax, quiet) {
  if (!dug) return;
  const L = PIECES[3].l / 2, W = PIECES[3].t / 2, pos = terrainGeo.getAttribute('position'), col = terrainGeo.getAttribute('color');
  const i0 = Math.max(0, Math.floor((x - L - W + TS) / TSTEP)), i1 = Math.min(TG - 1, Math.ceil((x + L + W + TS) / TSTEP)), j0 = Math.max(0, Math.floor((z - L - W + TS) / TSTEP)), j1 = Math.min(TG - 1, Math.ceil((z + L + W + TS) / TSTEP));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const px = -TS + i * TSTEP - x, pz = -TS + j * TSTEP - z, along = Math.abs(ax ? pz : px), across = Math.abs(ax ? px : pz);
    const k = clamp(1.6 - across / W, 0, 1) * clamp((L + 1 - along) / 1.5, 0, 1), n = j * TG + i; // flat bottom, sloping sides and ends
    if (k <= 0 || 1.5 * k <= dug[n]) continue;
    dug[n] = 1.5 * k; heights[n] = baseH[n] - dug[n];
    pos.setY(n, heights[n]); col.setXYZ(n, 0.34, 0.26, 0.18);
  }
  pos.needsUpdate = true; col.needsUpdate = true;
  terrainGeo.computeVertexNormals();
  gs.worldDirty = true;
  if (quiet) return;
  dustBurst(x, groundH(x, z) + 0.6, z, 12, 1.6, 2, 0x8a6a4a, 0.35, 0.9);
  const sp = spatial(x, z, 40); noiseBurst(sp.vol * 0.5, 300, 90, 0.3, sp.pan);
  if (Math.hypot(x - player.pos.x, z - player.pos.z) < 12 && !gs.dugNote) { gs.dugNote = true; announce('Graben ausgehoben – geduckt bist du darin kaum zu treffen'); }
}
