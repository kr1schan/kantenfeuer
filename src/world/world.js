// The world: boxes, textures, terrain, themes.
import { FIXED_MAPS, MAP_INFO, MAP_HALF } from '../maps.js';
import { clamp, rand, V3 } from '../util.js';
import { TSTEP, TG, heights, floor, terrainGeo, skyMat, terrainMesh, floorTex } from '../core.js';
import * as THREE from 'three';
import { scene, hemi, sun } from '../render/renderer.js';
import { gs } from '../state.js';

// Layout: a grid of city blocks (houses, yards, towers, container stacks) separated by narrow alleys.
// The grid grows ring by ring around the centre, so the arena can change size without changing what is already there.
export const PITCH = 10, BLOCK = 6.5; // block spacing and block footprint
// block spacing and block footprint
export const LAKES = [[-70, 20, 17], [70, -20, 17]], WATER_Y = -0.3; // x, z, radius of the two lakes of the outdoor map (mirror images)
export const S_MAX = 35, TS = 150; // largest city arena; half size of the outdoor map
// 'city' = blocks and alleys, 'land' = hills, mountains, vehicles; anything else names a fixed map (see maps.js)
export const land = () => gs.mapKind === 'land';
export const fixedMap = () => FIXED_MAPS[gs.mapKind] || null;
export const KINDS = Object.keys(MAP_INFO), kindOk = (k) => (KINDS.includes(k) ? k : 'city'), kindName = (k) => MAP_INFO[kindOk(k)][0];
export const sizes = () => (land() ? [TS] : fixedMap() ? [MAP_HALF] : [15, 25, 35]); // arena half sizes (city: 1, 2 or 3 rings of blocks)
// current half size of the arena
export const fits = (o) => o.ext <= gs.S - 5; // ext = 10 * ring of the element
export function groundH(x, z) {
  if (gs.mapKind !== 'land') return 0;
  const gx = clamp((x + TS) / TSTEP, 0, TG - 1.001), gz = clamp((z + TS) / TSTEP, 0, TG - 1.001), ix = gx | 0, iz = gz | 0, fx = gx - ix, fz = gz - iz, i = iz * TG + ix;
  return (heights[i] * (1 - fx) + heights[i + 1] * fx) * (1 - fz) + (heights[i + TG] * (1 - fx) + heights[i + TG + 1] * fx) * fz;
}
export const slopeAt = (x, z) => Math.hypot(groundH(x + 0.6, z) - groundH(x - 0.6, z), groundH(x, z + 0.6) - groundH(x, z - 0.6)) / 1.2;
export const boxes = []; // collision AABBs; [0] is the floor, [1..4] the outer walls
// collision AABBs; [0] is the floor, [1..4] the outer walls
export const defs = []; // parameters of every box, used to mirror map elements
// parameters of every box, used to mirror map elements
export const vehicleDefs = []; // { kind: 'tank' | 'plane', x, z, yaw, team } spawn positions on the outdoor map
// { kind: 'tank' | 'plane', x, z, yaw, team } spawn positions on the outdoor map
// decoration without collision: leaves, roots, grass, stones … { parent: box index or -1, x, y, z, w, h, d, ry, c, shadow }
export const decorDefs = [];
export const glowDefs = []; // lanterns and lit windows: { parent box, x, y, z, w, h, d, c: [r, g, b], pool: [x, z] | null }
// lanterns and lit windows: { parent box, x, y, z, w, h, d, c: [r, g, b], pool: [x, z] | null }
const matCache = new Map();
export const mat = (color) => { // plain material for small props and fighters
  if (!matCache.has(color)) matCache.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.85 }));
  return matCache.get(color);
};
export const THEMES = [
  { sky: [0x1a1446, 0x8a4f7d, 0xff8a5c], stars: 1, cloud: 0.5, wet: 0.9, amb: 1, sun: 0xffc49a, weather: 'ash', mist: 0.2, rays: 1, fog: 0x7a4f6a, wall: 0x4a4f6e, slate: 0x7a84a8, teal: 0x4fa3a8, coral: 0xe58a72, sand: 0xe2c690, plum: 0x8a6ab8, dark: 0x5a6088, floor: ['#3a3d5c', '#454a70'] },
  { sky: [0x040818, 0x123055, 0x2f8a8f], stars: 1.6, cloud: 0.42, wet: 0.32, amb: 1.55, sun: 0xb9ccff, weather: 'rain', mist: 0.3, rays: 0.5, fog: 0x1c3a52, wall: 0x38465c, slate: 0x61789a, teal: 0x9a72c4, coral: 0x5fc9bb, sand: 0xd6de94, plum: 0x4f86b8, dark: 0x465a7c, floor: ['#27324a', '#30405e'] },
  { sky: [0x2f5f9a, 0xe0a07a, 0xffe2ad], stars: 0, cloud: 0.56, wet: 0.85, amb: 1.15, sun: 0xfff0d2, weather: 'snow', mist: 0.1, rays: 0.9, fog: 0xc09a8a, wall: 0x7a6c80, slate: 0xa89cae, teal: 0xd98a66, coral: 0x6fa9c8, sand: 0xf0dfb4, plum: 0xa87a90, dark: 0x82768c, floor: ['#5f566c', '#6c627a'] },
];
export const NAME_A = ['Kobalt', 'Zinnober', 'Basalt', 'Quarz', 'Nebel', 'Ocker', 'Jade', 'Rost', 'Schiefer', 'Bernstein'];
export const NAME_B = ['hof', 'werk', 'dock', 'schacht', 'viertel', 'kessel', 'markt', 'hafen', 'grund', 'tor'];
export const worldGroup = new THREE.Group(), instGroup = new THREE.Group();
// ---- procedural surface textures (greyscale detail; the colour comes from the theme)
export function makeTexture(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
export const grey = (v, a = 1) => `rgba(${v},${v},${v},${a})`;
export function speckle(g, n, size, lo, hi, alpha) {
  for (let i = 0; i < n; i++) { g.fillStyle = grey((rand(lo, hi)) | 0, alpha); g.fillRect(Math.random() * size, Math.random() * size, rand(1, 3), rand(1, 3)); }
}
// one material per surface; every box is an instance of a unit cube. The shader maps the texture in world space
// (so it never stretches) and draws a light bevel along the edges of each box.
// Photographed surfaces (CC0, polyhaven.com) replace the painted ones as soon as they are loaded:
// colour, a normal map for the relief, and a packed map with ambient occlusion (red) and roughness (green).
export const texLoader = new THREE.TextureLoader(), worldTex = [];
function loadTex(file, srgb) {
  return new Promise((ok) => texLoader.load(`tex/${file}.webp`, (t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    t.magFilter = gs.retro ? THREE.NearestFilter : THREE.LinearFilter; worldTex.push(t);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    ok(t);
  }, undefined, () => ok(null)));
}
export const loadPbr = (name) => Promise.all([loadTex(name + '_d', true), loadTex(name + '_n'), loadTex(name + '_a')]).then((l) => (l.every(Boolean) ? l : null));
export const SURF_MAT = {}, SURF_SCALE = { concrete: 0.45, brick: 0.85, metal: 0.6, wood: 0.5, plaster: 0.5 };
export const unitBox = new THREE.BoxGeometry(1, 1, 1);
export const _m4 = new THREE.Matrix4(), _col = new THREE.Color();
// ring * 10 of the element being built; decides at which arena size it appears
// hp > 0: destructible. hp 0: massive – holes can be shot into it, but it never collapses as a whole (solid). needs = { of: [box indices], min }: collapses when fewer than min of its supports are left
export function addBox(cx, cz, w, d, h, y0 = 0, color = gs.COL.slate, hp = 0, needs = null, surf = 'concrete') {
  const min = new V3(cx - w / 2, y0, cz - d / 2), max = new V3(cx + w / 2, y0 + h, cz + d / 2);
  const solid = !hp && boxes.length >= 5; // everything but the floor and the outer walls
  boxes.push({ min, max, home: { min: min.clone(), max: max.clone() }, ext: gs.curExt, off: false, hide: false, hp: solid ? 900 : hp, solid, color, needs, surf, tint: 1, inst: null, slot: 0, dead: false });
  defs.push([cx, cz, w, d, h, y0, color, hp, needs, surf]);
  return boxes.length - 1;
}
// put a box where it belongs: at home, or out of the way of all collision tests when destroyed / outside the walls
export function seatBox(b) {
  const gone = b.dead || b.off || b.split, a = b.home.min, z = b.home.max, show = !gone && !b.hide;
  b.min.copy(a); b.max.copy(z);
  if (gone) { b.min.y -= 1000; b.max.y -= 1000; }
  _m4.makeScale(show ? z.x - a.x : 0, show ? z.y - a.y : 0, show ? z.z - a.z : 0).setPosition((a.x + z.x) / 2, (a.y + z.y) / 2, (a.z + z.z) / 2);
  b.inst.setMatrixAt(b.slot, _m4);
  b.inst.instanceMatrix.needsUpdate = true;
}
export function tintBox(b, k) { // visibly battered
  b.tint = Math.max(0.7, b.tint * k);
  b.inst.setColorAt(b.slot, _col.setHex(b.color).multiplyScalar(b.tint));
  b.inst.instanceColor.needsUpdate = true;
}
// turn the collected boxes into a handful of instanced meshes (one draw call per surface)
const PIECES = 1400;
export function buildInstances() {
  for (const m of [...instGroup.children]) { instGroup.remove(m); m.dispose(); }
  const by = {};
  for (let i = 1; i < boxes.length; i++) (by[boxes[i].surf] ||= []).push(boxes[i]);
  for (const [surf, list] of Object.entries(by)) {
    const mesh = new THREE.InstancedMesh(unitBox, SURF_MAT[surf], list.length + (list.some((b) => b.hp > 0) ? PIECES : 0)); // room for the pieces shot out of them
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    list.forEach((b, k) => { b.inst = mesh; b.slot = k; mesh.setColorAt(k, _col.setHex(b.color)); });
    mesh.count = list.length; mesh.layers.enable(2); // layer 2: what hides glowing things in the mirror image (see fx/extras.js)
    instGroup.add(mesh);
  }
}
export const floorCv = document.createElement('canvas');
export const floorTint = () => { if (gs.floorPbr) floor.material.color.set(gs.COL.floor[0]).lerp(_col.set(gs.COL.floor[1]), 0.5).multiplyScalar(2.3); };
export function buildTerrain(rnd) {
  // smooth value noise, mirrored through the centre so both teams get the same ground
  const G2 = 64, grid = new Float32Array(G2 * G2);
  for (let i = 0; i < grid.length; i++) grid[i] = rnd();
  const noise = (x, z) => {
    const gx = ((x % G2) + G2) % G2, gz = ((z % G2) + G2) % G2, ix = gx | 0, iz = gz | 0, fx = gx - ix, fz = gz - iz, sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
    const a = grid[iz * G2 + ix], b = grid[iz * G2 + (ix + 1) % G2], c = grid[((iz + 1) % G2) * G2 + ix], d = grid[((iz + 1) % G2) * G2 + (ix + 1) % G2];
    return (a * (1 - sx) + b * sx) * (1 - sz) + (c * (1 - sx) + d * sx) * sz;
  };
  const raw = (x, z) => noise(x * 0.016 + 9, z * 0.016 + 5) * 15 + noise(x * 0.045, z * 0.045) * 5 + noise(x * 0.12 + 3, z * 0.12) * 1.2;
  const flats = [[0, 0, 22, 16], [0, 94, 34, 18], [0, -94, 34, 18], [6, 46, 13, 16], [-6, -46, 13, 16], [62, 38, 7, 9], [-62, -38, 7, 9]]; // village, bases, caves: x, z, radius, blend
  gs.terrainTop = 0;
  for (let iz = 0; iz < TG; iz++) for (let ix = 0; ix < TG; ix++) {
    const x = -TS + ix * TSTEP, z = -TS + iz * TSTEP;
    let h = Math.max(0, (raw(x, z) + raw(-x, -z)) / 2 - 5) * 2.4;
    for (const [fx, fz, r, bl] of flats) { const t = clamp((Math.hypot(x - fx, z - fz) - r) / bl, 0, 1); h *= t * t * (3 - 2 * t); }
    for (const [lx, lz, r] of LAKES) { const t = 1 - clamp((Math.hypot(x - lx, z - lz) - r * 0.5) / (r * 0.5 + 9), 0, 1), k = t * t * (3 - 2 * t); h = h * (1 - k) - 1.15 * k * k; } // a shallow basin: waist-deep at most
    const edge = Math.max(Math.abs(x), Math.abs(z)) - 118; // mountains wall the map in
    if (edge > 0) h += (edge / 32) ** 2 * 62 + noise(x * 0.07, z * 0.07) * edge * 0.35;
    heights[iz * TG + ix] = h;
    if (h > gs.terrainTop) gs.terrainTop = h;
  }
  const pos = terrainGeo.getAttribute('position'), col = terrainGeo.getAttribute('color');
  const grass = new THREE.Color(gs.COL.teal).lerp(new THREE.Color(0x4f7a3a), 0.6), rock = new THREE.Color(gs.COL.wall).lerp(new THREE.Color(0x8a8478), 0.5), snow = new THREE.Color(0xf2f4fa), dirt = new THREE.Color(gs.COL.sand).lerp(new THREE.Color(0x6a5a44), 0.5), c = new THREE.Color();
  for (let i = 0; i < TG * TG; i++) {
    const h = heights[i];
    pos.setY(i, h);
    const x = pos.getX(i), z = pos.getZ(i), sl = slopeAt(x, z);
    c.copy(h < 0.05 ? dirt : grass).lerp(rock, clamp((sl - 0.45) * 2.2, 0, 1)).lerp(snow, clamp((h - 34) / 10, 0, 1) * clamp(1.3 - sl * 0.5, 0, 1));
    c.multiplyScalar(0.85 + noise(x * 0.4, z * 0.4) * 0.3);
    col.setXYZ(i, c.r, c.g, c.b);
  }
  pos.needsUpdate = true; col.needsUpdate = true;
  terrainGeo.computeVertexNormals();
  terrainGeo.computeBoundingSphere();
}
export function applyTheme(t) {
  gs.COL = t;
  skyMat.uniforms.top.value.setHex(t.sky[0]); skyMat.uniforms.mid.value.setHex(t.sky[1]); skyMat.uniforms.bottom.value.setHex(t.sky[2]);
  skyMat.uniforms.uStars.value = t.stars; skyMat.uniforms.uCloud.value = t.cloud;
  floor.material.roughness = t.wet; terrainMesh.material.roughness = Math.max(t.wet, 0.6); // rain leaves the ground wet and shiny
  scene.fog.color.setHex(t.fog);
  hemi.intensity = 0.95 * t.amb; sun.color.setHex(t.sun); // the rest of the ambient light comes from the sky itself (see applyAtmosphere)
  const g = floorCv.getContext('2d'), n = 512; // paving slabs with grit, cracks and worn joints
  g.fillStyle = t.floor[0]; g.fillRect(0, 0, n, n);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if ((x + y) % 2) { g.fillStyle = t.floor[1]; g.fillRect(x * 128, y * 128, 128, 128); }
  for (let i = 0; i < 9000; i++) { g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.09)'; g.fillRect(Math.random() * n, Math.random() * n, rand(1, 3), rand(1, 3)); }
  g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 3;
  for (let k = 0; k <= 4; k++) { g.beginPath(); g.moveTo(k * 128, 0); g.lineTo(k * 128, n); g.moveTo(0, k * 128); g.lineTo(n, k * 128); g.stroke(); }
  g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 1.2;
  for (let i = 0; i < 10; i++) { let x = Math.random() * n, y = Math.random() * n; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += rand(-22, 22); y += rand(-22, 22); g.lineTo(x, y); } g.stroke(); }
  floorTex.needsUpdate = true;
  floorTint();
}
