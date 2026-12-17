// Tactical rules and the round-based mode "Einsatz".
import { tal, sendHost, broadcast, announce, authority, damage, spawn } from '../game/session.js';
import { loadout, player, mags, laserDot, _d, camera } from '../core.js';
import { ARCADE_SLOTS, WEAPONS } from '../game/weapons.js';
import { refreshWeaponHud } from '../ui/hud.js';
import { fits } from '../world/world.js';
import { $ } from '../util.js';
import { setState, resetMatch, sizeFor, endMatch } from '../game/flow.js';
import { held } from '../ui/input.js';
import { tone } from '../fx/audio.js';
import { rayWorld } from '../world/physics.js';
import { fighters, TEAM_NAME } from '../game/fighters.js';
import { buildMap } from '../world/mapgen.js';
import { gs } from '../state.js';
import { brOn, brStart } from './royale.js';

export const opsOn = () => gs.gameMode === 'ops'; // "Einsatz": rounds without respawn, always tactical
// "Einsatz": rounds without respawn, always tactical
export const tac = () => gs.tactical || opsOn();
export const PRIMARIES = [0, 6, 1, 2, 4], ITEMS = ['Schutzweste', 'Laservisier', 'Schalldämpfer', 'Leise Sohlen', 'Munitionsgurt'];
const ITEM_HELP = ['Rumpftreffer ziehen ein Drittel weniger', 'Deutlich weniger Streuung', 'Kein Radar-Signal, leiser Schuss', 'Keine Schrittgeräusche', 'Zwei Magazine und eine Granate mehr'];
const SPARE = { 0: 3, 1: 3, 2: 3, 4: 2, 5: 3, 6: 4, 7: 3 }; // spare magazines per weapon
let deadFor = 0;
export const hasItem = (f, i) => tac() && f.item === i;
export const BAND = () => (tal(2, 2) ? 1.6 : 2.4);
export function equip() { // called when the local player spawns
  gs.slots = tac() ? [loadout.prim, loadout.side, 3] : brOn() ? brStart() : ARCADE_SLOTS;
  gs.charge = 0; player.tough = tal(2, 3);
  if (!gs.slots.includes(gs.cur)) gs.cur = gs.slots[0];
  if (tac()) gs.cur = gs.slots[0];
  player.item = tac() ? loadout.item : -1;
  player.bleed = player.legHit = false; gs.bandT = 0;
  const gurt = hasItem(player, 4);
  for (let i = 0; i < WEAPONS.length; i++) mags[i] = (SPARE[i] || 0) + (gurt && SPARE[i] ? (i === 4 ? 1 : 2) : 0);
  if (tac()) { gs.nades = gurt ? 2 : 1; }
  if (gs.mode === 'client') sendHost({ t: 'kit', i: player.item, g: player.tough ? 1 : 0 });
  refreshWeaponHud();
}
export function applyRules() { // things that only exist in the arcade game
  for (const p of gs.allPads) p.mesh.visible = p.beam.visible = fits(p) && !tac();
  $('loadout').classList.toggle('hidden', !tac());
  for (const b of $('srules').children) b.classList.toggle('on', (b.dataset.v === '1') === tac());
  for (const b of $('rules').children) b.classList.toggle('on', (b.dataset.v === '1') === gs.tacPref);
  for (const b of $('lprim').children) b.classList.toggle('on', +b.dataset.w === loadout.prim);
  for (const b of $('lside').children) b.classList.toggle('on', +b.dataset.w === loadout.side);
  for (const b of $('litem').children) b.classList.toggle('on', +b.dataset.i === loadout.item);
  $('itemhelp').textContent = ITEM_HELP[loadout.item] + ' · gilt ab dem nächsten Einstieg';
}
export function setRules(on, who) { // authority only
  if (opsOn() || on === gs.tactical) return;
  gs.tactical = on;
  applyRules();
  if (gs.state === 'ended') { broadcast({ t: 'cfg', mode: gs.gameMode, tac: gs.tactical }); setState('ended'); } else resetMatch();
  announce(`${who}: ${on ? 'Taktik-Regeln' : 'Arcade-Regeln'}`);
}
export function updateTactical(dt) {
  if (!player.alive) deadFor += dt; else deadFor = 0;
  // bandaging: hold B for a moment; it stops the bleeding and frees the leg
  const wounded = tac() && player.alive && (player.bleed || player.legHit);
  if (wounded && held('bandage') && !gs.driving) {
    gs.bandT += dt;
    if (gs.bandT >= BAND()) {
      gs.bandT = 0; player.bleed = player.legHit = false; gs.flagGrace = performance.now() + 900;
      if (gs.mode === 'client') sendHost({ t: 'band' });
      tone(500, 760, 0.12, 0.2, 'triangle');
    }
  } else gs.bandT = 0;
  laserDot.visible = false;
  if (hasItem(player, 1) && player.alive && !gs.driving && !WEAPONS[gs.cur].melee && gs.state === 'playing') {
    _d.set(0, 0, -1).applyQuaternion(camera.quaternion);
    const t = rayWorld(camera.position, _d);
    if (t < 120) { laserDot.visible = true; laserDot.position.copy(camera.position).addScaledVector(_d, t - 0.03); laserDot.scale.setScalar(0.03 + t * 0.004); }
  }
  if (!authority()) return;
  for (const f of fighters) { // bleeding and bots that patch themselves up
    if (!tac() || !f.active || !f.alive) { f.bleed = f.legHit = false; continue; }
    if (f.kind === 'bot' && (f.bleed || f.legHit) && (f.bandT = (f.bandT || 0) + dt) > 6) { f.bleed = f.legHit = false; f.bandT = 0; }
    if (!f.bleed) continue;
    f.hp -= 2.2 * dt;
    if (f.hp <= 1) { f.hp = 0.5; const by = f.lastAttacker && f.lastAttacker.active ? f.lastAttacker : f; f.protectUntil = 0; damage(f, by, 5, false, 1); } // bled out: credit whoever caused the wound
  }
}
// ---- "Einsatz": short rounds, no respawn, first team to win five rounds
export const ops = { wins: [0, 0], over: 0, goal: 5 };
export function roundFx(m) {
  ops.wins[0] = m.wins[0]; ops.wins[1] = m.wins[1];
  announce(m.w < 0 ? 'Runde unentschieden' : `Runde an Team ${TEAM_NAME[m.w]}`);
  tone(m.w === player.team ? 620 : 300, m.w === player.team ? 930 : 220, 0.3, 0.25, 'triangle');
}
export function updateOps(dt) { // authority only
  if (!opsOn()) return;
  if (ops.over > 0) {
    if ((ops.over -= dt) > 0) return;
    ops.over = 0; gs.timeLeft = 150; // next round: same map, repaired; everybody back in
    buildMap(gs.mapSeed, sizeFor());
    broadcast({ t: 'reset', seed: gs.mapSeed, size: gs.S, mode: gs.gameMode, kind: gs.mapKind, tac: gs.tactical, keep: true });
    for (const f of fighters) if (f.active) spawn(f);
    return;
  }
  const n = [0, 0], alive = [0, 0];
  for (const f of fighters) if (f.active) { n[f.team]++; if (f.alive) alive[f.team]++; }
  if (!n[0] || !n[1]) return; // nobody to fight against
  if (alive[0] && alive[1] && gs.timeLeft > 0) return;
  const w = alive[0] > alive[1] ? 0 : alive[1] > alive[0] ? 1 : -1;
  if (w >= 0) ops.wins[w]++;
  const m = { t: 'round', w, wins: ops.wins };
  broadcast(m); roundFx(m);
  if (w >= 0 && ops.wins[w] >= ops.goal) return endMatch();
  ops.over = 4.5;
}
export function spectated() { // whom a fallen player watches in "Einsatz"
  if (player.alive || (!opsOn() && !brOn()) || deadFor < 1.4) return null;
  return fighters.find((f) => f !== player && f.alive && f.active && f.team === player.team && !f.inVeh) || fighters.find((f) => f !== player && f.alive && f.active && !f.inVeh) || null;
}
