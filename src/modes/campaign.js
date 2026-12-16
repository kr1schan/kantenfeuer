// Story mode: missions, co-op and cutscenes.
import { MISSIONS, CHAPTERS, TYPE_NAME, CHARS, GRUNT_LOOKS } from '../story.js';
import { $, clamp } from '../util.js';
import { fighters, TEAM_NAME, refreshLooks, r2, esc } from '../game/fighters.js';
import { bots, player, _a, cut, blocked, roomy, _o, _d, camera } from '../core.js';
import { conq, conqGroup, conqOn } from './conquest.js';
import { net, broadcast, authority, announce, stat, showTab, sendHost, wornLook } from '../game/session.js';
import { humanCount, myName, showMode, setStatus, resetMatch, setState, lock } from '../game/flow.js';
import { ensureAudio, tone, noiseBurst } from '../fx/audio.js';
import { sendRoster, leaveSession } from '../net/multiplayer.js';
import { scene } from '../render/renderer.js';
import * as THREE from 'three';
import { fits, groundH, land, slopeAt } from '../world/world.js';
import { addSparks } from '../fx/effects.js';
import { wrapPi } from '../game/vehicles.js';
import { cellOf, cellCenter, walkable } from '../world/nav.js';
import { rayWorld } from '../world/physics.js';
import { figures, makeFigure } from '../figures.js';
import { gs } from '../state.js';

