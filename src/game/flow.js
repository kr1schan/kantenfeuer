// Game flow: rounds, bots count, arena size, menu states.
import { resetRoyale } from '../modes/royale.js';
import { $, newSeed, DEBUG } from '../util.js';
import { cleanName, fighters, assignTeams, MODES, tdm, refreshLooks, MODE_NAME, esc, TEAM_COL, TEAM_NAME } from './fighters.js';
import { story, coop, storyResult } from '../modes/campaign.js';
import { bots, player, canvas } from '../core.js';
import { MAX_FIGHTERS, announce, authority, spawn, broadcast, net, resetStats, showTab } from './session.js';
import { sizes, fits, land, KINDS, kindName } from '../world/world.js';
import { setSize, buildMap } from '../world/mapgen.js';
import { drawMap, refreshWeaponHud, showBoard, hex, ranked, statsHtml, boardHtml } from '../ui/hud.js';
import { loot } from './loot.js';
import { clearDecals, makePuddles, buildRoofMap } from '../fx/effects.js';
import { setupConq, resetConq, modeScore } from '../modes/conquest.js';
import { collides } from '../world/physics.js';
import { sendRoster, snapshot } from '../net/multiplayer.js';
import { animate } from './bots.js';
import { applyRules, opsOn, ops } from '../modes/tactical.js';
import { keys, input } from '../ui/input.js';
import { subTitle } from '../render/post.js';
import { MISSIONS } from '../story.js';
import { lobbyHtml } from '../net/lobby.js';
import { tone } from '../fx/audio.js';
import { gs } from '../state.js';

