// Fighters, built from boxes like everything else in the game: players (five skins), their hats and capes, and the monsters the
// bots are. A look is [skin, hat, cape]; -1 = none. Skins from SKINS.length on are monsters (not for the locker).
// Every figure is a handful of rigid parts (legs, torso, head, arms) that are moved by code; the boxes of a part are one mesh.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// [name, id in the player's profile]; the first skin belongs to everybody, the rest has to be found
export const SKINS = [['Schurke', 100], ['Kapuzenschurke', 101], ['Ritter', 102], ['Barbar', 103], ['Magier', 104]];
export const HATS = [['Ritterhelm', 110], ['Barbarenhelm', 111], ['Zauberhut', 112], ['Zylinder', 113], ['Krone', 114], ['Cowboyhut', 115], ['Partyhut', 116], ['Heiligenschein', 117]];
export const CAPES = [['Ritterumhang', 120], ['Barbarenfell', 121], ['Magierumhang', 122], ['Schurkenumhang', 123]];
export const MONSTERS = ['Klotzkopf', 'Knochenkante', 'Schleimwürfel', 'Hornbrocken'];
export const COSMETICS = { skin: SKINS, hat: HATS, cape: CAPES };
export const cosmeticName = (id) => { for (const [kind, list] of Object.entries(COSMETICS)) for (const e of list) if (e[1] === id) return [kind, e[0]]; return null; };
export const cleanLook = (l) => (Array.isArray(l) && l.length === 3 ? [Math.min(SKINS.length - 1, Math.max(0, l[0] | 0)), Math.min(HATS.length - 1, Math.max(-1, l[1] | 0)), Math.min(CAPES.length - 1, Math.max(-1, l[2] | 0))] : [0, -1, -1]);

export const figures = { ready: true }; // nothing to load: the figures are made by code
export const loadFigures = () => Promise.resolve();

// ---- boxes with a colour per corner, merged into one mesh per body part
const _c = new THREE.Color(), _t = new THREE.Color();
function dye(color, tint) { // team colour: the whole figure in the team's hue, light and dark parts stay light and dark
  _c.set(color);
  if (tint == null) return _c;
  const lum = _c.r * 0.3 + _c.g * 0.55 + _c.b * 0.15;
  return _c.copy(_t.set(tint)).multiplyScalar(0.5 + lum * 1.1);
}
function box(list, tint, w, h, d, x, y, z, color, rx = 0, rz = 0, keep = false) { // keep: eyes and the like stay as they are in any team
  const g = new THREE.BoxGeometry(w, h, d), c = dye(color, keep ? null : tint), n = g.getAttribute('position').count, arr = new Float32Array(n * 3);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  list.push(g);
}
const mats = new Map();
function matFor(tint, glow = false) { // a rim light so fighters read against the arena; in team modes they glow a little in their colour
  const key = (tint ?? '') + (glow ? 'g' : '');
  if (!mats.has(key)) {
    const m = glow ? new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.9, 0.7) }) : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0, flatShading: true });
    if (!glow) {
      if (tint != null) m.emissive.set(tint).multiplyScalar(0.16);
      m.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\n  float rim = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 2.4);\n  totalEmissiveRadiance += (diffuseColor.rgb + 0.06) * rim * 0.4;');
      };
    }
    mats.set(key, m);
  }
  return mats.get(key);
}

