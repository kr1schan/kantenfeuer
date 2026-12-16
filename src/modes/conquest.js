// Conquest: three points to capture and hold.
import { ops } from './tactical.js';
import { teamScore, TEAM_NAME, fighters, TEAM_COL } from '../game/fighters.js';
import * as THREE from 'three';
import { land, fixedMap, groundH } from '../world/world.js';
import { announce, authority, broadcast } from '../game/session.js';
import { tone } from '../fx/audio.js';
import { player } from '../core.js';
import { clamp } from '../util.js';
import { gs } from '../state.js';

export const conq = { pts: [], score: [0, 0], goal: 400 };
export const conqOn = () => gs.gameMode === 'conq';
export const modeScore = (t) => (conqOn() ? Math.floor(conq.score[t]) : gs.gameMode === 'ops' ? ops.wins[t] : teamScore(t));
export const conqGroup = new THREE.Group();
export function setupConq() { // (re)place the points for the current map and size; who owns what is kept
  const where = land() ? [[6, 46], [5, 5], [-6, -46]] : fixedMap() && gs.fixedPts.length === 3 ? gs.fixedPts : [[5, gs.S - 10], [-5, 5], [-5, -(gs.S - 10)]], r = land() ? 8 : 4.5;
  conqGroup.clear();
  conq.pts = where.map(([x, z], i) => {
    const old = conq.pts[i], y = groundH(x, z);
    const ringMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const beamM = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.35, r, 48), ringMat); ring.rotation.x = -Math.PI / 2; ring.position.set(x, y + 0.06, z); ring.renderOrder = 3;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 26, 12, 1, true), beamM); beam.position.set(x, y + 13, z);
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'); g.font = '800 50px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 7; g.strokeStyle = 'rgba(0,0,0,.8)'; g.strokeText('ABC'[i], 32, 34); g.fillStyle = '#fff'; g.fillText('ABC'[i], 32, 34);
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false, depthWrite: false })); tag.scale.set(2.2, 2.2, 1); tag.position.set(x, y + 5, z); tag.renderOrder = 11;
    conqGroup.add(ring, beam, tag);
    return { x, z, y, r, own: old ? old.own : -1, prog: old ? old.prog : 0, ringMat, beamM, tag };
  });
}
export function resetConq() { conq.score[0] = conq.score[1] = 0; for (const p of conq.pts) { p.own = -1; p.prog = 0; } }
export function capFx(m) {
  const p = conq.pts[m.i];
  if (!p) return;
  p.own = m.own;
  announce(`Punkt ${'ABC'[m.i]} gehört jetzt Team ${TEAM_NAME[m.own]}`);
  tone(m.own === player.team ? 700 : 300, m.own === player.team ? 1050 : 200, 0.25, 0.22, 'triangle');
}
export function updateConq(dt) {
  conqGroup.visible = conqOn();
  if (!conqOn()) return;
  for (let i = 0; i < conq.pts.length; i++) {
    const p = conq.pts[i];
    if (authority()) {
      let net = 0; // fighters of team 1 minus fighters of team 0 standing on the point
      for (const f of fighters) {
        if (!f.alive || !f.active || (f.inVeh && f.inVeh.air)) continue;
        if (Math.hypot(f.pos.x - p.x, f.pos.z - p.z) < p.r && Math.abs(f.pos.y - p.y) < 6) net += f.team === 1 ? 1 : -1;
      }
      if (net) p.prog = clamp(p.prog + Math.sign(net) * Math.min(Math.abs(net), 3) * dt / 7, -1, 1);
      else if (p.own >= 0) p.prog = clamp(p.prog + (p.own === 1 ? 1 : -1) * dt / 14, -1, 1); // left alone it settles back to its owner
      const own = p.prog >= 1 ? 1 : p.prog <= -1 ? 0 : p.own;
      if (own !== p.own) { const m = { t: 'cap', i, own }; broadcast(m); capFx(m); }
      if (p.own >= 0) conq.score[p.own] += dt;
    }
    const c = p.own < 0 ? 0xdddddd : TEAM_COL[p.own];
    p.ringMat.color.setHex(c); p.beamM.color.setHex(c); p.tag.material.color.setHex(c);
  }
}
