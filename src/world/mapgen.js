// Map generator: random city, outdoor map and the fixed maps drawn in maps.js.
import { worldGroup, boxes, defs, glowDefs, decorDefs, vehicleDefs, fixedMap, applyTheme, THEMES, NAME_A, NAME_B, addBox, land, buildTerrain, PITCH, BLOCK, groundH, slopeAt, buildInstances, sizes, fits, seatBox } from './world.js';
import { floor, terrainMesh, PAD_G, beamMat, blocked, prev } from '../core.js';
import { clamp } from '../util.js';
import { MAP_CELL } from '../maps.js';
import { buildGlows, refreshGlows, buildDecor, refreshDecor } from '../fx/effects.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as THREE from 'three';
import { buildNav, flood, freeCell, cellOf, cellCenter } from './nav.js';
import { onMapBuilt } from '../game/loot.js';
import { gs } from '../state.js';

function mulberry32(a) {
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function generate(seed) {
  const rnd = mulberry32(seed);
  const R = (a, b) => a + rnd() * (b - a), RI = (a, b) => Math.floor(R(a, b + 1)), coin = (p = 0.5) => rnd() < p;
  const pickOf = (list) => list[RI(0, list.length - 1)];
  for (const o of [...worldGroup.children]) { worldGroup.remove(o); o.geometry.dispose(); }
  boxes.length = 1; defs.length = 0; glowDefs.length = 0; decorDefs.length = 0; vehicleDefs.length = 0; gs.lootSpots = []; gs.allPads = []; gs.curExt = 0;
  const padDefs = [];
  const WARM = [1.7, 1.12, 0.5], COOL = [0.6, 1.25, 1.6];
  const glow = (parent, x, y, z, w, h, d, c, pool = null) => glowDefs.push({ parent, x, y, z, w, h, d, c, pool });
  const fixed = fixedMap();
  applyTheme(fixed ? (typeof fixed.theme === 'number' ? THEMES[fixed.theme] : fixed.theme) : THEMES[RI(0, THEMES.length - 1)]);
  gs.mapName = fixed ? fixed.name : NAME_A[RI(0, NAME_A.length - 1)] + NAME_B[RI(0, NAME_B.length - 1)];
  for (let k = 0; k < 4; k++) boxes[addBox(0, 0, 1, 1, 8, 0, gs.COL.wall, 0, null, 'concrete')].hide = land(); // outer walls, positioned by setSize
  const deco = (parent, x, y, z, w, h, d, c, ry = 0, shadow = false) => decorDefs.push({ parent, x, y, z, w, h, d, c, ry, shadow });
  const shade = (c, k) => (Math.min(255, ((c >> 16) & 255) * k) << 16) | (Math.min(255, ((c >> 8) & 255) * k) << 8) | Math.min(255, (c & 255) * k);
  const MR = land() ? 1 : 3; // rings of blocks: the outdoor map only has a small village in the middle
  floor.visible = !land(); terrainMesh.visible = land();
  if (land()) buildTerrain(rnd);

  // build an element and its point-mirrored twin, which keeps the map fair
  const sym = (ring, build) => {
    const b0 = defs.length, p0 = padDefs.length, l0 = gs.lootSpots.length, g0 = glowDefs.length, v0 = vehicleDefs.length, d0 = decorDefs.length;
    gs.curExt = ring * 10;
    build();
    const added = defs.length - b0;
    for (let i = v0, n = vehicleDefs.length; i < n; i++) { const v = vehicleDefs[i]; vehicleDefs.push({ kind: v.kind, x: -v.x, z: -v.z, yaw: v.yaw + Math.PI, team: 1 - v.team }); }
    for (let i = d0, n = decorDefs.length; i < n; i++) { const d = decorDefs[i]; decorDefs.push({ ...d, parent: d.parent < 0 ? -1 : d.parent + added, x: -d.x, z: -d.z, ry: d.ry + Math.PI }); }
    for (let i = g0, n = glowDefs.length; i < n; i++) { const g = glowDefs[i]; glowDefs.push({ ...g, parent: g.parent + added, x: -g.x, z: -g.z, pool: g.pool && [-g.pool[0], -g.pool[1]] }); }
    for (let i = b0, n = defs.length; i < n; i++) { // the twin's supports are the twins of the original supports
      const d = defs[i];
      addBox(-d[0], -d[1], d[2], d[3], d[4], d[5], d[6], d[7], d[8] && { of: d[8].of.map((k) => k + n - b0), min: d[8].min }, d[9]);
    }
    for (let i = p0, n = padDefs.length; i < n; i++) { const q = padDefs[i]; padDefs.push([-q[0], -q[1], gs.curExt, -q[3], -q[4], q[5]]); }
    for (let i = l0, n = gs.lootSpots.length; i < n; i++) gs.lootSpots.push({ ...gs.lootSpots[i], x: -gs.lootSpots[i].x, z: -gs.lootSpots[i].z });
    gs.curExt = 0;
  };
  const loot = (x, z, y = 0, rich = false) => gs.lootSpots.push({ x, y, z, rich, ext: gs.curExt });
  // a jump pad only where it leads somewhere: it stands at the crossing next to a block (the corner towards the middle of the map)
  // and throws whoever steps on it onto the roof, deck or tower given by the rectangle x0..x1, z0..z1 with its top at height `top`
  const padTo = (cx, cz, x0, x1, z0, z1, top) => {
    const px = cx + (cx > 0 ? -1 : cx < 0 ? 1 : coin() ? 1 : -1) * PITCH / 2, pz = cz + (cz > 0 ? -1 : cz < 0 ? 1 : coin() ? 1 : -1) * PITCH / 2, inset = Math.min(1.4, (x1 - x0) / 2, (z1 - z0) / 2);
    if (padDefs.some((q) => q[0] === px && q[1] === pz)) return; // one pad per crossing
    padDefs.push([px, pz, gs.curExt, clamp(px, x0 + inset, x1 - inset), clamp(pz, z0 + inset, z1 - inset), top]);
  };
  const H = 3, T = 0.4, HB = BLOCK / 2; // wall height and thickness, half block

  // a wall from (x0,z0) to (x1,z1) (axis aligned). kind: 'solid' | 'door' (2 m opening around `at`) | 'window'. Returns its load-bearing parts.
  let lastLintel = -1;
  function wall(x0, z0, x1, z1, kind, at = 0, color = gs.COL.slate, surf = 'brick') {
    const ax = z0 === z1, lo = ax ? Math.min(x0, x1) : Math.min(z0, z1), hi = ax ? Math.max(x0, x1) : Math.max(z0, z1), fix = ax ? z0 : x0;
    const seg = (a, b, h, y, hp, needs) => (ax ? addBox((a + b) / 2, fix, b - a, T, h, y, color, hp, needs, surf) : addBox(fix, (a + b) / 2, T, b - a, h, y, color, hp, needs, surf));
    if (kind === 'door') {
      const parts = [];
      if (at - 1 - lo > 0.05) parts.push(seg(lo, at - 1, H, 0, 320));
      if (hi - at - 1 > 0.05) parts.push(seg(at + 1, hi, H, 0, 320));
      lastLintel = seg(at - 1, at + 1, 0.8, H - 0.8, 150, { of: parts, min: parts.length }); // lintel
      return parts;
    }
    if (kind === 'crawl') { // a low hole: only passable crouched
      const mid = (lo + hi) / 2, parts = [seg(lo, mid - 0.7, H, 0, 320), seg(mid + 0.7, hi, H, 0, 320)];
      seg(mid - 0.7, mid + 0.7, H - 1.15, 1.15, 200, { of: parts, min: 2 });
      return parts;
    }
    if (kind === 'window') {
      const posts = [seg(lo, lo + 0.9, H, 0, 300), seg(hi - 0.9, hi, H, 0, 300)];
      const sill = seg(lo + 0.9, hi - 0.9, 1.05, 0, 220);
      seg(lo + 0.9, hi - 0.9, 0.8, H - 0.8, 150, { of: posts, min: 2 });
      return [...posts, sill];
    }
    return [seg(lo, hi, H, 0, 420)];
  }
  // an enterable building; sides: [north(-z), east(+x), south(+z), west(-x)] wall kinds, doorAt: opening position along each wall
  function house(cx, cz, w, d, sides, doorAt, color) {
    const x0 = cx - w / 2 + T / 2, x1 = cx + w / 2 - T / 2, z0 = cz - d / 2 + T / 2, z1 = cz + d / 2 - T / 2;
    const doorLintel = [], parts = [];
    [[x0, z0, x1, z0], [x1, z0, x1, z1], [x0, z1, x1, z1], [x0, z0, x0, z1]].forEach((q, k) => {
      parts.push(...wall(q[0], q[1], q[2], q[3], sides[k], doorAt[k], color));
      doorLintel[k] = lastLintel;
    });
    addBox(cx, cz, w + 0.2, d + 0.2, 0.3, H, gs.COL.teal, 350, { of: parts, min: Math.ceil(parts.length * 0.6) }, 'plaster'); // roof falls when 40% of the walls are gone
    const k = sides.indexOf('door'); // a lantern over one of the doors
    if (k >= 0 && coin(0.75)) {
      const lx = k === 1 ? cx + w / 2 + 0.14 : k === 3 ? cx - w / 2 - 0.14 : doorAt[k], lz = k === 0 ? cz - d / 2 - 0.14 : k === 2 ? cz + d / 2 + 0.14 : doorAt[k];
      const out = [[0, -1], [1, 0], [0, 1], [-1, 0]][k];
      glow(doorLintel[k], lx, 2.5, lz, 0.26, 0.3, 0.26, WARM, [lx + out[0] * 1.1, lz + out[1] * 1.1]);
    }
  }
  const crates = (x, z) => { addBox(x, z, 1.5, 1.5, 1.5, 0, gs.COL.sand, 120, null, 'wood'); if (coin(0.6)) addBox(x + 1.2, z + 0.2, 0.9, 0.9, 0.9, 0, gs.COL.sand, 60, null, 'wood'); };

  // ---- a fixed map: every letter of the drawing becomes what it stands for
  const drawn = () => {
    const rows = fixed.rows, GN = rows.length, C = MAP_CELL, at = (c) => (c - (GN - 1) / 2) * C;
    const cell = (x, z) => (rows[z] && rows[z][x]) || ' '; // outside the drawing there is nothing
    const hash = (x, z) => (Math.imul(x + 7, 73856093) ^ Math.imul(z + 3, 19349663)) >>> 0;
    const open = (x, z) => !'#w'.includes(cell(x, z));
    const used = rows.map(() => new Uint8Array(GN));
    const rects = (ch, cap, fn) => { // neighbouring squares of one kind become one block
      for (let z = 0; z < GN; z++) for (let x = 0; x < GN; x++) {
        if (cell(x, z) !== ch || used[z][x]) continue;
        let w = 1, d = 1;
        while (w < cap && cell(x + w, z) === ch && !used[z][x + w]) w++;
        grow: while (d < cap) { for (let k = 0; k < w; k++) if (cell(x + k, z + d) !== ch || used[z + d][x + k]) break grow; d++; }
        for (let j = 0; j < d; j++) for (let k = 0; k < w; k++) used[z + j][x + k] = 1;
        fn(at(x) + (w - 1) * C / 2, at(z) + (d - 1) * C / 2, w * C, d * C, hash(x, z), x, z, w, d);
      }
    };
    const WALLS = [gs.COL.slate, gs.COL.sand, gs.COL.coral, gs.COL.dark, gs.COL.slate, gs.COL.plum];
    const tops = rows.map(() => new Float32Array(GN));
    const mark = (x0, z0, nw, nd, top) => { for (let j = 0; j < nd; j++) for (let k = 0; k < nw; k++) tops[z0 + j][x0 + k] = top; };
    rects('#', 7, (cx, cz, w, d, h, x0, z0, nw, nd) => {
      mark(x0, z0, nw, nd, 4.2 + (h % 4) * 0.9);
      const tall = 4.2 + (h % 4) * 0.9, b = addBox(cx, cz, w, d, tall, 0, WALLS[h % WALLS.length], 0, null, fixed.surf);
      for (let k = 0; k < nw; k++) for (const [dz, side] of [[-1, -1], [nd, 1]]) { // a lit window here and there, where the wall faces a street
        const hh = hash(x0 + k, z0 + dz * 31 + 11);
        if (hh % 5 === 0 && open(x0 + k, z0 + dz)) glow(b, at(x0 + k), 2.9, cz + side * (d / 2 + 0.02), 0.8, 0.95, 0.06, hh % 3 ? WARM : COOL);
      }
      for (let k = 0; k < nd; k++) for (const [dx, side] of [[-1, -1], [nw, 1]]) {
        const hh = hash(x0 + dx * 17 + 5, z0 + k);
        if (hh % 5 === 0 && open(x0 + dx, z0 + k)) glow(b, cx + side * (w / 2 + 0.02), 2.9, at(z0 + k), 0.06, 0.95, 0.8, hh % 3 ? WARM : COOL);
      }
    });
    rects('n', 9, (cx, cz, w, d) => addBox(cx, cz, w, d, 0.5, 3.2, gs.COL.dark, 0, null, 'concrete')); // a roof overhead
    rects('d', 4, (cx, cz, w, d) => addBox(cx, cz, w, d, 1.8, 2.45, gs.COL.dark, 0, null, fixed.surf)); // lintel
    rects('w', 4, (cx, cz, w, d) => { addBox(cx, cz, w, d, 1.05, 0, gs.COL.dark, 0, null, fixed.surf); addBox(cx, cz, w, d, 2.1, 2.1, gs.COL.dark, 0, null, fixed.surf); });
    rects('K', 3, (cx, cz, w, d, h, x0, z0, nw, nd) => { mark(x0, z0, nw, nd, 2.6); addBox(cx, cz, w - 0.12, d - 0.12, 2.6, 0, h % 2 ? gs.COL.coral : gs.COL.teal, 700, null, 'metal'); });
    rects('s', 5, (cx, cz, w, d, h, x0, z0, nw, nd) => { mark(x0, z0, nw, nd, 1.2); addBox(cx, cz, w, d, 1.2, 0, gs.COL.dark, 0, null, 'concrete'); });
    rects('b', 6, (cx, cz, w, d) => addBox(cx, cz, w, d, 1.1, 0, gs.COL.coral, 0, null, 'concrete'));
    for (let z = 0; z < GN; z++) for (let x = 0; x < GN; x++) {
      const ch = cell(x, z), px = at(x), pz = at(z), h = hash(x, z), ox = (h % 5 - 2) * 0.1, oz = ((h >> 3) % 5 - 2) * 0.1;
      if (ch === 'c') addBox(px + ox, pz + oz, 1.3, 1.3, 1.3, 0, gs.COL.sand, 120, null, 'wood');
      else if (ch === 'C') { const low = addBox(px + ox, pz + oz, 1.6, 1.6, 1.4, 0, gs.COL.sand, 160, null, 'wood'); addBox(px + ox + 0.1, pz + oz - 0.1, 1.2, 1.2, 1.2, 1.4, gs.COL.sand, 110, { of: [low], min: 1 }, 'wood'); }
      else if (ch === 'p') addBox(px, pz, 1, 1, 4.8, 0, gs.COL.plum, 0, null, 'concrete');
      else if (ch === '*') { const post = addBox(px, pz, 0.22, 0.22, 3.2, 0, gs.COL.dark, 160, null, 'metal'); glow(post, px, 3.3, pz, 0.42, 0.36, 0.42, WARM, [px, pz]); }
      else if (ch === 'T' || ch === 't') gs.fixedSpawns.push({ x: px, z: pz, team: ch === 'T' ? 0 : 1 });
      else if (ch === 'x') gs.fixedSpawns.push({ x: px, z: pz, ffa: true });
      else if (ch === 'l' || ch === 'L') loot(px, pz, 0, ch === 'L');
      else if ('123'.includes(ch)) gs.fixedPts['123'.indexOf(ch)] = [px, pz];
      else if (ch === 'j') { // jump pad: up onto the tallest thing next to it (nothing taller stands in the way then)
        let best = null;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const top = tops[z + dz] ? tops[z + dz][x + dx] : 0; if (top && (!best || top > best[2])) best = [dx, dz, top]; }
        if (best) { const [dx, dz, top] = best, deep = tops[z + dz * 2] && tops[z + dz * 2][x + dx * 2] === top ? 1.6 : 1.1; padDefs.push([px, pz, 0, px + dx * C * deep, pz + dz * C * deep, top]); } // land well inside if there is room
      }
    }
  };
  gs.fixedSpawns = []; gs.fixedPts = [];
  city: {
  if (fixed) { drawn(); break city; }
  // ---- the centre block (symmetric by itself) holds the best loot
  if (coin()) { // open plaza: four pillars around a pedestal
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) addBox(sx * 2.55, sz * 2.55, 1.2, 1.2, 4.6, 0, gs.COL.plum, 400);
    addBox(0, 0, 2.4, 2.4, 1.1, 0, gs.COL.sand);
    loot(0, 0, 1.1, true);
  } else { // bunker: a pedestal between two thick walls with low cover in front
    addBox(2.95, 0, 0.6, 6.5, 2.7, 0, gs.COL.dark, 500); addBox(-2.95, 0, 0.6, 6.5, 2.7, 0, gs.COL.dark, 500);
    addBox(0, 0, 2.2, 2.2, 1.1, 0, gs.COL.sand);
    addBox(0, 2.9, 2.6, 0.5, 1.15, 0, gs.COL.coral, 200); addBox(0, -2.9, 2.6, 0.5, 1.15, 0, gs.COL.coral, 200);
    loot(0, 0, 1.1, true);
  }

  // ---- decide what stands on every block (only one half is decided; the other half is its mirror image)
  const key = (i, j) => `${i},${j}`, kind = new Map();
  const canon = [];
  for (let j = -MR; j <= MR; j++) for (let i = -MR; i <= MR; i++) if (j > 0 || (j === 0 && i > 0)) canon.push([i, j]);
  const ringOf = (i, j) => Math.max(Math.abs(i), Math.abs(j));
  const WEIGHTED = ['house', 'house', 'house', 'house', 'yard', 'yard', 'yard', 'solid', 'stand', 'stand', 'cans', 'hall', 'hall'];
  // the innermost ring must already be a complete little map: guaranteed yard (jump pad), house (loot) and a raised stand
  const inner = canon.filter(([i, j]) => ringOf(i, j) === 1), forced = ['yard', 'house', 'stand', 'yard'];
  for (let k = inner.length - 1; k > 0; k--) { const m = RI(0, k); [inner[k], inner[m]] = [inner[m], inner[k]]; }
  inner.forEach(([i, j], k) => kind.set(key(i, j), forced[k]));
  let feature = 0, innerYards = 0;
  for (const [i, j] of canon) {
    if (kind.has(key(i, j))) continue;
    let t = pickOf(WEIGHTED);
    if (t === 'hall') { // a long building across two blocks closes the alley between them: breaks up long sight lines
      const [di, dj] = coin() ? [1, 0] : [0, 1], ni = i + di, nj = j + dj;
      const free = Math.abs(ni) <= MR && Math.abs(nj) <= MR && !kind.has(key(ni, nj)) && ringOf(ni, nj) === ringOf(i, j) && (nj > 0 || (nj === 0 && ni > 0));
      if (free) { kind.set(key(ni, nj), 'part'); kind.set(key(i, j), di ? 'hallx' : 'hallz'); continue; }
      t = 'house';
    }
    kind.set(key(i, j), t);
  }
  const kindAt = (i, j) => (i === 0 && j === 0 ? 'centre' : kind.get(j > 0 || (j === 0 && i > 0) ? key(i, j) : key(-i, -j)));

  for (const [i, j] of canon) {
    const t = kind.get(key(i, j)), cx = i * PITCH, cz = j * PITCH, ring = ringOf(i, j);
    if (t === 'part') continue;
    sym(ring, () => {
      if (t === 'house') { // two or three doors on different sides, so every house is a way through, never a dead end
        const sides = ['solid', 'solid', 'solid', 'solid'], order = [0, 1, 2, 3];
        for (let k = 3; k > 0; k--) { const m = RI(0, k); [order[k], order[m]] = [order[m], order[k]]; }
        sides[order[0]] = 'door'; sides[order[1]] = 'door'; sides[order[2]] = coin(0.35) ? 'door' : 'window'; if (coin(0.6)) sides[order[3]] = coin(0.5) ? 'window' : 'crawl';
        house(cx, cz, BLOCK, BLOCK, sides, [cx, cz, cx, cz], pickOf([gs.COL.slate, gs.COL.coral, gs.COL.sand]));
        if (coin(0.3)) padTo(cx, cz, cx - BLOCK / 2, cx + BLOCK / 2, cz - BLOCK / 2, cz + BLOCK / 2, H + 0.3); // up on the roof
        if (ring === 1 || coin(0.3)) loot(cx, cz); else if (coin(0.6)) addBox(cx + pickOf([-1.6, 1.6]), cz + pickOf([-1.6, 1.6]), 1.3, 1.3, 1.2, 0, gs.COL.sand, 90, null, 'wood');
      } else if (t === 'hallx' || t === 'hallz') {
        const lx = t === 'hallx', w = lx ? BLOCK + PITCH : BLOCK, d = lx ? BLOCK : BLOCK + PITCH, mx = cx + (lx ? PITCH / 2 : 0), mz = cz + (lx ? 0 : PITCH / 2);
        // doors at both ends and one in the middle of a long side; windows on the other long side
        const sides = lx ? [coin() ? 'door' : 'window', 'door', 'window', 'door'] : ['door', coin() ? 'door' : 'window', 'door', 'window'];
        if (coin()) { if (lx) [sides[0], sides[2]] = [sides[2], sides[0]]; else [sides[1], sides[3]] = [sides[3], sides[1]]; }
        house(mx, mz, w, d, sides, lx ? [cx + PITCH * RI(0, 1), cz, cx + PITCH * RI(0, 1), cz] : [cx, cz + PITCH * RI(0, 1), cx, cz + PITCH * RI(0, 1)], pickOf([gs.COL.slate, gs.COL.coral]));
        addBox(mx, mz, lx ? 0.5 : 2.6, lx ? 2.6 : 0.5, 1.15, 0, gs.COL.coral, 200); // cover in the middle of the hall
        if (coin(0.5)) loot(cx, cz);
      } else if (t === 'solid') { // landmark tower block: tall, windowless, blocks sight
        const th = R(5, 8), tower = addBox(cx, cz, BLOCK, BLOCK, th, 0, pickOf([gs.COL.plum, gs.COL.dark]), 1500);
        padTo(cx, cz, cx - BLOCK / 2, cx + BLOCK / 2, cz - BLOCK / 2, cz + BLOCK / 2, th); // the best view in town
        for (let side = 0; side < 4; side++) for (const o of [-2, 0, 2]) for (let y = 1.7; y < th - 0.9; y += 1.5) {
          if (!coin(0.3)) continue; // some windows are lit
          const e = BLOCK / 2 + 0.02, c = coin(0.7) ? WARM : COOL;
          if (side % 2) glow(tower, cx + (side === 1 ? e : -e), y, cz + o, 0.06, 0.95, 0.75, c); else glow(tower, cx + o, y, cz + (side === 0 ? -e : e), 0.75, 0.95, 0.06, c);
        }
      } else if (t === 'stand') { // raised platform with stairs: the high ground, exposed on top
        const q = RI(0, 3), rot = (lx, lz) => (q === 0 ? [lx, lz] : q === 1 ? [-lz, lx] : q === 2 ? [-lx, -lz] : [lz, -lx]);
        const rb = (lx, lz, w, d, h, y0, color, hp, needs, surf) => { const [x, z] = rot(lx, lz); return addBox(cx + x, cz + z, q % 2 ? d : w, q % 2 ? w : d, h, y0, color, hp, needs, surf); };
        const deck = rb(0, -1.25, BLOCK, 4, 2.5, 0, gs.COL.dark, 0, null, 'concrete');
        { const [dx, dz] = rot(0, -1.25), hw = (q % 2 ? 4 : BLOCK) / 2, hd = (q % 2 ? BLOCK : 4) / 2; padTo(cx, cz, cx + dx - hw, cx + dx + hw, cz + dz - hd, cz + dz + hd, 2.5); }
        for (let k = 0; k < 4; k++) rb(2.25 - k * 1.25, 2, 1.25, 2.5, 2 - k * 0.5, 0, gs.COL.dark, 0, null, 'concrete'); // steps along the front
        rb(0, -3.0, BLOCK, 0.5, 1.1, 2.5, gs.COL.sand, 180, { of: [deck], min: 1 });
        rb(-3.0, -1.25, 0.5, 3, 1.1, 2.5, gs.COL.sand, 180, { of: [deck], min: 1 });
      } else if (t === 'cans') { // container yard: an L of containers with a gap to slip through
        const q = coin();
        addBox(cx + (q ? -1.6 : 0), cz + (q ? 0 : -1.6), q ? 2.6 : 6.2, q ? 6.2 : 2.6, 2.6, 0, gs.COL.coral, 700, null, 'metal');
        addBox(cx + (q ? 1.4 : -1.7), cz + (q ? -1.7 : 1.4), q ? 2.6 : 2.8, q ? 2.8 : 2.6, 2.6, 0, gs.COL.teal, 700, null, 'metal');
        if (coin(0.5)) addBox(cx + (q ? -1.6 : 0), cz + (q ? 0 : -1.6), q ? 2.6 : 3, q ? 3 : 2.6, 2.4, 2.6, gs.COL.sand, 500, null, 'metal'); // stacked
        crates(cx + (q ? 1.6 : 1.8), cz + (q ? 1.8 : 1.6));
      } else { // yard: an open square with cover at fighting distance
        const f = ring === 1 ? innerYards++ % 2 : feature++ % 3; // every other yard holds loot
        if (f === 0) loot(cx, cz);
        const spots = [[-2.1, -2.1], [2.1, 2.1], [2.1, -2.1], [-2.1, 2.1]];
        for (let k = 0; k < 3; k++) {
          const [ox, oz] = spots[k], pick = RI(0, 2);
          if (pick === 0) { const ax = coin(); addBox(cx + ox, cz + oz, ax ? 2.3 : 0.5, ax ? 0.5 : 2.3, 1.15, 0, gs.COL.coral, 200); }
          else if (pick === 1) crates(cx + ox, cz + oz);
          else addBox(cx + ox, cz + oz, 1.1, 1.1, 4, 0, gs.COL.plum, 380);
        }
      }
    });
  }

  // ---- dress the alleys: gateways are choke points, things at the kerb break up straight runs without closing them
  const lane = (ax, mx, mz, ring) => sym(ring, () => {
    const r = rnd();
    if (r < 0.17) { // gateway: two piers and a lintel, 2.2 m clear
      const piers = [-1, 1].map((s) => (ax ? addBox(mx, mz + s * 1.425, 0.6, 0.65, 3.1, 0, gs.COL.dark, 300) : addBox(mx + s * 1.425, mz, 0.65, 0.6, 3.1, 0, gs.COL.dark, 300)));
      const beam = ax ? addBox(mx, mz, 0.6, 2.2, 0.6, 2.5, gs.COL.dark, 200, { of: piers, min: 2 }) : addBox(mx, mz, 2.2, 0.6, 0.6, 2.5, gs.COL.dark, 200, { of: piers, min: 2 });
      glow(beam, mx, 2.36, mz, 0.24, 0.26, 0.24, COOL, [mx, mz]);
    } else if (r < 0.42) { // something standing at the kerb
      const s = coin() ? 1 : -1, off = R(-2, 2);
      if (coin()) { if (ax) addBox(mx + off, mz + s * 1.15, 1.2, 1.2, 1.2, 0, gs.COL.sand, 70, null, 'wood'); else addBox(mx + s * 1.15, mz + off, 1.2, 1.2, 1.2, 0, gs.COL.sand, 70, null, 'wood'); }
      else if (ax) addBox(mx + off, mz + s * 1.3, 2.4, 0.5, 1.15, 0, gs.COL.coral, 200); else addBox(mx + s * 1.3, mz + off, 0.5, 2.4, 1.15, 0, gs.COL.coral, 200);
    }
  });
  for (let j = -MR; j <= MR; j++) for (let i = -MR; i <= MR; i++) {
    for (const [di, dj] of [[1, 0], [0, 1]]) {
      const ni = i + di, nj = j + dj;
      if (ni > MR || nj > MR) continue;
      const mx = (i + ni) * PITCH / 2, mz = (j + nj) * PITCH / 2;
      if (!(mz > 0 || (mz === 0 && mx > 0))) continue; // the other half comes from mirroring
      const a = kindAt(i, j), b = kindAt(ni, nj);
      const joined = (a === (di ? 'hallx' : 'hallz') && b === 'part') || (b === 'part' && a === 'part');
      if (joined && (a !== 'part' || b !== 'part')) continue; // inside a long building
      if (a === 'part' && b === 'part') continue;
      // alley between (i,j) and (ni,nj): it runs across the line joining them
      lane(!di, mx, mz, Math.max(ringOf(i, j), ringOf(ni, nj)));
    }
  }

  if (!land()) for (let r = 1; r <= MR; r++) { // each ring's outer lane gets two walls with a crawl hole per side: no more 70 m sight lines
    const e = r * PITCH + HB, w = r * PITCH + PITCH / 2, picks = [RI(-r, 0) * PITCH, RI(1, r) * PITCH];
    for (const q of picks) sym(r, () => { wall(e, q, w + 0.1, q, 'crawl', 0, gs.COL.dark, 'concrete'); wall(q, e, q, w + 0.1, 'crawl', 0, gs.COL.dark, 'concrete'); });
  }
  if (land()) { // ---- outdoor content: bases, caves, rocks, trees
    const ROCK = 0x8d8a84;
    for (const [bx, bz] of [[0, 94]]) sym(0, () => { // a base (the other one is its mirror image)
      house(bx + 16, bz + 6, 13, BLOCK, ['door', 'window', 'door', 'solid'], [bx + 16, bz + 6, bx + 16, bz + 6], gs.COL.slate);
      addBox(bx - 16, bz + 12, 9, 0.6, 2.6, 0, gs.COL.dark, 500); addBox(bx - 20.2, bz + 8, 0.6, 8, 2.6, 0, gs.COL.dark, 500); // revetment for the plane
      addBox(bx - 17, bz - 18, 0.6, 5, 1.2, 0, gs.COL.coral, 220); addBox(bx + 19, bz - 18, 0.6, 5, 1.2, 0, gs.COL.coral, 220);
      crates(bx + 26, bz + 16); crates(bx - 8, bz - 6);
      addBox(bx + 24, bz - 4, 6.2, 2.6, 2.6, 0, gs.COL.coral, 700, null, 'metal');
      loot(bx + 16, bz + 6); loot(bx - 8, bz + 2);
      vehicleDefs.push({ kind: 'tank', x: bx - 13, z: bz - 10, yaw: 0, team: 1 }, { kind: 'tank', x: bx + 18, z: bz - 10, yaw: 0, team: 1 }, { kind: 'plane', x: bx + 6, z: bz + 20, yaw: 0, team: 1 },
        { kind: 'jeep', x: bx + 3, z: bz - 12, yaw: 0, team: 1 }, { kind: 'jeep', x: bx - 26, z: bz - 4, yaw: 0, team: 1 }, { kind: 'bike', x: bx + 9, z: bz - 13, yaw: 0, team: 1 }, { kind: 'bike', x: bx - 3, z: bz - 13, yaw: 0, team: 1 }); // the plane faces down the runway
    });
    sym(0, () => { // a cave: a rock chamber you can only crawl into, with the good loot
      const cx = 62, cz = 38;
      const w = [addBox(cx, cz - 3, 6.6, 0.8, 2.4, 0, ROCK, 0), addBox(cx - 2.9, cz, 0.8, 5.2, 2.4, 0, ROCK, 0), addBox(cx + 2.9, cz, 0.8, 5.2, 2.4, 0, ROCK, 0),
        addBox(cx - 1.95, cz + 3, 2.7, 0.8, 2.4, 0, ROCK, 0), addBox(cx + 1.95, cz + 3, 2.7, 0.8, 2.4, 0, ROCK, 0)];
      addBox(cx, cz + 3, 1.2, 0.8, 1.25, 1.15, ROCK, 0); // above the crawl hole
      addBox(cx, cz + 5, 0.8, 3.2, 1.0, 1.15, ROCK, 0); addBox(cx - 0.95, cz + 5, 0.7, 3.2, 2.15, 0, ROCK, 0); addBox(cx + 0.95, cz + 5, 0.7, 3.2, 2.15, 0, ROCK, 0); // tunnel
      addBox(cx, cz, 7, 6.8, 0.8, 2.4, ROCK, 0, { of: w, min: 3 });
      gs.lootSpots.push({ x: cx, y: 0, z: cz, rich: true, ext: 0, hidden: true }); // bots cannot get in here
    });
    for (let k = 0, made = 0; k < 900 && made < 36; k++) { // boulders
      const x = R(-125, 125), z = R(5, 125), g = groundH(x, z);
      if (g < 0.4 || slopeAt(x, z) > 0.7) continue;
      const w = R(1.6, 4.2), d = R(1.6, 4.2), h = R(1.2, 3.4);
      sym(0, () => addBox(x, z, w, d, h + 1, g - 1, ROCK, 0)); made++;
    }
    for (let k = 0, made = 0; k < 2500 && made < 110; k++) { // trees: a trunk with a crown that falls when the trunk is shot away
      const x = R(-128, 128), z = R(2, 128), g = groundH(x, z);
      if (g < 0.3 || g > 24 || slopeAt(x, z) > 0.6) continue;
      const th = R(2.4, 3.6), cw = R(2.2, 3.2);
      sym(0, () => {
        const leaf = coin(0.12) ? pickOf([0xc98a2e, 0xb5562a, 0xd9b23a]) : pickOf([0x3f7d3a, 0x4c8f3f, 0x356b3a, 0x5a9a3c, 0x2f6b46]), bark = pickOf([0x6b4a2e, 0x5a3f2a, 0x7a5a3a]), ch = cw * 0.9;
        const t = addBox(x, z, 0.5, 0.5, th + 0.6, g - 0.6, bark, 90, null, 'wood'), c = addBox(x, z, cw, cw, ch, g + th, leaf, 60, { of: [t], min: 1 }, 'plaster');
        for (let k = 0, a0 = R(0, 6); k < 4; k++) { const a = a0 + k * 1.57 + R(-0.3, 0.3); deco(t, x + Math.sin(a) * 0.34, g + 0.1, z + Math.cos(a) * 0.34, 0.26, 0.34, 0.6, shade(bark, 0.85), a, true); } // roots
        deco(t, x, g + th * 0.45, z, 0.62, 0.16, 0.62, shade(bark, 0.8), R(0, 3)); // a knot ring
        for (let k = 0; k < 2; k++) { const a = R(0, 6), l = R(0.8, 1.3); deco(t, x + Math.sin(a) * l * 0.5, g + th * R(0.55, 0.85), z + Math.cos(a) * l * 0.5, 0.16, 0.16, l, bark, a, true); deco(t, x + Math.sin(a) * l, g + th * 0.8, z + Math.cos(a) * l, 0.7, 0.5, 0.7, shade(leaf, 1.1), a, true); } // branches with a tuft
        for (let k = 0, n = RI(6, 9); k < n; k++) { // lumps of foliage breaking up the cube
          const s = cw * R(0.34, 0.62), side = RI(0, 4), u = R(-0.4, 0.4) * cw, v = R(0.1, 0.9) * ch, out = cw / 2 + s * R(0.05, 0.3) - s / 2 + 0.05;
          const px = side === 0 ? out : side === 1 ? -out : side === 4 ? u : u, pz = side === 2 ? out : side === 3 ? -out : side === 4 ? R(-0.4, 0.4) * cw : (side < 2 ? u : 0);
          deco(c, x + (side < 2 ? px : u), g + th + (side === 4 ? ch + s * 0.3 : v), z + (side < 2 ? u : side === 4 ? pz : pz), s, s * R(0.7, 1), s, shade(leaf, R(0.78, 1.28)), 0, true);
        }
        deco(c, x, g + th + ch + cw * 0.16, z, cw * 0.62, cw * 0.36, cw * 0.62, shade(leaf, 1.15), 0, true);
        if (coin(0.3)) for (let k = 0, fruit = pickOf([0xe23b3b, 0xff8fb8, 0xffd23c]); k < 7; k++) { const a = R(0, 6.3); deco(c, x + Math.sin(a) * (cw / 2 + 0.03), g + th + R(0.15, 0.85) * ch, z + Math.cos(a) * (cw / 2 + 0.03), 0.16, 0.16, 0.16, fruit, a); } // apples or blossom
      });
      made++;
    }
    // ground cover: grass, flowers, stones, bushes, logs, mushrooms. Nothing of it is in the way.
    const meadow = (x, z) => { const g = groundH(x, z); return g > 0.3 && g < 30 && slopeAt(x, z) < 0.75 ? g : -1; };
    for (let k = 0; k < 2600; k++) { const x = R(-138, 138), z = R(-138, 138), g = meadow(x, z); if (g < 0) continue; const a = R(0, 3), h = R(0.28, 0.6), c = shade(pickOf([0x5a9a3c, 0x4c8f3f, 0x7fae4a, 0x6b9a3a]), R(0.8, 1.15)); deco(-1, x, g + h / 2 - 0.04, z, R(0.4, 0.7), h, 0.05, c, a); deco(-1, x, g + h * 0.4 - 0.04, z, R(0.3, 0.55), h * 0.8, 0.05, shade(c, 0.85), a + 1.57); }
    for (let k = 0; k < 520; k++) { const x = R(-138, 138), z = R(-138, 138), g = meadow(x, z); if (g < 0) continue; const h = R(0.25, 0.45); deco(-1, x, g + h / 2, z, 0.04, h, 0.04, 0x4c8f3f); deco(-1, x, g + h + 0.05, z, 0.15, 0.1, 0.15, pickOf([0xffd23c, 0xf4f1e8, 0xff8fb8, 0xb48cff, 0xff7a59]), R(0, 3)); }
    for (let k = 0; k < 520; k++) { const x = R(-140, 140), z = R(-140, 140), g = groundH(x, z); if (g < 0.05 || slopeAt(x, z) > 1.2) continue; const s = R(0.18, 0.6); deco(-1, x, g + s * 0.2, z, s, s * R(0.5, 0.8), s * R(0.7, 1.2), shade(0x8d8a84, R(0.7, 1.15)), R(0, 3), s > 0.4); }
    for (let k = 0; k < 170; k++) { const x = R(-135, 135), z = R(-135, 135), g = meadow(x, z); if (g < 0) continue; const c = pickOf([0x356b3a, 0x2f6b46, 0x4c8f3f]); for (let j = 0, n = RI(2, 4); j < n; j++) { const s = R(0.6, 1.1); deco(-1, x + R(-0.5, 0.5), g + s * 0.4, z + R(-0.5, 0.5), s, s * 0.8, s, shade(c, R(0.85, 1.2)), R(0, 3), true); } if (coin(0.4)) for (let j = 0; j < 5; j++) deco(-1, x + R(-0.7, 0.7), g + R(0.3, 0.8), z + R(-0.7, 0.7), 0.1, 0.1, 0.1, 0xe23b3b); }
    for (let k = 0; k < 46; k++) { const x = R(-130, 130), z = R(-130, 130), g = meadow(x, z); if (g < 0) continue; const a = R(0, 3), l = R(1.6, 2.8); deco(-1, x, g + 0.18, z, 0.42, 0.42, l, 0x6b4a2e, a, true); deco(-1, x + Math.sin(a) * l * 0.5, g + 0.18, z + Math.cos(a) * l * 0.5, 0.36, 0.36, 0.04, 0xc9a877, a); deco(-1, x, g + 0.4, z, 0.3, 0.06, l * 0.5, 0x4c8f3f, a); }
    for (let k = 0; k < 150; k++) { const x = R(-130, 130), z = R(-130, 130), g = meadow(x, z); if (g < 0) continue; deco(-1, x, g + 0.09, z, 0.07, 0.18, 0.07, 0xf4f1e8); deco(-1, x, g + 0.21, z, 0.24, 0.09, 0.24, coin(0.7) ? 0xe23b3b : 0xc98a2e, R(0, 3)); }
  }
  }
  if (!land()) for (let i = 5, n = boxes.length; i < n; i++) { // weeds, rubble and litter gather at the foot of walls
    const b = boxes[i].home;
    if (b.min.y > 0.05 || b.max.y < 1.6) continue;
    const w = b.max.x - b.min.x, d = b.max.z - b.min.z;
    for (let k = 0, m = Math.round((w + d) * 0.55); k < m; k++) {
      const side = RI(0, 3), u = R(0.05, 0.95), o = R(0.08, 0.3), x = side < 2 ? b.min.x + u * w : side === 2 ? b.min.x - o : b.max.x + o, z = side < 2 ? (side ? b.max.z + o : b.min.z - o) : b.min.z + u * d, kind = R(0, 1);
      if (kind < 0.5) { const h = R(0.14, 0.4), c = shade(pickOf([0x4c8f3f, 0x6b8f3a, 0x8a8f4a]), R(0.6, 1)), a = R(0, 3); deco(-1, x, h / 2, z, R(0.2, 0.42), h, 0.04, c, a); deco(-1, x, h * 0.4, z, R(0.16, 0.3), h * 0.8, 0.04, shade(c, 0.85), a + 1.57); }
      else if (kind < 0.85) { const s = R(0.08, 0.26); deco(-1, x, s * 0.3, z, s, s * 0.6, s * R(0.7, 1.3), shade(boxes[i].color, R(0.6, 0.95)), R(0, 3)); }
      else deco(-1, x, 0.02, z, R(0.2, 0.4), 0.03, R(0.15, 0.3), pickOf([0xd9d4c4, 0x8a6a4a, 0x4a5a6e]), R(0, 3)); // a scrap of paper or card
    }
  }
  buildInstances();
  buildGlows();
  buildDecor();
  gs.allPads = padDefs.map(([x, z, ext, tx, tz, top]) => {
    const dx = tx - x, dz = tz - z, dist = Math.hypot(dx, dz) || 1, rise = 2.2, vy = Math.sqrt(2 * PAD_G * (top + rise)), T = vy / PAD_G + Math.sqrt(2 * rise / PAD_G); // up over the edge, then down onto the spot
    const geo = mergeGeometries([new THREE.BoxGeometry(2.4, 0.08, 2.4), new THREE.BoxGeometry(0.9, 0.1, 0.3).translate(0, 0.02, -0.75), new THREE.BoxGeometry(0.5, 0.1, 0.3).translate(0, 0.02, -1.05)]); // the notch points where the flight goes
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x5ee0d0 }));
    mesh.position.set(x, 0.04, z); mesh.rotation.y = Math.atan2(-dx, -dz);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 5, 24, 1, true), beamMat);
    beam.position.set(x, 2.5, z);
    worldGroup.add(mesh, beam);
    return { x, z, ext, mesh, beam, vy, vx: dx / T, vz: dz / T, T };
  });
  for (const size of sizes()) if (!setSize(size)) return false; // must be playable at every size
  return true;
}
// switch the arena to a size: move the outer walls and turn on exactly the rings of blocks that fit inside.
// Returns whether the result is one connected walkable area.
export function setSize(size) {
  gs.S = sizes().reduce((a, b) => (Math.abs(b - size) < Math.abs(a - size) ? b : a));
  gs.N = gs.S * 2;
  [[0, -gs.S - 0.5, gs.S * 2 + 2, 1], [0, gs.S + 0.5, gs.S * 2 + 2, 1], [-gs.S - 0.5, 0, 1, gs.S * 2], [gs.S + 0.5, 0, 1, gs.S * 2]].forEach(([cx, cz, w, d], k) => {
    boxes[k + 1].home.min.set(cx - w / 2, 0, cz - d / 2); boxes[k + 1].home.max.set(cx + w / 2, land() ? 400 : 8, cz + d / 2);
  });
  for (let i = 1; i < boxes.length; i++) { boxes[i].off = !fits(boxes[i]); seatBox(boxes[i]); }
  gs.pads = gs.allPads.filter((p) => (p.mesh.visible = p.beam.visible = fits(p)));
  refreshGlows(); refreshDecor();
  buildNav();
  let freeCount = 0;
  for (let c = 0; c < gs.N * gs.N; c++) if (!blocked[c]) freeCount++;
  const reached = flood(land() ? freeCell(0, 26) : fixedMap() ? freeCell(gs.fixedSpawns[0].x, gs.fixedSpawns[0].z) : freeCell(0, gs.S - 0.5), -1);
  const ok = (x, z) => prev[cellOf(z) * gs.N + cellOf(x)] >= 0;
  // a few walled-in corners do no harm (nobody spawns there); everything that matters must be reachable
  const good = (land() ? reached >= freeCount * 0.5 : freeCount - reached <= Math.max(freeCount * 0.03, 40)) && !gs.pads.some((p) => !ok(p.x, p.z)) && !gs.lootSpots.some((l) => fits(l) && l.y === 0 && !l.hidden && !ok(l.x, l.z));
  if (fixedMap()) { gs.SPAWNS = gs.fixedSpawns.filter((p) => ok(p.x, p.z)); return good && gs.SPAWNS.length >= 8; } // drawn into the map
  // spawn points: reachable cells, spread as far apart as possible
  const open = [];
  for (let c = 0; c < gs.N * gs.N; c++) {
    if (prev[c] < 0) continue;
    const x = cellCenter(c % gs.N), z = cellCenter((c / gs.N) | 0);
    if (!gs.pads.some((p) => Math.hypot(p.x - x, p.z - z) < 3)) open.push({ x, z });
  }
  if (land()) { // fixed places: around both bases and the village
    gs.SPAWNS = [];
    for (const [x, z] of [[-10, 80], [10, 80], [-22, 92], [24, 100], [0, 108], [-6, 68], [16, 20], [-16, 20], [0, 26]]) for (const sgn of [1, -1]) {
      const c = freeCell(x * sgn, z * sgn);
      if (c >= 0 && prev[c] >= 0) gs.SPAWNS.push({ x: cellCenter(c % gs.N), z: cellCenter((c / gs.N) | 0) });
    }
    return good && gs.SPAWNS.length >= 8;
  }
  gs.SPAWNS = [open[0]];
  while (gs.SPAWNS.length < 12) {
    let best = null, bestD = -1;
    for (const c of open) {
      let d = 1e9;
      for (const sp of gs.SPAWNS) d = Math.min(d, Math.hypot(sp.x - c.x, sp.z - c.z));
      if (d > bestD) { bestD = d; best = c; }
    }
    gs.SPAWNS.push(best);
  }
  return good; // the spawn points are right for this size even if the map is turned down
}
export function buildMap(seed, size = gs.S) {
  seed >>>= 0;
  for (gs.mapAttempts = 1; gs.mapAttempts <= 120 && !generate((seed + gs.mapAttempts * 7919) >>> 0); gs.mapAttempts++);
  setSize(size);
  gs.mapSeed = seed;
  onMapBuilt();
}