// ---- bodies. D: the measurements in metres, P: the colours, extra: what makes this one special (adds boxes to the parts)
// people: short legs in heavy boots, broad shoulders, a big wedge of a head
const HUMAN = { legH: 0.62, legW: 0.23, legD: 0.27, hip: 0.14, torW: 0.6, torH: 0.62, torD: 0.32, headW: 0.5, headH: 0.46, headD: 0.46, armW: 0.19, armL: 0.6 };
const SKIN_TONE = 0xe8b98f;
const BODIES = [
  { // Schurke: teal jacket, mask, a strap across the chest
    P: { skin: SKIN_TONE, top: 0x2f8f8a, low: 0x2b2f3d, boot: 0x1c1e28, trim: 0xff7a59, hair: 0x2a2233 },
    extra(a, D) { a.head(D.headW + 0.02, 0.1, D.headD + 0.02, 0, D.headH * 0.5, 0, 0x23262e); a.torso(0.1, D.torH * 0.9, 0.04, 0.13, D.torH * 0.5, -D.torD / 2 - 0.02, 0x1c1e28, 0, 0.5); },
  },
  { // Kapuzenschurke: hood and scarf
    P: { skin: SKIN_TONE, top: 0x2d5c6e, low: 0x2b3038, boot: 0x1c1e24, trim: 0xe58a72, hair: 0x2d5c6e },
    extra(a, D) {
      a.head(D.headW + 0.08, D.headH * 0.5, D.headD + 0.06, 0, D.headH * 0.8, 0.02, 0x2d5c6e); a.head(0.07, D.headH * 0.75, D.headD + 0.06, -D.headW / 2 - 0.01, D.headH * 0.45, 0.02, 0x2d5c6e); a.head(0.07, D.headH * 0.75, D.headD + 0.06, D.headW / 2 + 0.01, D.headH * 0.45, 0.02, 0x2d5c6e);
      a.head(D.headW + 0.08, D.headH * 0.9, 0.07, 0, D.headH * 0.5, D.headD / 2 + 0.02, 0x2d5c6e); a.torso(D.torW * 0.8, 0.1, D.torD + 0.08, 0, D.torH - 0.03, 0, 0xe58a72);
    },
  },
  { // Ritter: plates and a tabard
    P: { skin: SKIN_TONE, top: 0xaab2be, low: 0x6d7480, boot: 0x4a4f5a, trim: 0x3d6cc4, hair: 0x7a5a36 },
    extra(a, D) {
      a.torso(D.torW * 0.5, D.torH * 0.95, 0.03, 0, D.torH * 0.48, -D.torD / 2 - 0.016, 0x3d6cc4); a.torso(0.12, 0.12, 0.02, 0, D.torH * 0.62, -D.torD / 2 - 0.035, 0xffd23c);
      for (const s of [-1, 1]) a.torso(0.24, 0.12, D.torD + 0.1, s * (D.torW / 2 + 0.07), D.torH - 0.02, 0, 0xc8cfd9);
    },
  },
  { // Barbar: bare chest, fur, war paint
    P: { skin: 0xd9a070, top: 0xd9a070, low: 0x6b4a2e, boot: 0x4a3423, trim: 0xb8322e, hair: 0xb8532a },
    extra(a, D) {
      a.torso(D.torW + 0.04, 0.16, D.torD + 0.06, 0.06, D.torH - 0.05, 0, 0x7a5a3c, 0, -0.25); a.torso(0.1, D.torH * 0.7, 0.02, -0.12, D.torH * 0.5, -D.torD / 2 - 0.012, 0xb8322e, 0, 0.3);
      a.head(D.headW * 0.8, 0.16, 0.08, 0, D.headH * 0.1, -D.headD / 2 - 0.03, 0xb8532a); a.head(D.headW + 0.04, D.headH * 0.5, 0.1, 0, D.headH * 0.55, D.headD / 2 + 0.03, 0xb8532a);
    },
  },
  { // Magier: robe, stars, white beard
    P: { skin: SKIN_TONE, top: 0x6a4fb0, low: 0x6a4fb0, boot: 0x3a2c66, trim: 0xffd23c, hair: 0xe8e4da },
    extra(a, D) {
      a.torso(D.torW + 0.06, 0.34, D.torD + 0.1, 0, -0.14, 0, 0x5a429a); a.torso(D.torW + 0.12, 0.2, D.torD + 0.16, 0, -0.38, 0, 0x4f3a8a);
      for (const [x, y] of [[-0.13, 0.42], [0.1, 0.22], [0.16, 0.5]]) a.torso(0.06, 0.06, 0.02, x, y, -D.torD / 2 - 0.012, 0xffd23c, 0, 0.78);
      a.head(D.headW * 0.7, 0.3, 0.07, 0, -0.02, -D.headD / 2 - 0.03, 0xe8e4da); a.head(D.headW * 0.4, 0.16, 0.06, 0, -0.2, -D.headD / 2 - 0.03, 0xe8e4da);
    },
  },
  { // Klotzkopf: a squat brute, all head, one eye, underbite
    D: { legH: 0.46, legW: 0.26, legD: 0.3, hip: 0.19, torW: 0.74, torH: 0.56, torD: 0.44, headW: 0.7, headH: 0.6, headD: 0.6, armW: 0.23, armL: 0.6 }, face: false,
    P: { skin: 0x6fa84a, top: 0x6fa84a, low: 0x5a4a35, boot: 0x3e6a2c, trim: 0x8a6a3c, hair: 0x6fa84a },
    extra(a, D) {
      a.head(0.3, 0.26, 0.03, 0, D.headH * 0.62, -D.headD / 2 - 0.015, 0xfff3b0, 0, 0, true); a.head(0.12, 0.14, 0.03, 0.02, D.headH * 0.6, -D.headD / 2 - 0.035, 0x1a1a1a, 0, 0, true);
      a.head(D.headW * 0.86, 0.14, 0.12, 0, D.headH * 0.14, -D.headD / 2 - 0.05, 0x5c9440); for (const x of [-0.2, -0.07, 0.08, 0.2]) a.head(0.08, 0.1, 0.05, x, D.headH * 0.27, -D.headD / 2 - 0.07, 0xf4f1e8, 0, 0, true);
      for (const s of [-1, 1]) a.head(0.1, 0.2, 0.14, s * (D.headW / 2 + 0.05), D.headH * 0.55, 0, 0x5c9440, 0, s * -0.3);
      a.torso(D.torW * 0.7, 0.12, D.torD + 0.04, 0, 0.08, 0, 0x8a6a3c);
    },
  },
  { // Knochenkante: thin, white, glowing eyes
    D: { legH: 0.8, legW: 0.11, legD: 0.13, hip: 0.11, torW: 0.4, torH: 0.56, torD: 0.2, headW: 0.42, headH: 0.4, headD: 0.4, armW: 0.1, armL: 0.62 }, face: false,
    P: { skin: 0xe9e4d6, top: 0xe9e4d6, low: 0xd8d2c2, boot: 0xcfc8b6, trim: 0x2a2630, hair: 0xe9e4d6 },
    extra(a, D) {
      for (const s of [-1, 1]) { a.head(0.13, 0.14, 0.03, s * 0.1, D.headH * 0.6, -D.headD / 2 - 0.012, 0x15131a, 0, 0, true); a.head(0.05, 0.05, 0.03, s * 0.1, D.headH * 0.6, -D.headD / 2 - 0.03, 0x5ef0ff, 0, 0, true); }
      a.head(0.05, 0.07, 0.03, 0, D.headH * 0.36, -D.headD / 2 - 0.012, 0x15131a, 0, 0, true); a.head(D.headW * 0.8, 0.1, D.headD * 0.8, 0, -0.03, -0.03, 0xd8d2c2);
      for (const x of [-0.12, -0.04, 0.04, 0.12]) a.head(0.02, 0.09, 0.02, x, -0.02, -D.headD * 0.4 - 0.035, 0x15131a, 0, 0, true);
      for (const y of [0.2, 0.32, 0.44]) a.torso(D.torW + 0.02, 0.05, D.torD + 0.02, 0, y, 0, 0x2a2630);
      a.torso(0.07, D.torH, 0.08, 0, D.torH / 2, 0.02, 0xcfc8b6);
    },
  },
  { // Schleimwürfel: a wobbling cube on short legs
    D: { legH: 0.3, legW: 0.2, legD: 0.24, hip: 0.2, torW: 0.82, torH: 0.62, torD: 0.7, headW: 0.62, headH: 0.34, headD: 0.56, armW: 0.16, armL: 0.5 }, face: false,
    P: { skin: 0xd44fb0, top: 0xc23e9e, low: 0x8a2a70, boot: 0x6a1f58, trim: 0xf08ad8, hair: 0xd44fb0 },
    extra(a, D) {
      for (const s of [-1, 1]) { a.head(0.16, 0.18, 0.03, s * 0.15, D.headH * 0.5, -D.headD / 2 - 0.012, 0xffffff, 0, 0, true); a.head(0.07, 0.09, 0.03, s * 0.13, D.headH * 0.45, -D.headD / 2 - 0.03, 0x1a1a1a, 0, 0, true); }
      a.torso(0.36, 0.07, 0.03, 0, D.torH * 0.72, -D.torD / 2 - 0.012, 0x4a1040, 0, 0, true);
      for (const [x, h] of [[-0.3, 0.18], [-0.05, 0.1], [0.24, 0.22]]) a.torso(0.1, h, 0.06, x, D.torH * 0.5 - h / 2, -D.torD / 2 - 0.03, 0xf08ad8);
      a.torso(0.22, 0.14, 0.2, 0.2, D.torH + 0.05, 0.12, 0xf08ad8); a.head(0.14, 0.1, 0.14, -0.12, D.headH + 0.04, 0.08, 0xf08ad8);
    },
  },
  { // Hornbrocken: red, horned, spiked, with a tail
    D: { legH: 0.72, legW: 0.24, legD: 0.28, hip: 0.15, torW: 0.64, torH: 0.64, torD: 0.36, headW: 0.46, headH: 0.42, headD: 0.44, armW: 0.2, armL: 0.64 }, face: false,
    P: { skin: 0xc8402e, top: 0xc8402e, low: 0x3a2228, boot: 0x1f1418, trim: 0x2a1a1e, hair: 0xc8402e },
    extra(a, D) {
      for (const s of [-1, 1]) {
        a.head(0.12, 0.05, 0.03, s * 0.11, D.headH * 0.62, -D.headD / 2 - 0.012, 0xffd23c, 0, s * 0.35, true);
        a.head(0.09, 0.26, 0.09, s * (D.headW / 2 + 0.02), D.headH + 0.08, 0, 0xf1e6c8, 0, s * -0.5); a.head(0.06, 0.14, 0.06, s * (D.headW / 2 + 0.13), D.headH + 0.22, 0, 0xf1e6c8, 0, s * -0.15);
        a.torso(0.1, 0.2, 0.1, s * (D.torW / 2 + 0.06), D.torH + 0.06, 0, 0x2a1a1e, 0, s * -0.4);
      }
      a.head(0.2, 0.05, 0.03, 0, D.headH * 0.22, -D.headD / 2 - 0.012, 0x1a0c0c, 0, 0, true); for (const x of [-0.07, 0.07]) a.head(0.04, 0.07, 0.03, x, D.headH * 0.25, -D.headD / 2 - 0.03, 0xf4f1e8, 0, 0, true);
      a.torso(0.1, 0.1, 0.5, 0, 0.1, D.torD / 2 + 0.2, 0xa83224, -0.5); a.torso(0.16, 0.12, 0.16, 0, 0.3, D.torD / 2 + 0.44, 0x2a1a1e);
      a.torso(D.torW * 0.5, D.torH * 0.5, 0.03, 0, D.torH * 0.5, -D.torD / 2 - 0.012, 0xe0704a);
    },
  },
];
const dimsOf = (skin) => BODIES[skin]?.D || HUMAN;
// the boxes of one figure, sorted by body part; every part is drawn around its own joint (hip, waist, neck, shoulder)
function bodyParts(skin, tint) {
  const def = BODIES[skin], D = dimsOf(skin), P = def.P;
  const parts = { leg: [], torso: [], head: [], arm: [] }, a = {};
  for (const k in parts) a[k] = (...args) => box(parts[k], tint, ...args);
  a.leg(D.legW, D.legH * 0.7, D.legD, 0, -D.legH * 0.35, 0, P.low); a.leg(D.legW + 0.06, D.legH * 0.36, D.legD + 0.1, 0, -D.legH * 0.82, -0.035, P.boot); // thigh and a chunky boot
  a.torso(D.torW, D.torH * 0.62, D.torD, 0, D.torH * 0.69, 0, P.top); a.torso(D.torW * 0.72, D.torH * 0.4, D.torD * 0.88, 0, D.torH * 0.2, 0, P.top); a.torso(D.torW * 0.76, 0.07, D.torD * 0.94, 0, D.torH * 0.36, 0, P.trim); // broad chest, narrow waist, belt
  if (def.face === false) a.head(D.headW, D.headH, D.headD, 0, D.headH / 2, 0, P.skin);
  else { // people: a narrow jaw under a broad skull, slanted eye slits, a pointed forelock, and the corner of the game's logo on the chest
    a.head(D.headW * 0.78, D.headH * 0.4, D.headD * 0.9, 0, D.headH * 0.2, 0, P.skin); a.head(D.headW, D.headH * 0.62, D.headD, 0, D.headH * 0.69, 0, P.skin);
    a.head(D.headW + 0.04, D.headH * 0.24, D.headD + 0.04, 0, D.headH * 0.92, 0.01, P.hair); a.head(D.headW + 0.04, D.headH * 0.5, 0.08, 0, D.headH * 0.68, D.headD / 2, P.hair);
    a.head(0.2, 0.2, 0.1, 0.06, D.headH * 0.98, -D.headD / 2 + 0.02, P.hair, 0, 0.78);
    for (const s of [-1, 1]) a.head(0.15, 0.055, 0.02, s * 0.115, D.headH * 0.62, -D.headD / 2 - 0.008, 0x16141c, 0, s * 0.24, true);
    a.torso(0.16, 0.05, 0.02, -0.13, D.torH * 0.84, -D.torD / 2 - 0.012, 0xff7a59); a.torso(0.05, 0.16, 0.02, -0.075, D.torH * 0.78, -D.torD / 2 - 0.012, 0xff7a59);
    for (const s of [-1, 1]) a.torso(0.2, 0.1, D.torD + 0.06, s * (D.torW / 2 + 0.05), D.torH - 0.03, 0, P.trim); // shoulder blocks
  }
  a.arm(D.armW, D.armL * 0.5, D.armW + 0.03, 0, -D.armL * 0.25, 0, P.top); a.arm(D.armW - 0.03, D.armL * 0.34, D.armW, 0, -D.armL * 0.67, 0, P.skin); a.arm(D.armW + 0.04, D.armL * 0.2, D.armW + 0.06, 0, -D.armL * 0.9, 0, P.boot); // sleeve, forearm, glove
  def.extra(a, D);
  return parts;
}
const geoCache = new Map();
function partGeo(key, build) { if (!geoCache.has(key)) geoCache.set(key, mergeGeometries(build())); return geoCache.get(key); }

