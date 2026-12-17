// "Pay2Win": Quanten are earned by playing and spent on advantages. No real money is involved anywhere.
// Only things the referee on the server does not police are for sale: nothing here changes damage, health or speed.
import { $ } from './util.js';

export const SHOP = [
  { id: 'mag', name: 'Großmagazin', price: 300, text: 'Jede Waffe fasst die Hälfte mehr.' },
  { id: 'reload', name: 'Schnelllader', price: 250, text: 'Nachladen dauert nur noch 60 % der Zeit.' },
  { id: 'xray', name: 'Röntgenbrille', price: 600, text: 'Alle Gegner stehen dauerhaft auf dem Radar.' },
  { id: 'nades', name: 'Granatengürtel', price: 200, text: 'Vier Granaten statt zwei, und sie kommen schneller nach.' },
  { id: 'trowel', name: 'Goldene Kelle', price: 250, text: 'Doppeltes Baumaterial, das doppelt so schnell nachwächst.' },
  { id: 'starter', name: 'Startpaket', price: 300, text: 'Im Battle Royale startest du mit einer richtigen Waffe.' },
  { id: 'gold', name: 'Goldene Waffen', price: 1000, text: 'Bringt nichts. Glänzt aber.' },
  { id: 'vip', name: 'VIP-Status', price: 5000, text: 'Bringt gar nichts. Kostet aber am meisten.' },
];
const st = { coins: 100, own: [], day: '' };
try { Object.assign(st, JSON.parse(localStorage.getItem('kf-shop') || '{}')); } catch { /* a broken entry starts over */ }
if (!Array.isArray(st.own)) st.own = [];
st.coins = Math.max(0, Math.floor(+st.coins || 0));
const save = () => localStorage.setItem('kf-shop', JSON.stringify(st));
const today = () => new Date().toISOString().slice(0, 10);
export const perk = (id) => st.own.includes(id);
export const coins = () => st.coins;
const hooks = [];
export const onPerks = (fn) => { hooks.push(fn); fn(); }; // called now and after every purchase
export function earn(n) { st.coins += n; save(); drawShop(); }
export function buy(id) {
  const it = SHOP.find((x) => x.id === id);
  if (!it || perk(id) || st.coins < it.price) return false;
  st.coins -= it.price; st.own.push(id); save();
  for (const fn of hooks) fn();
  drawShop();
  return true;
}
export function gift() { if (st.day === today()) return false; st.day = today(); earn(150); return true; }
export function drawShop() {
  if (!$('shoplist')) return;
  $('shopcoins').textContent = `${st.coins} Quanten`;
  $('shopgift').disabled = st.day === today(); $('shopgift').textContent = st.day === today() ? 'Tagesgeschenk abgeholt' : 'Tagesgeschenk: 150 Quanten';
  $('shoplist').innerHTML = SHOP.map((it) => `<div class="shopitem${perk(it.id) ? ' own' : ''}"><b>${it.name}</b><span>${it.text}</span><button data-id="${it.id}" ${perk(it.id) || st.coins < it.price ? 'disabled' : ''}>${perk(it.id) ? 'Gekauft' : it.price + ' Quanten'}</button></div>`).join('');
  document.title = perk('vip') ? 'Quantenfeuer · VIP' : 'Quantenfeuer';
}
