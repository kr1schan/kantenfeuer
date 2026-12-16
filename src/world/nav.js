// Navigation grid and route finding for the bots.
import { clamp } from '../util.js';
import { blocked, roomy, queue, steep, prev, heap, heapF, gCost, came, stamp } from '../core.js';
import { boxes, land, groundH, slopeAt } from './world.js';
import { gs } from '../state.js';

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
export const cellOf = (v) => clamp(Math.floor(v + gs.S), 0, gs.N - 1);
export const cellCenter = (c) => c - gs.S + 0.5;
export function buildNav() {
  blocked.fill(0);
  for (let i = 1; i < boxes.length; i++) { // every obstacle marks the cells whose centre it comes within half a metre of
    const b = boxes[i];
    if (b.max.y < -100) continue;
    const x0 = Math.max(0, Math.ceil(b.min.x - 0.5 + gs.S - 0.5 + 1e-6)), x1 = Math.min(gs.N - 1, Math.floor(b.max.x + 0.5 + gs.S - 0.5 - 1e-6));
    const z0 = Math.max(0, Math.ceil(b.min.z - 0.5 + gs.S - 0.5 + 1e-6)), z1 = Math.min(gs.N - 1, Math.floor(b.max.z + 0.5 + gs.S - 0.5 - 1e-6));
    if (x1 < x0 || z1 < z0) continue;
    for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) {
      if (blocked[cz * gs.N + cx]) continue;
      const g = land() ? groundH(cellCenter(cx), cellCenter(cz)) : 0;
      if (b.min.y < g + 1.7 && b.max.y > g + 0.55) blocked[cz * gs.N + cx] = 1;
    }
  }
  if (land()) for (let cz = 0; cz < gs.N; cz++) for (let cx = 0; cx < gs.N; cx++) if (slopeAt(cellCenter(cx), cellCenter(cz)) > 1.05) blocked[cz * gs.N + cx] = 1; // cliffs
  // how far is the next obstacle? Routes keep their distance from walls instead of scraping along them
  let qt = 0;
  for (let c = 0; c < gs.N * gs.N; c++) { const cx = c % gs.N, cz = (c / gs.N) | 0; if (blocked[c] || cx === 0 || cz === 0 || cx === gs.N - 1 || cz === gs.N - 1) { roomy[c] = blocked[c] ? 0 : 1; queue[qt++] = c; } else roomy[c] = 255; }
  for (let qh = 0; qh < qt; qh++) {
    const c = queue[qh], cx = c % gs.N, cz = (c / gs.N) | 0, d = roomy[c] + 1;
    if (d > 4) continue;
    for (let k = 0; k < 4; k++) {
      const nx = cx + DIRS[k][0], nz = cz + DIRS[k][1];
      if (nx < 0 || nz < 0 || nx >= gs.N || nz >= gs.N) continue;
      const n = nz * gs.N + nx;
      if (roomy[n] > d) { roomy[n] = d; queue[qt++] = n; }
    }
  }
  if (land()) for (let c = 0; c < gs.N * gs.N; c++) steep[c] = Math.min(255, slopeAt(cellCenter(c % gs.N), cellCenter((c / gs.N) | 0)) * 120); else steep.fill(0);
}
export function freeCell(x, z) {
  const cx = cellOf(x), cz = cellOf(z);
  for (let r = 0; r <= 6; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
    const nx = cx + dx, nz = cz + dz;
    if (nx >= 0 && nz >= 0 && nx < gs.N && nz < gs.N && !blocked[nz * gs.N + nx]) return nz * gs.N + nx;
  }
  return -1;
}
// breadth-first search from cell s; stops early at cell g (pass -1 to flood everything). Returns the number of cells reached.
export function flood(s, g) {
  prev.fill(-1);
  let qh = 0, qt = 0;
  queue[qt++] = s; prev[s] = s;
  while (qh < qt) {
    const c = queue[qh++];
    if (c === g) break;
    const cx = c % gs.N, cz = (c / gs.N) | 0;
    for (const [dx, dz] of DIRS) {
      const nx = cx + dx, nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= gs.N || nz >= gs.N) continue;
      const n = nz * gs.N + nx;
      if (blocked[n] || prev[n] >= 0) continue;
      if (dx && dz && (blocked[cz * gs.N + nx] || blocked[nz * gs.N + cx])) continue;
      prev[n] = c; queue[qt++] = n;
    }
  }
  return qt;
}
// ---- routes: A* over the grid. Squares next to a wall cost more, so a route runs down the middle of an alley and takes corners wide;
// afterwards every stretch that can be walked in a straight line is straightened.
const WALL_COST = [9, 2.2, 0.7, 0.15, 0, 0];
let stampNo = 0;
function heapPush(c, f) {
  let i = heap.length;
  heap.push(c); heapF.push(f);
  while (i > 0) { const p = (i - 1) >> 1; if (heapF[p] <= f) break; heap[i] = heap[p]; heapF[i] = heapF[p]; i = p; }
  heap[i] = c; heapF[i] = f;
}
function heapPop() {
  const top = heap[0], c = heap.pop(), f = heapF.pop(), n = heap.length;
  if (n) {
    let i = 0;
    for (;;) { let k = i * 2 + 1; if (k >= n) break; if (k + 1 < n && heapF[k + 1] < heapF[k]) k++; if (heapF[k] >= f) break; heap[i] = heap[k]; heapF[i] = heapF[k]; i = k; }
    heap[i] = c; heapF[i] = f;
  }
  return top;
}
const freeAt = (x, z) => { const cx = Math.floor(x + gs.S), cz = Math.floor(z + gs.S); return cx >= 0 && cz >= 0 && cx < gs.N && cz < gs.N && !blocked[cz * gs.N + cx]; };
// can a fighter walk from a to b in a straight line? (the line and a shoulder's width on both sides stay on free squares)
export function walkable(ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
  if (len < 0.01) return true;
  const ux = dx / len, uz = dz / len, px = -uz * 0.38, pz = ux * 0.38;
  for (let t = 0; t <= len; t += 0.45) {
    const x = ax + ux * t, z = az + uz * t;
    if (!freeAt(x, z) || !freeAt(x + px, z + pz) || !freeAt(x - px, z - pz)) return false;
  }
  return freeAt(bx, bz);
}
export function findPath(from, to) {
  const s = freeCell(from.x, from.z), g = freeCell(to.x, to.z);
  if (s < 0 || g < 0) return null;
  if (s === g) return [];
  const gx = g % gs.N, gz = (g / gs.N) | 0, no = ++stampNo;
  heap.length = heapF.length = 0;
  gCost[s] = 0; came[s] = s; stamp[s] = no;
  heapPush(s, 0);
  let found = false;
  while (heap.length) {
    const c = heapPop();
    if (c === g) { found = true; break; }
    const cx = c % gs.N, cz = (c / gs.N) | 0, base = gCost[c];
    for (let k = 0; k < 8; k++) {
      const dx = DIRS[k][0], dz = DIRS[k][1], nx = cx + dx, nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= gs.N || nz >= gs.N) continue;
      const n = nz * gs.N + nx;
      if (blocked[n]) continue;
      if (k > 3 && (blocked[cz * gs.N + nx] || blocked[nz * gs.N + cx])) continue; // no cutting corners
      const cost = base + (k > 3 ? 1.4142 : 1) * (1 + WALL_COST[Math.min(roomy[n], 5)] + steep[n] * 0.03);
      if (stamp[n] === no && gCost[n] <= cost) continue;
      stamp[n] = no; gCost[n] = cost; came[n] = c;
      const hx = Math.abs(nx - gx), hz = Math.abs(nz - gz);
      heapPush(n, cost + Math.max(hx, hz) + 0.4142 * Math.min(hx, hz));
    }
  }
  if (!found) return null;
  const raw = [];
  for (let c = g; c !== s; c = came[c]) raw.push({ x: cellCenter(c % gs.N), z: cellCenter((c / gs.N) | 0) });
  raw.push({ x: from.x, z: from.z });
  raw.reverse();
  const path = [];
  for (let i = 0; i < raw.length - 1;) { // straighten: from each point go straight for the farthest point that can be reached directly
    let j = Math.min(raw.length - 1, i + 28);
    while (j > i + 1 && !walkable(raw[i].x, raw[i].z, raw[j].x, raw[j].z)) j--;
    path.push(raw[j]);
    i = j;
  }
  return path;
}
