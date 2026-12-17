// Weapons, projectiles, explosions and the first-person weapon models.
import { perk } from '../shop.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { player, ammo, mags, _d, camera, _a, _b, _o, knifeMats, nadeMats, boomLights, guns } from '../core.js';
import { tal, reloadK, endProtection, stat, recoilK, authority, leg, net, confetti, broadcast, sendHost, damage, damageNumber, honk, killKind, spatial, fighterById } from './session.js';
import { input } from '../ui/input.js';
import { tone, noiseBurst, sfxShot, sfxWhoosh, sfxBoom } from '../fx/audio.js';
import { refreshWeaponHud } from '../ui/hud.js';
import { tac, hasItem } from '../modes/tactical.js';
import { addStreak } from '../fx/extras.js';
import { muzzleLight, dustBurst, addTracer, addSparks, addDecal, ejectCasing, addPuff, smokeCloud, flashBang, addHeat, addEmber } from '../fx/effects.js';
import { lerp, rand, clamp, $, V3 } from '../util.js';
import { rayWorld, rayFighter, _lo } from '../world/physics.js';
import { fighters, r2, mate } from './fighters.js';
import { vehicles, vehBox, vehHit, vehHitBy, BIG_SHELL, BIG_BOMB } from './vehicles.js';
import { noteHit } from '../net/multiplayer.js';
import { hitBox } from './loot.js';
import { scene, uTime } from '../render/renderer.js';
import { groundH, boxes } from '../world/world.js';
import { gs } from '../state.js';

