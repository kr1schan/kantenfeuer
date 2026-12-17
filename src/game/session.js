// Session rules: damage, kills, announcer, profile, locker, clowns.
import { perk, earn } from '../shop.js';
import { brOn, brGrant } from '../modes/royale.js';
import { fighters, tdm, mate, TEAM_COL, esc, refreshLooks } from './fighters.js';
import { groundH } from '../world/world.js';
import { WEAPONS, special, SHOT_FX } from './weapons.js';
import { ammo, player, _o, _d, _a, _b, _mz } from '../core.js';
import { buffs } from './loot.js';
import { equip, opsOn, tac } from '../modes/tactical.js';
import { $, clamp, rand } from '../util.js';
import { EYE, rayWorld } from '../world/physics.js';
import { story, storySpawned, storyKill, drawStory } from '../modes/campaign.js';
import { tone, sfxShot } from '../fx/audio.js';
import { vehicleDamage } from './vehicles.js';
import { hex } from '../ui/hud.js';
import { input } from '../ui/input.js';
import { addSparks, addChunks, addTracer, muzzleLight, addDecal } from '../fx/effects.js';
import { COSMETICS, figures, makePreview, cosmeticName } from '../figures.js';
import { sendRoster } from '../net/multiplayer.js';
import * as THREE from 'three';
import { gs } from '../state.js';

