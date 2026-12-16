// Menu wiring and settings.
import { $ } from '../util.js';
import { MODE_NAME } from '../game/fighters.js';
import { kindName } from '../world/world.js';
import { gs } from '../state.js';

const BOT_NAME = { 0: 'ohne Bots', 0.6: 'Bots leicht', 1: 'Bots normal', 1.45: 'Bots schwer' };
export function drawSetup() { $('setupsum').textContent = `${MODE_NAME[gs.modePref]} · ${kindName(gs.kindPref)} · ${gs.tacPref ? 'Taktik' : 'Arcade'} · ${BOT_NAME[gs.difficulty] || 'Bots'}`; }
export const TIPS = ['Rakete vor die Füße und springen: Der Raketensprung trägt dich auf jedes Dach.', 'Leertaste gedrückt halten und im Sprung lenken – so wirst du mit jedem Hüpfer schneller.', 'In Lootboxen stecken manchmal Figuren, Hüte und Umhänge für deinen Spind.', 'Im Story-Modus wartet Direktor Quader. Er hält sich für unbesiegbar.', 'Ducken (C) macht dich kleiner – und passt durch niedrige Löcher in der Wand.', 'Zwei Kills in vier Sekunden, und der Ansager wird laut. Bei fünf gibt es ein Kantengewitter.', 'Panzer lachen über Kugeln. Raketen, Granaten und Bomben finden sie weniger lustig.', 'Rauch (Q) verdeckt Namensschilder, die Blendgranate (F) nimmt Bots die Sicht.', 'Kopftreffer zählen 150 statt 100 Punkte.', 'Unter Optionen gibt es den Bildstil „Modern“ – falls dir 1998 zu pixelig ist.'];
export const nextTip = () => { $('tick').textContent = TIPS[gs.tipNo++ % TIPS.length]; };
export function markDiff() { for (const b of $('diff').children) b.classList.toggle('on', +b.dataset.d === gs.difficulty); }
export function showSettings() {
  $('sensv').textContent = gs.sens.toFixed(2); $('fovv').textContent = gs.BASE_FOV + '°'; $('volv').textContent = Math.round(gs.volume * 100) + '%';
}
