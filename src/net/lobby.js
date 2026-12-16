// Lobby, teams and the map vote.
import { KINDS, kindName } from '../world/world.js';
import { broadcast, announce, sendTo, running, spawn } from '../game/session.js';
import { $ } from '../util.js';
import { coop, startMission } from '../modes/campaign.js';
import { showMode, resetMatch, setState, lock } from '../game/flow.js';
import { tdm, fighters, assignTeams, TEAM_COL, esc, TEAM_NAME, MODE_NAME } from '../game/fighters.js';
import { player } from '../core.js';
import { sendRoster } from './multiplayer.js';
import { hex } from '../ui/hud.js';
import { gs } from '../state.js';

export const votes = new Map(); // map vote for the next round: who wants which map
export function setVotes(c) { gs.voteCount = {}; if (c && typeof c === 'object') for (const k of KINDS) if (c[k] > 0) gs.voteCount[k] = c[k] | 0; showVotes(); }
export function tallyVotes() {
  const c = {};
  for (const k of votes.values()) c[k] = (c[k] || 0) + 1;
  broadcast({ t: 'votes', c });
  setVotes(c);
}
function showVotes() { for (const b of $('skind').children) b.textContent = kindName(b.dataset.k) + (gs.voteCount[b.dataset.k] ? ` · ${gs.voteCount[b.dataset.k]}` : ''); }
export function castVote(id, k) { if (KINDS.includes(k)) { votes.set(id, k); tallyVotes(); } }
export function startRound() { // authority only: the majority decides the map, then everybody spawns
  if (coop.on) return startMission(coop.i);
  const top = Object.entries(gs.voteCount).sort((a, b) => b[1] - a[1]);
  if (top.length && (top.length === 1 || top[0][1] > top[1][1])) gs.mapKind = top[0][0];
  votes.clear(); tallyVotes();
  gs.lobby = false;
  showMode();
  resetMatch();
  setState('paused');
  lock();
}
export function switchTeam(f) { // authority only
  if (!tdm()) return;
  const n = [0, 0];
  for (const o of fighters) if (o.active && o.kind !== 'bot') n[o.team]++;
  const to = 1 - f.team;
  if (n[to] + 1 - (n[f.team] - 1) > 1) { const m = { t: 'note', m: 'Wechsel nicht möglich – die Teams wären unausgeglichen.' }; if (f === player) announce(m.m); else sendTo(f.id, m); return; }
  f.team = to; f.teamSet = true;
  assignTeams();
  sendRoster();
  if (running() && f.alive) spawn(f); // straight to the new side
  if (gs.state === 'ended') setState('ended');
}
export function lobbyHtml() {
  const list = fighters.filter((f) => f.active && f.kind !== 'bot');
  const row = (f) => `<tr${f.isPlayer ? ' class="me"' : ''}><td></td><td><i class="dot" style="background:${tdm() ? hex(TEAM_COL[f.team]) : '#fff'}"></i>${esc(f.name)}</td><td colspan="3">${tdm() ? 'Team ' + TEAM_NAME[f.team] : ''}</td></tr>`;
  return `<table class="score"><tr><th></th><th>Im Raum</th><th colspan="3">${MODE_NAME[gs.gameMode]} · ${kindName(gs.mapKind)}</th></tr>${list.map(row).join('')}</table>`;
}
