// Multiplayer over the relay server: host, clients, snapshots, witnesses.
import { placeBuild } from '../game/build.js';
import { r2, tdm, fighters, addRemote, cleanName, assignTeams, refreshLooks, removeRemote, MODES, MODE_NAME } from '../game/fighters.js';
import { running, broadcast, sendTo, net, fighterById, spawn, announce, damage, shotFx, resetStats, placeAt, hurtFx, onKill, onXp, slay, SHAME, setClown, sendHost, wornLook, RELAY, PID } from '../game/session.js';
import { opsOn, ops, setRules, applyRules, roundFx } from '../modes/tactical.js';
import { conqOn, conq, capFx, resetConq } from '../modes/conquest.js';
import { vehicles, vehState, seat, unseat, vehicleDamage, startDriving, stopDriving, vdesFx } from '../game/vehicles.js';
import { loot, boxDamage, worldOp, lootFx } from '../game/loot.js';
import { brOn, zone, zoneSet } from '../modes/royale.js';
import { story, storyState, coop, storyOpts, storyContinue, storySetup, storyHud, storySync, playCut, missionCut, cutEnd, storyEnd } from '../modes/campaign.js';
import { player, _o, _d, bots, LOBBY } from '../core.js';
import { setState, updateBotCount, maybeResize, setBots, setMode, showBots, showMode, myName, setStatus, lock, resizeArena, sizeFor, resetMatch, previewMap } from '../game/flow.js';
import { EYEC, EYE, rayWorld } from '../world/physics.js';
import { TS, groundH, boxes, kindOk } from '../world/world.js';
import { cleanLook } from '../figures.js';
import { setNetTarget } from '../game/bots.js';
import { clamp, $, newSeed } from '../util.js';
import { WEAPONS, projFx, clearProjs } from '../game/weapons.js';
import { castVote, startRound, switchTeam, setVotes, votes } from './lobby.js';
import { chatShow } from './chat.js';
import { buildMap } from '../world/mapgen.js';
import { MISSIONS } from '../story.js';
import { refreshWeaponHud } from '../ui/hud.js';
import { gs } from '../state.js';

export const snapshot = () => ({ t: 'snap', time: r2(gs.timeLeft), tm: tdm() ? 1 : 0, run: running() ? 1 : 0, o: opsOn() ? [ops.wins[0], ops.wins[1]] : undefined, z: brOn() ? [r2(zone.x), r2(zone.z), r2(zone.r)] : undefined, c: conqOn() ? [Math.floor(conq.score[0]), Math.floor(conq.score[1]), ...conq.pts.flatMap((p) => [p.own, r2(p.prog)])] : undefined, v: vehicles.map((v) => [v.id, ...vehState(v), Math.ceil(v.hp), v.alive ? 1 : 0, v.driver ? v.driver.id : '', v.air ? 1 : 0, v.gunner ? v.gunner.id : '']), l: loot.map((b) => (b.active ? 1 : 0)).join(''), st: story.on ? storyState() : undefined,
  f: fighters.filter((f) => f.active).map((f) => [f.id, r2(f.pos.x), r2(f.pos.y), r2(f.pos.z), r2(f.yaw), Math.ceil(f.hp), f.alive ? 1 : 0, f.kills, f.deaths, f.score, f.prot ? 1 : 0, f.team, f.crouch ? 1 : 0, f.item ?? -1, (f.bleed ? 1 : 0) | (f.legHit ? 2 : 0), f.spawnSeq, r2(f === player ? gs.pitch : f.pitch || 0)]) });