// ---- hats: sit on top of the head (w = width of the head)
function hatBoxes(kind, w, tint) {
  const l = [], b = (...a) => box(l, tint, ...a);
  if (kind === 0) { b(w + 0.08, 0.3, w + 0.08, 0, -0.06, 0, 0xaab2be); b(w + 0.1, 0.06, 0.05, 0, -0.12, -w / 2 - 0.03, 0x23262e, 0, 0, true); b(0.06, 0.16, w * 0.9, 0, 0.16, 0.03, 0xc23a3a); b(w * 0.5, 0.1, w * 0.5, 0, 0.12, 0, 0x8e96a3); }
  else if (kind === 1) { b(w + 0.06, 0.2, w + 0.06, 0, 0, 0, 0x7a6a50); b(w + 0.1, 0.05, w + 0.1, 0, -0.08, 0, 0x4a4034); for (const s of [-1, 1]) { b(0.1, 0.1, 0.1, s * (w / 2 + 0.07), 0, 0, 0xf1e6c8); b(0.08, 0.2, 0.08, s * (w / 2 + 0.14), 0.12, 0, 0xf1e6c8, 0, s * -0.35); } }
  else if (kind === 2) { b(w + 0.36, 0.05, w + 0.36, 0, -0.06, 0, 0x4f3a8a); b(w + 0.02, 0.2, w + 0.02, 0, 0.06, 0, 0x6a4fb0); b(w * 0.66, 0.2, w * 0.66, 0, 0.26, 0.03, 0x6a4fb0); b(w * 0.36, 0.2, w * 0.36, 0.04, 0.44, 0.08, 0x6a4fb0, 0.2, -0.25); b(w + 0.04, 0.06, w + 0.04, 0, 0, 0, 0xffd23c); }
  else if (kind === 3) { b(w + 0.26, 0.04, w + 0.26, 0, -0.06, 0, 0x16161c); b(w * 0.86, 0.4, w * 0.86, 0, 0.16, 0, 0x16161c); b(w * 0.9, 0.08, w * 0.9, 0, 0.02, 0, 0xc8323c); }
  else if (kind === 4) { for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) b(x ? 0.05 : w, 0.14, x ? w : 0.05, x * w / 2, 0, z * w / 2, 0xffc93c); for (const [x, z, c] of [[1, 1, 0xe5334b], [-1, 1, 0x3fd4c2], [1, -1, 0x3fd4c2], [-1, -1, 0xe5334b], [0, -1, 0x7aa8ff]]) { b(0.07, 0.14, 0.07, x * w / 2, 0.12, z * w / 2, 0xffc93c); b(0.05, 0.05, 0.05, x * w / 2, 0.21, z * w / 2, c, 0, 0, true); } }
  else if (kind === 5) { b(w + 0.42, 0.04, w + 0.3, 0, -0.06, 0, 0x8a5a32); for (const s of [-1, 1]) b(0.08, 0.04, w + 0.3, s * (w / 2 + 0.2), -0.02, 0, 0x8a5a32, 0, s * 0.5); b(w * 0.9, 0.22, w * 0.84, 0, 0.06, 0, 0x8a5a32); b(w * 0.94, 0.06, w * 0.88, 0, -0.01, 0, 0x2a1a10); b(w * 0.5, 0.06, w * 0.8, 0, 0.19, 0, 0x7a4e2c); }
  else if (kind === 6) { for (let i = 0; i < 4; i++) b(w * (0.72 - i * 0.17), 0.13, w * (0.72 - i * 0.17), 0, 0 + i * 0.13, 0, i % 2 ? 0xffd84a : 0xff5fa2); b(0.1, 0.1, 0.1, 0, 0.53, 0, 0x5ee0d0, 0.6, 0.6); }
  else if (kind === 7) { for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) b(x ? 0.05 : w * 0.9 + 0.05, 0.05, x ? w * 0.9 + 0.05 : 0.05, x * w * 0.45, 0.2, z * w * 0.45, 0xffffff); }
  return l;
}
// ---- capes: hang from the shoulders down the back
function capeBoxes(kind, D, tint) {
  const l = [], b = (...a) => box(l, tint, ...a), w = D.torW + 0.06, h = D.torH + D.legH * 0.55;
  if (kind === 0) { b(w, h, 0.04, 0, -h / 2, 0, 0x3d6cc4); b(w, 0.06, 0.05, 0, -h + 0.03, 0, 0xffd23c); b(0.16, 0.16, 0.05, 0, -h * 0.4, 0.005, 0xffd23c, 0, 0.78); b(w + 0.04, 0.08, 0.1, 0, -0.02, -0.02, 0xffd23c); }
  else if (kind === 1) { b(w + 0.08, h * 0.6, 0.07, 0, -h * 0.3, 0, 0x7a5a3c); for (let i = 0; i < 4; i++) b(w / 4, 0.16 + (i % 2) * 0.12, 0.07, (i - 1.5) * w / 4, -h * 0.6 - 0.06 - (i % 2) * 0.06, 0, i % 2 ? 0x6b4a2e : 0x8a6a48); b(w + 0.12, 0.12, 0.14, 0, -0.03, -0.02, 0x8a6a48); }
  else if (kind === 2) { b(w, h * 1.08, 0.04, 0, -h * 0.54, 0, 0x6a4fb0); for (const [x, y] of [[-0.14, 0.2], [0.12, 0.4], [-0.06, 0.62], [0.16, 0.8]]) b(0.07, 0.07, 0.05, x, -h * y, 0.005, 0xffd23c, 0, 0.78); b(w + 0.08, 0.14, 0.12, 0, 0, -0.03, 0x4f3a8a); }
  else { b(w * 0.9, h * 0.62, 0.04, 0, -h * 0.31, 0, 0x2f5a3c); b(w * 0.5, 0.14, 0.04, -w * 0.2, -h * 0.62 - 0.05, 0, 0x2f5a3c); b(w + 0.04, 0.1, 0.12, 0, -0.01, -0.03, 0x23262e); }
  return l;
}
// ---- the weapon everybody carries in the hands (the local player's own weapons are separate, finer models)
const gunGeo = (() => { const l = []; for (const [w, h, d, x, y, z, c] of [[0.09, 0.13, 0.6, 0, 0, -0.1, 0x3a3f4c], [0.05, 0.05, 0.3, 0, 0.02, -0.52, 0x23262e], [0.07, 0.17, 0.09, 0, -0.13, -0.06, 0x15171c], [0.07, 0.11, 0.22, 0, -0.01, 0.3, 0x15171c], [0.095, 0.03, 0.2, 0, 0.03, -0.16, 0xff7a59]]) box(l, null, w, h, d, x, y, z, c); return mergeGeometries(l); })();
const gunMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.35, flatShading: true });

