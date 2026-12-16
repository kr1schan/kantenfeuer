// Text chat.
import { fighterById, sendHost, broadcast } from '../game/session.js';
import { tdm, TEAM_COL } from '../game/fighters.js';
import { hex } from '../ui/hud.js';
import { $ } from '../util.js';
import { tone } from '../fx/audio.js';
import { player } from '../core.js';
import { gs } from '../state.js';

export function chatShow(m) {
  const row = document.createElement('div'), b = document.createElement('b'), f = fighterById(m.id);
  b.textContent = String(m.name || '?').slice(0, 14) + ': ';
  if (f && tdm()) b.style.color = hex(TEAM_COL[f.team]);
  row.append(b, document.createTextNode(String(m.m).slice(0, 120)));
  $('chatlog').append(row);
  while ($('chatlog').children.length > 7) $('chatlog').firstChild.remove();
  setTimeout(() => row.classList.add('old'), 14000);
  tone(900, 900, 0.03, 0.08, 'sine');
}
export function chatSend(text) {
  text = String(text).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 120);
  if (!text || gs.mode === 'solo') return;
  if (gs.mode === 'client') return sendHost({ t: 'chat', m: text });
  const m = { t: 'chat', id: player.id, name: player.name, m: text };
  broadcast(m);
  chatShow(m);
}
export function chatClose() { $('chatin').value = ''; $('chatin').blur(); if (gs.state === 'playing') $('chatin').classList.add('hidden'); }