export const sendRoster = () => { broadcast({ t: 'roster', players: fighters.filter((f) => f.kind !== 'bot').map((f) => [f.id, f.name, f.team, f.cos || [0, -1, -1]]) }); if (gs.state === 'ended') setState('ended'); };
const PROJ_KINDS = ['k', 'g', 's', 'f', 't', 'b', 'r', 'p', 'u'];
const okVec = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
function sees(f, v) { // lenient line of sight: allows for lag and for leaning around a corner
  const dx = v.pos.x - f.pos.x, dz = v.pos.z - f.pos.z, d = Math.hypot(dx, dz) || 1, px = -dz / d, pz = dx / d;
  for (const so of [0, 1, -1]) for (const vo of [0, 1, -1]) for (const vy of [1.5, 0.5]) {
    _o.set(f.pos.x + px * so, f.pos.y + (f.crouch ? EYEC : EYE), f.pos.z + pz * so);
    _d.set(v.pos.x + px * vo - _o.x, v.pos.y + vy - _o.y, v.pos.z + pz * vo - _o.z);
    const dist = _d.length();
    _d.multiplyScalar(1 / dist);
    if (rayWorld(_o, _d) >= dist - 0.4) return true;
  }
  return false;
}
// ---- witnesses: every browser knows the map and watches the others; the server acts when enough of them agree
const watch = new Map();
let watchT = 0;
const watched = (id) => { let w = watch.get(id); if (!w) watch.set(id, (w = { bad: 0, air: 0, y: 0, miss: 0, pend: [], told: 0 })); return w; };
function report(w, id, why) { const t = performance.now(); if (t - w.told < 5000) return; w.told = t; sendTo('!', { t: 'sus', id, why }); }
export function noteHit(victim, dmg) { // remember what a hit should have done
  if (victim === player || victim.inVeh || !/^p\d+$/.test(victim.id)) return;
  const w = watched(victim.id), t = performance.now(), last = w.pend[w.pend.length - 1];
  if (last && t - last.t < 120) last.dmg += dmg; else w.pend.push({ t, dmg, hp: victim.hp, deaths: victim.deaths });
}
export function witness(dt) {
  if (gs.mode === 'solo' || (watchT += dt) < 0.25) return;
  const step = watchT, lim = gs.mapKind === 'land' ? TS : gs.S + 3, t = performance.now();
  watchT = 0;
  for (const f of fighters) {
    if (f === player || !f.active || !/^p\d+$/.test(f.id)) continue;
    const w = watched(f.id), x = f.pos.x, y = f.pos.y, z = f.pos.z;
    if (!f.alive || f.inVeh || gs.state !== 'playing') { w.bad = w.air = 0; w.pend.length = 0; w.y = y; continue; }
    let bad = Math.abs(x) > lim || Math.abs(z) > lim || y < groundH(x, z) - 1.2; // outside the map or under the ground
    if (!bad) for (const b of boxes) if (!b.dead && x > b.min.x + 0.2 && x < b.max.x - 0.2 && y + 0.5 > b.min.y + 0.2 && y + 0.5 < b.max.y - 0.2 && z > b.min.z + 0.2 && z < b.max.z - 0.2) { bad = true; break; } // inside a wall
    w.bad = bad ? w.bad + step : 0;
    const gap = Math.min(y - groundH(x, z), rayWorld(_o.set(x, y + 0.5, z), _d.set(0, -1, 0)) - 0.5); // hovering: nothing below and not falling
    w.air = gap > 3 ? (y >= w.y - 0.02 ? w.air + step : w.air) : 0;
    w.y = y;
    if (w.bad > 1.5) report(w, f.id, 'pos');
    if (w.air > 3) report(w, f.id, 'air');
    while (w.pend.length && t - w.pend[0].t > 900) { // hits that left no mark
      const p = w.pend.shift();
      if (p.dmg < 12 || net.clown) continue;
      w.miss = f.deaths !== p.deaths || f.hp <= p.hp - p.dmg * 0.35 ? 0 : w.miss + 1;
      if (w.miss >= 5) { w.miss = 0; report(w, f.id, 'god'); }
    }
  }
}
function hostOnData(from, m) {
  if (!m || typeof m !== 'object') return;
  const f = fighterById(from);
  if (m.t === 'join') {
    if (f) return;
    const nf = addRemote(from, cleanName(m.name));
    nf.cos = cleanLook(m.l);
    sendTo(from, { t: 'welcome', lobby: gs.lobby, votes: gs.voteCount, ended: gs.state === 'ended', seed: gs.mapSeed, size: gs.S, bots: gs.botLevel, mode: gs.gameMode, kind: gs.mapKind, tac: gs.tactical, coop: coop.on ? coop.i : undefined, st: story.on ? { i: story.i, o: storyOpts() } : undefined, ops: gs.worldOps });
    updateBotCount();
    assignTeams();
    sendRoster(); // after the teams are settled, so the waiting room shows them right
    if (gs.state !== 'ended' && !opsOn() && !brOn()) spawn(nf); // in "Einsatz" newcomers watch until the next round
    announce(`${nf.name} ist beigetreten`);
    maybeResize();
    return;
  }
  if (!f || f.kind !== 'remote') { if (m.t === 's') sendTo(from, { t: 'kicked' }); return; }
  f.lastSeen = performance.now();
  if (m.t === 'hit' || m.t === 'shot' || m.t === 'proj' || m.t === 'bhit') f.protectUntil = 0; // attacking ends spawn protection
  if (m.t === 's') {
    if (f.spawnSeq < 0) f.spawnSeq = m.q; // first update after a host change
    if (m.q === f.spawnSeq && Array.isArray(m.p) && m.p.length >= 4 && m.p.length <= 6 && m.p.every(Number.isFinite)) { setNetTarget(f, m.p[0], m.p[1], m.p[2], m.p[3]); f.crouch = !!m.p[4]; f.pitch = clamp(m.p[5] || 0, -1.5, 1.5); }
    if (f.inVeh && f.inVeh.driver === f && Array.isArray(m.v) && m.v.length === 9 && m.v.every(Number.isFinite)) { f.inVeh.net = m.v; f.inVeh.air = !!m.v[8]; }
  } else if (m.t === 'hit') {
    const v = fighterById(m.v);
    const ok = v && (v === f || f.inVeh || performance.now() - (f.projT || -1e9) < 12000 || sees(f, v));
    if (v && !ok) sendTo('!', { t: 'veto', id: v.id, by: f.id }); // tell the referee why this hit does not count
    if (ok && f.alive && Number.isFinite(m.dmg)) damage(v, f, clamp(m.dmg, 0, 400), !!m.head, m.z === 0 ? 0 : m.z === 2 ? 2 : 1);
  } else if (m.t === 'shot' && okVec(m.a) && okVec(m.b)) {
    const s = { t: 'shot', id: f.id, w: Number.isInteger(m.w) && WEAPONS[m.w] ? m.w : 0, q: m.q ? 1 : 0, a: m.a, b: m.b };
    shotFx(s);
    broadcast(s, f.id);
  } else if (m.t === 'proj' && PROJ_KINDS.includes(m.k) && okVec(m.p) && okVec(m.v)) {
    f.projT = performance.now();
    const s = { t: 'proj', k: m.k, id: f.id, p: m.p, v: m.v };
    projFx(s);
    broadcast(s, f.id);
  } else if (['bots', 'mode', 'vote', 'rules', 'team'].includes(m.t) && (story.on || coop.on)) { /* a mission has its own rules */ }
  else if (m.t === 'bots') setBots(+m.d, f.name);
  else if (m.t === 'mode') setMode(m.m, f.name);
  else if (m.t === 'vote') castVote(f.id, m.k);
  else if (m.t === 'rules') setRules(!!m.on, f.name);
  else if (m.t === 'kit') { f.item = clamp(m.i | 0, -1, 4); f.tough = !!m.g; }
  else if (m.t === 'band') { f.bleed = f.legHit = false; }
  else if (m.t === 'look') { f.cos = cleanLook(m.l); refreshLooks(); sendRoster(); }
  else if (m.t === 'start') { if (gs.state === 'ended') { if (story.on) storyContinue(); else startRound(); } }
  else if (m.t === 'team') switchTeam(f);
  else if (m.t === 'chat' && typeof m.m === 'string' && performance.now() > (f.chatT || 0)) { f.chatT = performance.now() + 400; const c = { t: 'chat', id: f.id, name: f.name, m: m.m.replace(/[\u0000-\u001f]/g, ' ').slice(0, 120) }; broadcast(c); chatShow(c); }
  else if (m.t === 'enter') {
    const v = vehicles.find((x) => x.id === m.v);
    if (v && v.alive && !f.inVeh && f.alive && Math.hypot(v.pos.x - f.pos.x, v.pos.z - f.pos.z) < 9) seat(v, f);
  } else if (m.t === 'exit') { if (f.inVeh) unseat(f.inVeh, f); }
  else if (m.t === 'vhit' && Number.isFinite(m.dmg)) {
    const v = vehicles.find((x) => x.id === m.v);
    if (v) vehicleDamage(v, f, v.driver === f ? m.dmg : clamp(m.dmg, 0, 450)); // only the driver may wreck their own vehicle outright
  }
  else if (m.t === 'build') placeBuild(f, m.b);
  else if (m.t === 'bhit' && Number.isInteger(m.i) && Number.isFinite(m.d)) boxDamage(m.i, clamp(m.d, 0, 700), Array.isArray(m.p) && m.p.length === 3 && m.p.every(Number.isFinite) ? m.p : undefined);
}
function hostOnClose(id) {
  const f = fighterById(id);
  if (gs.mode !== 'host' || !f || f.kind !== 'remote') return;
  removeRemote(f);
  announce(`${f.name} hat die Runde verlassen`);
  updateBotCount();
  assignTeams();
  sendRoster();
  maybeResize();
}
function clientOnData(m) {
  if (!m || typeof m !== 'object') return;
  net.lastSeen = performance.now();
  if (m.t === 'welcome') {
    if (gs.mode !== 'solo') return;
    clearInterval(net.joinTimer);
    gs.mode = 'client';
    gs.mapKind = kindOk(m.kind);
    if (Number.isFinite(m.seed)) buildMap(m.seed, m.size);
    if (Array.isArray(m.ops)) for (const o of m.ops.slice(0, 6000)) worldOp(o, true, true);
    if (Number.isFinite(m.bots)) { gs.botLevel = m.bots; showBots(); }
    gs.gameMode = MODES.includes(m.mode) ? m.mode : 'ffa'; showMode(); refreshLooks();
    gs.tactical = !!m.tac; applyRules();
    gs.lobby = !!m.lobby; setVotes(m.votes);
    coop.on = Number.isInteger(m.coop) && !!MISSIONS[m.coop]; coop.i = coop.on ? m.coop : 0;
    if (m.st && MISSIONS[m.st.i]) { storySetup(m.st.i, m.st.o || {}); refreshLooks(); storyHud(); } // a mission is under way
    player.name = myName();
    player.alive = false; player.kills = player.deaths = player.score = 0; player.hp = 100;
    for (const b of bots) { b.active = false; b.alive = false; b.mesh.group.visible = false; b.net.has = false; }
    $('feed').innerHTML = '';
    resetStats(); net.rosterInit = false;
    gs.cur = gs.slots[0]; refreshWeaponHud(); setStatus('');
    setState(m.ended ? 'ended' : 'paused');
    if (!m.ended) lock();
    return;
  }
  if (gs.mode !== 'client') return;
  switch (m.t) {
    case 'kicked': leaveSession('Zeitüberschreitung – bitte erneut beitreten.'); break;
    case 'roster': {
      const ids = new Set(m.players.map((p) => p[0]));
      for (const [id, name] of m.players) if (id !== player.id && !fighterById(id)) { const f = addRemote(id, cleanName(name)); if (net.rosterInit) announce(`${f.name} ist beigetreten`); }
      for (const f of fighters.filter((f) => f.kind === 'remote' && !ids.has(f.id))) { removeRemote(f); announce(`${f.name} hat die Runde verlassen`); }
      net.rosterInit = true;
      for (const [id, , team, cos] of m.players) { const f = fighterById(id); if (!f) continue; if (team === 0 || team === 1) f.team = team; if (f !== player) f.cos = cleanLook(cos); }
      refreshLooks();
      if (gs.state === 'ended') setState('ended');
      break;
    }
    case 'snap': {
      gs.timeLeft = m.time;
      if (typeof m.l === 'string') for (let i = 0; i < loot.length; i++) loot[i].active = m.l[i] === '1';
      if (Array.isArray(m.st) && story.on) storySync(m.st);
      if (Array.isArray(m.z) && m.z.length === 3 && m.z.every(Number.isFinite)) zoneSet(m.z);
      if (Array.isArray(m.o)) { ops.wins[0] = m.o[0] | 0; ops.wins[1] = m.o[1] | 0; }
      if (Array.isArray(m.c)) { conq.score[0] = m.c[0]; conq.score[1] = m.c[1]; conq.pts.forEach((p, i) => { p.own = m.c[2 + i * 2]; p.prog = m.c[3 + i * 2]; }); }
      if (Array.isArray(m.v)) {
        for (const f of fighters) if (f !== player) f.inVeh = null;
        for (const e of m.v) {
          const v = vehicles.find((x) => x.id === e[0]);
          if (!v) continue;
          const drv = e[11] ? fighterById(e[11]) || null : null;
          const gun = e[13] ? fighterById(e[13]) || null : null, mine = drv === player || gun === player;
          v.hp = e[9]; v.driver = drv; v.gunner = gun;
          if (gun && gun !== player) gun.inVeh = v;
          if (e[10] && !v.alive) { v.alive = true; v.net = null; v.pos.set(e[1], e[2], e[3]); } else if (!e[10]) v.alive = false;
          if (drv && drv !== player) drv.inVeh = v;
          if (v !== gs.driving || gs.gunner) { v.net = e.slice(1, 9); v.air = !!e[12]; }
          if (mine && !gs.driving && performance.now() > gs.exitGrace && player.alive) { player.inVeh = v; startDriving(v, gun === player); }
          if (gs.driving === v && (!mine || gs.gunner !== (gun === player))) { stopDriving(); player.inVeh = null; }
        }
      }
      const seen = new Set();
      let looks = false;
      for (const [id, x, y, z, yaw, hp, alive, kills, deaths, score, prot, team, crouch, item, fl, , look] of m.f) {
        const f = fighterById(id);
        if (!f) continue;
        seen.add(id);
        if (f.team !== team && (team === 0 || team === 1)) { f.team = team; looks = true; }
        if (f !== player) { f.crouch = !!crouch; f.item = item; f.pitch = clamp(+look || 0, -1.5, 1.5); } else if (performance.now() > gs.flagGrace) { player.bleed = !!(fl & 1); player.legHit = !!(fl & 2); }
        f.active = true; f.hp = hp; f.kills = kills; f.deaths = deaths; f.score = score; f.prot = !!prot && !(f === player && gs.protGone);
        if (f === player) continue;
        if (alive && !f.alive) f.net.has = false; // respawned: snap to the new position
        f.alive = !!alive;
        if (!alive && f.deadT > 50) f.deadT = 50;
        setNetTarget(f, x, y, z, yaw);
      }
      for (const b of bots) if (!seen.has(b.id) && b.active) { b.active = false; b.alive = false; b.mesh.group.visible = false; }
      if (looks) refreshLooks();
      break;
    }
    case 'spawn':
      player.spawnSeq = m.seq; player.hp = 100; player.alive = true; player.prot = true; gs.protGone = false;
      placeAt(player, m.x, m.z, m.yaw);
      break;
    case 'dmg': hurtFx(fighterById(m.from), m.dmg); break;
    case 'kill': { const k = fighterById(m.k), v = fighterById(m.v); if (k && v) onKill(k, v, m.head); break; }
    case 'shot': if (okVec(m.a) && okVec(m.b)) shotFx(m); break;
    case 'loot': lootFx(m); break;
    case 'cap': capFx(m); break;
    case 'chat': chatShow(m); break;
    case 'note': announce(String(m.m)); break;
    case 'story':
      if (!MISSIONS[m.i]) break;
      storySetup(m.i, m.o || {}); coop.on = true; coop.i = m.i; gs.lobby = false;
      refreshLooks(); storyHud();
      if (m.cut) playCut(missionCut(m.i), () => { setState('paused'); lock(); }); else setState(gs.state);
      break;
    case 'cutend': if (gs.state === 'cut' && story.on && !story.over) cutEnd(); break; // the host is through with the briefing: off we go
    case 'votes': setVotes(m.c); break;
    case 'round': if (Array.isArray(m.wins)) roundFx(m); break;
    case 'cfg': gs.gameMode = MODES.includes(m.mode) ? m.mode : 'ffa'; gs.tactical = !!m.tac; showMode(); refreshLooks(); if (gs.state === 'ended') setState('ended'); break;
    case 'vdes': if (okVec(m.p)) vdesFx(m); break;
    case 'wop': worldOp(m.o, false, true); break;
    case 'proj': if (PROJ_KINDS.includes(m.k) && okVec(m.p) && okVec(m.v)) projFx(m); break;
    case 'end':
      setState('ended');
      if (document.pointerLockElement) document.exitPointerLock();
      break;
    case 'size': if (Number.isFinite(m.s)) resizeArena(m.s); break;
    case 'bots': if (Number.isFinite(m.d)) { gs.botLevel = m.d; showBots(String(m.who || '')); } break;
    case 'reset':
      gs.mapKind = kindOk(m.kind);
      if (Number.isFinite(m.seed)) buildMap(m.seed, m.size);
      { const was = gs.gameMode; gs.gameMode = MODES.includes(m.mode) ? m.mode : 'ffa'; showMode(); refreshLooks(); if (was !== gs.gameMode) announce(MODE_NAME[gs.gameMode]); }
      gs.tactical = !!m.tac; applyRules();
      if (m.keep) break; // next round of the same match
      gs.lobby = false; resetConq();
      if (performance.now() < gs.wantLockUntil) { gs.wantLockUntil = 0; setState('paused'); lock(); }
      $('feed').innerHTML = '';
      resetStats();
      if (gs.state === 'ended') setState('paused');
      break;
  }
}
// the previous host left: this browser takes over the simulation from the state it has been mirroring
function promoteToHost() {
  gs.mode = 'host';
  gs.botsOn = gs.botLevel > 0; // the session keeps its bot setting
  const t = performance.now();
  for (const f of fighters) {
    f.net.has = false; f.lastHitT = -99;
    if (f.kind === 'bot') {
      f.vel.set(0, 0, 0); f.onGround = false;
      f.path = null; f.target = null; f.seeT = 0; f.attacker = null; f.stuckT = 0;
      if (!f.alive) f.respawnT = 2;
    } else if (f.kind === 'remote') { f.lastSeen = t; f.spawnSeq = -1; if (!f.alive) f.respawnT = 1; }
  }
  if (!player.alive) player.respawnT = Math.max(player.respawnT, 0.5);
  sendRoster();
  updateBotCount();
  announce('Der Host ist gegangen – du bist jetzt Host');
  if (gs.state !== 'playing') setState(gs.state); // refresh the menu (e.g. "Neue Runde" becomes available)
}
function onRelay(ws, m, code, create) {
  if (!m || typeof m !== 'object') return;
  if (m.t === 'err') {
    net.ws = null;
    ws.close();
    if (m.e === 'taken' && create) return hostRoom();
    return setStatus(m.e === 'notfound' ? 'Raum ' + code + ' wurde nicht gefunden.' : m.e === 'full' ? 'Der Raum ist voll.' : 'Verbindungsfehler.');
  }
  if (m.t === 'xp') return onXp(m);
  if (m.t === 'die') { const v = fighterById(m.v); if (gs.mode === 'host' && v && v.alive && v.active && running()) slay(v, fighterById(m.k) || v, false); return; } // the referee's account ran empty
  if (m.t === 'shame') { const f = fighterById(m.id); if (f) { chatShow({ id: f.id, name: '🤡 ' + f.name, m: SHAME[(Math.random() * SHAME.length) | 0] }); f.shameT = 3; } return; }
  if (m.t === 'clown') return setClown(m.id, m.why);
  if (m.t === 'hello') {
    net.clown = false; $('clownbar').style.display = 'none'; net.clowns = Array.isArray(m.clowns) ? m.clowns : [];
    if (net.clowns.includes(m.you)) setTimeout(() => setClown(m.you), 0);
    net.myId = m.you; net.hostId = m.host; net.code = code; net.lastSeen = performance.now();
    player.id = m.you;
    if (m.host === m.you) return startAsHost();
    const ask = () => { if (net.ws === ws && gs.mode === 'solo') sendHost({ t: 'join', name: myName(), l: wornLook() }); };
    ask();
    clearInterval(net.joinTimer);
    net.joinTimer = setInterval(ask, 2000); // repeated in case the host changes while we are joining
    return;
  }
  if (m.t === 'peer-') {
    if (net.clowns) net.clowns = net.clowns.filter((id) => id !== m.id); // the id may be handed to somebody innocent next
    { const f = fighterById(m.id); if (f) f.clown = false; }
    if (gs.mode === 'host') return hostOnClose(m.id);
    const wasHost = m.id === net.hostId;
    net.hostId = m.host; net.lastSeen = performance.now();
    if (m.host !== net.myId || !wasHost) return;
    if (gs.mode === 'solo') return startAsHost(); // everybody left while we were still joining
    const old = fighterById(m.id);
    if (old && old.kind === 'remote') removeRemote(old);
    promoteToHost();
    return;
  }
  if (typeof m.from !== 'string') return;
  if (gs.mode === 'host') hostOnData(m.from, m.d);
  else if (m.from === net.hostId) clientOnData(m.d);
}
function startAsHost() {
  clearInterval(net.joinTimer);
  gs.mode = 'host';
  gs.botLevel = gs.difficulty; gs.botsOn = gs.botLevel > 0; showBots();
  gs.gameMode = gs.modePref; gs.mapKind = gs.kindPref; gs.tactical = gs.tacPref; showMode();
  for (const f of fighters) f.teamSet = false;
  player.name = myName();
  setStatus('');
  if (coop.want) { // a story room: wait for the comrades in front of the first mission's map
    const m = MISSIONS[coop.i];
    coop.want = false; coop.on = true; gs.lobby = true; votes.clear(); setVotes();
    gs.gameMode = m.type === 'conq' ? 'conq' : 'tdm'; gs.mapKind = m.kind; gs.tactical = false; showMode();
    buildMap(m.seed, m.size);
    updateBotCount();
    return setState('ended');
  }
  if (LOBBY) { // open the waiting room: map in the background, nobody spawned yet
    gs.lobby = true; votes.clear(); setVotes();
    buildMap(newSeed(), sizeFor());
    assignTeams();
    return setState('ended');
  }
  resetMatch();
  setState('paused');
  lock();
}
function connect(code, create) {
  let ws;
  try { ws = new WebSocket(`${RELAY}/ws/${code}?mode=${create ? 'create' : 'join'}&pid=${PID}`); }
  catch { return setStatus('Der Spielserver ist nicht erreichbar.'); }
  net.ws = ws;
  ws.onmessage = (e) => {
    if (net.ws !== ws) return;
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    onRelay(ws, m, code, create);
  };
  ws.onclose = (e) => {
    if (net.ws !== ws) return;
    if (e.code === 4001) return leaveSession('🤡 Beim Schummeln erwischt. Der Raum läuft ohne dich als Leiter weiter.');
    if (gs.mode === 'solo') { net.ws = null; clearInterval(net.joinTimer); setStatus('Der Spielserver ist nicht erreichbar.'); }
    else leaveSession('Die Verbindung zum Spielserver wurde getrennt.');
  };
}
export function leaveSession(msg = '') {
  $('clownbar').style.display = 'none';
  const ws = net.ws;
  net.ws = null; net.code = ''; net.myId = net.hostId = '';
  gs.lobby = false; coop.on = false; votes.clear(); setVotes(); $('chatlog').innerHTML = '';
  clearInterval(net.joinTimer);
  gs.mode = 'solo';
  if (ws) ws.close();
  for (const f of fighters.filter((f) => f.kind === 'remote')) removeRemote(f);
  storyEnd();
  clearProjs();
  player.id = 'p0';
  if (document.pointerLockElement) document.exitPointerLock();
  setState('menu');
  setStatus(msg);
  previewMap();
}
// players whose browser froze or lost its network are detected by silence
export function heartbeat() {
  const t = performance.now();
  if (gs.mode === 'host') {
    broadcast({ t: 'ping' });
    for (const f of fighters.filter((f) => f.kind === 'remote')) if (t - f.lastSeen > 8000) hostOnClose(f.id);
  } else if (gs.mode === 'client') {
    sendHost({ t: 'ping' });
    if (t - net.lastSeen > 10000) leaveSession('Die Verbindung zum Host ist abgerissen.');
  }
}
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const randomCode = () => Array.from({ length: 4 }, () => CODE_CHARS[(Math.random() * CODE_CHARS.length) | 0]).join('');
export function hostRoom(fixedCode) {
  if (net.ws) return;
  setStatus('Erstelle Raum …');
  connect(fixedCode || randomCode(), true);
}
export function joinRoom(raw) {
  if (net.ws) return;
  const code = String(raw).trim().toUpperCase();
  if (!/^[A-Z0-9]{4}$/.test(code)) return setStatus('Bitte den vierstelligen Raumcode eingeben.');
  setStatus('Verbinde mit Raum ' + code + ' …');
  connect(code, false);
  const ws = net.ws;
  setTimeout(() => { if (net.ws === ws && gs.mode === 'solo') { net.ws = null; clearInterval(net.joinTimer); ws.close(); setStatus('Keine Antwort vom Raum. Bitte erneut versuchen.'); } }, 12000);
}
export function startSolo() {
  if (net.ws) return;
  storyEnd();
  gs.mode = 'solo';
  gs.botLevel = gs.difficulty; gs.botsOn = gs.botLevel > 0; showBots();
  gs.gameMode = gs.modePref; gs.mapKind = gs.kindPref; gs.tactical = gs.tacPref; showMode();
  for (const f of fighters) f.teamSet = false;
  player.name = myName();
  setStatus('');
  resetMatch();
  setState('paused');
  lock();
}
