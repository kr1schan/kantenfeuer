// Tanks and planes of the outdoor map.
import * as THREE from 'three';
import { unitBox, mat, groundH, vehicleDefs, boxes, slopeAt, TS } from '../world/world.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { colourBox, TEAM_COL, fighters, mate, r2 } from './fighters.js';
import { V3, clamp, lerp, rand } from '../util.js';
import { player, viewPrev, _o, _d, _b, camera } from '../core.js';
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
// cam: how far behind and how high the chase camera sits; seats 2: a team mate can man the gun
export const VSPEC = { tank: { name: 'Panzer', hp: 700, r: 1.9, h: 2.5, cam: [9.5, 3.8] }, plane: { name: 'Flugzeug', hp: 260, r: 2.4, h: 2.2, cam: [14, 3.4] },
  jeep: { name: 'Jeep', hp: 340, r: 1.5, h: 1.7, cam: [8, 3.4], seats: 2, top: 26, back: 9, acc: 17, turn: 1.9, ram: 120 }, bike: { name: 'Motorrad', hp: 180, r: 0.8, h: 1.3, cam: [6, 2.7], top: 34, back: 6, acc: 22, turn: 2.3, ram: 60 } };
const WHEELED = (v) => v.kind === 'jeep' || v.kind === 'bike';
export const BIG_SHELL = { r: 7, dmg: 170, veh: 150 }, BIG_BOMB = { r: 9.5, dmg: 220, veh: 260 };
export const vehicles = [];
const SHELL_V = 95;
// the vehicle the local player sits in
export const vGroup = new THREE.Group();
export const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));
function vbox(parent, w, h, d, x, y, z, color, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(unitBox, mat(color));
  m.scale.set(w, h, d); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true;
  parent.add(m);
  return m;
}
const vehMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.15, flatShading: true });
const _fm = new THREE.Matrix4(), _fq = new THREE.Quaternion(), _one = new V3(1, 1, 1);
function fuse(parent, keep = null) { // all boxes hanging directly on this part become one mesh
  const list = parent.children.filter((c) => c.isMesh && c !== keep && c.geometry === unitBox);
  if (list.length < 2) return;
  const m = new THREE.Mesh(mergeGeometries(list.map((c) => colourBox(c.scale.x, c.scale.y, c.scale.z, 0, 0, 0, c.material.color).applyMatrix4(_fm.compose(c.position, _fq.setFromEuler(c.rotation), _one)))), vehMat);
  m.castShadow = true;
  for (const c of list) parent.remove(c);
  parent.add(m);
}
const tone2 = (c, k) => new THREE.Color(c).multiplyScalar(k).getHex();
function rider(parent, x, y, z, tc, seated) { // a block figure that shows while somebody sits in an open vehicle
  const d = new THREE.Group();
  d.position.set(x, y, z); d.visible = false; parent.add(d);
  vbox(d, 0.46, 0.56, 0.3, 0, 0.3, 0, 0x2f6f78); vbox(d, 0.34, 0.34, 0.34, 0, 0.78, -0.02, 0xe8c9a0); vbox(d, 0.38, 0.16, 0.4, 0, 0.94, -0.02, tc); vbox(d, 0.36, 0.1, 0.08, 0, 0.8, -0.2, 0x15171c); // torso, head, helmet, goggles
  vbox(d, 0.14, 0.14, 0.5, -0.3, 0.36, -0.24, 0x2f6f78); vbox(d, 0.14, 0.14, 0.5, 0.3, 0.36, -0.24, 0x2f6f78); // arms forward
  if (seated) { vbox(d, 0.18, 0.18, 0.5, -0.13, 0.02, -0.26, 0x23262f); vbox(d, 0.18, 0.18, 0.5, 0.13, 0.02, -0.26, 0x23262f); } else { vbox(d, 0.18, 0.5, 0.2, -0.13, -0.24, 0, 0x23262f); vbox(d, 0.18, 0.5, 0.2, 0.13, -0.24, 0, 0x23262f); }
  return d;
}
const propGeo = new THREE.RingGeometry(0.2, 1.3, 28), propMat = new THREE.MeshBasicMaterial({ color: 0x1a1c22, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false });
function makeVehicle(def, i) {
  const g = new THREE.Group();
  g.rotation.order = 'YXZ';
  const tc = TEAM_COL[def.team], tank = def.kind === 'tank', body = tank ? 0x5f6e4c : def.kind === 'jeep' ? 0xb39a62 : def.kind === 'bike' ? 0x4a4f5c : 0x9aa3b4, camo = tone2(body, 0.72), lite = tone2(body, 1.18), dark = 0x24272d, steel = 0x3a3f48, glass = 0x16304a, lamp = 0xffe9a8;
  const v = { id: 'v' + i, kind: def.kind, team: def.team, spawn: def, pos: new V3(), yaw: 0, pitch: 0, roll: 0, tyaw: 0, gpitch: 0, hp: 0, alive: true, air: false,
    driver: null, gunner: null, dummies: [], mgCd: 0, speed: 0, fireCd: 0, bombCd: 0, respawnT: 0, group: g, net: null, aimP: null, bombP: null, aimOk: false };
  const b = (...a) => vbox(g, ...a);
  if (tank) { // the front is -z
    b(2.5, 0.75, 4.7, 0, 0.72, 0, camo); b(3.0, 0.42, 4.1, 0, 1.28, 0.2, body); // tub and deck
    b(3.0, 0.14, 1.35, 0, 1.2, -2.42, body, -0.5); b(2.5, 0.14, 0.9, 0, 0.62, -2.62, camo, 0.75); // glacis and lower bow plate
    b(3.0, 0.14, 0.9, 0, 1.22, 2.5, body, 0.55); b(2.3, 0.5, 0.3, 0, 0.8, 2.48, dark); // sloped rear and engine grille
    for (const k of [-2, -1, 0, 1, 2]) b(0.34, 0.05, 0.9, k * 0.42, 1.51, 1.55, dark); // louvres
    b(3.0, 0.1, 0.36, 0, 1.52, -1.7, tc); // team band across the deck
    for (const sx of [-1, 1]) {
      b(0.72, 0.62, 4.7, sx * 1.52, 0.42, 0, dark); b(0.72, 0.5, 0.5, sx * 1.52, 0.48, -2.42, dark, Math.PI / 4); b(0.72, 0.5, 0.5, sx * 1.52, 0.48, 2.42, dark, Math.PI / 4); // track with rounded ends
      for (let k = 0; k < 6; k++) b(0.1, 0.52, 0.52, sx * 1.9, 0.42, -2.0 + k * 0.8, k % 5 ? steel : lite, Math.PI / 4); // road wheels
      for (let k = 0; k < 12; k++) b(0.76, 0.06, 0.12, sx * 1.52, 0.76, -2.2 + k * 0.4, steel); // track links
      b(0.86, 0.08, 5.3, sx * 1.52, 0.92, 0, body); b(0.86, 0.08, 0.5, sx * 1.52, 0.8, -2.82, body, -0.6); // fender
      b(0.5, 0.3, 1.1, sx * 1.6, 1.12, 0.9, camo); b(0.52, 0.06, 0.2, sx * 1.6, 1.14, 0.9, dark); // stowage box with strap
      b(0.22, 0.2, 0.12, sx * 1.15, 1.16, -2.86, lamp); b(0.3, 0.26, 0.2, sx * 1.15, 1.16, -2.76, dark); // headlight
      b(0.2, 0.2, 0.7, sx * 1.05, 1.0, 2.75, steel); // exhaust
    }
    b(1.1, 0.12, 0.3, 0, 1.0, -2.95, steel); // tow bar
    v.turret = new THREE.Group(); v.turret.position.y = 1.45; g.add(v.turret);
    const t = (...a) => vbox(v.turret, ...a);
    t(2.1, 0.72, 2.0, 0, 0.4, 0.15, body); t(1.7, 0.6, 1.1, 0, 0.4, 1.5, camo); t(1.75, 0.5, 0.25, 0, 0.42, 2.1, dark); // turret and bustle with a basket
    t(2.1, 0.62, 0.7, 0, 0.36, -1.0, body, 0.42); // sloped front
    for (const sx of [-1, 1]) { t(0.5, 0.66, 1.6, sx * 1.12, 0.38, 0.1, camo, 0, sx * 0.22); t(0.08, 0.3, 1.0, sx * 1.22, 0.46, 1.35, tc); }
    t(0.66, 0.26, 0.66, 0.52, 0.88, 0.35, steel); t(0.5, 0.08, 0.5, 0.52, 1.04, 0.35, dark); t(0.5, 0.2, 0.06, 0.52, 0.9, 0.0, glass); // cupola, hatch, vision slit
    t(0.4, 0.16, 0.5, -0.55, 0.84, 0.2, dark); t(0.05, 1.7, 0.05, -0.85, 1.6, 1.0, dark); t(0.12, 0.12, 0.12, -0.85, 2.48, 1.0, tc); // second hatch, aerial with pennant
    t(0.24, 0.24, 0.9, 0.52, 1.18, -0.2, dark); // machine gun on the cupola
    v.gun = new THREE.Group(); v.gun.position.set(0, 0.4, -0.9); v.turret.add(v.gun);
    const q = (...a) => vbox(v.gun, ...a);
    q(1.0, 0.66, 0.5, 0, 0, -0.35, steel); q(0.4, 0.4, 1.1, 0, 0, -1.0, camo); q(0.24, 0.24, 3.0, 0, 0, -2.2, dark); q(0.36, 0.36, 0.5, 0, 0, -2.3, steel); q(0.46, 0.34, 0.5, 0, 0, -3.7, steel); q(0.5, 0.1, 0.16, 0, 0, -3.7, dark);
  } else if (def.kind === 'jeep') { // open car with a machine gun on the roll bar
    b(1.9, 0.36, 3.7, 0, 0.72, 0, camo); b(1.8, 0.42, 1.2, 0, 1.1, -1.25, body); b(1.8, 0.1, 1.2, 0, 1.33, -1.25, lite, 0.06); b(0.44, 0.03, 1.2, 0, 1.39, -1.25, tc, 0.06); // floor, bonnet, team stripe
    b(1.6, 0.42, 0.1, 0, 1.08, -1.88, dark); for (const k of [-2, -1, 0, 1, 2]) b(0.1, 0.36, 0.04, k * 0.22, 1.08, -1.94, steel); // grille
    b(2.0, 0.16, 0.24, 0, 0.72, -2.0, steel); b(2.0, 0.16, 0.24, 0, 0.72, 2.0, steel); // bumpers
    b(1.7, 0.62, 0.07, 0, 1.68, -0.62, glass, 0.22); b(1.8, 0.07, 0.09, 0, 2.0, -0.55, steel, 0.22); b(1.8, 0.08, 0.1, 0, 1.36, -0.68, steel); // windscreen
    b(1.9, 0.5, 1.5, 0, 1.12, 1.2, body); b(1.7, 0.3, 1.3, 0, 1.24, 1.2, dark); b(1.9, 0.5, 0.1, 0, 1.12, 1.93, camo); // the bed behind the seats
    b(0.82, 0.82, 0.3, 0, 1.18, 2.14, dark); b(0.34, 0.34, 0.32, 0, 1.18, 2.15, lite); // spare wheel
    for (const sx of [-1, 1]) {
      b(0.1, 0.5, 1.1, sx * 0.92, 1.12, -0.1, body); b(0.1, 0.12, 1.1, sx * 0.92, 1.42, -0.1, tc); // door with a team stripe
      b(0.56, 0.12, 0.56, sx * 0.45, 1.0, 0.0, dark); b(0.56, 0.6, 0.12, sx * 0.45, 1.3, 0.3, dark); // seat
      for (const sz of [-1.22, 1.22]) { b(0.36, 0.84, 0.84, sx * 1.02, 0.42, sz, dark, Math.PI / 4); b(0.4, 0.84, 0.84, sx * 1.02, 0.42, sz, dark); b(0.42, 0.34, 0.34, sx * 1.04, 0.42, sz, lite); b(0.5, 0.08, 1.1, sx * 1.02, 0.94, sz, camo); } // wheel, hub, mudguard
      b(0.24, 0.22, 0.1, sx * 0.62, 1.12, -1.95, lamp); b(0.1, 1.1, 0.1, sx * 0.88, 1.75, 0.5, steel); // headlight, roll bar post
      b(0.22, 0.4, 0.36, sx * 1.02, 1.1, 1.5, sx > 0 ? 0x7d2f2a : camo); // jerry can
    }
    b(1.86, 0.1, 0.1, 0, 2.3, 0.5, steel); b(0.3, 0.12, 0.3, 0, 2.36, 0.5, dark); // roll bar and the ring the gun turns on
    v.dummies = [rider(g, -0.45, 1.06, 0.05, tc, true), rider(g, 0, 1.4, 1.1, tc, false)];
    v.turret = new THREE.Group(); v.turret.position.set(0, 2.45, 0.5); g.add(v.turret);
    vbox(v.turret, 0.12, 0.2, 0.12, 0, 0, 0, steel); vbox(v.turret, 0.1, 0.1, 0.1, 0, -0.1, 0, dark);
    v.gun = new THREE.Group(); v.gun.position.set(0, 0.16, 0); v.turret.add(v.gun);
    const q = (...a) => vbox(v.gun, ...a);
    q(0.16, 0.2, 0.8, 0, 0, -0.2, dark); q(0.08, 0.08, 0.9, 0, 0.02, -1.0, steel); q(0.12, 0.12, 0.2, 0, 0.02, -1.4, dark); q(0.7, 0.46, 0.05, 0, 0.04, -0.5, camo); q(0.24, 0.24, 0.3, 0.22, -0.06, -0.2, 0x3f5a3a);
    q(0.4, 0.06, 0.06, 0, -0.04, 0.26, steel); q(0.06, 0.16, 0.06, 0.2, -0.06, 0.26, dark); q(0.06, 0.16, 0.06, -0.2, -0.06, 0.26, dark);
  } else if (def.kind === 'bike') { // fast, bare, one rider
    b(0.2, 0.78, 0.78, 0, 0.39, -1.0, dark, Math.PI / 4); b(0.22, 0.78, 0.78, 0, 0.39, -1.0, dark); b(0.26, 0.3, 0.3, 0, 0.39, -1.0, lite);
    b(0.24, 0.8, 0.8, 0, 0.4, 0.95, dark, Math.PI / 4); b(0.26, 0.8, 0.8, 0, 0.4, 0.95, dark); b(0.3, 0.3, 0.3, 0, 0.4, 0.95, lite); // wheels
    b(0.2, 0.2, 1.5, 0, 0.7, 0, body); b(0.36, 0.4, 0.5, 0, 0.6, 0.02, steel); b(0.42, 0.14, 0.3, 0, 0.5, 0.02, dark); // frame and engine
    b(0.4, 0.32, 0.66, 0, 1.0, -0.22, tc); b(0.42, 0.1, 0.4, 0, 1.14, -0.2, lite); b(0.34, 0.14, 0.76, 0, 1.0, 0.5, dark); b(0.3, 0.2, 0.2, 0, 1.08, 0.9, dark); // tank and seat
    for (const sx of [-1, 1]) { b(0.07, 1.0, 0.07, sx * 0.15, 0.86, -0.82, steel, -0.42); b(0.1, 0.1, 1.0, sx * 0.2, 0.46, 0.62, steel, 0.12); b(0.14, 0.14, 0.26, sx * 0.2, 0.52, 1.14, dark, 0.12); b(0.1, 0.08, 0.22, sx * 0.44, 1.36, -0.52, dark); } // fork, exhaust, grips
    b(0.86, 0.07, 0.07, 0, 1.36, -0.6, steel); b(0.28, 0.26, 0.18, 0, 1.16, -0.82, dark); b(0.2, 0.18, 0.06, 0, 1.16, -0.92, lamp); // handlebar, headlight
    b(0.3, 0.06, 0.6, 0, 0.84, -1.0, body); b(0.32, 0.06, 0.6, 0, 0.86, 1.0, body, -0.25); b(0.26, 0.2, 0.04, 0, 0.8, 1.34, tc); // mudguards, plate
    v.dummies = [rider(g, 0, 1.08, 0.4, tc, true)];
  } else { // the nose is -z
    b(1.0, 1.05, 3.3, 0, 1.3, -0.2, body); b(0.92, 0.3, 3.3, 0, 0.74, -0.2, camo); // fuselage with a darker belly
    b(0.94, 0.94, 0.9, 0, 1.3, -2.2, lite); b(0.8, 0.8, 0.26, 0, 1.3, -2.74, dark); b(1.02, 0.2, 0.9, 0, 1.3, -2.2, tc); // cowling, intake, nose band
    b(0.8, 0.84, 1.5, 0, 1.36, 2.1, body); b(0.56, 0.6, 1.3, 0, 1.44, 3.3, camo); // tail boom, tapering
    b(0.72, 0.42, 1.2, 0, 2.0, -0.3, glass); b(0.76, 0.06, 1.26, 0, 2.22, -0.3, steel); b(0.76, 0.42, 0.06, 0, 2.0, 0.0, steel); b(0.72, 0.5, 0.08, 0, 1.96, -0.98, glass, -0.6); b(0.7, 0.36, 0.7, 0, 1.96, 0.6, body, 0.35); // canopy, frame, windscreen, spine
    for (const sx of [-1, 1]) {
      b(4.3, 0.14, 1.7, sx * 2.6, 1.18, -0.5, body, 0, 0, sx * 0.07); b(4.3, 0.15, 0.3, sx * 2.6, 1.18, -1.3, lite, 0, 0, sx * 0.07); // wing with a slight dihedral
      b(0.6, 0.16, 1.5, sx * 4.5, 1.32, -0.45, tc, 0, 0, sx * 0.07); b(0.9, 0.02, 0.9, sx * 3.0, 1.29, -0.4, tc, 0, 0, sx * 0.07); b(0.4, 0.03, 0.4, sx * 3.0, 1.3, -0.4, 0xf4f1e8, 0, 0, sx * 0.07); // wing tip, square badge
      b(0.12, 0.12, 1.1, sx * 1.7, 1.2, -1.6, dark); b(0.12, 0.12, 1.1, sx * 2.1, 1.22, -1.5, dark); // guns
      b(0.14, 0.75, 0.14, sx * 1.25, 0.72, -0.7, steel, 0, 0, sx * -0.12); b(0.2, 0.5, 0.5, sx * 1.34, 0.25, -0.7, dark); b(0.3, 0.3, 0.6, sx * 1.3, 0.62, -0.6, camo); // undercarriage
      b(1.5, 0.12, 0.85, sx * 0.9, 1.5, 3.4, body); b(0.3, 0.13, 0.8, sx * 1.6, 1.5, 3.42, tc); // tailplane
    }
    b(0.12, 1.25, 1.0, 0, 2.2, 3.4, body); b(0.13, 0.9, 0.36, 0, 2.3, 3.78, tc); b(0.12, 0.5, 0.6, 0, 1.75, 2.75, body, -0.7); // fin, rudder, fillet
    b(0.1, 0.3, 0.2, 0, 0.92, 3.6, steel); b(0.12, 0.26, 0.26, 0, 0.76, 3.7, dark); // tail wheel
    b(0.34, 0.34, 1.1, 0, 0.5, 0.1, dark); b(0.5, 0.06, 0.3, 0, 0.5, 0.6, steel); b(0.06, 0.5, 0.3, 0, 0.5, 0.6, steel); // the bomb under the belly
    b(0.2, 0.2, 0.5, 0.56, 1.05, -1.4, steel); b(0.2, 0.2, 0.5, -0.56, 1.05, -1.4, steel); // exhaust stubs
    v.prop = new THREE.Group(); v.prop.position.set(0, 1.3, -2.95); g.add(v.prop);
    vbox(v.prop, 2.5, 0.2, 0.06, 0, 0, 0, dark); vbox(v.prop, 0.2, 2.5, 0.06, 0, 0, 0, dark); vbox(v.prop, 0.34, 0.34, 0.4, 0, 0, -0.1, tc);
    fuse(v.prop);
    v.propDisc = new THREE.Mesh(propGeo, propMat); v.propDisc.position.set(0, 1.3, -3.02); v.propDisc.visible = false; g.add(v.propDisc); // at speed the blades blur into a disc
  }
  fuse(g); if (v.turret) { fuse(v.turret); fuse(v.gun); }
  for (const d of v.dummies) fuse(d);
  vGroup.add(g);
  resetVehicle(v);
  return v;
}
function resetVehicle(v) {
  const d = v.spawn;
  v.pos.set(d.x, groundH(d.x, d.z), d.z);
  v.yaw = v.tyaw = d.yaw; v.pitch = v.roll = v.gpitch = 0;
  v.hp = VSPEC[v.kind].hp; v.alive = true; v.air = false; v.speed = 0; v.driver = v.gunner = null; v.net = null;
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
export function startDriving(v, gunner = false) {
  gs.driving = v; gs.gunner = gunner;
  player.yaw = gunner ? v.yaw : v.kind === 'tank' ? v.tyaw : v.yaw; gs.pitch = v.kind === 'tank' ? -0.1 : 0;
  player.crouch = false; input.fire = input.ads = false;
  engineSound(!gunner);
  if (gunner) announce('Bordschütze · Maus zielt, Klick feuert');
}
export function stopDriving() { if (gs.driving) engineSound(false); gs.driving = null; gs.gunner = false; }
// may this fighter get in? The wheel first; the gun of a two-seater only next to a team mate
export const freeSeat = (v, f) => (!v.driver && (!v.gunner || mate(f, v.gunner)) ? 1 : VSPEC[v.kind].seats === 2 && !v.gunner && v.driver !== f && mate(f, v.driver) ? 2 : 0);
export function seat(v, f) { // authority
  const k = freeSeat(v, f);
  if (!k) return;
  if (k === 1) v.driver = f; else v.gunner = f;
  f.inVeh = v; f.protectUntil = 0; if (k === 1) v.net = null;
  if (f === player) startDriving(v, k === 2);
}
export function unseat(v, f = v.driver) { // authority
  if (f && v.gunner === f) { v.gunner = null; f.inVeh = null; return; }
  if (f && v.driver !== f) return;
  v.driver = null; v.speed = 0; v.net = null;
  if (f) f.inVeh = null;
  if (v.air) destroyVehicle(v, null); // nobody at the controls
}
export function nearVehicle() {
  let best = null, bd = 5;
  for (const v of vehicles) {
    if (!v.alive || !freeSeat(v, player)) continue;
    const d = Math.hypot(v.pos.x - player.pos.x, v.pos.z - player.pos.z);
    if (d < bd && Math.abs(v.pos.y - player.pos.y) < 4) { bd = d; best = v; }
  }
  return best;
}
export function useVehicle() { // E: get in / get out
  if (!player.alive || gs.state !== 'playing') return;
  if (gs.driving) {
    const v = gs.driving, side = VSPEC[v.kind].r + 1.4, sx = v.pos.x - Math.cos(v.yaw) * side * (gs.gunner ? -1 : 1), sz = v.pos.z + Math.sin(v.yaw) * side * (gs.gunner ? -1 : 1); // the driver steps out on the left, the gunner on the right
    stopDriving(); gs.exitGrace = performance.now() + 1200;
    player.pos.set(sx, Math.max(groundH(sx, sz), v.air ? v.pos.y : 0) + 0.1, sz); player.vel.set(0, 0, 0); viewPrev.copy(player.pos);
    if (gs.mode === 'client') { player.inVeh = null; sendHost({ t: 'exit' }); } else unseat(v, player);
    return;
  }
  const v = nearVehicle();
  if (!v) return;
  if (gs.mode === 'client') sendHost({ t: 'enter', v: v.id }); else seat(v, player);
}
// ---- damage
export function vehicleDamage(v, attacker, dmg) { // authority only
  if (!v.alive || !running() || !(dmg > 0)) return;
  if (attacker && ((v.driver && mate(attacker, v.driver)) || (v.gunner && mate(attacker, v.gunner)))) return;
  v.hp -= dmg;
  if (v.hp <= 0) destroyVehicle(v, attacker);
}
export function destroyVehicle(v, attacker) { // authority only
  if (!v.alive) return;
  const crew = [v.driver, v.gunner].filter(Boolean), m = { t: 'vdes', id: v.id, p: v.pos.toArray().map(r2) };
  v.driver = v.gunner = null; v.respawnT = 22;
  if (story.on && v.team === 1) { story.wrecks++; if (story.wrecks < story.goal && story.m.type === 'wreck') { const note = `Fahrzeug ${story.wrecks} von ${story.goal} zerstört`; announce(note); broadcast({ t: 'note', m: note }); } }
  broadcast(m);
  vdesFx(m);
  for (const d of crew) { d.inVeh = null; d.protectUntil = 0; damage(d, attacker && !mate(attacker, d) ? attacker : d, 9999, false); } // whoever sat in it goes down with it
}
export function vdesFx(m) {
  const v = vehicles.find((x) => x.id === m.id);
  if (!v) return;
  v.alive = false; v.hp = 0; v.group.visible = false;
  if (v === gs.driving) stopDriving();
  const p = new V3().fromArray(m.p);
  addChunks(_o.set(p.x - 1.5, p.y + 0.3, p.z - 1.5), _d.set(p.x + 1.5, p.y + 2.2, p.z + 1.5), v.kind === 'tank' ? 0x5f6e4c : v.kind === 'jeep' ? 0xb39a62 : v.kind === 'bike' ? 0x4a4f5c : 0x8a94a6, v.kind === 'bike' ? 10 : 26, 1.8, v.kind === 'bike' ? 0.3 : 0.5);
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
      if (b.hp > 0 && !b.solid && v.kind === 'tank' && Math.abs(v.speed) > 1) hitBox(i, 26); // a tank pushes through walls
    }
  }
  for (const o of vehicles) { // other vehicles
    if (o === v || !o.alive || o.air !== v.air) continue;
    if (Math.hypot(o.pos.x - x, o.pos.z - z) < r + VSPEC[o.kind].r * 0.8 && Math.abs(o.pos.y - v.pos.y) < 3) block = true;
  }
  return block;
}
// a burst from a vehicle's machine gun: the shooter's machine decides what it hits
function strafe(v, from, dir, spread, dmg, fat) {
  _d.copy(dir); _d.x += rand(-spread, spread); _d.y += rand(-spread, spread); _d.z += rand(-spread, spread); _d.normalize();
  let best = rayWorld(from, _d), victim = null, hv = null;
  const wall = gs.rayHitBox;
  for (const f of fighters) {
    if (f === player || !f.alive || !f.active || f.inVeh) continue;
    const t = rayBox(from, _d, f.pos.x - fat, f.pos.y - 0.3, f.pos.z - fat, f.pos.x + fat, f.pos.y + 2.2, f.pos.z + fat);
    if (t < best) { best = t; victim = f; }
  }
  for (const o of vehicles) { if (o === v || !o.alive) continue; const t = vehBox(from, _d, o); if (t < best) { best = t; hv = o; victim = null; } }
  const end = from.clone().addScaledVector(_d, Math.min(best, 260));
  addTracer(from, end, 0xffe9a8, 0.1, 0.05);
  muzzleLight(from, false);
  sfxShot(0.3, 0.8);
  if (hv) { addSparks(end, 0xffd9a0, 5, 2); if (hv.kind !== 'tank') { vehHit(hv, dmg * 0.85); hitFeedback(dmg, false); } }
  else if (victim) { addSparks(end, victim.color, 4); if (!immune(victim)) { hitFeedback(dmg, false); dealDamage(victim, dmg, false, ''); } }
  else if (best < 260) { addSparks(end, 0xffd9a0, 3); addDecal(end, wall, rand(0.15, 0.25)); hitBox(wall, dmg, end); }
}
// the jeep's gun points wherever its gunner looks (the driver's own view while the second seat is empty)
function mountedGun(v, dt) {
  v.mgCd -= dt;
  const cp = Math.cos(gs.pitch), look = new V3(-Math.sin(player.yaw) * cp, Math.sin(gs.pitch), -Math.cos(player.yaw) * cp), from = camera.position.clone().addScaledVector(look, VSPEC[v.kind].cam[0] + 1.5);
  let reach = Math.min(rayWorld(from, look), 200);
  for (const f of fighters) if (f !== player && f.alive && f.active && !f.inVeh) reach = Math.min(reach, rayBox(from, look, f.pos.x - 0.6, f.pos.y, f.pos.z - 0.6, f.pos.x + 0.6, f.pos.y + 1.9, f.pos.z + 0.6));
  for (const o of vehicles) if (o !== v && o.alive) reach = Math.min(reach, vehBox(from, look, o));
  const mz = new V3(v.pos.x, v.pos.y + 2.6, v.pos.z), d = from.addScaledVector(look, reach).sub(mz).normalize();
  v.tyaw = Math.atan2(-d.x, -d.z); v.gpitch = Math.asin(clamp(d.y, -1, 1));
  if (input.fire && v.mgCd <= 0) { v.mgCd = 0.1; strafe(v, mz.addScaledVector(d, 1.5), d, 0.012, 17, 0.55); gs.camShake = Math.min(0.5, gs.camShake + 0.12); }
}
function settle(v) { // the local player sits where the vehicle is
  player.pos.copy(v.pos); player.vel.set(0, 0, 0); player.onGround = true;
  viewPrev.copy(player.pos);
}
export function updateDrive(dt) {
  if (gs.gunner) { mountedGun(gs.driving, dt); settle(gs.driving); return; }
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
    { // the gun is laid on the spot under the crosshair: the turret turns to it and the barrel allows for the drop of the shell
      const cp = Math.cos(gs.pitch), look = new V3(-Math.sin(player.yaw) * cp, Math.sin(gs.pitch), -Math.cos(player.yaw) * cp), from = camera.position.clone().addScaledVector(look, 11);
      let reach = Math.min(rayWorld(from, look), 240);
      for (const o of vehicles) if (o !== v && o.alive) reach = Math.min(reach, vehBox(from, look, o));
      const aim = from.addScaledVector(look, reach), px = v.pos.x, py = v.pos.y + 1.9, pz = v.pos.z, flat = Math.max(Math.hypot(aim.x - px, aim.z - pz), 4);
      const drop = (dist) => 2.5 * (dist / SHELL_V) ** 2, wantPitch = clamp(Math.atan2(aim.y - py + drop(flat), flat), -0.16, 0.6);
      v.tyaw += clamp(wrapPi(Math.atan2(px - aim.x, pz - aim.z) - v.tyaw), -2.6 * dt, 2.6 * dt);
      v.gpitch += clamp(wantPitch - v.gpitch, -1.6 * dt, 1.6 * dt);
      const c = Math.cos(v.gpitch), dist = Math.hypot(flat, aim.y - py); // where the shell will be at that range: the second marker on the screen
      v.aimP = (v.aimP || new V3()).set(px - Math.sin(v.tyaw) * c * dist, py + Math.sin(v.gpitch) * dist - drop(dist), pz - Math.cos(v.tyaw) * c * dist);
      v.aimOk = v.aimP.distanceTo(aim) < Math.max(1.2, dist * 0.02);
      v.bombP = null;
    }
    if (input.fire && v.fireCd <= 0) {
      v.fireCd = 2.8;
      const c = Math.cos(v.gpitch), dir = new V3(-Math.sin(v.tyaw) * c, Math.sin(v.gpitch), -Math.cos(v.tyaw) * c);
      const muzzle = new V3(v.pos.x, v.pos.y + 1.9, v.pos.z).addScaledVector(dir, 4.2);
      launch('t', muzzle, dir.clone().multiplyScalar(SHELL_V));
      muzzleLight(muzzle, false);
      dustBurst(muzzle.x, muzzle.y, muzzle.z, 6, 0.6, 1.6, 0x8a8478, 0.45, 1.2);
      sfxBoom(0.55); gs.camShake = Math.min(1.8, gs.camShake + 0.7);
    }
  } else if (WHEELED(v)) {
    const S = VSPEC[v.kind], bike = v.kind === 'bike';
    v.speed += clamp((th > 0 ? S.top : th < 0 ? -S.back : 0) - v.speed, -(th < 0 && v.speed > 0 ? S.acc * 2.2 : th === 0 ? S.acc * 0.5 : S.acc) * dt, S.acc * dt);
    const grip = clamp(Math.abs(v.speed) / 5, 0, 1) * (v.speed < 0 ? -1 : 1), turn = st * S.turn * grip * (1 - Math.abs(v.speed) / S.top * 0.45);
    v.yaw -= turn * dt;
    fx = -Math.sin(v.yaw); fz = -Math.cos(v.yaw);
    const nx = v.pos.x + fx * v.speed * dt, nz = v.pos.z + fz * v.speed * dt;
    const steep = slopeAt(nx, nz) > 1.05 && groundH(nx, nz) > v.pos.y + 0.02;
    if (!steep && !vehicleBlocked(v, nx, nz, S.r * 0.75, 1.2)) { v.pos.x = nx; v.pos.z = nz; }
    else { if (Math.abs(v.speed) > 14) { vehHit(v, Math.abs(v.speed) * 1.5); gs.camShake = Math.min(1.5, gs.camShake + 0.8); } v.speed *= -0.25; } // a crash at speed costs armour
    v.speed *= 1 - clamp(slopeAt(v.pos.x, v.pos.z) - 0.5, 0, 0.5) * dt; // climbing costs speed
    v.pos.y = lerp(v.pos.y, groundH(v.pos.x, v.pos.z), 1 - Math.exp(-16 * dt));
    const k = 1 - Math.exp(-9 * dt), L = bike ? 1 : 1.3;
    v.pitch = lerp(v.pitch, Math.atan2(groundH(v.pos.x + fx * L, v.pos.z + fz * L) - groundH(v.pos.x - fx * L, v.pos.z - fz * L), L * 2), k);
    v.roll = lerp(v.roll, bike ? turn * 0.3 : Math.atan2(groundH(v.pos.x - fz, v.pos.z + fx) - groundH(v.pos.x + fz, v.pos.z - fx), 2) + turn * 0.03, k); // a bike leans into the bend
    if (Math.abs(v.speed) > 6) for (const f of fighters) {
      if (f === player || !f.alive || !f.active || f.inVeh || immune(f) || mate(player, f) || performance.now() < (f.runT || 0)) continue;
      if (Math.hypot(f.pos.x - v.pos.x, f.pos.z - v.pos.z) < S.r + 0.3 && Math.abs(f.pos.y - v.pos.y) < 2) { f.runT = performance.now() + 700; hitFeedback(S.ram, false); dealDamage(f, S.ram, false, 'tank'); v.speed *= 0.8; }
    }
    if (Math.abs(v.speed) > 8 && Math.random() < dt * 14) dustBurst(v.pos.x - fx * 1.4, v.pos.y + 0.2, v.pos.z - fz * 1.4, 1, 0.4, 0.8, 0xb8a890, 0.3, 0.7);
    v.aimP = v.bombP = null;
    if (v.kind === 'jeep' && !v.gunner) mountedGun(v, dt); else v.tyaw = v.yaw;
  } else if (!v.air) { // plane on the ground: roll, steer, take off at speed
    v.speed += clamp((th > 0 ? 38 : 0) - v.speed, -(th < 0 ? 16 : 5) * dt, 11 * dt);
    v.yaw -= st * 0.9 * dt * Math.min(1, v.speed / 5);
    fx = -Math.sin(v.yaw); fz = -Math.cos(v.yaw);
    const nx = v.pos.x + fx * v.speed * dt, nz = v.pos.z + fz * v.speed * dt;
    if (vehicleBlocked(v, nx, nz, 1.4, 2) || slopeAt(nx, nz) > 0.7) { if (v.speed > 14) return vehHit(v, 99999); v.speed = 0; } else { v.pos.x = nx; v.pos.z = nz; }
    v.pos.y = groundH(v.pos.x, v.pos.z); v.pitch = lerp(v.pitch, 0, 0.2); v.roll = 0; v.aimP = v.bombP = null;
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
    { // two markers for the pilot: where the guns point, and where a bomb released now would come down
      const ahead = new V3(v.pos.x, v.pos.y + 1.2, v.pos.z).addScaledVector(dir, 3.4);
      v.aimP = (v.aimP || new V3()).copy(ahead).addScaledVector(dir, Math.min(rayWorld(ahead, dir), 170));
      v.aimOk = false;
      const bp = v.bombP || (v.bombP = new V3()), k = v.speed * 0.22;
      bp.set(v.pos.x, v.pos.y - 0.6, v.pos.z);
      for (let vy = -16, n = 0; n < 150 && bp.y > groundH(bp.x, bp.z); n++) { vy -= 20 * 0.08; bp.x += dir.x * k * 0.08; bp.z += dir.z * k * 0.08; bp.y += vy * 0.08; }
      bp.y = groundH(bp.x, bp.z);
    }
    if (input.fire && v.fireCd <= 0) { v.fireCd = 0.085; strafe(v, new V3(v.pos.x, v.pos.y + 1.2, v.pos.z).addScaledVector(dir, 3.4), dir, 0.012, 26, 0.85); } // machine guns: generous, hitting a runner from a plane is hard enough
    if ((input.ads || held('jump')) && v.bombCd <= 0) { // bomb
      v.bombCd = 2.2;
      launch('b', new V3(v.pos.x, v.pos.y - 0.6, v.pos.z), dir.clone().multiplyScalar(v.speed * 0.22).setY(-16)); // bombs drop: they keep only a little of the plane's speed
      tone(900, 500, 0.12, 0.2, 'triangle');
    }
  }
  settle(v);
  if (engine) engine.osc.frequency.setTargetAtTime(v.kind === 'tank' ? 42 + Math.abs(v.speed) * 4 : v.kind === 'bike' ? 90 + Math.abs(v.speed) * 5 : 60 + Math.abs(v.speed) * 2.6, gs.actx.currentTime, 0.05);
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
    if (v !== gs.driving || gs.gunner) {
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
    if (v.prop) { const fast = !!v.driver && (v.air || Math.abs(v.speed) > 4); if (v.driver) v.prop.rotation.z += dt * 40; v.propDisc.visible = fast; v.prop.visible = !fast || Math.sin(v.prop.rotation.z * 3) > 0.6; } // a blade flashes through the disc now and then
    if (v.kind === 'jeep') { const g = v.gunner || v.driver; if (g && g !== player) { v.tyaw = g.yaw; v.gpitch = g.pitch || 0; } else if (!g) { v.tyaw = v.yaw; v.gpitch = 0; } v.turret.rotation.y = v.tyaw - v.yaw; v.gun.rotation.x = v.gpitch - v.pitch; }
    if (v.dummies[0]) v.dummies[0].visible = !!v.driver;
    if (v.dummies[1]) v.dummies[1].visible = !!v.gunner;
    if (v.dummies[1]) v.dummies[1].rotation.y = v.tyaw - v.yaw;
    if (v !== gs.driving || gs.gunner) v.aimP = v.bombP = null;
  }
}
export const vehState = (v) => [r2(v.pos.x), r2(v.pos.y), r2(v.pos.z), r2(v.yaw), r2(v.pitch), r2(v.roll), r2(v.tyaw), r2(v.gpitch)];