// A mission is a solo round on a fixed map: the player and the allies are team 0, Quadra's people team 1.
export const story = { on: false, i: -1, m: null, kills: 0, got: 0, wrecks: 0, lives: 0, reserve: 0, boss: null, core: null, over: 0, endT: 0, shown: false, elapsed: 0, why: '', hud: '' };
export const storySave = { done: {}, diff: 1 };
const storyOpen = (i) => i === 0 || storySave.done[i - 1] !== undefined;
const mmss = (s) => `${(s / 60) | 0}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export function drawStory() {
  const done = MISSIONS.filter((_, i) => storySave.done[i] !== undefined).length;
  $('stsum').textContent = done === MISSIONS.length ? 'Operation Kantenbruch · abgeschlossen' : `Operation Kantenbruch · ${done} von ${MISSIONS.length} Missionen`;
  $('stbar').style.width = done / MISSIONS.length * 100 + '%';
  for (const b of $('stdiff').children) b.classList.toggle('on', +b.dataset.v === storySave.diff);
  $('stlist').innerHTML = CHAPTERS.map((ch, c) => `<span class="lbl cardhead">Kapitel ${'I II III IV'.split(' ')[c]} · ${ch}</span><div class="looks">${MISSIONS.map((m, i) => (m.ch !== c ? '' : `<button data-i="${i}" class="${storySave.done[i] !== undefined ? 'on' : ''}" ${storyOpen(i) ? '' : 'disabled'}><b>${i + 1} · ${storyOpen(i) ? m.title : '???'}</b><i>${storySave.done[i] !== undefined ? '✔ ' + mmss(storySave.done[i]) : storyOpen(i) ? TYPE_NAME[m.type] : 'gesperrt'}</i></button>`)).join('')}</div>`).join('');
  const next = MISSIONS.findIndex((_, i) => storySave.done[i] === undefined);
  $('stgo').textContent = done === 0 ? 'Kampagne starten' : next < 0 ? 'Finale noch einmal spielen' : `Weiter: Mission ${next + 1} · ${MISSIONS[next].title}`;
  $('stgo').dataset.i = next < 0 ? MISSIONS.length - 1 : next;
  $('stteaser').textContent = done === 0 ? 'Operation Kantenbruch starten' : next < 0 ? 'Operation Kantenbruch · abgeschlossen' : `Weiter mit Mission ${next + 1} · ${MISSIONS[next].title}`;
  $('tabstorysub').textContent = done ? `${done} von ${MISSIONS.length} Missionen` : 'Operation Kantenbruch';
}
const storyFoes = () => fighters.filter((f) => f.active && f.alive && (f.story === 'foe' || f.story === 'boss')).length;
// A room opened from the story page plays the campaign together: everybody is on the side of the Freie Kanten.
export const coop = { on: false, want: false, i: 0 };
const fin = (v, d) => (Number.isFinite(v) ? v : d);
// every machine: who plays whom in this mission, and what has to be done. o: what the host worked out for the number of players
export function storySetup(i, o) {
  const m = MISSIONS[i];
  storyEnd();
  Object.assign(story, { on: true, i, m, kills: 0, got: 0, wrecks: 0, over: 0, endT: 0, shown: false, elapsed: 0, why: '', hud: '', phase2: false, boss: null, reserve: m.reserve ?? 0,
    diff: fin(o.diff, 1), nAllies: clamp(fin(o.al, m.allies.length) | 0, 0, m.allies.length), nFoes: clamp(fin(o.foes, m.foes) | 0, 0, bots.length), lives: fin(o.lives, m.lives) | 0, lives0: fin(o.lives, m.lives) | 0, goal: fin(o.goal, m.goal ?? 0), bossHp: fin(o.hp, 0) });
  TEAM_NAME[0] = 'Freie Kanten'; TEAM_NAME[1] = 'Quadra';
  conq.goal = m.type === 'conq' ? story.goal : 400;
  bots.forEach((b, k) => { // the bots play the parts of this mission
    b.orig ||= { name: b.name, cos: b.cos };
    const ally = k < story.nAllies, boss = !!m.boss && k === story.nAllies, who = ally ? CHARS[m.allies[k]] : boss ? CHARS[m.boss.who] : null;
    b.name = who ? who.name : 'Blockwart ' + (k - story.nAllies + (m.boss ? 0 : 1));
    b.cos = who ? who.look : GRUNT_LOOKS[k % GRUNT_LOOKS.length];
    b.story = ally ? 'ally' : boss ? 'boss' : 'foe';
    b.dmgMul = boss ? m.boss.dmg : 1; b.size = boss ? 1.3 : 1; b.maxHp = boss ? story.bossHp || 100 : 100; b.lookKey = null;
    b.team = ally ? 0 : 1;
  });
  player.story = '';
  $('objective').classList.remove('hidden');
}
export const storyOpts = () => ({ diff: story.diff, al: story.nAllies, foes: story.nFoes, lives: story.lives0, goal: story.goal, hp: story.bossHp });
export const missionCut = (i) => { const m = MISSIONS[i]; return [['#', `Kapitel ${'I II III IV'.split(' ')[m.ch]} · ${CHAPTERS[m.ch]}\nMission ${i + 1}: ${m.title}`], ...m.intro, ['#', `Auftrag\n${m.brief}`]]; };
export function startMission(i) { // alone, or as the host of a story room
  const together = gs.mode === 'host';
  if ((net.ws && !together) || !MISSIONS[i]) return;
  const m = MISSIONS[i], x = together ? humanCount() - 1 : 0, diff = storySave.diff; // x: comrades. Each replaces an ally, brings a life and draws more of Quadra's people
  ensureAudio();
  if (!together) gs.mode = 'solo';
  const al = Math.max(0, m.allies.length - x);
  storySetup(i, { diff, al, foes: Math.min(bots.length - al, m.foes + x), lives: m.lives + x, goal: m.type === 'kills' ? Math.round(m.goal * (1 + 0.5 * x)) : m.goal,
    hp: m.boss ? Math.round(m.boss.hp * (diff < 1 ? 0.8 : diff > 1 ? 1.2 : 1) * (1 + 0.6 * x)) : 0 });
  gs.botLevel = m.skill * diff * (1 + 0.06 * x); gs.botsOn = true;
  gs.gameMode = m.type === 'conq' ? 'conq' : 'tdm'; gs.mapKind = m.kind; gs.tactical = false; gs.lobby = false; coop.i = i;
  for (const f of fighters) f.teamSet = false;
  player.name = myName();
  showMode();
  setStatus('');
  resetMatch(m.seed, m.size);
  gs.timeLeft = m.time;
  story.boss = bots.find((b) => b.story === 'boss' && b.active) || null;
  broadcast({ t: 'story', i, o: storyOpts(), cut: 1 });
  sendRoster();
  storyHud();
  playCut(missionCut(i), () => { broadcast({ t: 'cutend' }); setState('paused'); lock(); });
}
export function storyEnd() { // back to the ordinary game: the bots get their own names and looks back
  if (story.core) { scene.remove(story.core.mesh); story.core = null; }
  if (!story.on) return;
  story.on = false; story.m = null;
  TEAM_NAME[0] = 'Koralle'; TEAM_NAME[1] = 'Mint';
  conq.goal = 400;
  for (const b of bots) { if (b.orig) { b.name = b.orig.name; b.cos = b.orig.cos; } b.story = ''; b.dmgMul = 1; b.size = 1; b.lookKey = null; }
  $('objective').classList.add('hidden');
  refreshLooks();
}
export function storyTeams() { // called instead of the usual balancing
  for (const f of fighters) if (f.kind !== 'bot') { f.team = 0; f.teamSet = true; }
  bots.forEach((b, k) => { b.team = k < story.nAllies ? 0 : 1; });
  refreshLooks();
}
export function storySpawned(f) { // a boss has far more health than anybody else
  if (f.story === 'boss') { f.hp = f.maxHp = story.bossHp; }
  else if (f.story === 'foe' && story.m.type === 'boss' && gs.now > 1) story.reserve--;
}
export function storyMayRespawn(f) {
  if (story.over) return false;
  if (f.kind !== 'bot') return story.lives >= 0;
  if (f.story === 'boss') return false;
  if (f.story !== 'foe') return true;
  if (story.m.type === 'kills') return story.goal - story.kills > storyFoes(); // nobody comes for a fight that is already decided
  if (story.m.type === 'boss') return story.reserve > 0;
  return true;
}
export function storyKill(attacker, target) {
  if (story.over || !authority()) return; // the others learn the count from the host
  if (target.kind !== 'bot') { // the lives belong to the whole squad
    story.lives--;
    if (story.lives < 0) storyFinish(false, 'Keine Leben mehr');
    else { const note = story.lives ? `Noch ${story.lives} Leben in Reserve` : 'Letztes Leben!'; announce(note, true); broadcast({ t: 'note', m: note }); }
  } else if (target.story === 'foe' || target.story === 'boss') story.kills++;
}
export function storyFinish(win, why = '') {
  if (story.over) return;
  story.over = win ? 1 : -1; story.why = why; story.endT = win ? 2 : 1.2;
  announce(win ? 'Auftrag erfüllt!' : `Mission gescheitert${why ? ' – ' + why : ''}`, true);
  if (win) { tone(523, 523, 0.15, 0.3, 'square'); tone(659, 659, 0.15, 0.3, 'square', 0.15); tone(784, 784, 0.4, 0.3, 'square', 0.3); }
}
// ---- data cores: one at a time somewhere on the map, marked by a pillar of light
const coreGeo = { box: new THREE.OctahedronGeometry(0.55), beam: new THREE.CylinderGeometry(0.35, 0.35, 70, 10, 1, true) };
const coreMat = { box: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 2.4, 2.2) }), beam: new THREE.MeshBasicMaterial({ color: 0x5ee0d0, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }) };
function placeCore() {
  let spots = gs.lootSpots.filter(fits);
  if (!spots.length) spots = gs.SPAWNS;
  let best = spots[0], bestD = -1;
  for (let k = 0; k < 6; k++) { // rather far away, never where the last one was
    const s = spots[(Math.random() * spots.length) | 0], d = Math.hypot(s.x - player.pos.x, s.z - player.pos.z);
    if (d > bestD && !(story.core && s.x === story.core.x && s.z === story.core.z)) { best = s; bestD = d; }
  }
  setCore(best.x, best.y ?? groundH(best.x, best.z), best.z);
}
function setCore(x, y, z) {
  if (!story.core) {
    const g = new THREE.Group(), box = new THREE.Mesh(coreGeo.box, coreMat.box), beam = new THREE.Mesh(coreGeo.beam, coreMat.beam);
    beam.position.y = 35; g.add(box, beam); scene.add(g);
    story.core = { mesh: g, box, x: 0, y: 0, z: 0 };
  }
  Object.assign(story.core, { x, y, z });
  story.core.mesh.position.set(x, y + 1.1, z);
}
const coreFx = () => { const c = story.core; addSparks(_a.set(c.x, c.y + 1.1, c.z), 0x5ee0d0, 24, 2.6, 1.8); tone(880, 1320, 0.18, 0.3, 'triangle'); tone(1320, 1760, 0.2, 0.25, 'triangle', 0.1); if (story.got < story.goal) announce(`Kern ${story.got} von ${story.goal} gesichert`); };
// what the host tells the others about the mission with every snapshot
export const storyState = () => [story.kills, story.got, story.wrecks, story.lives, story.reserve, story.over, Math.round(story.elapsed), story.why, ...(story.core ? [r2(story.core.x), r2(story.core.y), r2(story.core.z)] : [])];
export function storySync(a) {
  const got = story.got;
  story.kills = a[0] | 0; story.got = a[1] | 0; story.wrecks = a[2] | 0; story.lives = a[3] | 0; story.reserve = a[4] | 0; story.elapsed = fin(a[6], 0);
  if (story.got > got && story.core) coreFx();
  if (Number.isFinite(a[8]) && Number.isFinite(a[9]) && Number.isFinite(a[10])) setCore(a[8], a[9], a[10]);
  if (a[5] && !story.over) storyFinish(a[5] > 0, String(a[7] || '').slice(0, 60));
}
export function storyHud() { // the goal, how far we are, lives, and the boss's health
  const m = story.m;
  let line = '';
  if (!story.boss && m.boss) story.boss = bots.find((b) => b.story === 'boss' && b.active) || null;
  if (m.type === 'kills') line = `Ausgeschaltet ${story.kills} / ${story.goal}`;
  else if (m.type === 'conq') line = `Punkte halten · ${Math.floor(conq.score[0])} / ${story.goal}`;
  else if (m.type === 'survive') line = 'Durchhalten, bis die Uhr abläuft';
  else if (m.type === 'wreck') line = `Fahrzeuge zerstört ${story.wrecks} / ${story.goal}`;
  else if (m.type === 'boss') line = story.boss ? `${story.boss.name}${story.reserve > 0 ? ` · Reserve ${story.reserve}` : ''}` : '';
  else if (m.type === 'collect') {
    const c = story.core;
    let hint = '';
    if (c) { const d = Math.hypot(c.x - player.pos.x, c.z - player.pos.z), a = wrapPi(Math.atan2(-(c.x - player.pos.x), -(c.z - player.pos.z)) - player.yaw); hint = ` · ${'↑↖←↙↓↘→↗'[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8]} ${Math.round(d)} m`; }
    line = `Kerne ${story.got} / ${story.goal}${hint}`;
  }
  const bossK = story.boss && story.boss.alive ? Math.max(0, story.boss.hp / story.boss.maxHp) : -1;
  const key = line + '|' + story.lives + '|' + Math.round(bossK * 100);
  if (key === story.hud) return;
  story.hud = key;
  $('objective').innerHTML = `<span><b>ZIEL</b>${esc(line)}</span><span class="lives">${'♥'.repeat(Math.max(0, story.lives))}<i>${'♥'.repeat(Math.max(0, story.lives0 - Math.max(0, story.lives)))}</i></span>${bossK >= 0 ? `<div class="bar boss"><i style="width:${bossK * 100}%"></i></div>` : ''}`;
}
export function storyUpdate(dt) {
  const m = story.m;
  if (story.over) {
    if ((story.endT -= dt) > 0 || story.shown) return;
    story.shown = true;
    const win = story.over > 0, fin = () => { setState('ended'); if (document.pointerLockElement) document.exitPointerLock(); };
    if (!win) return fin();
    const best = storySave.done[story.i];
    storySave.done[story.i] = best === undefined ? Math.round(story.elapsed) : Math.min(best, Math.round(story.elapsed));
    localStorage.setItem('kf-story', JSON.stringify(storySave));
    drawStory();
    return playCut(m.outro, fin);
  }
  story.elapsed += dt;
  if (story.core) { story.core.box.rotation.y += dt * 2.2; story.core.box.position.y = Math.sin(gs.now * 3) * 0.15; }
  if (!authority()) return storyHud(); // the host keeps count
  if (m.type === 'collect') {
    if (!story.core) placeCore();
    const c = story.core;
    if (fighters.some((f) => f.kind !== 'bot' && f.active && f.alive && !f.inVeh && Math.hypot(c.x - f.pos.x, c.z - f.pos.z) < 1.7 && Math.abs(f.pos.y - c.y) < 3)) {
      story.got++;
      coreFx();
      if (story.got < story.goal) placeCore();
    }
  }
  const b = story.boss;
  if (b && m.boss.phase && !story.phase2 && b.alive && b.hp < b.maxHp / 2) { // the last boss does not go quietly
    story.phase2 = true; b.dmgMul *= 1.3; b.speedT = 9999; story.reserve += 6;
    announce(`${b.name} wird wütend – Verstärkung rückt an!`, true);
    tone(200, 90, 0.6, 0.35, 'sawtooth');
  }
  if (m.type === 'kills' && story.kills >= story.goal) storyFinish(true);
  else if (m.type === 'collect' && story.got >= story.goal) storyFinish(true);
  else if (m.type === 'wreck' && story.wrecks >= story.goal) storyFinish(true);
  else if (m.type === 'boss' && b && !b.alive && gs.now > 1) storyFinish(true);
  else if (m.type === 'conq' && conq.score[0] >= story.goal) storyFinish(true);
  else if (m.type === 'conq' && conq.score[1] >= story.goal) storyFinish(false, 'Quadra hält die Punkte');
  else if (gs.timeLeft <= 0) storyFinish(m.type === 'survive', 'Zeit abgelaufen');
  storyHud();
}
export function storyResult() { // the page shown after a mission
  const m = story.m, win = story.over > 0, last = story.i === MISSIONS.length - 1;
  $('mtitle').textContent = win ? (last ? 'KANTENBURG IST FREI' : 'MISSION GESCHAFFT') : 'MISSION GESCHEITERT';
  $('msub').textContent = `Mission ${story.i + 1} · ${m.title}`;
  $('menuboard').innerHTML = `<div class="stats"><div><b>${mmss(story.elapsed)}</b><span>Zeit</span></div><div><b>${player.kills}</b><span>Kills</span></div><div><b>${player.deaths}</b><span>Tode</span></div><div><b>${Math.max(0, story.lives)}</b><span>Leben übrig</span></div><div><b>${stat.shots ? Math.round(stat.hits / stat.shots * 100) : 0}%</b><span>Treffer</span></div></div>`
    + `<p class="note">${win ? (last ? 'Du hast Operation Kantenbruch abgeschlossen. Alle Missionen lassen sich unter „Story“ noch einmal spielen – auch auf „Schwer“.' : `Als Nächstes: Mission ${story.i + 2} · ${MISSIONS[story.i + 1].title}`) : esc(story.why || 'Das war nichts.') + ' – ' + esc(m.brief)}</p>`;
  $('play').textContent = win ? (last ? 'Zurück zum Menü' : 'Nächste Mission') : 'Nochmal versuchen';
}
export function storyContinue() { // the big button on the result page
  if (story.over > 0 && story.i === MISSIONS.length - 1) { leaveSession(''); showTab('story'); return; }
  if (gs.mode === 'client') return sendHost({ t: 'start' }); // anybody in the room may go on
  startMission(story.over > 0 ? story.i + 1 : story.i);
}
export function playCut(lines, done) {
  if (!lines || !lines.length) return done();
  if (cut.lines.length) { for (const fig of Object.values(cut.actors)) { scene.remove(fig.root); fig.dispose(); } cut.lines = []; } // a new scene cuts the old one short
  if (document.pointerLockElement) document.exitPointerLock();
  cut.lines = lines; cut.done = done; cut.actors = {};
  { // the scene plays on the most open spot near the player, so nobody stands in a wall
    let best = -1e9, bx = player.pos.x, bz = player.pos.z;
    const cx = cellOf(player.pos.x), cz = cellOf(player.pos.z);
    for (let dz = -14; dz <= 14; dz++) for (let dx = -14; dx <= 14; dx++) {
      const x = cx + dx, z = cz + dz;
      if (x < 1 || z < 1 || x >= gs.N - 1 || z >= gs.N - 1 || blocked[z * gs.N + x]) continue;
      const score = Math.min(roomy[z * gs.N + x], 4) * 4 - Math.hypot(dx, dz) * 0.3 - (land() ? slopeAt(cellCenter(x), cellCenter(z)) * 6 : 0);
      if (score > best) { best = score; bx = cellCenter(x); bz = cellCenter(z); }
    }
    cut.base.set(bx, groundH(bx, bz), bz);
  }
  let room = -1; // face the direction with the most room
  for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, d = rayWorld(_o.set(cut.base.x, cut.base.y + 1.2, cut.base.z), _d.set(-Math.sin(a), 0, -Math.cos(a))); if (d > room) { room = d; cut.dir = a; } }
  const cast = [...new Set(lines.map((l) => l[0]).filter((w) => w && w !== '#' && !w.startsWith('funk:')))].sort((a, b) => (b === 'hero') - (a === 'hero')); // the hero stands in the middle
  conqGroup.visible = conqOn();
  if (figures.ready) cast.forEach((who, k) => {
    const fig = makeFigure(who === 'hero' ? wornLook() : CHARS[who].look, null, 'show');
    if (k === 0) { fig.root.position.copy(cut.base); fig.root.rotation.y = cut.dir; }
    else { // the others stand in a loose half circle in front of the first
      const a = cut.dir + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.55 * (cast.length > 3 ? 0.8 : 1);
      let d = Math.min(2.6, Math.max(1.2, room - 0.8));
      while (d > 0.9 && !walkable(cut.base.x, cut.base.z, cut.base.x - Math.sin(a) * (d + 0.3), cut.base.z - Math.cos(a) * (d + 0.3))) d -= 0.25; // come closer rather than stand in something
      fig.root.position.set(cut.base.x - Math.sin(a) * d, 0, cut.base.z - Math.cos(a) * d);
      fig.root.rotation.y = a + Math.PI;
    }
    fig.root.position.y = groundH(fig.root.position.x, fig.root.position.z);
    if (who === story.m?.boss?.who) fig.root.scale.setScalar(1.3);
    scene.add(fig.root);
    cut.actors[who] = fig;
  });
  for (const f of fighters) if (f.mesh) f.mesh.group.visible = false; // the real fighters wait off stage
  setState('cut');
  cut.i = -1;
  cutNext();
}
function cutNext() {
  if (++cut.i >= cut.lines.length) return cutEnd();
  cut.t = 0; cut.typed = -1;
  const [who, text] = cut.lines[cut.i], radio = who.startsWith('funk:'), c = CHARS[radio ? who.slice(5) : who];
  $('cuttitle').textContent = who === '#' ? text : '';
  $('cutbox').classList.toggle('hidden', who === '#');
  $('cutwho').textContent = c ? (who === 'hero' ? myName() : c.name) + (radio ? ' · über Funk' : '') : '';
  $('cutwho').style.color = c ? c.color : '';
  $('cuttext').textContent = '';
  if (radio) noiseBurst(0.12, 2600, 1800, 0.08);
}
export function cutAdvance() {
  if (gs.state !== 'cut') return;
  const [who, text] = cut.lines[cut.i];
  if (who !== '#' && cut.typed < text.length) { cut.t = 999; return; } // first click: show the whole line
  cutNext();
}
export function cutEnd() {
  for (const fig of Object.values(cut.actors)) { scene.remove(fig.root); fig.dispose(); }
  cut.actors = {};
  for (const f of fighters) if (f.mesh) f.mesh.group.visible = f.alive && f.active && !f.inVeh;
  const done = cut.done;
  cut.done = null; cut.lines = [];
  if (done) done();
}
export function updateCut(dt) {
  if (!cut.lines.length) return;
  cut.t += dt;
  const [who, text] = cut.lines[cut.i], actor = cut.actors[who];
  if (who !== '#') { // type the line, with a blip every few letters
    const n = Math.min(text.length, Math.floor(cut.t * 42));
    if (n !== cut.typed) { if (n > cut.typed && n % 3 === 0 && n < text.length) tone(who === 'hero' ? 330 : who ? 520 : 260, who ? 480 : 240, 0.03, 0.05, 'square'); cut.typed = n; $('cuttext').textContent = text.slice(0, n); }
  } else if (cut.t > 4.5) return cutNext();
  for (const fig of Object.values(cut.actors)) fig.update(dt);
  camera.fov = 52; camera.updateProjectionMatrix();
  if (actor) { // close-up, a little from the side, slowly moving in
    const p = actor.root.position, face = actor.root.rotation.y, h = (actor.height - 0.22) * actor.root.scale.y;
    _a.set(p.x, p.y + h, p.z);
    if (cut.side === undefined || cut.sideAt !== cut.i) { // look from the side with more room; walls are only drawn from outside, so a camera inside one still sees
      const room = (sd) => rayWorld(_a, _d.set(-Math.sin(face + sd), 0.06, -Math.cos(face + sd)).normalize());
      const first = (cut.i % 2 ? 1 : -1) * 0.55;
      cut.side = room(first) > 2.6 || room(first) >= room(-first) ? first : -first; cut.sideAt = cut.i;
    }
    _d.set(-Math.sin(face + cut.side), 0.06, -Math.cos(face + cut.side)).normalize();
    camera.position.copy(_a).addScaledVector(_d, Math.max(2.3, Math.min(3.3 - cut.t * 0.05, rayWorld(_a, _d) - 0.3)));
    camera.lookAt(_a);
  } else { // the view from above
    const a = cut.i * 1.3 + cut.t * 0.05, r = land() ? 60 : gs.S * 0.85, cx = land() ? cut.base.x : 0, cz = land() ? cut.base.z : 0;
    camera.position.set(cx + Math.cos(a) * r, groundH(cx, cz) + (land() ? 34 : gs.S * 0.6), cz + Math.sin(a) * r);
    camera.lookAt(cx, groundH(cx, cz) + 2, cz);
  }
}