// Where a figure can be hit: exactly its boxes. Three boxes { x0, x1, y0, y1, z0, z1 } in metres relative to the feet, looking along -z.
const zoneCache = [];
export function zonesOf(skin) {
  if (!BODIES[skin]) skin = 0;
  if (!zoneCache[skin]) {
    const D = dimsOf(skin), lx = D.hip + D.legW / 2 + 0.03, bx = D.torW / 2 + D.armW * 0.7, by = D.legH + D.torH, hx = D.headW / 2 + 0.02;
    zoneCache[skin] = { head: { x0: -hx, x1: hx, y0: by, y1: by + D.headH + 0.03, z0: -D.headD / 2 - 0.03, z1: D.headD / 2 + 0.03 }, body: { x0: -bx, x1: bx, y0: D.legH, y1: by, z0: -D.torD / 2 - 0.04, z1: D.torD / 2 + 0.04 },
      legs: { x0: -lx, x1: lx, y0: 0, y1: D.legH, z0: -D.legD / 2 - 0.07, z1: D.legD / 2 + 0.04 } };
  }
  return zoneCache[skin];
}
export const heightOf = (skin) => { const D = dimsOf(BODIES[skin] ? skin : 0); return D.legH + D.torH + D.headH; };

// pose 'fight': legs follow the movement, arms hold the weapon. pose 'show': stands around (menu, cutscenes)
export function makeFigure(look, tint = null, pose = 'fight') {
  const raw = Array.isArray(look) ? look[0] | 0 : 0, monster = raw >= SKINS.length && raw < BODIES.length;
  const [si, hi, ci] = monster ? [raw, -1, -1] : cleanLook(look);
  const D = dimsOf(si), mat = matFor(tint), root = new THREE.Group();
  const key = si + ':' + (tint ?? ''), parts = () => bodyParts(si, tint);
  const mesh = (name, parent, x, y, z) => { const m = new THREE.Mesh(partGeo(key + name, () => parts()[name]), mat); m.castShadow = true; m.position.set(x, y, z); parent.add(m); return m; };
  const legL = mesh('leg', root, -D.hip, D.legH, 0), legR = mesh('leg', root, D.hip, D.legH, 0);
  const torso = mesh('torso', root, 0, D.legH, 0), head = mesh('head', torso, 0, D.torH, 0);
  const sx = D.torW / 2 + D.armW / 2 - 0.01, armL = mesh('arm', torso, -sx, D.torH - 0.04, 0), armR = mesh('arm', torso, sx, D.torH - 0.04, 0);
  if (hi >= 0) { const m = new THREE.Mesh(partGeo('hat' + hi + ':' + D.headW + ':' + (hi === 7 ? '' : tint ?? ''), () => hatBoxes(hi, D.headW, hi === 7 ? null : tint)), hi === 7 ? matFor(null, true) : mat); m.castShadow = hi !== 7; m.position.y = D.headH + 0.06; head.add(m); }
  let cape = null;
  if (ci >= 0) { cape = new THREE.Mesh(partGeo('cape' + ci + ':' + si + ':' + (tint ?? ''), () => capeBoxes(ci, D, tint)), mat); cape.castShadow = true; cape.position.set(0, D.torH - 0.02, D.torD / 2 + 0.04); torso.add(cape); }
  let gun = null;
  if (pose === 'fight') { gun = new THREE.Mesh(gunGeo, gunMat); gun.castShadow = true; torso.add(gun); }
  let phase = Math.random() * 6, wRun = 0, wAir = 0, t = Math.random() * 10;
  function update(dt, speed = 0, air = false, pitch = 0) {
    const k = Math.min(1, dt * 10);
    wRun += (Math.min(1, speed / 2.5) - wRun) * k; wAir += ((air ? 1 : 0) - wAir) * k;
    phase += dt * Math.min(13, 4 + speed * 1.5) * (wRun > 0.05 ? 1 : 0); t += dt;
    const swing = Math.sin(phase) * 0.85 * wRun * (1 - wAir), breathe = Math.sin(t * 1.8) * 0.012;
    legL.rotation.x = swing + wAir * 0.5; legR.rotation.x = -swing - wAir * 0.3;
    torso.position.y = D.legH + Math.abs(Math.cos(phase)) * 0.04 * wRun * (1 - wAir) + breathe;
    torso.rotation.x = pitch * 0.45 - wRun * 0.08; torso.rotation.y = swing * 0.12;
    head.rotation.x = pitch * 0.3; head.rotation.y = pose === 'show' ? Math.sin(t * 0.6) * 0.2 : -swing * 0.1;
    if (cape) cape.rotation.x = 0.1 + wRun * 0.45 + wAir * 0.4 + Math.sin(t * 3 + phase) * 0.05 * (0.4 + wRun);
    if (gun) { // both hands at the weapon, which always points where the figure looks
      const aim = pitch * 0.55 + wRun * 0.08;
      armR.rotation.set(Math.PI / 2 + aim - 0.12, 0, 0); armL.rotation.set(Math.PI / 2 + aim + 0.05, 0, -0.62);
      gun.position.set(sx - 0.03, D.torH - 0.1 + Math.sin(aim) * D.armL * 0.9, -D.armL * 0.92 * Math.cos(aim) - 0.02);
      gun.rotation.x = aim;
    } else { armL.rotation.set(Math.sin(t * 1.3) * 0.06 - swing * 0.6, 0, -0.07); armR.rotation.set(-Math.sin(t * 1.3) * 0.06 + swing * 0.6, 0, 0.07); }
  }
  const muzzle = (v) => (gun ? gun.localToWorld(v.set(0, 0.02, -0.68)) : root.localToWorld(v.set(0, D.legH + D.torH * 0.7, -0.6)));
  update(0);
  return { root, update, dispose() {}, muzzle, hasHat: hi >= 0, height: D.legH + D.torH + D.headH, skin: si };
}

// a small stage of its own for the locker in the menu
export function makePreview(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.2;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  const key = new THREE.DirectionalLight(0xffe2c4, 3.2), back = new THREE.DirectionalLight(0x5ee0d0, 2.2);
  key.position.set(2, 4, 4); back.position.set(-3, 2.5, -4);
  scene.add(new THREE.HemisphereLight(0xb9c4ff, 0x4a3a4a, 1.7), key, back);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.08, 1.5), new THREE.MeshStandardMaterial({ color: 0x2a2d48, roughness: 0.6 }));
  plate.position.y = -0.04;
  scene.add(plate);
  let fig = null, spin = Math.PI - 0.5;
  return {
    setLook(look) {
      if (fig) scene.remove(fig.root);
      fig = makeFigure(look, null, 'show');
      scene.add(fig.root);
    },
    frame(dt) {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      if (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(h * renderer.getPixelRatio())) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
      camera.position.set(0, 1.35, 6.2); camera.lookAt(0, 1.12, 0);
      spin += dt * 0.5;
      if (fig) { fig.root.rotation.y = spin; fig.update(dt); }
      renderer.render(scene, camera);
    },
  };
}