export const WEAPONS = [
  { name: 'VK-7 Sturmgewehr', short: 'VK-7', mag: 30, move: 1, dmg: 19, headMult: 1.7, rpm: 620, auto: true, spread: 0.014, adsSpread: 0.003, recoil: 0.011, reload: 1.5, adsFov: 58, pellets: 1, pitch: 1 },
  { name: 'Longbow Präzisionsgewehr', short: 'Longbow', mag: 5, move: 0.9, dmg: 85, headMult: 3.2, rpm: 48, auto: false, spread: 0.07, adsSpread: 0, recoil: 0.05, reload: 2.6, adsFov: 22, pellets: 1, scope: true, pitch: 0.65 },
  { name: 'Brecher Schrotflinte', short: 'Brecher', mag: 6, move: 0.95, dmg: 13, headMult: 1.5, rpm: 78, auto: false, spread: 0.075, adsSpread: 0.06, recoil: 0.055, reload: 2.3, adsFov: 70, pellets: 9, falloff: true, pitch: 0.8 },
  { name: 'Wurfmesser · Rechtsklick wirft', short: 'Messer', mag: 1, move: 1.12, melee: true, reload: 3.2, spread: 0, adsSpread: 0, adsFov: 88 },
  { name: 'Rumms · Raketenwerfer', short: 'Rumms', mag: 1, move: 0.76, rocket: true, rpm: 60, auto: false, spread: 0.004, adsSpread: 0, recoil: 0.07, reload: 3.4, adsFov: 62, pellets: 1, pitch: 0.5 },
  { name: 'P9 Pistole', short: 'P9', mag: 12, move: 1.08, dmg: 28, headMult: 1.8, rpm: 340, auto: false, spread: 0.012, adsSpread: 0.004, recoil: 0.02, reload: 1.2, adsFov: 68, pellets: 1, pitch: 1.3 },
  { name: 'Wespe Maschinenpistole', short: 'Wespe', mag: 32, move: 1.05, dmg: 15, headMult: 1.6, rpm: 820, auto: true, spread: 0.02, adsSpread: 0.008, recoil: 0.008, reload: 1.4, adsFov: 64, pellets: 1, pitch: 1.2 },
  // ---- the arcade arsenal: toys with a bang. fx: how a shot looks and sounds; proj: fires something that flies; punt: shoves whoever is hit
  { name: 'Tackermat 3000 · Dauerfeuer', short: 'Tacker', mag: 50, move: 1.05, dmg: 13, headMult: 1.4, rpm: 780, auto: true, spread: 0.02, adsSpread: 0.008, recoil: 0.006, reload: 1.3, adsFov: 62, pellets: 1, pitch: 1.6, fx: 'nail' },
  { name: 'Blubber · Seifenblasen mit Wumms', short: 'Blubber', mag: 24, move: 1.02, proj: 'p', projSpeed: 30, rpm: 400, auto: true, spread: 0.012, adsSpread: 0.006, recoil: 0.004, reload: 1.6, adsFov: 66, pellets: 1 },
  { name: 'Popcorn-Flinte · pustet Gegner weg', short: 'Popcorn', mag: 5, move: 1, dmg: 10, headMult: 1.3, rpm: 85, auto: false, spread: 0.085, adsSpread: 0.07, recoil: 0.06, reload: 2.0, adsFov: 72, pellets: 12, falloff: true, pitch: 0.9, fx: 'pop', punt: 10 },
  { name: 'Flummi-Werfer · hüpft, dann knallt’s', short: 'Flummi', mag: 4, move: 0.95, proj: 'u', projSpeed: 25, rpm: 110, auto: false, spread: 0, adsSpread: 0, recoil: 0.03, reload: 2.4, adsFov: 70, pellets: 1 },
  { name: 'Zitteraal · halten lädt auf', short: 'Zitteraal', mag: 4, move: 0.95, dmg: 50, headMult: 1.6, rpm: 70, auto: false, spread: 0.004, adsSpread: 0, recoil: 0.05, reload: 2.4, adsFov: 40, pellets: 1, pitch: 0.5, charge: 0.9, chargeMult: 2.6, fx: 'zap', punt: 5 },
  { name: 'Weitspucker · Kirschkern mit Zielfernrohr', short: 'Weitspucker', mag: 5, move: 0.92, dmg: 88, headMult: 3, rpm: 50, auto: false, spread: 0.06, adsSpread: 0, recoil: 0.045, reload: 2.4, adsFov: 20, pellets: 1, scope: true, pitch: 0.7, punt: 4 },
];
export const ARCADE_SLOTS = [8, 9, 10, 11, 12, 13, 4, 3]; // what everybody carries under arcade rules
// what everybody carries under arcade rules
export const WEAPONS_SOBER = [
  { name: 'Donner Revolver · halten lädt auf', short: 'Donner', mag: 6, move: 1.06, dmg: 40, headMult: 2, rpm: 110, auto: false, spread: 0.018, adsSpread: 0.005, recoil: 0.04, reload: 2.2, adsFov: 66, pellets: 1, pitch: 0.75, charge: 1.1, chargeMult: 2.4 },
];
let nadeRegen = 0, vmSlash = 0;
export const special = { s: 1, f: 1, sT: 0, fT: 0 }; // smoke (Q) and flash (F): one each, they come back after a while
// smoke (Q) and flash (F): one each, they come back after a while
let switchDur = 0.28;
// revolver charge 0..1
let switchT = 0, flashT = 0, bobT = 0;
const NO_ROT = [0, 0, 0];
let dmgDirT = 0, dmgDirAngle = 0;
export const vmRoot = new THREE.Group();
// ---- first-person weapon models: built from boxes and cylinders, merged per material; magazine and bolt can move
export const GUN_MAT = {};
const B = (w, h, d, x, y, z, m, rx = 0, rz = 0) => ({ m, geo: () => { const g = new THREE.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); return g.translate(x, y, z); } });
const C = (r, len, x, y, z, m, r2 = r) => ({ m, geo: () => new THREE.CylinderGeometry(r2, r, len, 14).rotateX(Math.PI / 2).translate(x, y, z) }); // along the barrel axis; r2 = radius at the muzzle end
// along the barrel axis; r2 = radius at the muzzle end
const row = (n, z0, dz, fn) => Array.from({ length: n }, (_, i) => fn(z0 + i * dz));
export function gunPart(parent, parts) { // one mesh per material
  const by = {};
  for (const p of parts) (by[p.m] ||= []).push(p.geo());
  for (const m in by) parent.add(new THREE.Mesh(mergeGeometries(by[m]), GUN_MAT[m]));
}
// a box stretched from one point to another: forearms
const _zAxis = new THREE.Vector3(0, 0, 1), _q = new THREE.Quaternion();
const limb = (a, b, t, m) => ({ m, geo: () => {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length();
  return new THREE.BoxGeometry(t, t, len).applyQuaternion(_q.setFromUnitVectors(_zAxis, d.normalize())).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
} });
// a gloved fist at (x, y, z) and the forearm that belongs to it: the arm starts inside the fist and leaves the picture at the bottom
const hand = (x, y, z) => [B(0.066, 0.076, 0.09, x, y, z, 'gv'), B(0.072, 0.022, 0.07, x, y + 0.022, z - 0.012, 'kn'), B(0.03, 0.03, 0.06, x - 0.03, y + 0.03, z - 0.03, 'gv')];
const arm = (x, y, z, ex, ey, ez) => {
  const a = [x, y - 0.01, z + 0.02], e = [x + ex, y + ey, z + ez], k = 0.2;
  return [limb(a, e, 0.074, 'sl'), limb([a[0] + ex * 0.06, a[1] + ey * 0.06, a[2] + ez * 0.06], [a[0] + ex * k, a[1] + ey * k, a[2] + ez * k], 0.084, 'cf')];
};
const sleeveR = (x, y, z) => arm(x, y, z, 0.3, -0.16, 0.5);
const sleeveL = (x, y, z) => arm(x, y, z, -0.34, -0.2, 0.46);
export const GUN_SPECS = [
  { // 0 · VK-7 assault rifle
    ads: [0, -0.089, -0.34], muzzle: [0.006, -0.71], bolt: 0.035,
    body: [B(0.056, 0.078, 0.38, 0, 0, -0.02, 'gm'), B(0.034, 0.016, 0.36, 0, 0.046, -0.04, 'st'), ...row(9, -0.2, 0.04, (z) => B(0.036, 0.007, 0.014, 0, 0.057, z, 'st')),
      B(0.062, 0.062, 0.25, 0, -0.002, -0.33, 'po'), B(0.064, 0.012, 0.17, 0, 0.014, -0.33, 'ac'), ...row(4, -0.41, 0.05, (z) => B(0.066, 0.02, 0.018, 0, -0.012, z, 'st')),
      C(0.012, 0.27, 0, 0.006, -0.55, 'st'), C(0.02, 0.07, 0, 0.006, -0.675, 'st'), B(0.03, 0.03, 0.034, 0, 0.03, -0.47, 'st'),
      B(0.008, 0.036, 0.008, 0, 0.071, -0.43, 'st'), B(0.009, 0.03, 0.02, 0.012, 0.07, 0.1, 'st'), B(0.009, 0.03, 0.02, -0.012, 0.07, 0.1, 'st'), B(0.034, 0.012, 0.022, 0, 0.058, 0.1, 'st'),
      B(0.042, 0.115, 0.052, 0, -0.09, 0.11, 'po', 0.25), B(0.01, 0.008, 0.085, 0, -0.046, 0.03, 'st'), B(0.006, 0.03, 0.008, 0, -0.03, 0.05, 'st'),
      B(0.046, 0.066, 0.2, 0, -0.005, 0.27, 'po'), B(0.052, 0.094, 0.022, 0, -0.01, 0.38, 'po'), B(0.036, 0.022, 0.14, 0, 0.036, 0.25, 'po'), B(0.058, 0.013, 0.1, 0, 0.021, 0.1, 'ac'),
      B(0.004, 0.026, 0.065, 0.03, 0.014, 0, 'st')],
    mag: [B(0.04, 0.165, 0.066, 0, -0.115, -0.07, 'po', -0.16), B(0.045, 0.014, 0.072, 0, -0.197, -0.083, 'ac', -0.16)],
    boltParts: [B(0.022, 0.013, 0.032, 0.036, 0.02, -0.05, 'sv')],
    hands: [...hand(0.004, -0.115, 0.125), ...sleeveR(0.004, -0.115, 0.125), ...hand(-0.002, -0.06, -0.3), ...sleeveL(-0.002, -0.06, -0.3)],
  },
  { // 1 · Longbow precision rifle
    ads: [0, -0.12, -0.36], muzzle: [0.01, -0.9], bolt: 0.075,
    body: [B(0.05, 0.07, 0.42, 0, 0, 0, 'gm'), C(0.011, 0.66, 0, 0.01, -0.53, 'st'), B(0.032, 0.032, 0.075, 0, 0.01, -0.87, 'st'), ...row(3, -0.895, 0.022, (z) => B(0.036, 0.008, 0.008, 0, 0.01, z, 'po')),
      B(0.056, 0.05, 0.32, 0, -0.012, -0.3, 'ol'), B(0.012, 0.012, 0.2, 0.022, -0.045, -0.37, 'st'), B(0.012, 0.012, 0.2, -0.022, -0.045, -0.37, 'st'),
      C(0.026, 0.3, 0, 0.092, -0.03, 'st'), C(0.03, 0.075, 0, 0.092, -0.21, 'st', 0.037), C(0.026, 0.065, 0, 0.092, 0.15, 'st', 0.033), C(0.034, 0.004, 0, 0.092, -0.249, 'gl'), C(0.03, 0.004, 0, 0.092, 0.184, 'gl'),
      B(0.024, 0.03, 0.024, 0, 0.128, -0.03, 'st'), B(0.03, 0.024, 0.024, 0.034, 0.092, -0.03, 'st'), B(0.014, 0.05, 0.022, 0, 0.055, -0.12, 'st'), B(0.014, 0.05, 0.022, 0, 0.055, 0.07, 'st'),
      B(0.05, 0.082, 0.3, 0, -0.022, 0.34, 'ol'), B(0.04, 0.03, 0.16, 0, 0.036, 0.31, 'po'), B(0.056, 0.1, 0.022, 0, -0.022, 0.5, 'po'), B(0.042, 0.105, 0.05, 0, -0.088, 0.14, 'ol', 0.3),
      B(0.01, 0.008, 0.08, 0, -0.042, 0.05, 'st'), B(0.006, 0.028, 0.008, 0, -0.028, 0.07, 'st'), B(0.052, 0.012, 0.12, 0, 0.02, 0.2, 'mt')],
    mag: [B(0.04, 0.072, 0.092, 0, -0.068, -0.03, 'po'), B(0.044, 0.012, 0.096, 0, -0.106, -0.03, 'mt')],
    boltParts: [B(0.05, 0.013, 0.013, 0.046, 0.03, 0.1, 'sv'), B(0.02, 0.02, 0.02, 0.078, 0.026, 0.1, 'sv')],
    hands: [...hand(0.004, -0.112, 0.155), ...sleeveR(0.004, -0.112, 0.155), ...hand(-0.002, -0.07, -0.28), ...sleeveL(-0.002, -0.07, -0.28)],
  },
  { // 2 · Brecher shotgun
    ads: [0, -0.064, -0.36], muzzle: [0.022, -0.63], bolt: 0.09,
    body: [B(0.06, 0.088, 0.3, 0, 0, 0.02, 'gm'), C(0.019, 0.5, 0, 0.022, -0.37, 'st'), C(0.016, 0.42, 0, -0.018, -0.33, 'st'), C(0.019, 0.02, 0, -0.018, -0.545, 'sv'),
      B(0.012, 0.006, 0.5, 0, 0.045, -0.37, 'st'), B(0.008, 0.013, 0.008, 0, 0.054, -0.61, 'br'), B(0.022, 0.04, 0.03, 0, 0.002, -0.56, 'st'),
      B(0.05, 0.082, 0.26, 0, -0.026, 0.31, 'wd'), B(0.056, 0.104, 0.022, 0, -0.03, 0.45, 'po'), B(0.042, 0.095, 0.062, 0, -0.072, 0.16, 'wd', 0.5),
      B(0.01, 0.008, 0.085, 0, -0.05, 0.05, 'st'), B(0.006, 0.03, 0.008, 0, -0.034, 0.07, 'st'), B(0.004, 0.03, 0.08, 0.031, 0.01, 0.02, 'st'),
      ...row(3, -0.04, 0.03, (z) => B(0.016, 0.052, 0.016, 0.04, 0.0, z, 'ac')), ...row(3, -0.04, 0.03, (z) => B(0.018, 0.012, 0.018, 0.04, -0.03, z, 'br')), B(0.006, 0.07, 0.1, 0.034, 0, -0.01, 'po')],
    boltParts: [B(0.066, 0.058, 0.17, 0, -0.02, -0.3, 'wd'), ...row(5, -0.36, 0.03, (z) => B(0.068, 0.062, 0.008, 0, -0.02, z, 'po'))], // the pump
    hands: [...hand(0.004, -0.115, 0.17), ...sleeveR(0.004, -0.115, 0.17)], pumpHand: [...hand(-0.002, -0.075, -0.3), ...sleeveL(-0.002, -0.075, -0.3)],
  },
  { // 3 · throwing knife: a broad angular blade in a fist, held up where it can be seen
    ads: [0.25, -0.235, -0.5], hip: [0.25, -0.235, -0.5], rot: [0.5, 0.22, -0.1], muzzle: [0, 0], bolt: 0,
    body: [B(0.01, 0.062, 0.2, 0, 0.012, -0.19, 'sv'), B(0.01, 0.04, 0.09, 0, 0.026, -0.315, 'sv', -0.2), B(0.01, 0.04, 0.1, 0, -0.002, -0.31, 'sv', 0.36), // blade and its point
      B(0.004, 0.014, 0.2, 0, -0.022, -0.19, 'wh'), B(0.004, 0.014, 0.1, 0, -0.016, -0.31, 'wh', 0.36), // the ground edge
      B(0.014, 0.012, 0.15, 0, 0.022, -0.17, 'st'), ...row(4, -0.25, 0.035, (z) => B(0.012, 0.014, 0.014, 0, 0.046, z, 'st')), // fuller and saw back
      B(0.022, 0.11, 0.022, 0, 0.004, -0.082, 'br'), B(0.03, 0.03, 0.03, 0, 0.06, -0.082, 'br'), B(0.03, 0.03, 0.03, 0, -0.052, -0.082, 'br'), // guard
      B(0.032, 0.046, 0.13, 0, 0, -0.005, 'po'), ...row(3, -0.05, 0.03, (z) => B(0.036, 0.05, 0.01, 0, 0, z, 'ac')), B(0.04, 0.056, 0.026, 0, 0, 0.07, 'br'), B(0.016, 0.016, 0.02, 0, 0, 0.09, 'ac')],
    hands: [B(0.066, 0.08, 0.09, 0.004, -0.002, 0, 'gv'), B(0.072, 0.022, 0.07, 0.004, 0.02, -0.008, 'kn'), B(0.03, 0.034, 0.05, -0.03, 0.02, -0.03, 'gv'), ...arm(0.004, -0.005, 0.01, 0.16, -0.3, 0.5)],
  },
  { // 4 · rocket launcher
    ads: [-0.078, -0.118, -0.3], muzzle: [0.02, -0.63], bolt: 0,
    body: [C(0.062, 0.92, 0, 0.02, -0.05, 'ol'), C(0.066, 0.1, 0, 0.02, -0.53, 'st', 0.082), C(0.09, 0.15, 0, 0.02, 0.46, 'st', 0.066), ...row(2, -0.36, 0.52, (z) => C(0.066, 0.03, 0, 0.02, z, 'ac')),
      B(0.042, 0.075, 0.13, 0.078, 0.1, -0.1, 'st'), C(0.016, 0.004, 0.078, 0.108, -0.166, 'gl'), B(0.02, 0.05, 0.03, 0.06, 0.06, -0.1, 'st'),
      B(0.042, 0.115, 0.052, 0, -0.1, -0.12, 'po', 0.22), B(0.036, 0.095, 0.042, 0, -0.092, -0.32, 'po', 0.1), B(0.01, 0.008, 0.09, 0, -0.058, -0.2, 'st'),
      B(0.11, 0.03, 0.17, 0, -0.056, 0.21, 'po'), B(0.016, 0.012, 0.6, 0, 0.088, -0.05, 'st')],
    mag: [C(0.04, 0.11, 0, 0.02, -0.58, 'ac', 0.012), C(0.044, 0.02, 0, 0.02, -0.525, 'sv')], // the loaded rocket peeking out
    hands: [...hand(0.004, -0.125, -0.105), ...sleeveR(0.004, -0.125, -0.105), ...hand(-0.002, -0.118, -0.31), ...sleeveL(-0.002, -0.118, -0.31)],
  },
  { // 5 · P9 pistol
    hip: [0.17, -0.1, -0.46], ads: [0, -0.073, -0.34], muzzle: [0.036, -0.22], bolt: 0.04,
    body: [B(0.03, 0.03, 0.17, 0, 0, -0.09, 'po'), B(0.034, 0.115, 0.052, 0, -0.064, -0.02, 'po', 0.2), ...row(4, -0.1, 0.02, (z) => B(0.036, 0.008, 0.03, 0, z, -0.012 - (z + 0.1) * 0.2, 'st')),
      B(0.01, 0.008, 0.07, 0, -0.022, -0.085, 'po'), B(0.006, 0.026, 0.008, 0, -0.012, -0.07, 'st'), B(0.036, 0.012, 0.056, 0, -0.124, -0.008, 'ac'), B(0.014, 0.012, 0.03, 0, -0.012, -0.16, 'po')],
    boltParts: [B(0.033, 0.04, 0.2, 0, 0.035, -0.1, 'gm'), ...row(5, -0.03, 0.012, (z) => B(0.035, 0.03, 0.005, 0, 0.035, z, 'st')), B(0.008, 0.012, 0.008, 0, 0.06, -0.19, 'sv'), B(0.022, 0.012, 0.008, 0, 0.06, -0.012, 'st'), C(0.008, 0.02, 0, 0.036, -0.205, 'st'), B(0.004, 0.018, 0.05, 0.016, 0.04, -0.1, 'st')],
    hands: [...hand(0.004, -0.07, -0.02), ...sleeveR(0.004, -0.07, -0.02), B(0.05, 0.06, 0.07, -0.03, -0.085, -0.025, 'gv'), ...sleeveL(-0.03, -0.09, 0.0)],
  },
  { // 6 · Wespe submachine gun
    ads: [0, -0.093, -0.34], muzzle: [0.005, -0.38], bolt: 0.03,
    body: [B(0.05, 0.072, 0.29, 0, 0, -0.03, 'gm'), C(0.022, 0.15, 0, 0.005, -0.25, 'st'), ...row(4, -0.3, 0.03, (z) => B(0.048, 0.012, 0.012, 0, 0.005, z, 'po')), C(0.01, 0.06, 0, 0.005, -0.35, 'st'),
      B(0.03, 0.014, 0.2, 0, 0.043, -0.04, 'st'), B(0.032, 0.02, 0.05, 0, 0.06, -0.02, 'st'), B(0.036, 0.04, 0.006, 0, 0.09, -0.02, 'st'), B(0.026, 0.03, 0.004, 0, 0.09, -0.02, 'mt'),
      B(0.04, 0.105, 0.052, 0, -0.088, 0.08, 'po', 0.25), B(0.01, 0.008, 0.08, 0, -0.045, 0.01, 'st'), B(0.006, 0.028, 0.008, 0, -0.03, 0.03, 'st'),
      B(0.008, 0.008, 0.23, 0.026, 0.02, 0.225, 'st'), B(0.008, 0.008, 0.23, -0.026, 0.02, 0.225, 'st'), B(0.064, 0.075, 0.014, 0, 0.0, 0.345, 'po'), B(0.052, 0.012, 0.1, 0, 0.02, 0.05, 'mt')],
    mag: [B(0.03, 0.21, 0.046, 0, -0.142, -0.09, 'po'), B(0.034, 0.012, 0.05, 0, -0.25, -0.09, 'mt')],
    boltParts: [B(0.02, 0.012, 0.03, 0.033, 0.018, -0.08, 'sv')],
    hands: [...hand(0.004, -0.11, 0.095), ...sleeveR(0.004, -0.11, 0.095), ...hand(-0.002, -0.115, -0.09), ...sleeveL(-0.002, -0.115, -0.09)],
  },
  { // 7 · Donner revolver: the cylinder turns and the hammer comes back while it is wound up
    hip: [0.17, -0.1, -0.46], ads: [0, -0.096, -0.34], muzzle: [0.045, -0.33], bolt: 0.022, cyl: [0, 0.036, -0.075],
    body: [B(0.028, 0.014, 0.12, 0, -0.004, -0.075, 'gm'), B(0.022, 0.012, 0.13, 0, 0.078, -0.075, 'gm'), B(0.03, 0.09, 0.03, 0, 0.036, 0.0, 'gm'), B(0.03, 0.09, 0.022, 0, 0.036, -0.135, 'gm'),
      C(0.014, 0.19, 0, 0.046, -0.235, 'st'), B(0.016, 0.022, 0.17, 0, 0.022, -0.225, 'st'), B(0.006, 0.016, 0.014, 0, 0.068, -0.32, 'ac'), C(0.016, 0.012, 0, 0.046, -0.325, 'sv'),
      B(0.007, 0.012, 0.01, 0.009, 0.09, -0.015, 'st'), B(0.007, 0.012, 0.01, -0.009, 0.09, -0.015, 'st'),
      B(0.034, 0.12, 0.05, 0, -0.07, 0.022, 'wd', 0.32), B(0.036, 0.014, 0.05, 0, -0.128, 0.042, 'br', 0.32), B(0.01, 0.008, 0.07, 0, -0.034, -0.07, 'st'), B(0.006, 0.026, 0.008, 0, -0.022, -0.05, 'st')],
    mag: [C(0.031, 0.075, 0, 0, 0, 'sv'), ...Array.from({ length: 6 }, (_, i) => B(0.01, 0.01, 0.05, Math.cos(i * Math.PI / 3) * 0.03, Math.sin(i * Math.PI / 3) * 0.03, -0.01, 'st')), C(0.008, 0.08, 0, 0, 0, 'br')],
    boltParts: [B(0.01, 0.03, 0.012, 0, 0.088, 0.012, 'st', -0.4), B(0.014, 0.008, 0.016, 0, 0.104, 0.02, 'st')],
    hands: [...hand(0.004, -0.075, 0.02), ...sleeveR(0.004, -0.075, 0.02), B(0.05, 0.06, 0.07, -0.03, -0.09, 0.015, 'gv'), ...sleeveL(-0.03, -0.095, 0.04)],
  },
  { // 8 · Tackermat: a yellow office stapler that got out of hand
    ads: [0, -0.085, -0.34], muzzle: [0, -0.43], bolt: 0.03,
    body: [B(0.075, 0.09, 0.34, 0, 0, -0.08, 'ye'), B(0.08, 0.03, 0.12, 0, 0.055, -0.16, 'st'), B(0.05, 0.05, 0.1, 0, -0.005, -0.3, 'st'), C(0.012, 0.07, 0, -0.005, -0.385, 'sv'), ...row(3, -0.18, 0.07, (z) => B(0.078, 0.02, 0.02, 0, 0.012, z, 'po')),
      B(0.042, 0.115, 0.052, 0, -0.09, 0.08, 'po', 0.25), B(0.05, 0.035, 0.16, 0, 0.02, 0.13, 'po'), B(0.01, 0.008, 0.08, 0, -0.048, 0.02, 'st'), B(0.03, 0.03, 0.03, 0, 0.075, 0.06, 'rd')],
    mag: [B(0.03, 0.2, 0.05, 0, -0.13, -0.14, 'sv'), ...row(5, -0.21, 0.035, (y) => B(0.034, 0.008, 0.054, 0, y, -0.14, 'st'))],
    boltParts: [B(0.03, 0.022, 0.06, 0, 0.078, -0.05, 'rd')],
    hands: [...hand(0.004, -0.115, 0.095), ...sleeveR(0.004, -0.115, 0.095), ...hand(-0.002, -0.07, -0.22), ...sleeveL(-0.002, -0.07, -0.22)],
  },
  { // 9 · Blubber: a tank of soapy water over a wide nozzle
    ads: [0, -0.105, -0.34], muzzle: [0, -0.42], bolt: 0.03,
    body: [B(0.06, 0.07, 0.3, 0, 0, -0.05, 'wh'), C(0.052, 0.2, 0, 0.088, -0.02, 'bl'), C(0.055, 0.02, 0, 0.088, -0.125, 'sv'), C(0.055, 0.02, 0, 0.088, 0.085, 'sv'), B(0.02, 0.03, 0.02, 0, 0.045, -0.02, 'sv'),
      C(0.03, 0.16, 0, 0, -0.28, 'wh', 0.05), C(0.056, 0.03, 0, 0, -0.37, 'pk'), B(0.042, 0.115, 0.052, 0, -0.09, 0.08, 'pk', 0.25), B(0.05, 0.05, 0.12, 0, -0.005, 0.15, 'wh'), B(0.01, 0.008, 0.08, 0, -0.045, 0.02, 'st')],
    boltParts: [C(0.022, 0.05, 0.05, 0, 0.12, 'pk')],
    hands: [...hand(0.004, -0.115, 0.095), ...sleeveR(0.004, -0.115, 0.095), ...hand(-0.002, -0.07, -0.2), ...sleeveL(-0.002, -0.07, -0.2)],
  },
  { // 10 · Popcorn-Flinte: striped like the bag, with a funnel in front
    ads: [0, -0.07, -0.36], muzzle: [0.01, -0.6], bolt: 0.08,
    body: [B(0.06, 0.085, 0.28, 0, 0, 0.02, 'rd'), C(0.03, 0.36, 0, 0.01, -0.3, 'wh', 0.036), ...row(4, -0.43, 0.08, (z) => C(0.038, 0.03, 0, 0.01, z, 'rd')), C(0.036, 0.1, 0, 0.01, -0.53, 'ye', 0.078),
      B(0.05, 0.08, 0.24, 0, -0.025, 0.3, 'wd'), B(0.056, 0.1, 0.022, 0, -0.03, 0.43, 'po'), B(0.042, 0.095, 0.06, 0, -0.07, 0.16, 'wd', 0.5), B(0.01, 0.008, 0.085, 0, -0.05, 0.05, 'st'), B(0.064, 0.02, 0.1, 0, 0.05, 0.02, 'ye')],
    boltParts: [B(0.068, 0.052, 0.14, 0, -0.035, -0.26, 'ye'), ...row(3, -0.3, 0.04, (z) => B(0.07, 0.056, 0.008, 0, -0.035, z, 'rd'))],
    hands: [...hand(0.004, -0.115, 0.17), ...sleeveR(0.004, -0.115, 0.17)], pumpHand: [...hand(-0.002, -0.085, -0.26), ...sleeveL(-0.002, -0.085, -0.26)],
  },
  { // 11 · Flummi-Werfer: a fat barrel and a hopper full of rubber balls
    ads: [0, -0.1, -0.34], muzzle: [0.01, -0.5], bolt: 0.04,
    body: [B(0.07, 0.08, 0.3, 0, 0, 0, 'gn'), C(0.055, 0.3, 0, 0.01, -0.3, 'po'), C(0.063, 0.03, 0, 0.01, -0.45, 'ye'), C(0.063, 0.02, 0, 0.01, -0.2, 'ye'), B(0.08, 0.05, 0.14, 0, 0.06, 0.02, 'po'),
      B(0.05, 0.07, 0.2, 0, -0.01, 0.25, 'po'), B(0.042, 0.115, 0.052, 0, -0.09, 0.09, 'po', 0.25), B(0.01, 0.008, 0.08, 0, -0.048, 0.02, 'st')],
    mag: [B(0.044, 0.044, 0.044, -0.014, 0.1, -0.02, 'pk'), B(0.044, 0.044, 0.044, 0.016, 0.1, 0.03, 'ye'), B(0.044, 0.044, 0.044, -0.01, 0.105, 0.075, 'bl'), B(0.044, 0.044, 0.044, 0.012, 0.14, 0.0, 'rd')],
    boltParts: [B(0.02, 0.02, 0.05, 0.045, 0.02, -0.05, 'ye')],
    hands: [...hand(0.004, -0.115, 0.105), ...sleeveR(0.004, -0.115, 0.105), ...hand(-0.002, -0.085, -0.22), ...sleeveL(-0.002, -0.085, -0.22)],
  },
  { // 12 · Zitteraal: two rails, glowing coils and a battery that hums
    ads: [0, -0.105, -0.36], muzzle: [0.02, -0.72], bolt: 0.05,
    body: [B(0.05, 0.07, 0.36, 0, 0, 0, 'gm'), B(0.012, 0.016, 0.5, 0.024, 0.02, -0.43, 'sv'), B(0.012, 0.016, 0.5, -0.024, 0.02, -0.43, 'sv'), ...row(5, -0.62, 0.09, (z) => B(0.074, 0.014, 0.02, 0, 0.02, z, 'bl')),
      C(0.007, 0.5, 0, 0.02, -0.43, 'bl'), B(0.062, 0.06, 0.1, 0, 0.062, 0.02, 'bl'), B(0.066, 0.02, 0.11, 0, 0.1, 0.02, 'st'), B(0.046, 0.07, 0.22, 0, -0.01, 0.28, 'po'), B(0.052, 0.094, 0.022, 0, -0.012, 0.4, 'po'),
      B(0.042, 0.115, 0.052, 0, -0.09, 0.11, 'po', 0.25), B(0.01, 0.008, 0.085, 0, -0.046, 0.03, 'st'), B(0.054, 0.012, 0.1, 0, 0.02, 0.14, 'ye')],
    boltParts: [B(0.022, 0.022, 0.05, 0.036, 0.03, 0.0, 'ye')],
    hands: [...hand(0.004, -0.115, 0.125), ...sleeveR(0.004, -0.115, 0.125), ...hand(-0.002, -0.06, -0.26), ...sleeveL(-0.002, -0.06, -0.26)],
  },
  { // 13 · Weitspucker: a very long pea shooter with a brass telescope and a hopper of cherry stones
    ads: [0, -0.125, -0.36], muzzle: [0.01, -0.95], bolt: 0.07,
    body: [B(0.056, 0.072, 0.4, 0, 0, 0, 'gn'), B(0.03, 0.03, 0.72, 0, 0.01, -0.55, 'wd'), ...row(4, -0.8, 0.17, (z) => B(0.038, 0.038, 0.022, 0, 0.01, z, 'br')), B(0.05, 0.05, 0.06, 0, 0.01, -0.92, 'rd'),
      B(0.06, 0.05, 0.3, 0, -0.014, -0.3, 'wd'), B(0.062, 0.062, 0.32, 0, 0.098, -0.03, 'br'), B(0.08, 0.08, 0.07, 0, 0.098, -0.21, 'br'), B(0.064, 0.064, 0.006, 0, 0.098, -0.247, 'gl'),
      B(0.05, 0.05, 0.06, 0, 0.098, 0.16, 'st'), B(0.04, 0.04, 0.006, 0, 0.098, 0.192, 'gl'), B(0.03, 0.03, 0.03, 0, 0.144, -0.03, 'rd'), B(0.016, 0.05, 0.024, 0, 0.05, -0.13, 'st'), B(0.016, 0.05, 0.024, 0, 0.05, 0.08, 'st'),
      B(0.05, 0.084, 0.3, 0, -0.022, 0.34, 'wd'), B(0.056, 0.1, 0.022, 0, -0.022, 0.5, 'po'), B(0.042, 0.105, 0.05, 0, -0.088, 0.14, 'wd', 0.3), B(0.01, 0.008, 0.08, 0, -0.042, 0.05, 'st'), B(0.006, 0.028, 0.008, 0, -0.028, 0.07, 'st'),
      B(0.054, 0.012, 0.12, 0, 0.022, 0.2, 'ye')],
    mag: [B(0.05, 0.07, 0.09, 0, -0.068, -0.04, 'rd'), B(0.054, 0.012, 0.094, 0, -0.106, -0.04, 'ye'), B(0.02, 0.02, 0.02, 0.012, -0.024, -0.03, 'gn')],
    boltParts: [B(0.05, 0.013, 0.013, 0.046, 0.03, 0.1, 'sv'), B(0.024, 0.024, 0.024, 0.078, 0.026, 0.1, 'rd')],
    hands: [...hand(0.004, -0.112, 0.155), ...sleeveR(0.004, -0.112, 0.155), ...hand(-0.002, -0.075, -0.28), ...sleeveL(-0.002, -0.075, -0.28)],
  },
];
// aiming must leave the middle of the picture free: lower the gun until everything near the line of sight stays under the crosshair
export function sightLine(spec, melee, scope) {
  if (melee || scope) return;
  const M = 0.03, [ax, , az] = spec.ads; // tangent of the free angle under the crosshair
  let y = Infinity;
  for (const key of ['body', 'mag', 'boltParts']) for (const part of spec[key] || []) {
    const g = part.geo(), pos = g.getAttribute('position'), off = key === 'mag' && spec.cyl ? spec.cyl : [0, 0, 0];
    for (let i = 0; i < pos.count; i++) {
      const depth = -(az + pos.getZ(i) + off[2]);
      if (depth > 0.06 && Math.abs(ax + pos.getX(i) + off[0]) < 0.03 + depth * 0.05) y = Math.min(y, -M * depth - pos.getY(i) - off[1]);
    }
    g.dispose();
  }
  if (y < Infinity) spec.ads[1] = y;
}
export const HIP = [0.19, -0.15, -0.52];
const BIG_ROCKET = { r: 5.5, dmg: 150, veh: 230 };
const BUBBLE = { r: 2.4, dmg: 30, veh: 20, box: 40, push: 7, soft: 0x7fe9ff }, FLUMMI = { r: 4.2, dmg: 90, veh: 110, box: 260, push: 13 };
export const flash = new THREE.Group();
export function selectWeapon(i) {
  if (i === gs.cur || !player.alive) return;
  gs.cur = i; switchT = switchDur = tal(1, 2) ? 0.18 : 0.28; gs.reloadT = 0; gs.charge = 0; input.fresh = false;
  tone(500, 300, 0.05, 0.12, 'square');
  refreshWeaponHud();
}
export function startReload() {
  const w = WEAPONS[gs.cur];
  if (w.melee || gs.reloadT > 0 || ammo[gs.cur] >= w.mag || !player.alive) return;
  if (tac() && mags[gs.cur] <= 0) { if (ammo[gs.cur] === 0 && gs.fireCd <= 0) { tone(900, 700, 0.03, 0.12, 'square'); gs.fireCd = 0.3; } return; } // nothing left to load
  gs.reloadT = gs.reloadDur = w.reload * reloadK(); gs.charge = 0;
  tone(320, 200, 0.04, 0.18, 'square'); tone(260, 420, 0.05, 0.18, 'square', gs.reloadDur - 0.2);
}
function fireRocket(w) {
  endProtection(player);
  ammo[gs.cur]--; gs.fireCd = 60 / w.rpm; input.fresh = false; stat.shots++;
  _d.set(0, 0, -1).applyQuaternion(camera.quaternion);
  const muzzle = _a.set(0.2 * (1 - gs.ads), -0.12, -0.9).applyQuaternion(camera.quaternion).add(camera.position).clone();
  launch('r', muzzle, _d.clone().multiplyScalar(52));
  muzzleLight(muzzle, true);
  dustBurst(camera.position.x - _d.x * 0.8, camera.position.y - 0.2, camera.position.z - _d.z * 0.8, 5, 0.3, 1.1, 0x9a9a9a, 0.4, 0.9); // back blast
  gs.recoilPitch += w.recoil * recoilK(); gs.vmKick = 1; flashT = 0.06;
  noiseBurst(0.5, 1400, 300, 0.5); tone(140, 60, 0.3, 0.3, 'sawtooth');
  startReload();
}
// weapons that send something flying: bubbles straight ahead, rubber balls in an arc
function fireProj(w) {
  endProtection(player);
  ammo[gs.cur]--; gs.fireCd = 60 / w.rpm; input.fresh = false; stat.shots++;
  const sp = lerp(w.spread, w.adsSpread, gs.ads), ball = w.proj === 'u';
  _d.set(rand(-sp, sp), rand(-sp, sp) + (ball ? 0.07 : 0), -1).normalize().applyQuaternion(camera.quaternion);
  const muzzle = _a.set(0.16 * (1 - gs.ads), -0.13, -0.6).applyQuaternion(camera.quaternion).add(camera.position).clone();
  if (rayWorld(camera.position, _b.copy(muzzle).sub(camera.position).normalize()) < 0.7) muzzle.copy(camera.position).addScaledVector(_d, 0.3); // never start inside a wall
  launch(w.proj, muzzle, _d.clone().multiplyScalar(w.projSpeed).add(_b.set(player.vel.x * 0.3, 0, player.vel.z * 0.3)));
  player.shotT = gs.now;
  gs.recoilPitch += w.recoil * recoilK(); gs.vmKick = 1;
  if (ball) { tone(160, 520, 0.12, 0.3, 'triangle'); noiseBurst(0.2, 900, 300, 0.1); } else tone(rand(380, 520), rand(900, 1300), 0.07, 0.16, 'sine');
  if (ammo[gs.cur] === 0) startReload();
}
function shove(f, dx, dy, dz, power) { // a bot is thrown through the air (other people move themselves; they only feel their own blasts)
  if (!authority() || f.kind !== 'bot' || !f.alive || f.story === 'boss') return;
  f.vel.x += dx * power; f.vel.z += dz * power; f.vel.y = Math.max(f.vel.y, 0) + Math.max(dy, 0.3) * power * 0.7; f.onGround = false; f.path = null;
}
export const SHOT_FX = { nail: [0xffc070, 0.07, 0.016], pop: [0xfff2b0, 0.09, 0.03], zap: [0x9ff0ff, 0.4, 0.06] }; // tracer colour, life, width
// tracer colour, life, width
function playerShoot(w) {
  if (w.rocket) return fireRocket(w);
  if (w.proj) return fireProj(w);
  endProtection(player);
  ammo[gs.cur]--;
  gs.fireCd = 60 / w.rpm;
  input.fresh = false;
  const moving = Math.hypot(player.vel.x, player.vel.z) > 2.5;
  const ck = w.charge ? gs.charge : 0; // how far the revolver is wound up
  gs.gunHeat = Math.min(1.2, (gs.gunHeat || 0) + (w.auto ? 0.07 : 0.2)); // sustained fire makes the air over the barrel shimmer
  const spread = (lerp(w.spread, w.adsSpread, gs.ads) + (moving && !tal(0, 3) ? 0.008 * (1 - gs.ads * 0.6) : 0) + (player.onGround ? 0 : 0.02)) * (hasItem(player, 1) ? 0.5 : 1) * (tal(0, 1) ? 0.85 : 1) * (leg(0) ? 0.75 : 1) * (1 - ck * 0.6);
  const quiet = hasItem(player, 2) && w.pellets === 1; // no silencer for the shotgun
  const muzzle = _a.set(0.2 * (1 - gs.ads), -0.14, -0.7).applyQuaternion(camera.quaternion).add(camera.position).clone();
  let hitAny = false, headAny = false, totalDmg = 0;
  stat.shots++;
  for (let p = 0; p < w.pellets; p++) {
    const sx = (Math.random() + Math.random() + Math.random() - 1.5) / 1.5 * spread;
    const sy = (Math.random() + Math.random() + Math.random() - 1.5) / 1.5 * spread;
    _d.set(sx, sy, -1).normalize().applyQuaternion(camera.quaternion);
    let best = rayWorld(camera.position, _d), victim = null, zone = 1; // zone: 0 head, 1 torso, 2 legs
    const wallBox = gs.rayHitBox;
    for (const b of fighters) {
      if (b === player || !b.alive || !b.active || b.inVeh) continue;
      const t = rayFighter(camera.position, _d, b); // head, body and legs exactly where the figure shows them
      if (t < best) { best = t; victim = b; zone = gs.hitZone; }
    }
    let hitV = null;
    for (const v of vehicles) { if (!v.alive) continue; const t = vehBox(camera.position, _d, v); if (t < best) { best = t; hitV = v; victim = null; } }
    const head = victim !== null && zone === 0;
    const end = camera.position.clone().addScaledVector(_d, Math.min(best, 220)); // its own vector: the effects below borrow the shared ones
    if (net.clown) confetti(end);
    else if (w.fx) { const x = SHOT_FX[w.fx]; addTracer(muzzle, end, x[0], x[1] * (1 + ck), x[2] * (1 + ck)); if (w.fx === 'zap') { addTracer(muzzle, _o.copy(end).add(_lo.set(rand(-0.3, 0.3), rand(-0.3, 0.3), rand(-0.3, 0.3))), 0xffffff, 0.2, 0.02); addSparks(end, 0x9ff0ff, 8, 2, 1.6); } }
    else if (w.scope) addTracer(muzzle, end, 0xbfe8ff, 0.9, 0.035); else if (ck > 0.6) addTracer(muzzle, end, 0xffb070, 0.5, 0.03); else addTracer(muzzle, end); // the long rifle leaves a lingering trail
    if (p === 0 && !quiet) player.shotT = gs.now; // bots hear it
    if (p === 0 && gs.mode !== 'solo') {
      const m = { t: 'shot', id: player.id, w: gs.cur, q: quiet ? 1 : 0, a: muzzle.toArray().map(r2), b: end.toArray().map(r2) };
      if (gs.mode === 'host') broadcast(m); else sendHost(m);
    }
    if (hitV) { // bullets only hurt planes; on a tank they just spark off the armour
      addSparks(end, 0xffd9a0, 5, 2);
      if (hitV.kind === 'tank') { if (p === 0) tone(2100, 1500, 0.05, 0.12, 'triangle'); } else { vehHit(hitV, w.dmg * 0.6); hitAny = true; totalDmg += w.dmg * 0.6; }
    }
    else if (victim && (immune(victim) || net.clown)) addSparks(end, 0x5ee0d0, 4, 2); // shielded or team mate: no damage
    else if (victim) {
      let dmg = w.dmg * (zone === 0 ? w.headMult : zone === 2 ? 0.55 : 1) * (w.charge ? lerp(1, w.chargeMult, ck) : 1); // head hurts most, legs least
      if (w.falloff) dmg *= clamp(1 - (best - 8) / 26, 0.25, 1);
      addSparks(end, w.fx === 'pop' ? 0xfff2b0 : victim.color, 4);
      if (w.punt) shove(victim, _d.x, _d.y, _d.z, w.punt * (w.charge ? 0.5 + ck : 1 / w.pellets * 3) * clamp(1 - best / 30, 0.2, 1));
      if (gs.mode === 'client') { sendHost({ t: 'hit', v: victim.id, dmg: r2(dmg), head, z: zone }); noteHit(victim, dmg); }
      else damage(victim, player, dmg, head, zone);
      hitAny = true; headAny = headAny || head; totalDmg += dmg;
    } else if (best < 220) { addSparks(end, 0xffd9a0, 3); addDecal(end, wallBox, rand(0.12, 0.2)); hitBox(wallBox, w.falloff ? w.dmg * 0.7 : w.dmg, end); }
  }
  if (hitAny) {
    stat.hits++;
    damageNumber(totalDmg, headAny);
    gs.hitT = Math.max(gs.hitT, 0.18);
    $('hitmarker').classList.toggle('head', headAny);
    tone(headAny ? 1900 : 1250, headAny ? 1900 : 1250, 0.06, 0.22, 'square');
  }
  gs.recoilPitch += w.recoil * recoilK() * (1 + ck);
  player.yaw += rand(-0.35, 0.35) * w.recoil * recoilK();
  gs.vmKick = 1; flashT = w.fx === 'nail' ? 0.02 : 0.045;
  flash.rotation.z = Math.random() * 3; flash.scale.setScalar(rand(0.8, 1.25) * (w.pellets > 1 ? 1.5 : w.scope ? 1.4 : gs.cur === 5 ? 0.7 : 1 + ck * 0.6));
  if (net.clown) honk();
  else if (w.fx === 'pop') { sfxShot(0.4, 0.9); for (let k = 0; k < 6; k++) noiseBurst(0.16, rand(1800, 3200), rand(700, 1200), 0.04 + k * 0.012, 0, 'bandpass'); } // a bag of popcorn going off
  else if (w.fx === 'zap') { noiseBurst(0.4 + ck * 0.2, 5200, 900, 0.28, 0, 'bandpass'); tone(1800 - ck * 600, 120, 0.3, 0.3, 'sawtooth'); }
  else if (w.fx === 'nail') { tone(rand(2100, 2500), 700, 0.035, 0.16, 'square'); noiseBurst(0.22, 3000, 900, 0.04); }
  else sfxShot(quiet ? 0.18 : 0.55 + ck * 0.25, (quiet ? w.pitch * 1.6 : w.pitch) * (1 - ck * 0.3));
  if (!w.charge && !w.fx) ejectCasing();
  muzzleLight(muzzle, true);
  if (ammo[gs.cur] === 0) startReload();
}
// ---- knife, grenades and other thrown things
export const immune = (f) => f.prot || mate(f, player);
export function hitFeedback(dmg, head) {
  stat.hits++;
  damageNumber(dmg, head);
  gs.hitT = Math.max(gs.hitT, 0.18);
  $('hitmarker').classList.toggle('head', head);
  tone(1250, 1250, 0.06, 0.22, 'square');
}
export function dealDamage(victim, dmg, head, kind) { // the local player hurt somebody (possibly themselves)
  if (net.clown && victim !== player) return;
  victim.flashT = 0.09;
  killKind.v = victim.id; killKind.kind = kind; killKind.t = performance.now();
  if (gs.mode === 'client') { sendHost({ t: 'hit', v: victim.id, dmg: r2(dmg), head }); noteHit(victim, dmg); }
  else damage(victim, player, dmg, head);
}
function slash() {
  endProtection(player);
  gs.fireCd = 0.45; input.fresh = false; vmSlash = 1;
  stat.shots++;
  sfxWhoosh(0.25);
  _d.set(0, 0, -1).applyQuaternion(camera.quaternion);
  let best = Math.min(rayWorld(camera.position, _d), 2.8), victim = null;
  for (const b of fighters) {
    if (b === player || !b.alive || !b.active || b.inVeh) continue;
    const t = rayFighter(camera.position, _d, b, 0.25);
    if (t < best) { best = t; victim = b; }
  }
  if (!victim) return;
  addSparks(_b.copy(camera.position).addScaledVector(_d, best), immune(victim) ? 0x5ee0d0 : victim.color, 8, 1.6);
  if (immune(victim)) return;
  hitFeedback(55, false);
  dealDamage(victim, 55, false, 'knife');
}
export function launch(kind, p, v) {
  endProtection(player);
  spawnProj(kind, player, p, v, true);
  if (gs.mode === 'solo') return;
  const m = { t: 'proj', k: kind, id: player.id, p: p.toArray().map(r2), v: v.toArray().map(r2) };
  if (gs.mode === 'host') broadcast(m); else sendHost(m);
}
function throwKnife() {
  ammo[gs.cur] = 0; gs.fireCd = 0.3; vmSlash = 1;
  stat.shots++;
  sfxWhoosh(0.32);
  _d.set(0, 0.035, -1).normalize().applyQuaternion(camera.quaternion);
  launch('k', camera.position.clone().addScaledVector(_d, 0.45), _d.clone().multiplyScalar(38).add(_b.set(player.vel.x * 0.3, 0, player.vel.z * 0.3)));
}
export function throwSpecial(kind) { // 's' smoke, 'f' flash
  if (!player.alive || special[kind] <= 0 || gs.nadeCd > 0 || gs.state !== 'playing') return;
  special[kind]--; special[kind + 'T'] = 20; gs.nadeCd = 0.7;
  sfxWhoosh(0.2);
  _d.set(0, 0.2, -1).normalize().applyQuaternion(camera.quaternion);
  launch(kind, camera.position.clone().addScaledVector(_d, 0.5), _d.clone().multiplyScalar(19).add(_b.set(player.vel.x * 0.5, 0, player.vel.z * 0.5)));
}
export function throwNade() {
  if (!player.alive || gs.nades <= 0 || gs.nadeCd > 0 || gs.state !== 'playing') return;
  if (gs.nades === 2) nadeRegen = 14;
  gs.nades--; gs.nadeCd = 0.7;
  sfxWhoosh(0.2);
  _d.set(0, 0.2, -1).normalize().applyQuaternion(camera.quaternion);
  launch('g', camera.position.clone().addScaledVector(_d, 0.5), _d.clone().multiplyScalar(19).add(_b.set(player.vel.x * 0.5, 0, player.vel.z * 0.5)));
}
export const projs = [];
const smokeLampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.7, 1.8) }), flashLampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 1.4, 1.8) });
const bubbleMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 1.5, 1.8), transparent: true, opacity: 0.55, depthWrite: false }), ballMats = [0xff5fa2, 0xffd23c, 0x49c8ff, 0x7fd35c, 0xff7a59].map((c) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(1.4) }));
let ballNo = 0;
const projGeo = { ball: new THREE.BoxGeometry(0.26, 0.26, 0.26), blade: new THREE.BoxGeometry(0.02, 0.07, 0.34), grip: new THREE.BoxGeometry(0.045, 0.06, 0.16), nade: new THREE.IcosahedronGeometry(0.13, 0), lamp: new THREE.BoxGeometry(0.07, 0.07, 0.07) };
export function spawnProj(kind, owner, p, v, mine) {
  if (projs.length > 40) return;
  const g = new THREE.Group();
  if (kind === 'k') {
    const blade = new THREE.Mesh(projGeo.blade, knifeMats[0]); blade.position.z = 0.15;
    const grip = new THREE.Mesh(projGeo.grip, knifeMats[1]); grip.position.z = -0.1;
    g.add(blade, grip);
  } else if (kind === 'p' || kind === 'u') {
    g.add(new THREE.Mesh(projGeo.ball, kind === 'p' ? bubbleMat : ballMats[(ballNo++) % ballMats.length]));
    if (kind === 'p') g.scale.setScalar(rand(0.75, 1.15));
  } else {
    const lamp = new THREE.Mesh(projGeo.lamp, kind === 's' ? smokeLampMat : kind === 'f' ? flashLampMat : nadeMats[1]); lamp.position.y = 0.13;
    g.add(new THREE.Mesh(projGeo.nade, nadeMats[0]), lamp);
  }
  g.position.copy(p);
  scene.add(g);
  const pr = { mesh: g, pos: p.clone(), vel: v.clone(), stuck: false };
  if ('rtbup'.includes(kind)) addStreak(pr, kind === 'r' || kind === 't', kind === 't' ? 0.2 : kind === 'b' ? 0.3 : 0.13);
  projs.push({ streak: pr.streak, kind, owner, mine, mesh: g, pos: p.clone(), vel: v.clone(), life: { k: 5, g: 2.3, s: 1.5, f: 1.4, t: 5, b: 9, r: 6, p: 2.2, u: 3 }[kind], stuck: false, acc: 0, spin: 0, age: 0, tick: 0, bounces: 0, bx: kind === 'u' ? 0.85 : 0.45, by: kind === 'u' ? 0.8 : 0.38, fr: kind === 'u' ? 0.97 : 0.8 });
}
export function clearProjs() { for (const p of projs) scene.remove(p.mesh); projs.length = 0; }
const NADE_R = 7.5, NR = 0.14;
function nadeBlocked(q) {
  if (gs.mapKind === 'land' && q.y < groundH(q.x, q.z) + NR) return true;
  for (const b of boxes) if (q.x > b.min.x - NR && q.x < b.max.x + NR && q.y > b.min.y - NR && q.y < b.max.y + NR && q.z > b.min.z - NR && q.z < b.max.z + NR) return true;
  return false;
}
function nadeStep(p, h) { // fixed steps so every machine sees (nearly) the same bounces
  p.vel.y -= 20 * h;
  p.pos.x += p.vel.x * h; if (nadeBlocked(p.pos)) { p.pos.x -= p.vel.x * h; p.vel.x *= -p.bx; p.hit = true; }
  p.pos.z += p.vel.z * h; if (nadeBlocked(p.pos)) { p.pos.z -= p.vel.z * h; p.vel.z *= -p.bx; p.hit = true; }
  p.pos.y += p.vel.y * h;
  if (nadeBlocked(p.pos)) { p.pos.y -= p.vel.y * h; if (Math.abs(p.vel.y) > 3) p.hit = true; p.vel.y *= -p.by; p.vel.x *= p.fr; p.vel.z *= p.fr; }
}
// explosion: fireball shader, shock ring, sparks, light flash, screen shock wave
const booms = [];
const boomGeo = { ball: new THREE.SphereGeometry(1, 24, 16), ring: new THREE.RingGeometry(0.86, 1, 56) };
export const shock = { x: 0.5, y: 0.5, t: 1, amp: 0 };
const fireVert = 'varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }';
const fireFrag = `uniform float uLife; varying vec3 vN; varying vec3 vV; varying vec3 vP;
  float hash(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float noise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }
  void main(){
    float n = noise(vP * 3.5 + uLife * 2.5) * 0.65 + noise(vP * 8.0 - uLife * 4.0) * 0.35;
    float core = pow(max(dot(vN, vV), 0.0), 1.4);
    float heat = clamp(core * 1.5 + n * 0.8 - uLife * 1.7, 0.0, 1.0);
    vec3 col = mix(vec3(1.0, 0.22, 0.04), vec3(1.0, 0.85, 0.5), heat) * (1.0 + heat * 3.5);
    gl_FragColor = vec4(col, smoothstep(0.0, 0.3, heat) * (1.0 - uLife * uLife));
  }`;