export const setStatus = (t) => { $('status').textContent = t || ''; };
export const myName = () => { const n = cleanName($('name').value); localStorage.setItem('kf-name', n); return n; };
export const humanCount = () => fighters.filter((f) => f.kind !== 'bot').length;
const wantBots = () => (story.on ? story.nAllies + story.nFoes : !gs.botsOn ? 0 : gs.mode === 'solo' ? bots.length : Math.max(0, MAX_FIGHTERS - humanCount()));
export const sizeFor = () => { const n = humanCount() + wantBots(); const z = sizes(); return z.length === 1 ? z[0] : z[n <= 2 ? 0 : n <= 5 ? 1 : 2]; }; // one, two or three rings of blocks
// one, two or three rings of blocks
// the arena follows the head count while the round keeps running: the walls move, the layout inside stays
export function resizeArena(size) {
  if (size === gs.S) return;
  const grew = size > gs.S;
  setSize(size);
  drawMap();
  for (const b of loot) b.off = !fits(b);
  for (const b of bots) b.path = null;
  clearDecals(); makePuddles(gs.COL.weather === 'rain' && !land());
  buildRoofMap();
  setupConq();
  announce(grew ? 'Die Arena wächst' : 'Die Arena schrumpft');
  if (!authority()) return;
  for (const f of fighters) { // nobody may end up outside the walls or inside something that just appeared
    if (f.active && f.alive && (Math.abs(f.pos.x) > gs.S - 0.6 || Math.abs(f.pos.z) > gs.S - 0.6 || collides(f.pos))) spawn(f);
  }
}
export function maybeResize() {
  if (!authority() || gs.state === 'menu' || story.on || coop.on || sizeFor() === gs.S) return; // a mission keeps the size it was made for
  resizeArena(sizeFor());
  broadcast({ t: 'size', s: gs.S });
}
// bots can be switched by anybody in the room, at any time
export function setBots(level, who) { // authority only
  if (![0, 0.6, 1, 1.45].includes(level) || level === gs.botLevel) return;
  gs.botLevel = level; gs.botsOn = level > 0;
  broadcast({ t: 'bots', d: level, who });
  showBots(who);
  updateBotCount();
  assignTeams();
  maybeResize();
}
// the game mode can be switched by anybody too; that starts a new round
export function setMode(m, who) { // authority only
  if (!MODES.includes(m) || m === gs.gameMode) return;
  gs.gameMode = m;
  if (m === 'br') gs.mapKind = 'land'; // the zone needs room
  showMode();
  if (gs.state === 'ended') { assignTeams(); if (!tdm()) refreshLooks(); broadcast({ t: 'cfg', mode: gs.gameMode, tac: gs.tactical }); sendRoster(); setState('ended'); } // waiting room: just note it
  else resetMatch();
  announce(`${who}: ${MODE_NAME[m]}`);
}
export function previewMap() { // main menu: show the kind of map that is selected behind the menu
  if (gs.state !== 'menu' || net.ws || gs.mapKind === gs.kindPref) return;
  gs.mapKind = gs.kindPref;
  buildMap(newSeed(), sizeFor());
  for (const b of bots) if (b.active) { spawn(b); animate(b, 0); }
}
export function setKind(k, who) { // authority only
  if (!KINDS.includes(k) || k === gs.mapKind) return;
  gs.mapKind = k;
  showMode();
  resetMatch();
  if (gs.state === 'ended') setState('paused');
  announce(`${who}: Karte ${kindName(k)}`);
}
export function showMode() {
  for (const b of $('skind').children) b.classList.toggle('on', b.dataset.k === gs.mapKind);
  for (const b of $('kind').children) b.classList.toggle('on', b.dataset.k === gs.kindPref);
  for (const b of $('smode').children) b.classList.toggle('on', b.dataset.m === gs.gameMode);
  for (const b of $('mode').children) b.classList.toggle('on', b.dataset.m === gs.modePref);
  applyRules();
}
export function showBots(who) {
  for (const b of $('sdiff').children) b.classList.toggle('on', +b.dataset.d === gs.botLevel);
  if (who) announce(`${who}: Bots ${gs.botLevel > 0 ? [...$('sdiff').children].find((b) => +b.dataset.d === gs.botLevel).textContent : 'aus'}`);
}
export function updateBotCount() { // bots fill the arena up to MAX_FIGHTERS
  const want = wantBots();
  bots.forEach((b, i) => {
    const on = i < want;
    if (on && !b.active) { b.active = true; b.kills = b.deaths = b.score = 0; spawn(b); }
    if (!on && b.active) { b.active = false; b.alive = false; b.mesh.group.visible = false; }
  });
}
export function resetMatch(seed = newSeed(), size = sizeFor()) { // authority only
  gs.timeLeft = opsOn() ? 150 : 300; gs.now = 0;
  ops.wins[0] = ops.wins[1] = 0; ops.over = 0;
  resetStats();
  buildMap(seed, size); // a fresh map every round, sized for the players
  resetRoyale();
  updateBotCount();
  assignTeams();
  if (!tdm()) refreshLooks();
  broadcast({ t: 'reset', seed: gs.mapSeed, size: gs.S, mode: gs.gameMode, kind: gs.mapKind, tac: gs.tactical });
  resetConq();
  for (const f of fighters) { f.kills = f.deaths = f.score = 0; f.alive = false; }
  for (const f of fighters) if (f.active) spawn(f);
  gs.cur = gs.slots[0]; gs.ads = 0;
  $('feed').innerHTML = '';
  refreshWeaponHud();
}
export function setState(s) {
  if (s !== gs.state) showTab('play'); // a new situation: back to the page with the next step
  gs.state = s;
  const playing = s === 'playing', mp = gs.mode !== 'solo';
  $('menu').classList.toggle('hidden', playing || s === 'cut');
  $('cut').classList.toggle('hidden', s !== 'cut');
  $('menu').classList.toggle('story', story.on || coop.on);
  $('hud').classList.toggle('hidden', !playing);
  $('menu').classList.toggle('ended', s === 'ended');
  $('lobby').classList.toggle('hidden', s !== 'menu');
  $('session').classList.toggle('hidden', s === 'menu');
  $('menuboard').classList.toggle('hidden', s !== 'ended');
  $('roominfo').classList.toggle('hidden', !mp);
  $('roomcode').textContent = net.code;
  $('play').disabled = false;
  if (!playing) { for (const k in keys) keys[k] = false; input.fire = input.ads = false; showBoard(false); }
  if (playing && !gs.tipsShown && +(localStorage.getItem('kf-tips') || 0) < 3) {
    gs.tipsShown = true;
    localStorage.setItem('kf-tips', +(localStorage.getItem('kf-tips') || 0) + 1);
    $('tips').classList.remove('hidden');
    setTimeout(() => $('tips').classList.add('hidden'), 10000);
  }
  if (s === 'menu') { $('mtitle').textContent = 'QUANTENFEUER'; $('msub').textContent = subTitle(); }
  if (s === 'paused') {
    $('mtitle').textContent = mp ? 'MENÜ' : 'PAUSE';
    $('msub').textContent = story.on ? `Mission ${story.i + 1} · ${story.m.title} – ${story.m.brief}` : mp ? 'Achtung · Die Runde läuft weiter' : 'Die Runde ist angehalten';
    $('play').textContent = 'Weiter';
  }
  $('chat').classList.toggle('hidden', gs.mode === 'solo' || s === 'menu');
  $('chatin').classList.toggle('hidden', playing);
  $('teambtn').classList.toggle('hidden', !tdm() || story.on || coop.on);
  if (s === 'ended' && story.on) storyResult();
  else if (s === 'ended' && gs.lobby && coop.on) { // waiting room of a story room
    const list = fighters.filter((f) => f.active && f.kind !== 'bot'), m = MISSIONS[coop.i];
    $('mtitle').textContent = 'KOOP-LOBBY';
    $('msub').textContent = `Mission ${coop.i + 1} · ${m.title} · ${list.length} im Raum`;
    $('menuboard').innerHTML = `<table class="score"><tr><th></th><th>Freie Kanten</th><th colspan="3">Raum ${esc(net.code)}</th></tr>${list.map((f) => `<tr${f.isPlayer ? ' class="me"' : ''}><td></td><td><i class="dot" style="background:${hex(TEAM_COL[0])}"></i>${esc(f.name)}</td><td colspan="3">${f.id === net.hostId ? 'leitet den Einsatz' : ''}</td></tr>`).join('')}</table>`
      + `<p class="note">Gib den Raumcode weiter – Mitspieler treten unter „Spielen“ bei. Die Leben gehören allen gemeinsam, und mit jedem Mitspieler schickt Quadra mehr Leute. ${esc(m.brief)}</p>`;
    $('play').textContent = 'Mission starten';
  } else if (s === 'ended' && gs.lobby) { // waiting room before the first round
    $('mtitle').textContent = 'LOBBY';
    $('msub').textContent = `${fighters.filter((f) => f.active && f.kind !== 'bot').length} im Raum · jeder kann starten`;
    $('menuboard').innerHTML = lobbyHtml();
    $('play').textContent = 'Runde starten';
  } else if (s === 'ended') {
    const rank = ranked().indexOf(player) + 1;
    let won = rank === 1;
    if (tdm()) {
      const mine = modeScore(player.team), theirs = modeScore(1 - player.team);
      won = mine > theirs;
      $('mtitle').textContent = won ? 'SIEG!' : mine === theirs ? 'UNENTSCHIEDEN' : 'NIEDERLAGE';
      $('msub').textContent = `Team ${TEAM_NAME[player.team]} ${mine} : ${theirs} Team ${TEAM_NAME[1 - player.team]}`;
    } else {
      $('mtitle').textContent = won ? 'SIEG!' : 'RUNDE VORBEI';
      $('msub').textContent = `Platz ${rank} von ${ranked().length}`;
    }
    $('menuboard').innerHTML = statsHtml() + boardHtml();
    $('play').textContent = 'Neue Runde';
    if (won) { tone(523, 523, 0.15, 0.3, 'square'); tone(659, 659, 0.15, 0.3, 'square', 0.15); tone(784, 784, 0.3, 0.3, 'square', 0.3); }
  }
}
export function lock() {
  if (DEBUG) return setState('playing');
  const plain = () => { const q = canvas.requestPointerLock(); if (q && q.catch) q.catch(() => {}); };
  let p = null;
  try { p = canvas.requestPointerLock({ unadjustedMovement: true }); } catch { /* option unknown */ }
  if (p && p.catch) p.catch(plain); else if (!p && document.pointerLockElement !== canvas) plain();
}
export function endMatch() {
  broadcast(snapshot());
  broadcast({ t: 'end' });
  setState('ended');
  if (document.pointerLockElement) document.exitPointerLock();
}