// bots of the running session: 0 = off, otherwise their strength. Anybody in the room may change it.
export const skill = () => gs.botLevel || 1;
export const net = { ws: null, myId: '', hostId: '', code: '', tick: 0, lastSeen: 0, rosterInit: false, joinTimer: 0 };
// all traffic goes through a small relay server, so it works behind any NAT; same origin unless configured otherwise
export const RELAY = import.meta.env.VITE_RELAY_URL || (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
export const MAX_FIGHTERS = 8;
export const authority = () => gs.mode !== 'client';
export const running = () => gs.state === 'playing' || (gs.state === 'paused' && gs.mode !== 'solo');
export const fighterById = (id) => fighters.find((f) => f.id === id);
export const sendTo = (to, m) => { const ws = net.ws; if (ws && ws.readyState === 1) ws.send(JSON.stringify({ to, d: m })); };
export const sendHost = (m) => sendTo(net.hostId, m);
export const broadcast = (m, except) => {
  if (gs.mode !== 'host') return;
  if (!except) return sendTo('*', m);
  for (const f of fighters) if (f.kind === 'remote' && f.id !== except) sendTo(f.id, m);
};
export function placeAt(f, x, z, yaw) {
  f.pos.set(x, groundH(x, z) + 0.01, z);
  f.vel.set(0, 0, 0);
  f.onGround = false; f.yaw = yaw; f.net.has = false;
  if (f.kind === 'local') {
    gs.pitch = 0; gs.recoilPitch = 0;
    for (let i = 0; i < WEAPONS.length; i++) ammo[i] = WEAPONS[i].mag;
    gs.reloadT = 0; gs.fireCd = 0; gs.nades = 2; gs.nadeCd = 0; buffs.dmg = buffs.speed = 0; special.s = special.f = 1; gs.blindT = 0; player.crouch = false;
    equip();
    gs.protGone = false;
    $('death').style.display = 'none';
  } else {
    if (f.kind === 'bot') { f.padT = 0; f.path = null; f.goal = null; f.target = null; f.seeT = 0; f.attacker = null; f.huntT = f.fleeT = 0; f.hunting = false; f.seen = null; f.stuckN = 0; }
    f.mesh.group.position.copy(f.pos);
    f.mesh.group.rotation.set(0, yaw, 0);
  }
}
export function spawn(f) { // authority only
  let best = gs.SPAWNS[0], bestD = -1e9;
  for (const s of gs.SPAWNS) { // as far from enemies as possible; teams prefer their own half of the map
    if (tdm() ? s.ffa || (s.team !== undefined && s.team !== f.team) : false) continue; // fixed maps: each team has its base
    let d = 60;
    let seen = false;
    for (const o of fighters) {
      if (o === f || !o.alive || !o.active || mate(o, f)) continue;
      const dist = Math.hypot(o.pos.x - s.x, o.pos.z - s.z);
      d = Math.min(d, dist);
      if (!seen && dist < 45) { // line of sight from the spawn point to this enemy?
        _o.set(s.x, EYE, s.z); _d.set(o.pos.x - s.x, o.pos.y + 1.1 - EYE, o.pos.z - s.z);
        const len = _d.length();
        _d.multiplyScalar(1 / len);
        seen = rayWorld(_o, _d) >= len;
      }
    }
    if (seen) d -= 45;
    if (tdm() && (s.z > 0) === (f.team === 1)) d += 18;
    d += Math.random() * 6;
    if (d > bestD) { bestD = d; best = s; }
  }
  f.hp = 100; f.alive = true; f.lastHitT = -99; f.spawnSeq = Math.max(f.spawnSeq, 0) + 1;
  f.protectUntil = opsOn() ? 0 : gs.now + SPAWN_PROTECT; f.prot = !opsOn(); f.dmgT = f.speedT = 0; f.bleed = f.legHit = false;
  f.spawnX = best.x; f.spawnZ = best.z;
  const yaw = Math.atan2(best.x, best.z); // face the centre
  placeAt(f, best.x, best.z, yaw);
  if (f.kind === 'remote') sendTo(f.id, { t: 'spawn', x: best.x, z: best.z, yaw, seq: f.spawnSeq });
  if (story.on) storySpawned(f);
}
const SPAWN_PROTECT = 2.5; // seconds of invulnerability after spawning; ends early as soon as you move or attack
// the local player gave up their protection (moved or attacked) since the last spawn
export function endProtection(f) { f.prot = false; f.protectUntil = 0; if (f === player) gs.protGone = true; }
export function fellOut(e) { if (authority()) spawn(e); else placeAt(e, gs.SPAWNS[0].x, gs.SPAWNS[0].z, 0); }
// where a sound is for the listener: volume by distance, direction from its 3D position
export function spatial(x, z, range) {
  const dx = x - player.pos.x, dz = z - player.pos.z, d = Math.hypot(dx, dz) || 1e-3;
  return { vol: clamp(1 - d / range, 0, 1), pan: { x, y: player.pos.y + 1.4, z } };
}
// up to four damage indicators at once; each keeps pointing at its source while the player turns
export const dmgInds = [...document.querySelectorAll('#dmgdirs .dd')].map((el) => ({ el, x: 0, z: 0, t: 0, src: null }));
export function hurtFx(attacker, dmg) {
  gs.vignette = Math.min(1, gs.vignette + dmg / 40);
  gs.camShake = Math.min(1.5, gs.camShake + dmg / 30);
  if (attacker && attacker !== player) {
    attacker.radarT = 2.5;
    let ind = dmgInds.find((d) => d.src === attacker && d.t > 0);
    if (!ind) ind = dmgInds.reduce((a, b) => (b.t < a.t ? b : a));
    ind.src = attacker; ind.x = attacker.pos.x; ind.z = attacker.pos.z; ind.t = 1.8;
  }
  tone(160, 70, 0.14, 0.3, 'sawtooth');
}
export function damage(target, attacker, dmg, head, zone = 1) { // authority only; zone: 0 head, 1 torso, 2 legs
  attacker.protectUntil = 0;
  if (target.inVeh) return target.inVeh.kind === 'tank' ? undefined : vehicleDamage(target.inVeh, attacker, dmg * 0.6); // bullets bounce off tanks
  if (mate(attacker, target)) return; // no friendly fire
  if (attacker.dmgT > 0) dmg *= 2; // loot: double damage
  if (target.tough && attacker !== target) dmg *= 0.92; // talent
  if (tac() && attacker !== target) dmg *= zone === 1 && target.item === 0 ? 1.35 * 0.65 : 1.35; // tactical: deadlier, a vest protects the torso
  if (!target.alive || !target.active || !running() || gs.now < target.protectUntil) return;
  target.hp -= dmg;
  target.lastHitT = gs.now;
  target.flashT = 0.09;
  if (tac() && dmg >= 8 && attacker !== target) { target.bleed = true; target.bandT = 0; target.lastAttacker = attacker; if (zone === 2) target.legHit = true; }
  if (target.kind === 'local') hurtFx(attacker, dmg);
  else if (target.kind === 'remote') sendTo(target.id, { t: 'dmg', from: attacker.id, dmg });
  else { target.attacker = attacker; target.attackerT = gs.now; }
  if (target.hp <= 0) slay(target, attacker, head);
}
export function slay(target, attacker, head) { // authority only
  target.hp = 0; target.deaths++; target.respawnT = 3;
  if (attacker !== target) { attacker.kills++; attacker.score += head ? 150 : 100; }
  broadcast({ t: 'kill', k: attacker.id, v: target.id, head: !!head });
  onKill(attacker, target, head);
}
// presentation of a kill; runs on every machine
// ---- the announcer: several kills in quick succession and long runs without dying are called out loud
const MULTI = { 2: ['DOPPEL-KILL', 'Doppel-Kill!'], 3: ['DREIFACH-KILL', 'Dreifach-Kill!'], 4: ['V-V-VIERKANT!', 'Vier-Vier-Vierkant!'], 5: ['K-K-K-KANTENGEWITTER!', 'Ka-Ka-Ka-Kantengewitter!'] };
const SPREE = { 5: ['HEISSGELAUFEN', 'Heißgelaufen!'], 8: ['FLÄCHENBRAND', 'Flächenbrand!'], 12: ['UNAUFHALTSAM', 'Unaufhaltsam!'], 16: ['KANTENLEGENDE', 'Kantenlegende!'] };
function shout([text, spoken], level) { // big letters, a fanfare and a deep voice
  const el = $('shout');
  el.textContent = text; el.dataset.l = level;
  el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');

  for (let i = 0; i <= level; i++) { tone(110 * 1.5 ** i, 55 * 1.5 ** i, 0.5, 0.3, 'sawtooth', i * 0.09); tone(220 * 1.5 ** i, 220 * 1.5 ** i, 0.16, 0.22, 'square', i * 0.09); }
  try {
    if (!window.speechSynthesis || gs.volume <= 0) return;
    const u = new SpeechSynthesisUtterance(spoken);
    u.lang = 'de-DE'; u.pitch = 0.1; u.rate = 0.8; u.volume = Math.min(1, gs.volume * 1.6);
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  } catch { /* no voice on this machine: the fanfare has to do */ }
}
function callOut(attacker, target) { // every browser keeps count for everybody, so all see who is on a run
  if (attacker !== target) {
    attacker.multiN = gs.now - (attacker.multiT ?? -99) < 4 && gs.now >= (attacker.multiT ?? 0) ? (attacker.multiN || 0) + 1 : 1;
    attacker.multiT = gs.now; attacker.spree = (attacker.spree || 0) + 1;
    const n = Math.min(attacker.multiN, 5), call = MULTI[n] || SPREE[attacker.spree];
    if (call && attacker.isPlayer) shout(call, MULTI[n] ? n - 1 : 2);
    else if (call && (n >= 3 || SPREE[attacker.spree])) announce(`${attacker.name}: ${call[0]}`);
    if ((target.spree || 0) >= 5) announce(`${attacker.name} beendet die Serie von ${target.name} (${target.spree} in Folge)`, target.isPlayer);
  }
  target.spree = target.multiN = 0;
}
export function onKill(attacker, target, head) {
  target.alive = false; target.deadT = 0;
  if (attacker === player && target !== player) { earn(10); if (brOn()) brGrant(); } // Quanten for the shop; in the Battle Royale also what the fallen carried
  callOut(attacker, target);
  if (story.on) storyKill(attacker, target);
  const tag = (f) => `<b${f.isPlayer ? ' class="me"' : ''}${tdm() ? ` style="color:${hex(TEAM_COL[f.team])}"` : ''}>${f.clown ? '🤡 ' : ''}${esc(f.name)}</b>`;
  const row = document.createElement('div');
  const self = attacker === target;
  row.innerHTML = self ? `${tag(target)}<em>✸</em>Eigentor` : `${tag(attacker)}<em>${head ? '◎' : '▸'}</em>${tag(target)}`;
  $('feed').prepend(row);
  setTimeout(() => row.remove(), 5000);
  while ($('feed').children.length > 5) $('feed').lastChild.remove();
  if (attacker.isPlayer || target.isPlayer) row.className = 'mine';
  if (attacker.isPlayer && !self) {
    stat.streak++; stat.bestStreak = Math.max(stat.bestStreak, stat.streak);
    multi = gs.now - lastKillT < 4 ? multi + 1 : 1;
    lastKillT = gs.now;
    const kind = killKind.v === target.id && performance.now() - killKind.t < 2500 ? killKind.kind : '';
    const wk = { 8: 'Festgetackert', 10: 'Aufgepoppt', 12: 'Unter Strom' }[gs.cur];
    const title = multi >= 3 ? 'Dreifach-Kill' : multi === 2 ? 'Doppel-Kill' : kind === 'knife' ? 'Messer-Kill' : kind === 'nade' ? (gs.cur === 9 ? 'Weggeblubbert' : gs.cur === 11 ? 'Geflummt' : 'Weggesprengt') : head ? 'Kopftreffer' : wk ? wk : kind === 'tank' ? 'Überrollt' : stat.streak >= 3 ? `Serie ×${stat.streak}` : head ? 'Kopftreffer' : 'Eliminiert';
    banner(title, `+${head ? 150 : 100}`, target.name);
    gs.rushT = 4;
    gs.killFlashT = 0.4; gs.hitT = 0.4;
    tone(660, 660, 0.09, 0.3, 'square'); tone(990, 990, 0.14, 0.3, 'square', 0.09);
  }
  if (target.isPlayer) {
    stat.streak = 0; multi = 0;
    player.respawnT = 3;
    $('deathmsg').textContent = self ? 'durch eigenes Verschulden' : `von ${attacker.name}`;
    $('death').style.display = 'flex';
    input.fire = input.ads = false;
  }
  _a.set(target.pos.x, target.pos.y + 1.1, target.pos.z);
  addSparks(_a, target.isPlayer ? 0xff4030 : target.color, 14);
  if (!target.isPlayer) addChunks(_o.set(target.pos.x - 0.35, target.pos.y + 0.2, target.pos.z - 0.35), _d.set(target.pos.x + 0.35, target.pos.y + 1.8, target.pos.z + 0.35), target.look, 16, 0.9, 0.24);
}
export function shotFx(m) { // tracer + sound of somebody else's shot
  const f = fighterById(m.id);
  if (f && !m.q) { f.radarT = 2.5; f.shotT = gs.now; } // a silenced shot does not give the shooter away
  _a.fromArray(m.a); _b.fromArray(m.b);
  if (f && f.clown) { confetti(_a); confetti(_b); const sp = spatial(_a.x, _a.z, 80); if (sp.vol > 0.02) honk(); return; }
  const from = f && f !== player && f.alive && !f.inVeh && f.mesh && f.mesh.fig && f.mesh.group.visible && f.mesh.fig.root.visible ? f.mesh.fig.muzzle(_mz) : _a; // out of the barrel, not out of the head
  const fx = WEAPONS[m.w] && SHOT_FX[WEAPONS[m.w].fx];
  if (fx) addTracer(from, _b, fx[0], fx[1], fx[2]); else if (WEAPONS[m.w] && WEAPONS[m.w].scope) addTracer(from, _b, 0xbfe8ff, 0.9, 0.035); else addTracer(from, _b, f && f.kind === 'bot' ? f.color : 0xffe9a8);
  muzzleLight(from, false);
  const sp = spatial(_a.x, _a.z, m.q ? 28 : 80);
  sfxShot(sp.vol * (m.q ? 0.2 : 0.7), m.q ? 1.8 : 1.15, sp.pan);
  _d.copy(_b).sub(_a); // leave a bullet hole where the shot ended on a wall
  const len = _d.length();
  if (len > 0.5) { _d.multiplyScalar(1 / len); const t = rayWorld(_a, _d); if (Math.abs(t - len) < 0.4) addDecal(_o.copy(_b), gs.rayHitBox, rand(0.12, 0.2)); }
}
let lastKillT = -99, multi = 0;
export const stat = { shots: 0, hits: 0, streak: 0, bestStreak: 0 };
// ---- profile: points come from the server (only for kills on other humans); talents and the equipped item are chosen here
export const PID = (() => { let v = localStorage.getItem('kf-pid'); if (!/^[a-z0-9]{32}$/.test(v || '')) { v = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem('kf-pid', v); } return v; })();
export const profile = { xp: 0, items: [], ok: false };
const levelOf = (xp) => Math.floor((1 + Math.sqrt(1 + xp / 25)) / 2), levelXp = (l) => 100 * l * (l - 1);
const TALENTS = [
  ['Präzision', [['Ruhige Hand', 'Streuung −15 %'], ['Rückstoßkontrolle', 'Rückstoß −25 %'], ['Adlerblick', 'Schneller im Anschlag, kein Streuen im Laufen']]],
  ['Tempo', [['Flinke Finger', 'Nachladen 12 % schneller'], ['Schneller Wechsel', 'Waffenwechsel deutlich kürzer'], ['Leichtfuß', '5 % schneller zu Fuß']]],
  ['Zähigkeit', [['Granatengurt', 'Granaten kommen schneller zurück'], ['Feldsanitäter', 'Verbinden und Rauch/Blitz schneller'], ['Zäher Hund', '8 % weniger Schaden']]],
];
const LEGENDS = [['Falkenauge', 'Streuung −25 %'], ['Geisterlader', 'Nachladen 20 % schneller'], ['Sturmstiefel', '6 % schneller zu Fuß'], ['Doppelzünder', 'Granaten kommen doppelt so schnell zurück'],
  ['Stahlnerven', 'Rückstoß −35 %'], ['Schnellspanner', 'Revolver lädt 35 % schneller auf'], ['Blutrausch', 'Nach einem Kill 4 s schneller laufen und laden']];
const talentSum = () => gs.talents[0] + gs.talents[1] + gs.talents[2];
export const tal = (branch, tier) => gs.talents[branch] >= tier && talentSum() <= levelOf(profile.xp) - 1;
export const leg = (i) => gs.legend === i && profile.items.includes(i);
export const reloadK = () => (perk('reload') ? 0.6 : 1) * (tal(1, 1) ? 0.88 : 1) * (leg(1) ? 0.8 : 1) * (leg(6) && gs.rushT > 0 ? 0.8 : 1);
export const recoilK = () => (tal(0, 2) ? 0.75 : 1) * (leg(4) ? 0.65 : 1);
export const moveK = () => (tal(1, 3) ? 1.05 : 1) * (leg(2) ? 1.06 : 1) * (leg(6) && gs.rushT > 0 ? 1.15 : 1);
export const LOOK_KINDS = [['skin', 'lskin'], ['hat', 'lhat'], ['cape', 'lcape']];
const owns = (kind, i) => i < 0 || (kind === 'skin' && i === 0) || profile.items.includes(COSMETICS[kind][i][1]);
export const wornLook = () => gs.myLook.map((v, k) => (owns(LOOK_KINDS[k][0], v) ? v : k ? -1 : 0)); // only what really is in the locker
// only what really is in the locker
export function applyLook() { // tell the others what we wear
  const l = wornLook(), changed = !player.cos || l.join() !== player.cos.join();
  player.cos = l;
  if (!changed) return;
  if (gs.mode === 'client') sendHost({ t: 'look', l }); else if (gs.mode === 'host') sendRoster();
}
export function drawLocker() {
  let have = 1, all = 0;
  LOOK_KINDS.forEach(([kind, el], k) => {
    const list = COSMETICS[kind], worn = wornLook()[k];
    all += list.length; have += list.filter((e, i) => !(kind === 'skin' && i === 0) && owns(kind, i)).length;
    $(el).innerHTML = (k ? `<button data-i="-1" class="${worn < 0 ? 'on' : ''}"><b>Ohne</b><i>&nbsp;</i></button>` : '')
      + list.map(([n], i) => `<button data-i="${i}" class="${worn === i ? 'on' : ''}" ${owns(kind, i) ? '' : 'disabled'}><b>${owns(kind, i) ? n : '???'}</b><i>${owns(kind, i) ? (worn === i ? 'angezogen' : 'im Spind') : 'noch nicht gefunden'}</i></button>`).join('');
  });
  $('lookcount').textContent = profile.ok ? `${have} von ${all} gefunden` : 'Funde nur mit Spielserver';
  if (!figures.ready) return;
  gs.preview ||= makePreview($('lookcv'));
  gs.preview.setLook(wornLook());
}
export function showTab(t) {
  gs.tab = t;
  for (const b of $('tabs').children) b.classList.toggle('on', b.dataset.t === t);
  for (const p of document.querySelectorAll('#menu .tab')) p.classList.toggle('hidden', p.dataset.tab !== t);
  (t === 'locker' ? $('stagelocker') : $('stagehome')).prepend($('lookcv')); // the figure stands on the first page and in the locker
  if (t === 'locker') { $('tablocker').classList.remove('new'); drawLocker(); }
  if (t === 'story') drawStory();
}
export function drawProfile() {
  const lv = levelOf(profile.xp), a = levelXp(lv), b = levelXp(lv + 1), free = Math.max(0, lv - 1 - talentSum());
  $('tabprofilesub').textContent = profile.ok ? `Stufe ${lv}${free ? ' · Talentpunkt frei' : ''}` : 'Talente und Gegenstände';
  $('tabprofile').classList.toggle('new', profile.ok && free > 0);
  $('psum').textContent = profile.ok ? `Stufe ${lv} · ${profile.xp - a} / ${b - a} Punkte${free ? ` · ${free} Talentpunkt${free > 1 ? 'e' : ''} frei` : ''}` : 'Profil – nur mit Spielserver';
  $('pbar').style.width = (profile.ok ? (profile.xp - a) / (b - a) * 100 : 0) + '%';
  $('ptree').innerHTML = TALENTS.map(([name, tiers], bi) => `<div><span class="lbl">${name}</span>${tiers.map(([n, h], ti) => `<button data-b="${bi}" data-t="${ti + 1}" class="${gs.talents[bi] > ti ? 'on' : ''}" ${gs.talents[bi] === ti && free > 0 ? '' : gs.talents[bi] > ti ? '' : 'disabled'} title="${h}"><b>${n}</b><i>${h}</i></button>`).join('')}</div>`).join('');
  $('pitems').innerHTML = LEGENDS.map(([n, h], i) => `<button data-i="${i}" class="${gs.legend === i && profile.items.includes(i) ? 'on' : ''}" ${profile.items.includes(i) ? '' : 'disabled'} title="${h}"><b>${profile.items.includes(i) ? n : '???'}</b><i>${profile.items.includes(i) ? h : 'noch nicht gefunden'}</i></button>`).join('');
}
export function setProfile(p) {
  if (!p || !Number.isFinite(p.xp) || !Array.isArray(p.items)) return;
  profile.xp = p.xp; profile.items = p.items; profile.ok = true;
  drawProfile(); drawLocker(); applyLook();
}
export function loadProfile() { fetch(`${RELAY.replace(/^ws/, 'http')}/api/profile?pid=${PID}`).then((r) => (r.ok ? r.json() : null)).then(setProfile).catch(() => drawProfile()); }
export function onXp(m) { // the server paid out for a kill on another human
  const before = levelOf(profile.xp);
  setProfile(m);
  if (levelOf(profile.xp) > before) { announce(`Stufe ${levelOf(profile.xp)} erreicht – ein neuer Talentpunkt wartet im Menü`, true); tone(523, 523, 0.12, 0.3, 'triangle'); tone(784, 784, 0.25, 0.3, 'triangle', 0.12); }
  const found = m.find >= 100 && cosmeticName(m.find);
  if (found) { // a skin, a hat or a cape for the locker
    const what = { skin: 'Neue Figur', hat: 'Neuer Hut', cape: 'Neuer Umhang' }[found[0]];
    announce(`${what} gefunden: ${found[1]} – anziehen im Menü unter „Spind“`, true);
    banner('Fundstück', found[1], what + ' · im Spind anziehen');
    $('tablocker').classList.add('new');
    tone(659, 659, 0.12, 0.3, 'triangle'); tone(880, 880, 0.12, 0.3, 'triangle', 0.1); tone(1175, 1175, 0.3, 0.3, 'triangle', 0.2);
  }
  if (m.drop >= 0 && LEGENDS[m.drop]) { announce(`Legendärer Gegenstand gefunden: ${LEGENDS[m.drop][0]}`, true); if (gs.legend < 0) { gs.legend = m.drop; localStorage.setItem('kf-legend', gs.legend); drawProfile(); } }
}
// ---- caught cheaters: the server strips their weapons, everybody hears and sees it
export function honk() { tone(470, 300, 0.2, 0.35, 'sawtooth'); tone(700, 450, 0.2, 0.2, 'square'); }
export function confetti(pos) { for (const c of [0xff5fa2, 0xffd84a, 0x5ee0d0, 0x7aa8ff, 0xff7a59]) addSparks(pos, c, 3, 3); }
export const SHAME = ['Ich habe geschummelt. Es tut mir leid.', 'Ohne Hilfsprogramm treffe ich leider nichts.', 'Bitte nicht lachen, ich bin nur ein Clown.', 'Meine Waffe verschießt Konfetti. Verdient.', 'Mama hat gesagt, Schummeln lohnt sich nicht.', 'Hup hup!'];
const clownGeo = { nose: new THREE.SphereGeometry(0.13, 12, 10), hair: new THREE.SphereGeometry(0.17, 10, 8), beam: new THREE.CylinderGeometry(0.25, 0.25, 60, 8, 1, true) };
function clownSign() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d'); g.font = '900 58px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 10; g.strokeStyle = '#000'; g.strokeText('🤡 SCHUMMLER', 256, 68);
  g.fillStyle = '#ff3d8b'; g.fillText('🤡 SCHUMMLER', 256, 68);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
}
let clownSignMat = null;
function dressClown(f) { // red nose, rainbow wig, a sign and a beam of light everybody sees through walls
  const g = f.mesh && f.mesh.group;
  if (!g || g.userData.clown) return;
  const kit = (g.userData.clown = new THREE.Group());
  const hy = f.mesh.fig ? f.mesh.fig.height - 0.21 : 1.63, hr = 0.26;
  const nose = new THREE.Mesh(clownGeo.nose, new THREE.MeshBasicMaterial({ color: 0xff1030 })); nose.position.set(0, hy - 0.05, -hr - 0.03);
  kit.add(nose);
  [0xff5fa2, 0xffd84a, 0x5ee0d0, 0x7aa8ff, 0xff7a59, 0xb06bff].forEach((c, i) => { const a = i / 6 * Math.PI * 2, h = new THREE.Mesh(clownGeo.hair, new THREE.MeshBasicMaterial({ color: c })); h.position.set(Math.cos(a) * hr, hy + hr * 1.1 + (i % 2) * 0.08, Math.sin(a) * hr + 0.04); kit.add(h); });
  const sign = new THREE.Sprite((clownSignMat ||= clownSign())); sign.scale.set(4.4, 1.1, 1); sign.position.y = 3.3; sign.renderOrder = 20;
  const beam = new THREE.Mesh(clownGeo.beam, new THREE.MeshBasicMaterial({ color: 0xff3d8b, transparent: true, opacity: 0.35, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false })); beam.position.y = 33; beam.renderOrder = 19;
  kit.add(sign, beam);
  g.add(kit);
}
export function updateClowns(dt) { // clowns cannot hide: always on the radar, honking, wobbling
  for (const id of net.clowns || []) { const f = fighterById(id); if (f && !f.clown) { f.clown = true; f.look = f.lookKey = null; refreshLooks(); } } // caught before we knew them
  for (const f of fighters) {
    if (!f.clown || !f.active || f === player) continue;
    dressClown(f);
    f.radarT = 2.5;
    const kit = f.mesh.group.userData.clown;
    if (kit) { kit.rotation.y = Math.sin(gs.now * 5) * 0.25; kit.children[kit.children.length - 2].scale.setScalar(1 + Math.sin(gs.now * 7) * 0.08).multiply(_a.set(4.4, 1.1, 1)); }
    if ((f.honkT = (f.honkT || 0) - dt) <= 0 && f.alive) { f.honkT = rand(2.5, 4.5); const sp = spatial(f.pos.x, f.pos.z, 70); if (sp.vol > 0.03) { tone(470, 300, 0.2, 0.3 * sp.vol, 'sawtooth'); tone(700, 450, 0.2, 0.18 * sp.vol, 'square'); } }
  }
}
export function setClown(id, why) {
  if (id === net.myId) { if (!net.clown) { announce(`Schummelei erkannt${why ? ' (' + why + ')' : ''} – du bist jetzt 12 Stunden der Clown: Konfetti statt Kugeln, 500 Punkte Abzug`, true); $('clownbar').style.display = 'block'; } net.clown = true; }
  (net.clowns ||= []).includes(id) || net.clowns.push(id);
  const f = fighterById(id);
  if (!f || f.clown) return;
  f.clown = true; f.look = f.lookKey = null;
  refreshLooks();
  if (f !== player) { announce(`🤡 ${f.name} wurde beim Schummeln erwischt${why ? ' (' + why + ')' : ''} – Clown-Jagd bringt doppelte Punkte`, true); honk(); }
}
export const killKind = { v: '', kind: '', t: 0 }; // what the local player last hit somebody with (for the kill banner)
// what the local player last hit somebody with (for the kill banner)
export function resetStats() { stat.shots = stat.hits = stat.streak = stat.bestStreak = 0; multi = 0; lastKillT = -99; for (const f of fighters) { f.spree = f.multiN = 0; f.multiT = -99; } }
export function announce(text, urgent = false) {
  $('announce').textContent = text;
  $('announce').classList.toggle('urgent', urgent);
  gs.announceT = 2.6;
}
export function banner(title, big, sub) {
  $('bannertitle').textContent = title; $('bannerbig').textContent = big; $('bannersub').textContent = sub;
  gs.bannerT = 2.2;
  const b = $('banner');
  b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
}
export function damageNumber(dmg, head) {
  const el = document.createElement('span');
  el.textContent = Math.round(dmg);
  if (head) el.className = 'head';
  el.style.left = rand(18, 44) + 'px'; el.style.top = rand(-48, -26) + 'px';
  $('dmgnums').append(el);
  setTimeout(() => el.remove(), 650);
}
