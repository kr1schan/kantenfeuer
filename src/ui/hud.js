// HUD, scoreboard, radar.
import { perk } from '../shop.js';
import { fighters, tdm, TEAM_COL, esc, teamScore, TEAM_NAME, mate } from '../game/fighters.js';
import { player, radar, rctx, ammo, mags, camera } from '../core.js';
import { stat, net, announce, dmgInds } from '../game/session.js';
import { $, clamp, lerp, V3 } from '../util.js';
import { WEAPONS, special } from '../game/weapons.js';
import { boxes, land, groundH } from '../world/world.js';
import { conqOn, conq, modeScore } from '../modes/conquest.js';
import { vehicles, nearVehicle, VSPEC } from '../game/vehicles.js';
import { loot, buffs } from '../game/loot.js';
import { tac, opsOn, ops, BAND, spectated } from '../modes/tactical.js';
import { tone } from '../fx/audio.js';
import { brOn, zone } from '../modes/royale.js';
import { gs } from '../state.js';

export const ranked = () => fighters.filter((f) => f.active).sort((a, b) => b.score - a.score || a.deaths - b.deaths);
export const hex = (c) => '#' + c.toString(16).padStart(6, '0');
export function boardHtml() {
  const head = '<table class="score"><tr><th>#</th><th>Name</th><th>Kills</th><th>Tode</th><th>Punkte</th></tr>';
  const row = (f, i) => `<tr${f.isPlayer ? ' class="me"' : ''}><td>${i + 1}</td><td><i class="dot" style="background:${hex(f.look === undefined || !f.mesh ? (tdm() ? TEAM_COL[f.team] : f.color) : f.look)}"></i>${esc(f.name)}${f.kind === 'bot' ? '<small>Bot</small>' : ''}</td><td>${f.kills}</td><td>${f.deaths}</td><td>${f.score}</td></tr>`;
  if (tdm()) {
    const order = teamScore(0) >= teamScore(1) ? [0, 1] : [1, 0];
    return head + order.map((t) => `<tr class="team"><td colspan="4" style="color:${hex(TEAM_COL[t])}">Team ${TEAM_NAME[t]}</td><td style="color:${hex(TEAM_COL[t])}">${teamScore(t)}</td></tr>` +
      ranked().filter((f) => f.team === t).map(row).join('')).join('') + '</table>';
  }
  return head + ranked().map(row).join('') + '</table>';
}
export function statsHtml() {
  const kd = player.deaths ? (player.kills / player.deaths).toFixed(2) : player.kills.toFixed(2);
  const acc = stat.shots ? Math.round(stat.hits / stat.shots * 100) + '%' : '–';
  return `<div class="stats"><div><b>${player.kills}</b><span>Kills</span></div><div><b>${player.deaths}</b><span>Tode</span></div><div><b>${kd}</b><span>K/D</span></div><div><b>${acc}</b><span>Trefferquote</span></div><div><b>${stat.bestStreak}</b><span>Beste Serie</span></div></div>`;
}
export function showBoard(on) {
  if (on) $('board').innerHTML = boardHtml();
  $('board').classList.toggle('hidden', !on);
}
export function refreshWeaponHud() {
  $('wname').textContent = WEAPONS[gs.cur].name;
  $('slots').innerHTML = gs.slots.map((wi, k) => `<span class="${wi === gs.cur ? 'on' : ''}"><kbd>${k + 1}</kbd>${WEAPONS[wi].short}</span>`).join('');
}
const mapCv = document.createElement('canvas');
export function drawMap() {
  mapCv.width = mapCv.height = (gs.S * 2 + 2) * 4; // also clears it
  const g = mapCv.getContext('2d');
  g.scale(4, 4); g.translate(gs.S + 1, gs.S + 1);
  g.fillStyle = 'rgba(255,255,255,0.07)'; g.fillRect(-gs.S, -gs.S, gs.S * 2, gs.S * 2);
  for (let pass = 0; pass < 2; pass++) for (let i = 5; i < boxes.length; i++) {
    const b = boxes[i], raised = b.min.y >= 2;
    if (raised !== (pass === 0) || b.max.y < 0.9) continue;
    g.fillStyle = raised ? 'rgba(94,224,208,0.2)' : 'rgba(255,255,255,0.42)';
    g.fillRect(b.min.x, b.min.z, b.max.x - b.min.x, b.max.z - b.min.z);
  }
  g.fillStyle = 'rgba(94,224,208,0.9)';
  for (const p of gs.pads) g.fillRect(p.x - 1, p.z - 1, 2, 2);
}
function drawRadar() {
  const R = radar.width / 2, sc = R / (land() ? 60 : 32);
  rctx.clearRect(0, 0, R * 2, R * 2);
  rctx.save();
  rctx.beginPath(); rctx.arc(R, R, R, 0, Math.PI * 2); rctx.clip();
  rctx.fillStyle = 'rgba(13,11,28,0.62)'; rctx.fillRect(0, 0, R * 2, R * 2);
  rctx.translate(R, R); rctx.rotate(player.yaw); rctx.scale(sc, sc); rctx.translate(-player.pos.x, -player.pos.z);
  rctx.drawImage(mapCv, -gs.S - 1, -gs.S - 1, gs.S * 2 + 2, gs.S * 2 + 2);
  if (brOn() && zone.r < 900) { rctx.strokeStyle = '#ff5c38'; rctx.lineWidth = 1.6 / sc; rctx.beginPath(); rctx.arc(zone.x, zone.z, zone.r, 0, Math.PI * 2); rctx.stroke(); }
  if (conqOn()) for (const p of conq.pts) { rctx.fillStyle = p.own < 0 ? '#dddddd' : hex(TEAM_COL[p.own]); rctx.globalAlpha = 0.5; rctx.beginPath(); rctx.arc(p.x, p.z, p.r, 0, Math.PI * 2); rctx.fill(); rctx.globalAlpha = 1; }
  for (const v of vehicles) if (v.alive) { rctx.fillStyle = v === gs.driving ? '#ffffff' : tdm() ? hex(TEAM_COL[v.driver ? v.driver.team : v.team]) : '#cfd3dc'; const q = v.kind === 'bike' ? 3 : v.kind === 'plane' ? 6 : 4; rctx.fillRect(v.pos.x - q / 2, v.pos.z - q / 2, q, q); }
  for (const b of loot) if (b.active && !b.off && !tac()) { rctx.fillStyle = b.rich ? '#c77dff' : '#ffd27a'; rctx.fillRect(b.x - 0.9, b.z - 0.9, 1.8, 1.8); }
  for (const f of fighters) { // enemies show up when they are close or have just fired
    if (f === player || !f.active || !f.alive) continue;
    const friend = mate(f, player), near = Math.hypot(f.pos.x - player.pos.x, f.pos.z - player.pos.z) < 10;
    const a = friend || (near && !tac()) || perk('xray') ? 1 : clamp(f.radarT, 0, 1); // team mates are always on the radar; tactical: enemies only when they fire
    if (a <= 0) continue;
    rctx.globalAlpha = a; rctx.fillStyle = friend ? hex(TEAM_COL[f.team]) : '#ff5a4a';
    rctx.beginPath(); rctx.arc(f.pos.x, f.pos.z, 1.5, 0, Math.PI * 2); rctx.fill();
  }
  rctx.restore();
  rctx.fillStyle = '#fff';
  rctx.beginPath(); rctx.moveTo(R, R - 13); rctx.lineTo(R + 9, R + 10); rctx.lineTo(R, R + 5); rctx.lineTo(R - 9, R + 10); rctx.closePath(); rctx.fill();
}
let hudCache = '', lastRank = 0, lastTl = 999, speedCache = '';
export function updateHud(dt) {
  const w = WEAPONS[gs.cur], hp = Math.ceil(player.hp);
  const list = ranked(), rank = list.indexOf(player) + 1;
  const tl = Math.max(0, Math.ceil(gs.timeLeft));
  const rival = list[rank === 1 ? 1 : 0];
  const lowAmmo = !w.melee && w.mag > 1 && ammo[gs.cur] <= Math.ceil(w.mag * 0.25);
  const key = [hp, ammo[gs.cur], gs.cur, tl, rank, list.length, player.score, rival && rival.id, rival && rival.score, gs.reloadT > 0, player.alive, net.code, gs.nades, special.s, special.f, mags[gs.cur], tac(), player.bleed, player.legHit, gs.mapName, Math.ceil(buffs.dmg), Math.ceil(buffs.speed), gs.gameMode, player.team, tdm() && modeScore(0), tdm() && modeScore(1), conqOn() && conq.pts.map((p) => p.own + ':' + Math.round(p.prog * 20)).join()].join('|');
  if (key !== hudCache) {
    hudCache = key;
    $('hp').textContent = hp;
    $('hpfill').style.width = $('hplag').style.width = Math.min(hp, 100) + '%';
    $('health').classList.toggle('over', hp > 100);
    $('buffs').innerHTML = (buffs.dmg > 0 ? `<span class="dmg">×2 Schaden <b>${Math.ceil(buffs.dmg)}</b></span>` : '') + (buffs.speed > 0 ? `<span>Tempo <b>${Math.ceil(buffs.speed)}</b></span>` : '');
    $('health').classList.toggle('low', hp <= 35);
    $('ammo').textContent = ammo[gs.cur];
    $('mag').textContent = tac() && !w.melee ? ` · ${mags[gs.cur]} Mag` : '/' + w.mag;
    $('ammofill').style.width = (ammo[gs.cur] / w.mag * 100) + '%';
    $('weapon').classList.toggle('low', lowAmmo);
    $('timer').textContent = `${(tl / 60) | 0}:${String(tl % 60).padStart(2, '0')}`;
    $('timer').classList.toggle('urgent', tl <= 10);
    if (tdm()) {
      const me = player.team, foe = 1 - me;
      $('myscore').textContent = modeScore(me); $('myscore').style.color = hex(TEAM_COL[me]);
      $('rank').textContent = `Dein Team · ${TEAM_NAME[me]}`;
      $('leadscore').textContent = modeScore(foe); $('leadscore').style.color = hex(TEAM_COL[foe]);
      $('leadname').textContent = `Team ${TEAM_NAME[foe]}` + (conqOn() ? ` · Ziel ${conq.goal}` : opsOn() ? ` · bis ${ops.goal}` : '');
    } else {
      $('myscore').style.color = $('leadscore').style.color = '';
      $('myscore').textContent = player.score;
      $('rank').textContent = `Du · Platz ${rank}/${list.length}`;
      $('leadscore').textContent = rival ? rival.score : '';
      $('leadname').textContent = rival ? `${rank === 1 ? 'Verfolger' : 'Führt'} · ${rival.name}` : '';
    }
    $('conq').classList.toggle('hidden', !conqOn());
    if (conqOn()) $('conq').innerHTML = conq.pts.map((p, i) => `<span style="background:${p.own < 0 ? 'rgba(255,255,255,.25)' : hex(TEAM_COL[p.own])}">${'ABC'[i]}<i style="width:${Math.abs(p.prog) * 100}%;background:${hex(TEAM_COL[p.prog > 0 ? 1 : 0])}"></i></span>`).join('');
    $('roomtag').textContent = gs.mapName + (net.code ? ` · Raum ${net.code}` : '');
    $('nades').children[1].classList.toggle('on', gs.nades >= 1); $('nades').children[2].classList.toggle('on', gs.nades >= 2);
    $('smokeI').classList.toggle('on', special.s > 0); $('flashI').classList.toggle('on', special.f > 0);
    $('hint').textContent = tac() && player.alive && (player.bleed || player.legHit) ? (player.bleed ? 'Blutung' : 'Beintreffer') + ' · B halten zum Verbinden' : !player.alive || gs.reloadT > 0 || w.melee ? '' : ammo[gs.cur] === 0 ? 'Magazin leer' : lowAmmo ? 'R · Nachladen' : '';
  }
  if (tl !== lastTl) {
    if (tl === 60) announce('Noch 60 Sekunden');
    else if (tl <= 10 && tl > 0) { announce(`Noch ${tl}`, true); tone(880, 880, 0.05, 0.14, 'square'); }
    lastTl = tl;
  }
  if (rank !== lastRank) {
    if (rank === 1 && lastRank > 1 && player.score > 0) announce('Du übernimmst die Führung!');
    lastRank = rank;
  }
  $('reloadring').style.opacity = gs.reloadT > 0 || gs.bandT > 0 || gs.charge > 0 ? 1 : 0;
  if (gs.bandT > 0) $('reloadarc').style.strokeDashoffset = 113 * (1 - gs.bandT / BAND()); else if (gs.charge > 0) $('reloadarc').style.strokeDashoffset = 113 * (1 - gs.charge); else if (gs.reloadT > 0) $('reloadarc').style.strokeDashoffset = 113 * (gs.reloadT / gs.reloadDur);
  const sp = Math.hypot(player.vel.x, player.vel.z);
  const gap = 5 + (lerp(w.spread, w.adsSpread, gs.ads) + (sp > 2.5 ? 0.008 : 0) + (player.onGround ? 0 : 0.02)) * 420 + gs.vmKick * 4;
  const ch = $('crosshair');
  ch.style.setProperty('--gap', gap.toFixed(1) + 'px');
  ch.style.opacity = gs.driving ? 1 : !player.alive || gs.reloadT > 0 || (w.scope && gs.ads > 0.5) ? 0 : 1;
  gs.hitT -= dt; gs.killFlashT -= dt;
  $('hitmarker').style.opacity = player.alive ? clamp(gs.hitT / 0.12, 0, 1) : 0;
  $('hitmarker').classList.toggle('kill', gs.killFlashT > 0);
  gs.vignette = Math.max(0, gs.vignette - dt * 1.4); $('vignette').style.opacity = gs.vignette;
  $('lowhp').style.opacity = player.alive ? Math.max(clamp((40 - player.hp) / 40, 0, 1) * 0.75, tac() && player.bleed ? 0.4 : 0) : 0;
  { const who = spectated(); $('death').style.opacity = who ? 0 : 1; const st = who ? `Zuschauer · ${who.name}` : ''; if ($('spec').textContent !== st) $('spec').textContent = st; }
  for (const d of dmgInds) {
    if (d.t <= 0) continue;
    d.t -= dt;
    const dx = d.x - player.pos.x, dz = d.z - player.pos.z;
    const ang = Math.atan2(dx * Math.cos(player.yaw) - dz * Math.sin(player.yaw), -dx * Math.sin(player.yaw) - dz * Math.cos(player.yaw));
    d.el.style.opacity = player.alive ? clamp(d.t / 0.5, 0, 1) : 0;
    d.el.style.transform = `rotate(${ang}rad)`;
  }
  gs.bannerT -= dt; $('banner').style.opacity = clamp(gs.bannerT / 0.4, 0, 1);
  gs.announceT -= dt; $('announce').style.opacity = clamp(gs.announceT / 0.4, 0, 1);
  const spTxt = player.alive && sp > 0.5 ? sp.toFixed(1) + ' m/s' : '';
  if (spTxt !== speedCache) { speedCache = spTxt; $('speed').textContent = spTxt; $('speed').classList.toggle('fast', sp > 8); }
  if (!player.alive) $('respawnfill').style.width = clamp(1 - player.respawnT / 3, 0, 1) * 100 + '%';
  $('shield').style.opacity = player.alive && player.prot ? 1 : 0;
  const nv = !gs.driving && vehicles.length && player.alive ? nearVehicle() : null, vh = gs.driving ? 'E · Aussteigen' : nv ? `E · ${VSPEC[nv.kind].name} ${nv.driver ? '· ans Bord-MG' : 'besteigen'}` : '';
  if ($('vhint').textContent !== vh) $('vhint').textContent = vh;
  $('veh').classList.toggle('hidden', !gs.driving);
  if (gs.driving) {
    $('vname').textContent = VSPEC[gs.driving.kind].name;
    $('vhp').style.width = clamp(gs.driving.hp / VSPEC[gs.driving.kind].hp * 100, 0, 100) + '%';
    $('vinfo').textContent = gs.gunner ? 'Bordschütze · Maus zielt, Klick feuert' : gs.driving.kind === 'jeep' || gs.driving.kind === 'bike' ? `${Math.round(Math.abs(gs.driving.speed) * 3.6)} km/h${gs.driving.kind === 'bike' ? '' : gs.driving.gunner ? ` · am MG: ${gs.driving.gunner.name}` : ' · Klick feuert das MG'}` : gs.driving.kind === 'tank' ? (gs.driving.fireCd > 0 ? `Lädt ${gs.driving.fireCd.toFixed(1)} s` : 'Kanone bereit') : gs.driving.air ? `${gs.driving.warn ? 'HOCHZIEHEN! · ' : ''}${Math.round(gs.driving.speed * 3.6)} km/h · ${Math.round(gs.driving.pos.y - groundH(gs.driving.pos.x, gs.driving.pos.z))} m · Bombe ${gs.driving.bombCd > 0 ? 'lädt' : 'bereit'}` : 'W halten zum Starten';
  }
  mark($('vaim'), gs.driving && player.alive ? gs.driving.aimP : null, gs.driving && gs.driving.aimOk);
  mark($('vbomb'), gs.driving && player.alive ? gs.driving.bombP : null, false);
  drawRadar();
}
const _mk = new V3();
function mark(el, p, ok) { // pin a marker of the head-up display to a point in the world
  if (!p) { el.style.display = 'none'; return; }
  camera.updateMatrixWorld();
  _mk.copy(p).project(camera);
  if (_mk.z > 1 || Math.abs(_mk.x) > 1.1 || Math.abs(_mk.y) > 1.1) { el.style.display = 'none'; return; }
  el.style.display = 'block';
  el.style.transform = `translate(${((_mk.x * 0.5 + 0.5) * innerWidth).toFixed(1)}px, ${((0.5 - _mk.y * 0.5) * innerHeight).toFixed(1)}px)`;
  el.classList.toggle('ok', !!ok);
}