export function explode(pos, owner, mine, big = null) { // big: tank shell or bomb
  const blastR = big ? big.r : NADE_R, blastDmg = big ? big.dmg : 135, soft = big && big.soft;
  const sp = spatial(pos.x, pos.z, 75), d3 = camera.position.distanceTo(pos);
  if (soft) { addSparks(pos, soft, 9, 1.6, 1.3); tone(rand(600, 800), 1500, 0.06, sp.vol * 0.22, 'sine'); } // a bubble just goes plop
  else {
  addHeat(pos, 1, 3.2, blastR * 0.8); // hot air hangs over the spot, glowing bits rain down around it
  for (let k = 0; k < 14; k++) { const a = rand(0, 6.3), r = rand(0.3, blastR * 0.45); addEmber(pos.x + Math.sin(a) * r, Math.max(groundH(pos.x + Math.sin(a) * r, pos.z + Math.cos(a) * r) + 0.04, pos.y - rand(0, 1.2)), pos.z + Math.cos(a) * r, rand(0.06, 0.14), rand(2, 5)); }
  sfxBoom(sp.vol * 0.9, sp.pan);
  gs.camShake = Math.min(1.8, gs.camShake + clamp(1 - d3 / 28, 0, 1) * 1.8);
  const ball = new THREE.Mesh(boomGeo.ball, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uLife: { value: 0 } }, vertexShader: fireVert, fragmentShader: fireFrag }));
  const ring = new THREE.Mesh(boomGeo.ring, new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.5, 0.8), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
  ball.position.copy(pos); ring.position.copy(pos); ring.position.y += 0.06; ring.rotation.x = -Math.PI / 2;
  scene.add(ball, ring);
  const light = boomLights[booms.length % boomLights.length];
  light.position.copy(pos); light.position.y += 0.6;
  ball.layers.enable(1); ring.layers.enable(1); // glows: mirrored by wet floors and water
  booms.push({ ball, ring, light, t: 0 });
  addSparks(pos, 0xffb060, 34, 3, 2.6);
  for (let i = 0; i < 8; i++) addPuff(pos.x + rand(-1, 1), pos.y + rand(0.2, 1.4), pos.z + rand(-1, 1), rand(-1, 1), rand(0.8, 2.2), rand(-1, 1), 1.2, rand(2.6, 4), rand(1.6, 2.8), 0x2a2622, 0.6);
  { const down = rayWorld(_o.copy(pos).setY(pos.y + 0.3), _d.set(0, -1, 0)); if (down < 3) addDecal(_o.setY(_o.y - down), gs.rayHitBox, rand(3, 4), 0x0a0806); }
  _a.copy(pos).project(camera);
  if (_a.z < 1 && Math.abs(_a.x) < 1.4 && Math.abs(_a.y) < 1.4) { shock.x = _a.x * 0.5 + 0.5; shock.y = _a.y * 0.5 + 0.5; shock.t = 0; shock.amp = clamp(1.15 - d3 / 40, 0, 1); }
  }
  if (player.alive && !gs.driving && gs.state === 'playing') { // every blast shoves the player away: fire a rocket at your feet and jump for a rocket jump
    _b.set(player.pos.x, player.pos.y + 0.9, player.pos.z);
    const d = _b.distanceTo(pos);
    if (d < blastR) {
      _o.copy(pos); _o.y += 0.3; _d.copy(_b).sub(_o);
      const len = _d.length() || 1;
      _d.multiplyScalar(1 / len);
      if (rayWorld(_o, _d) >= len - 0.05) {
        const push = (big && big.push ? big.push : 15) * (1 - d / blastR);
        player.vel.x += _d.x * push; player.vel.z += _d.z * push; player.vel.y = Math.max(player.vel.y, 0) + Math.max(_d.y, 0.35) * push;
        player.onGround = false;
      }
    }
  }
  if (!mine) return;
  for (const f of [...fighters]) { // the thrower decides who was caught in the blast (walls give cover)
    if (!f.alive || !f.active || f.inVeh || f.prot || (owner === player && immune(f))) continue;
    _b.set(f.pos.x, f.pos.y + 1.0, f.pos.z);
    const d = _b.distanceTo(pos);
    if (d >= blastR) continue;
    _o.copy(pos); _o.y += 0.3;
    _d.copy(_b).sub(_o);
    const len = _d.length();
    _d.multiplyScalar(1 / len);
    if (rayWorld(_o, _d) < len - 0.05) continue;
    const dmg = blastDmg * (1 - d / blastR) * (f === owner ? 0.3 : 1); // your own blast hurts little, so that rocket jumps pay off
    if (f !== owner) shove(f, _d.x, _d.y, _d.z, (big && big.push ? big.push : 15) * 0.8 * (1 - d / blastR)); // bots fly
    if (dmg < 3) continue;
    if (owner !== player) { if (!mate(owner, f)) damage(f, owner, dmg, false); continue; } // a bot's rocket (authority only)
    if (f !== player) hitFeedback(dmg, false);
    dealDamage(f, dmg, false, 'nade');
  }
  for (let i = 5, n = boxes.length; i < n; i++) { // blast damage to destructible cover: it bites into the nearest spot of everything in reach
    const b = boxes[i];
    if (!(b.hp > 0) || b.dead || b.split) continue;
    _lo.set(clamp(pos.x, b.min.x, b.max.x), clamp(pos.y, b.min.y, b.max.y), clamp(pos.z, b.min.z, b.max.z));
    const d = _lo.distanceTo(pos);
    if (d < blastR * 0.67) hitBox(i, (big ? big.box ?? 700 : 320) * (1 - d / (blastR * 0.67)), _lo);
  }
  for (const v of vehicles) { // vehicles caught in the blast
    if (!v.alive) continue;
    const d = Math.hypot(v.pos.x - pos.x, v.pos.y + 1 - pos.y, v.pos.z - pos.z);
    if (d < blastR + 1.5) vehHitBy(owner, v, (big ? big.veh : 150) * (1 - d / (blastR + 1.5)));
  }
}
export function updateBooms(dt) {
  for (let i = booms.length - 1; i >= 0; i--) {
    const b = booms[i];
    b.t += dt;
    const k = Math.min(b.t / 0.6, 1), e = 1 - (1 - k) ** 3;
    b.ball.scale.setScalar(0.5 + e * 4.4);
    b.ball.material.uniforms.uLife.value = k;
    b.ring.scale.setScalar(0.4 + e * NADE_R);
    b.ring.material.opacity = (1 - k) ** 1.5;
    b.light.intensity = 260 * Math.max(0, 1 - b.t / 0.28);
    if (k >= 1) { scene.remove(b.ball, b.ring); b.ball.material.dispose(); b.ring.material.dispose(); b.light.intensity = 0; booms.splice(i, 1); }
  }
  if (shock.t < 1) shock.t = Math.min(1, shock.t + dt / 0.6);
}
export function updateProjs(dt) {
  for (let i = projs.length - 1; i >= 0; i--) {
    const p = projs[i];
    p.life -= dt; p.age += dt;
    if (p.kind === 'u') { // rubber ball: bounces three times or meets somebody, then it goes off
      p.hit = false;
      for (p.acc += dt; p.acc >= 1 / 120; p.acc -= 1 / 120) nadeStep(p, 1 / 120);
      if (p.hit && p.age - p.tick > 0.06) { p.tick = p.age; p.bounces++; const sp = spatial(p.pos.x, p.pos.z, 40); tone(200 + p.bounces * 90, 520 + p.bounces * 120, 0.09, sp.vol * 0.3, 'triangle'); }
      p.mesh.position.copy(p.pos); p.mesh.rotation.x += dt * 12; p.mesh.rotation.y += dt * 9;
      let near = false;
      if (p.age > 0.08) for (const f of fighters) if (f !== p.owner && f.alive && f.active && !f.inVeh && Math.hypot(f.pos.x - p.pos.x, f.pos.y + 0.9 - p.pos.y, f.pos.z - p.pos.z) < 1.05) { near = true; break; }
      if (near || p.bounces >= 3 || p.life <= 0) { explode(p.pos.clone(), p.owner, p.mine, FLUMMI); scene.remove(p.mesh); projs.splice(i, 1); }
      continue;
    }
    if (p.kind === 't' || p.kind === 'b' || p.kind === 'r' || p.kind === 'p') {
      if (p.life <= 0) { if (p.kind === 'p') explode(p.pos.clone(), p.owner, false, BUBBLE); scene.remove(p.mesh); projs.splice(i, 1); continue; }
      p.vel.y -= (p.kind === 't' ? 5 : p.kind === 'r' ? 1.2 : p.kind === 'p' ? -0.6 : 20) * dt;
      if (p.kind === 'r') addPuff(p.pos.x, p.pos.y, p.pos.z, rand(-0.4, 0.4), rand(0, 0.5), rand(-0.4, 0.4), 0.3, 1.1, 0.9, 0xb0b0b0, 0.5); // smoke trail
      const len = p.vel.length() * dt;
      _d.copy(p.vel).normalize();
      let best = rayWorld(p.pos, _d), direct = null;
      for (const v of vehicles) { if (!v.alive || v.driver === p.owner) continue; const t = vehBox(p.pos, _d, v); if (t < best) { best = t; direct = v; } }
      for (const f of fighters) {
        if (f === p.owner || !f.alive || !f.active || f.inVeh) continue;
        const t = rayFighter(p.pos, _d, f, 0.1);
        if (t < best) best = t;
      }
      _a.copy(p.pos);
      p.pos.addScaledVector(_d, Math.min(best, len));
      if (p.kind !== 'p') addTracer(_a, p.pos, 0xffd9a0, 0.3, 0.07); else p.mesh.rotation.set(p.age * 3, p.age * 4, 0);
      p.mesh.position.copy(p.pos);
      if (best <= len) {
        if (p.mine && direct) vehHitBy(p.owner, direct, p.kind === 't' ? 330 : p.kind === 'r' ? 300 : p.kind === 'p' ? 12 : 380);
        explode(p.pos.clone(), p.owner, p.mine, p.kind === 't' ? BIG_SHELL : p.kind === 'r' ? BIG_ROCKET : p.kind === 'p' ? BUBBLE : BIG_BOMB);
        scene.remove(p.mesh); projs.splice(i, 1);
      }
      continue;
    }
    if (p.kind !== 'k') {
      p.hit = false;
      for (p.acc += dt; p.acc >= 1 / 120; p.acc -= 1 / 120) nadeStep(p, 1 / 120);
      if (p.hit && p.age - p.tick > 0.12) { p.tick = p.age; const sp = spatial(p.pos.x, p.pos.z, 30); noiseBurst(sp.vol * 0.25, 1800, 700, 0.05, sp.pan); }
      p.mesh.position.copy(p.pos);
      p.mesh.rotation.x += dt * 9; p.mesh.rotation.z += dt * 6;
      p.mesh.children[1].visible = Math.sin(p.age * p.age * 14) > 0; // blinks faster and faster
      if (p.life <= 0) {
        if (p.kind === 'g') explode(p.pos, p.owner, p.mine); else if (p.kind === 's') smokeCloud(p.pos); else flashBang(p.pos);
        scene.remove(p.mesh); projs.splice(i, 1);
      }
      continue;
    }
    if (p.life <= 0) { scene.remove(p.mesh); projs.splice(i, 1); continue; }
    if (p.stuck) continue;
    p.vel.y -= 11 * dt;
    const len = p.vel.length() * dt;
    _d.copy(p.vel).normalize();
    let best = rayWorld(p.pos, _d), victim = null;
    const wallBox = gs.rayHitBox;
    for (const f of fighters) {
      if (f === p.owner || !f.alive || !f.active || f.inVeh) continue;
      const t = rayFighter(p.pos, _d, f, 0.08);
      if (t < best) { best = t; victim = f; }
    }
    _a.copy(p.pos);
    p.pos.addScaledVector(_d, Math.min(best, len));
    addTracer(_a, p.pos, 0xbfd0ff);
    p.mesh.position.copy(p.pos);
    p.mesh.lookAt(_b.copy(p.pos).add(_d));
    if (best > len) { p.mesh.rotateX(p.spin += dt * 32); continue; }
    const sp = spatial(p.pos.x, p.pos.z, 30);
    tone(victim ? 300 : 900, victim ? 120 : 500, 0.07, sp.vol * 0.25, 'triangle');
    if (victim) {
      addSparks(p.pos, victim.color, 10, 1.6);
      scene.remove(p.mesh); projs.splice(i, 1);
      if (p.mine && !immune(victim)) { hitFeedback(100, false); dealDamage(victim, 100, false, 'knife'); }
    } else { p.stuck = true; p.life = 4; addSparks(p.pos, 0xdfe6f5, 5, 1.6); if (p.mine) hitBox(wallBox, 45, p.pos); }
  }
}
export function projFx(m) { // somebody else threw something: show it, the thrower decides about damage
  const owner = fighterById(m.id);
  if (owner && owner !== player) spawnProj(m.k, owner, new V3().fromArray(m.p), new V3().fromArray(m.v), false);
}
export function updateWeapon(dt) {
  const w = WEAPONS[gs.cur];
  gs.fireCd -= dt; switchT -= dt; gs.nadeCd -= dt;
  if (!tac()) { // only the arcade game hands out new grenades
    if (gs.nades < (perk('nades') ? 4 : 2) && (nadeRegen -= dt * (perk('nades') ? 1.6 : 1) * (tal(2, 1) ? 1.4 : 1) * (leg(3) ? 2 : 1)) <= 0) { gs.nades++; nadeRegen = 14; }
    for (const k of ['s', 'f']) if (special[k] < 1 && (special[k + 'T'] -= dt * (tal(2, 2) ? 1.4 : 1)) <= 0) special[k] = 1;
  }
  if (gs.reloadT > 0) { gs.reloadT -= dt; if (gs.reloadT <= 0) { ammo[gs.cur] = w.mag; if (tac() && !w.melee) mags[gs.cur]--; } } // a half-empty magazine is thrown away
  const busy = gs.reloadT > 0 || switchT > 0 || gs.bandT > 0;
  if (w.melee) {
    gs.ads = Math.max(0, gs.ads - dt * 7);
    if (ammo[gs.cur] === 0 && gs.reloadT <= 0) gs.reloadT = gs.reloadDur = w.reload; // a thrown knife comes back on its own
    if (player.alive && !busy && ammo[gs.cur] > 0 && gs.fireCd <= 0) {
      if (input.ads && input.adsFresh) throwKnife();
      else if (input.fire && input.fresh) slash();
    }
    input.adsFresh = false;
    return;
  }
  input.adsFresh = false;
  gs.ads = clamp(gs.ads + (input.ads && !busy && player.alive ? 1 : -1) * dt * (tal(0, 3) ? 10.5 : 7), 0, 1);
  gs.rushT -= dt;
  if (w.charge) { // hold to wind up, let go to fire
    const can = player.alive && !busy && gs.fireCd <= 0;
    if (input.fire && can && ammo[gs.cur] > 0) {
      if (gs.charge === 0) tone(180, 520, w.charge, 0.07, 'sawtooth');
      gs.charge = Math.min(1, gs.charge + dt / (w.charge * (leg(5) ? 0.65 : 1)));
    } else if (input.fire && can && input.fresh) startReload();
    else if (gs.charge > 0) { if (can && ammo[gs.cur] > 0) playerShoot(w); gs.charge = 0; }
    return;
  }
  if (player.alive && input.fire && (w.auto || input.fresh) && gs.fireCd <= 0 && !busy) {
    if (ammo[gs.cur] > 0) playerShoot(w); else startReload();
  }
}
export function updateViewmodel(dt) {
  const w = WEAPONS[gs.cur];
  const scoped = w.scope && gs.ads > 0.85;
  vmRoot.visible = player.alive && !scoped && !gs.driving;
  $('scope').style.display = scoped && player.alive ? 'block' : 'none';
  guns.forEach((g, i) => (g.visible = i === gs.cur && !(WEAPONS[i].melee && ammo[i] === 0)));
  vmSlash = Math.max(0, vmSlash - dt * 4);
  const sp = Math.hypot(player.vel.x, player.vel.z);
  if (player.onGround) bobT += dt * sp * 1.6;
  gs.vmKick = Math.max(0, gs.vmKick - dt * 9);
  const bob = (1 - gs.ads * 0.85) * Math.min(sp / 7, 1);
  const spec = GUN_SPECS[gs.cur], sway = Math.sin(uTime.value * 1.3) * 0.0025 * (1 - gs.ads); // a hint of breathing
  const hip = spec.hip || HIP, rot = spec.rot || NO_ROT;
  let x = lerp(hip[0], spec.ads[0], gs.ads) + Math.cos(bobT * 0.5) * 0.008 * bob;
  let y = lerp(hip[1], spec.ads[1], gs.ads) + Math.abs(Math.sin(bobT * 0.5)) * 0.012 * bob - player.vel.y * 0.0025 + sway;
  let z = lerp(hip[2], spec.ads[2], gs.ads) + gs.vmKick * 0.06;
  let rx = rot[0] + gs.vmKick * 0.09, rz = rot[2];
  if (gs.reloadT > 0) { const k = Math.sin(Math.PI * (1 - gs.reloadT / gs.reloadDur)); y -= k * 0.16; rx -= k * 0.7; rz = k * 0.4; }
  if (gs.charge > 0) { x += rand(-1, 1) * 0.0025 * gs.charge * gs.charge; y += rand(-1, 1) * 0.0025 * gs.charge * gs.charge; rx += gs.charge * 0.05; }
  if (switchT > 0) { const k = switchT / switchDur; y -= k * 0.3; rx -= k * 0.8; }
  if (w.melee) { const k = Math.sin(vmSlash * Math.PI); x -= k * 0.22; z -= k * 0.16; rx -= k * 0.9; rz += k * 0.9; }
  const g = guns[gs.cur];
  g.position.set(x, y, z);
  g.rotation.set(rx, rot[1], rz);
  const u = g.userData;
  if (u.mag) { // the magazine drops out, a fresh one goes in; the launcher shows its rocket only when loaded
    const k = gs.reloadT > 0 ? 1 - gs.reloadT / gs.reloadDur : -1;
    const out = k < 0 ? 0 : k < 0.15 ? 0 : k < 0.4 ? (k - 0.15) / 0.25 : k < 0.6 ? 1 : k < 0.85 ? 1 - (k - 0.6) / 0.25 : 0;
    if (spec.cyl) { u.mag.position.set(spec.cyl[0] - out * 0.07, spec.cyl[1] - out * 0.02, spec.cyl[2]); u.mag.rotation.z = (gs.charge + (w.mag - ammo[gs.cur])) * Math.PI / 3 + out * 4; }
    else { u.mag.position.y = w.rocket ? 0 : -out * 0.3; u.mag.position.z = w.rocket ? out * 0.12 : 0; }
    u.mag.visible = spec.cyl ? true : w.rocket ? (gs.reloadT > 0 ? k > 0.6 : ammo[gs.cur] > 0) : out < 0.97;
  }
  if (u.bolt) { // slide or charging handle snaps back with every shot; bolt and pump are worked between shots
    const cyc = w.charge ? gs.charge : w.auto || gs.cur === 5 ? gs.vmKick : Math.sin(clamp(gs.fireCd / (60 / w.rpm), 0, 1) * Math.PI);
    u.bolt.position.z = cyc * spec.bolt;
  }
  flashT -= dt;
  flash.visible = flashT > 0;
  flash.position.set(x, y + spec.muzzle[0], z + spec.muzzle[1] - 0.03);
}
