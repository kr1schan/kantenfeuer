// Fighters: creation, looks, teams, spawning.
import { V3 } from '../util.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { figures, makeFigure } from '../figures.js';
import { shieldMat, player } from '../core.js';
import { scene } from '../render/renderer.js';
import { votes, tallyVotes } from '../net/lobby.js';
import { authority, net, fighterById, broadcast, announce, running, spawn } from './session.js';
import { vehicles, destroyVehicle } from './vehicles.js';
import { story, storyTeams, coop } from '../modes/campaign.js';
import { gs } from '../state.js';

// kind: 'local' (this browser's player), 'bot' (AI, simulated by the authority), 'remote' (another human)
export const fighters = [];
export function makeFighter(id, name, color, kind) {
  const f = { id, name, color, kind, isPlayer: kind === 'local', active: true, pos: new V3(), vel: new V3(), yaw: 0, hp: 100, alive: false,
    onGround: false, grounded: false, kills: 0, deaths: 0, score: 0, respawnT: 0, lastHitT: -99, mesh: null, team: 0, look: color,
    net: { x: 0, y: 0, z: 0, yaw: 0, has: false }, animSpeed: 0, walkPhase: 0, deadT: 99, spawnSeq: 0, conn: null, radarT: 0, stepDist: 0, protectUntil: 0, prot: false, dmgT: 0, speedT: 0, lastSeen: performance.now() };
  fighters.push(f);
  return f;
}
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const cleanName = (s) => String(s ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 14) || 'Spieler';
export const r2 = (v) => Math.round(v * 100) / 100;
const hitFlashMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.3, 1.3, 1.3), transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
// spawn protection is shown as a shimmering energy shell (shader)
const shieldGeo = new THREE.SphereGeometry(1, 24, 16);
// fighters get a fresnel rim light so they read clearly against the dusk arena
const bodyMats = new Map();
function bodyMat(color) {
  if (!bodyMats.has(color)) {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n  float rim = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 2.4);\n  totalEmissiveRadiance += (diffuseColor.rgb + 0.15) * rim * 1.3;');
    };
    bodyMats.set(color, m);
  }
  return bodyMats.get(color);
}
export const figMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 });
export function colourBox(w, h, d, x, y, z, color) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  const c = new THREE.Color(color), n = g.getAttribute('position').count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}
const shade = (c, k) => new THREE.Color(c).multiplyScalar(k).getHex();
function boxBody(g, color) { // stand-in until the character models are loaded
  const B = colourBox, cloth = shade(color, 0.82), dark = shade(color, 0.5), gear = 0x23262f, boot = 0x15171c, metal = 0x2b2f3a, skin = 0xe8c9a0;
  const body = new THREE.Mesh(mergeGeometries([
    B(0.54, 0.62, 0.3, 0, 1.12, 0, cloth), B(0.58, 0.36, 0.35, 0, 1.2, 0, gear), B(0.3, 0.16, 0.06, 0, 1.2, -0.2, dark), // torso, vest, pouch
    B(0.5, 0.1, 0.33, 0, 0.8, 0, boot), B(0.34, 0.4, 0.16, 0, 1.16, 0.25, dark), // belt, backpack
    B(0.2, 0.12, 0.24, -0.37, 1.42, 0, gear), B(0.2, 0.12, 0.24, 0.37, 1.42, 0, gear), // shoulder pads
    B(0.14, 0.1, 0.14, 0, 1.46, 0, skin), B(0.34, 0.34, 0.36, 0, 1.66, 0, skin), // neck, head
    B(0.42, 0.2, 0.44, 0, 1.83, 0, color), B(0.46, 0.05, 0.5, 0, 1.74, -0.01, color), B(0.36, 0.1, 0.05, 0, 1.68, -0.19, 0x10131c), // helmet, rim, goggles
    B(0.15, 0.34, 0.17, 0.36, 1.23, -0.02, cloth), B(0.13, 0.14, 0.34, 0.3, 1.08, -0.22, cloth), B(0.12, 0.12, 0.12, 0.22, 1.08, -0.42, gear), // right arm to the grip
    B(0.15, 0.3, 0.17, -0.36, 1.26, -0.06, cloth), B(0.13, 0.13, 0.4, -0.2, 1.13, -0.3, cloth), B(0.12, 0.12, 0.12, -0.04, 1.12, -0.56, gear), // left arm to the handguard
    B(0.07, 0.11, 0.62, 0.1, 1.13, -0.5, metal), B(0.045, 0.045, 0.3, 0.1, 1.15, -0.94, metal), B(0.06, 0.16, 0.08, 0.1, 1.01, -0.44, gear), B(0.06, 0.1, 0.22, 0.13, 1.11, -0.1, gear), // rifle
  ]), figMat);
  body.castShadow = true;
  g.add(body);
  const legs = [-0.15, 0.15].map((x) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.78, 0);
    const leg = new THREE.Mesh(mergeGeometries([B(0.22, 0.4, 0.25, 0, -0.2, 0, dark), B(0.2, 0.3, 0.22, 0, -0.53, 0.01, dark), B(0.2, 0.1, 0.06, 0, -0.37, -0.13, gear), B(0.22, 0.13, 0.32, 0, -0.715, -0.04, boot)]), figMat);
    leg.castShadow = true;
    pivot.add(leg);
    g.add(pivot);
    return pivot;
  });
  return legs;
}
const markMats = new Map();
function markMat(color) {
  if (!markMats.has(color)) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    g.beginPath(); g.moveTo(8, 12); g.lineTo(56, 12); g.lineTo(32, 54); g.closePath();
    g.fillStyle = '#' + new THREE.Color(color).getHexString(); g.fill();
    g.lineWidth = 7; g.strokeStyle = '#000'; g.stroke(); g.lineWidth = 2.5; g.strokeStyle = '#fff'; g.stroke();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    markMats.set(color, new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false, depthWrite: false, fog: false }));
  }
  return markMats.get(color);
}
export function makeBodyMesh(color, name, cos = null, tint = null) {
  const g = new THREE.Group();
  g.rotation.order = 'YXZ';
  let legs = null, fig = null;
  if (figures.ready) { fig = makeFigure(cos, tint); g.add(fig.root); } else legs = boxBody(g, color);
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.font = '700 34px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.strokeText(name, 128, 32);
  ctx.fillStyle = '#' + new THREE.Color(color).lerp(new THREE.Color(0xffffff), tint != null ? 0.15 : 0.5).getHexString(); ctx.fillText(name, 128, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  tag.scale.set(1.8, 0.45, 1); tag.position.y = fig ? fig.height + (fig.hasHat ? 0.95 : 0.5) : 2.35;
  g.add(tag);
  const mark = new THREE.Sprite(markMat(color)); // team mates carry an arrow above their head that shows through walls
  mark.scale.set(0.62, 0.62, 1); mark.position.y = tag.position.y + 0.5; mark.renderOrder = 11; mark.visible = false;
  g.add(mark);
  const shield = new THREE.Mesh(shieldGeo, shieldMat);
  shield.scale.set(0.95, 1.2, 0.95); shield.position.y = 1.0; shield.visible = false;
  g.add(shield);
  const flash = new THREE.Mesh(shieldGeo, hitFlashMat);
  flash.scale.set(0.6, 1.05, 0.6); flash.position.y = 1.0; flash.visible = false;
  g.add(flash);
  g.visible = false;
  scene.add(g);
  return { group: g, legs, fig, tag, mark, shield, flash };
}
export const BOT_DEFS = [['Kantenkarl', 0xe0705a], ['Voxelvera', 0x5ee0d0], ['Blockbert', 0xf2c14e], ['Quaderquinn', 0xb07cff], ['Würfelwanda', 0xff6fa8], ['Polyphil', 0x7fd35c], ['Pixelpaula', 0x5aa2ff]];
export const BOT_LOOKS = [5, 6, 7, 8, 6, 5, 8].map((m) => [m, -1, -1]); // bots are monsters: the skeleton models that follow the players' skins (see MONSTERS in figures.js)
const PLAYER_COLORS = [0xffffff, 0xff9f43, 0x48dbfb, 0xff6b6b, 0x1dd1a1, 0xf368e0, 0xfeca57, 0x54a0ff];
export function addRemote(id, name) {
  const color = PLAYER_COLORS[(parseInt(id.slice(1), 10) || 0) % PLAYER_COLORS.length];
  const f = makeFighter(id, name, color, 'remote');
  f.mesh = makeBodyMesh(color, name);
  return f;
}
export function removeRemote(f) {
  if (votes.delete(f.id) && authority()) tallyVotes();
  for (const v of vehicles) if (v.gunner === f) v.gunner = null; else if (v.driver === f) { v.driver = null; v.net = null; if (authority() && v.air) destroyVehicle(v, null); }
  scene.remove(f.mesh.group); if (f.mesh.fig) f.mesh.fig.dispose();
  fighters.splice(fighters.indexOf(f), 1);
}
// ---- teams (team deathmatch): fighters wear their team colour; team mates' name tags show through walls
export const TEAM_COL = [0xff6b57, 0x3fd4c2], TEAM_NAME = ['Koralle', 'Mint'];
export const MODES = ['ffa', 'tdm', 'conq', 'ops', 'br'], MODE_NAME = { ffa: 'Jeder gegen jeden', tdm: 'Team-Deathmatch', conq: 'Eroberung', ops: 'Einsatz', br: 'Battle Royale' };
export const tdm = () => gs.gameMode !== 'ffa' && gs.gameMode !== 'br'; // any mode with two teams
// any mode with two teams
export const mate = (a, b) => tdm() && a !== b && a.team === b.team;
export function refreshLooks() {
  for (const id of net.clowns || []) { const f = fighterById(id); if (f && !f.clown) { f.clown = true; f.look = f.lookKey = null; } } // late joiners learn who was caught
  for (const f of fighters) {
    if (!f.mesh) continue;
    const want = tdm() ? TEAM_COL[f.team] : f.color, key = want + '|' + (f.cos || []).join() + '|' + figures.ready + '|' + (story.on ? f.story : '');
    if (f.lookKey !== key) {
      const old = f.mesh.group;
      if (f.mesh.fig) f.mesh.fig.dispose();
      f.mesh = makeBodyMesh(want, (f.clown ? '🤡 ' : '') + f.name, f.cos, story.on ? (f.story === 'foe' ? want : null) : tdm() ? want : null); // in the story only the rank and file wear the team colour
      f.mesh.group.position.copy(old.position); f.mesh.group.rotation.copy(old.rotation); f.mesh.group.visible = old.visible;
      scene.remove(old);
      f.look = want; f.lookKey = key;
    }
    f.mesh.tag.material.depthTest = !mate(f, player);
    f.mesh.tag.renderOrder = mate(f, player) ? 10 : 0;
  }
}
export function assignTeams() { // authority only: people keep their side, newcomers and bots even the teams out
  if (story.on) return storyTeams();
  if (coop.on) { for (const f of fighters) { f.team = 0; f.teamSet = true; } return refreshLooks(); }
  if (!tdm()) return;
  const size = [0, 0];
  for (const f of fighters) if (f.active && f.kind !== 'bot' && f.teamSet) size[f.team]++;
  for (const f of fighters) if (f.active && f.kind !== 'bot' && !f.teamSet) { f.team = size[0] <= size[1] ? 0 : 1; f.teamSet = true; size[f.team]++; }
  for (const f of fighters) if (f.active && f.kind === 'bot') { f.team = size[0] <= size[1] ? 0 : 1; size[f.team]++; }
  while (Math.abs(size[0] - size[1]) > 1) { // too few bots to even it out (somebody left, bots are off): the weakest player of the bigger team changes sides
    const big = size[0] > size[1] ? 0 : 1;
    const mover = fighters.filter((f) => f.active && f.kind !== 'bot' && f.team === big).sort((x, y) => x.score - y.score || y.id.localeCompare(x.id, undefined, { numeric: true }))[0];
    if (!mover) break;
    mover.team = 1 - big; size[big]--; size[1 - big]++;
    const note = `${mover.name} wechselt zum Ausgleich zu Team ${TEAM_NAME[1 - big]}`;
    broadcast({ t: 'note', m: note }); announce(note);
    if (running() && mover.alive) spawn(mover); // straight to the new side
  }
  refreshLooks();
}
export const teamScore = (t) => fighters.reduce((sum, f) => sum + (f.active && f.team === t ? f.score : 0), 0);
