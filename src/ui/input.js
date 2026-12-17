// Keyboard, mouse and key bindings.
import { bind, canvas } from '../core.js';
import { $, DEBUG } from '../util.js';
import { esc } from '../game/fighters.js';
import { gs } from '../state.js';

export const keys = {};
// ---- key bindings: every action has one key the player may change (page "Steuerung"); arrows and left Shift always work as well
export const BIND_DEF = { fwd: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', jump: 'Space', crouch: 'KeyC', use: 'KeyE', reload: 'KeyR', nade: 'KeyG', smoke: 'KeyQ', flash: 'KeyF', bandage: 'KeyB', build: 'KeyV', board: 'Tab', chat: 'Enter' };
const BIND_NAME = { fwd: 'Vorwärts', back: 'Rückwärts', left: 'Links', right: 'Rechts', jump: 'Springen · halten: Bunnyhop', crouch: 'Ducken', use: 'Ein- und Aussteigen', reload: 'Nachladen', nade: 'Granate', smoke: 'Rauch', flash: 'Blendgranate', bandage: 'Verbinden (Taktik)', build: 'Baumodus an/aus', board: 'Punktestand', chat: 'Chat' };
const BIND_GROUPS = [['Bewegen', ['fwd', 'back', 'left', 'right', 'jump', 'crouch', 'use']], ['Kämpfen', ['reload', 'nade', 'smoke', 'flash', 'bandage', 'build']], ['Sonstiges', ['board', 'chat']]];
export const held = (a) => !!keys[bind[a]];
const KEY_LABEL = { Space: 'Leertaste', Enter: 'Enter', Tab: 'Tab', ShiftLeft: 'Shift links', ShiftRight: 'Shift rechts', ControlLeft: 'Strg links', ControlRight: 'Strg rechts', AltLeft: 'Alt links', AltRight: 'Alt rechts', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Backspace: 'Rücktaste', CapsLock: 'Feststelltaste', Comma: ',', Period: '.', Minus: '-', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backquote: '^', Backslash: '#', IntlBackslash: '<' };
const keyLabel = (code) => KEY_LABEL[code] || code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'Num ');
// the action that is waiting for its new key
export function drawKeys() {
  const fixed = [['Maus', 'Zielen und Feuern'], ['Rechtsklick', 'Visier · Messer werfen'], ['1–8 · Mausrad', 'Waffe wählen'], ['Esc', 'Menü']];
  $('keylist').innerHTML = BIND_GROUPS.map(([title, list]) => `<div><span class="lbl cardhead">${title}</span>${list.map((a) => `<span><button data-a="${a}" class="${gs.rebinding === a ? 'wait' : ''}">${gs.rebinding === a ? 'Taste drücken …' : esc(keyLabel(bind[a]))}</button>${BIND_NAME[a]}</span>`).join('')}${title === 'Sonstiges' ? fixed.map(([k, t]) => `<span><kbd>${k}</kbd>${t}</span>`).join('') : ''}</div>`).join('');
  $('tips').innerHTML = `<span><kbd>${esc(keyLabel(bind.fwd) + keyLabel(bind.left) + keyLabel(bind.back) + keyLabel(bind.right))}</kbd>Laufen</span><span><kbd>${esc(keyLabel(bind.jump))} halten</kbd>Bunnyhop</span><span><kbd>Rechtsklick</kbd>Visier</span><span><kbd>${esc(keyLabel(bind.nade))}</kbd>Granate</span><span><kbd>${esc(keyLabel(bind.smoke))}</kbd>Rauch</span><span><kbd>${esc(keyLabel(bind.flash))}</kbd>Blenden</span>`;
}
export const input = { fire: false, ads: false, fresh: false, adsFresh: false };
export const locked = () => DEBUG || document.pointerLockElement === canvas;
