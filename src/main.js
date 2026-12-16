import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { figures, loadFigures, makeFigure, makePreview, cleanLook, cosmeticName, COSMETICS } from './figures.js';
import { CHARS, GRUNT_LOOKS, CHAPTERS, MISSIONS, TYPE_NAME } from './story.js';
import { FIXED_MAPS, MAP_INFO, MAP_HALF, MAP_CELL } from './maps.js';
import '@fontsource/vt323/400.css';
import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/barlow-condensed/800.css';
import '@fontsource/barlow-condensed/800-italic.css';

// ---------------------------------------------------------------- helpers
const $ = (id) => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const V3 = THREE.Vector3;
const DEBUG = new URLSearchParams(location.search).has('debug');
const FIXED_SEED = DEBUG ? new URLSearchParams(location.search).get('seed') : null; // tests can pin the map
const newSeed = () => (FIXED_SEED !== null ? +FIXED_SEED : (Math.random() * 4294967296) >>> 0);

// ---------------------------------------------------------------- renderer
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
let resScale = clamp(+(localStorage.getItem('kf-res') || 1), 0.5, 1); // render resolution; lower = faster on weak graphics chips
// picture style: "retro" draws the game 480 lines high and scales it up with hard pixels, as in the late nineties
let retro = localStorage.getItem('kf-retro') !== '0';
let fpsCap = +(localStorage.getItem('kf-fps') ?? 60); // 0 = as fast as the screen
const pxRatio = () => (retro ? Math.min(480 / innerHeight, Math.min(devicePixelRatio, 2)) : Math.min(devicePixelRatio, 2)) * resScale;
renderer.setPixelRatio(pxRatio());
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false; // see frame()
renderer.autoClear = false;
renderer.toneMapping = THREE.ACESFilmicToneMapping; // filmic response: soft highlights, richer mid tones
renderer.toneMappingExposure = 1.25;

const scene = new THREE.Scene();
const uTime = { value: 0 }; // shared clock for animated shaders
scene.fog = new THREE.Fog(0x7a4f6a, 45, 170);
let BASE_FOV = clamp(+(localStorage.getItem('kf-fov') || 88), 70, 110);
const camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.05, 1400);
camera.rotation.order = 'YXZ';

// viewmodel is rendered in its own pass so it never clips into walls
const vmScene = new THREE.Scene();
const vmCamera = new THREE.PerspectiveCamera(58, 1, 0.01, 10);
vmScene.add(new THREE.AmbientLight(0xffffff, 0.45));
const vmSun = new THREE.DirectionalLight(0xffd0a8, 1.5);
vmSun.position.set(1, 2, 1.5);
vmScene.add(vmSun);

function resize() {
  renderer.setPixelRatio(pxRatio());
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = vmCamera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  vmCamera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// sky dome + lights
const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(0x1a1446) }, mid: { value: new THREE.Color(0x8a4f7d) }, bottom: { value: new THREE.Color(0xff8a5c) }, sunDir: { value: new THREE.Vector3(0.8, 0.3, 0.5).normalize() }, uTime, uStars: { value: 1 }, uCloud: { value: 0.5 } },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; uniform vec3 sunDir; uniform float uTime, uStars, uCloud; varying vec3 vP;
      float hash(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p){ float a = 0.5, v = 0.0; for (int i = 0; i < 4; i++) { v += a * n2(p); p = p * 2.03 + 7.1; a *= 0.5; } return v; }
      void main(){ float h = normalize(vP).y;
        vec3 c = mix(bottom, mid, smoothstep(-0.02, 0.18, h)); c = mix(c, top, smoothstep(0.15, 0.7, h));
        vec3 cell = floor(normalize(vP) * 190.0); // twinkling stars in the upper sky
        float star = step(0.9965, hash(cell)) * smoothstep(0.2, 0.6, h);
        c += uStars * star * (0.55 + 0.45 * sin(uTime * 2.5 + hash(cell + 7.0) * 40.0)) * vec3(0.9, 0.95, 1.3);
        float s = max(dot(normalize(vP), sunDir), 0.0);
        c += vec3(1.0, 0.74, 0.5) * (smoothstep(0.9990, 0.9994, s) * 6.0 + pow(s, 28.0) * 0.38);
        vec3 dn = normalize(vP);
        if (dn.y > 0.0) { // a layer of drifting clouds, lit from the sun's side
          vec2 cp = dn.xz / (dn.y + 0.14) * 1.25 + vec2(uTime * 0.006, uTime * 0.003);
          float cl = smoothstep(uCloud, uCloud + 0.32, fbm(cp)) * smoothstep(0.0, 0.16, dn.y);
          vec3 cc = mix(mid, vec3(1.0), 0.42) * (0.5 + 0.75 * pow(s, 3.0)) + bottom * 0.18;
          c = mix(c, cc, cl * 0.82);
        }
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
});
const skyDome = new THREE.Mesh(new THREE.SphereGeometry(400, 24, 12), skyMat);
skyDome.scale.setScalar(3); // far enough out for the big outdoor map
scene.add(skyDome);
const hemi = new THREE.HemisphereLight(0xa9b4ff, 0x5a3a4a, 1.7);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffc49a, 3.1);
sun.position.set(34, 48, 20);
sun.castShadow = localStorage.getItem('kf-shadow') !== '0';
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 1, far: 140 });
sun.shadow.bias = -0.0006;
scene.add(sun.target); // the shadow area follows the camera
scene.add(sun);

// ---------------------------------------------------------------- world (generated from a seed, so every player builds the same map)
// Layout: a grid of city blocks (houses, yards, towers, container stacks) separated by narrow alleys.
// The grid grows ring by ring around the centre, so the arena can change size without changing what is already there.
const PITCH = 10, BLOCK = 6.5; // block spacing and block footprint
const S_MAX = 35, TS = 150; // largest city arena; half size of the outdoor map
let mapKind = 'city'; // 'city' = blocks and alleys, 'land' = hills, mountains, vehicles; anything else names a fixed map (see maps.js)
const land = () => mapKind === 'land';
const fixedMap = () => FIXED_MAPS[mapKind] || null;
const KINDS = Object.keys(MAP_INFO), kindOk = (k) => (KINDS.includes(k) ? k : 'city'), kindName = (k) => MAP_INFO[kindOk(k)][0];
let fixedSpawns = [], fixedPts = [];
$('kind').innerHTML = KINDS.map((k) => `<button data-k="${k}"><b>${MAP_INFO[k][0]}</b><small>${MAP_INFO[k][1]}</small></button>`).join('');
$('skind').innerHTML = KINDS.map((k) => `<button data-k="${k}">${MAP_INFO[k][0]}</button>`).join('');
const sizes = () => (land() ? [TS] : fixedMap() ? [MAP_HALF] : [15, 25, 35]); // arena half sizes (city: 1, 2 or 3 rings of blocks)
let S = 35; // current half size of the arena
const fits = (o) => o.ext <= S - 5; // ext = 10 * ring of the element
// ---- terrain (outdoor map): a height grid; everything else asks groundH()
const TG = 201, TSTEP = (TS * 2) / (TG - 1);
const heights = new Float32Array(TG * TG);
let terrainTop = 0;
function groundH(x, z) {
  if (mapKind !== 'land') return 0;
  const gx = clamp((x + TS) / TSTEP, 0, TG - 1.001), gz = clamp((z + TS) / TSTEP, 0, TG - 1.001), ix = gx | 0, iz = gz | 0, fx = gx - ix, fz = gz - iz, i = iz * TG + ix;
  return (heights[i] * (1 - fx) + heights[i + 1] * fx) * (1 - fz) + (heights[i + TG] * (1 - fx) + heights[i + TG + 1] * fx) * fz;
}
const slopeAt = (x, z) => Math.hypot(groundH(x + 0.6, z) - groundH(x - 0.6, z), groundH(x, z + 0.6) - groundH(x, z - 0.6)) / 1.2;
const boxes = []; // collision AABBs; [0] is the floor, [1..4] the outer walls
const defs = []; // parameters of every box, used to mirror map elements
const vehicleDefs = []; // { kind: 'tank' | 'plane', x, z, yaw, team } spawn positions on the outdoor map
const glowDefs = []; // lanterns and lit windows: { parent box, x, y, z, w, h, d, c: [r, g, b], pool: [x, z] | null }
const matCache = new Map();
const mat = (color) => { // plain material for small props and fighters
  if (!matCache.has(color)) matCache.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.85 }));
  return matCache.get(color);
};
const THEMES = [
  { sky: [0x1a1446, 0x8a4f7d, 0xff8a5c], stars: 1, cloud: 0.5, wet: 0.9, amb: 1, sun: 0xffc49a, weather: 'ash', mist: 0.2, rays: 1, fog: 0x7a4f6a, wall: 0x4a4f6e, slate: 0x7a84a8, teal: 0x4fa3a8, coral: 0xe58a72, sand: 0xe2c690, plum: 0x8a6ab8, dark: 0x5a6088, floor: ['#3a3d5c', '#454a70'] },
  { sky: [0x040818, 0x123055, 0x2f8a8f], stars: 1.6, cloud: 0.42, wet: 0.32, amb: 1.55, sun: 0xb9ccff, weather: 'rain', mist: 0.3, rays: 0.5, fog: 0x1c3a52, wall: 0x38465c, slate: 0x61789a, teal: 0x9a72c4, coral: 0x5fc9bb, sand: 0xd6de94, plum: 0x4f86b8, dark: 0x465a7c, floor: ['#27324a', '#30405e'] },
  { sky: [0x2f5f9a, 0xe0a07a, 0xffe2ad], stars: 0, cloud: 0.56, wet: 0.85, amb: 1.15, sun: 0xfff0d2, weather: 'snow', mist: 0.1, rays: 0.9, fog: 0xc09a8a, wall: 0x7a6c80, slate: 0xa89cae, teal: 0xd98a66, coral: 0x6fa9c8, sand: 0xf0dfb4, plum: 0xa87a90, dark: 0x82768c, floor: ['#5f566c', '#6c627a'] },
];
const NAME_A = ['Kobalt', 'Zinnober', 'Basalt', 'Quarz', 'Nebel', 'Ocker', 'Jade', 'Rost', 'Schiefer', 'Bernstein'];
const NAME_B = ['hof', 'werk', 'dock', 'schacht', 'viertel', 'kessel', 'markt', 'hafen', 'grund', 'tor'];
let COL = THEMES[0];
const worldGroup = new THREE.Group(), instGroup = new THREE.Group();
scene.add(worldGroup, instGroup);

// ---- procedural surface textures (greyscale detail; the colour comes from the theme)
function makeTexture(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
const grey = (v, a = 1) => `rgba(${v},${v},${v},${a})`;
function speckle(g, n, size, lo, hi, alpha) {
  for (let i = 0; i < n; i++) { g.fillStyle = grey((rand(lo, hi)) | 0, alpha); g.fillRect(Math.random() * size, Math.random() * size, rand(1, 3), rand(1, 3)); }
}
const SURFACE = {
  concrete: makeTexture(256, (g, n) => { // cast panels with seams, pores and streaks
    g.fillStyle = grey(214); g.fillRect(0, 0, n, n);
    speckle(g, 2600, n, 170, 250, 0.35);
    for (let i = 0; i < 14; i++) { const x = Math.random() * n; g.fillStyle = grey(120, 0.07); g.fillRect(x, 0, rand(2, 7), n); }
    g.strokeStyle = grey(110, 0.75); g.lineWidth = 2;
    g.strokeRect(1, 1, n - 2, n - 2); g.beginPath(); g.moveTo(0, n / 2); g.lineTo(n, n / 2); g.stroke();
    g.fillStyle = grey(90, 0.8);
    for (const [x, y] of [[14, 14], [n - 14, 14], [14, n / 2 - 14], [n - 14, n / 2 - 14], [14, n / 2 + 14], [n - 14, n / 2 + 14], [14, n - 14], [n - 14, n - 14]]) { g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill(); }
  }),
  brick: makeTexture(256, (g, n) => { // running bond
    g.fillStyle = grey(120); g.fillRect(0, 0, n, n);
    const bh = n / 8, bw = n / 4;
    for (let r = 0; r < 8; r++) for (let c = -1; c < 4; c++) {
      g.fillStyle = grey((rand(190, 250)) | 0);
      g.fillRect(c * bw + (r % 2 ? bw / 2 : 0) + 2, r * bh + 2, bw - 4, bh - 4);
    }
    speckle(g, 1400, n, 120, 255, 0.18);
  }),
  metal: makeTexture(256, (g, n) => { // corrugated sheet
    for (let x = 0; x < n; x++) { const v = 205 + Math.sin(x / n * Math.PI * 2 * 8) * 38; g.fillStyle = grey(v | 0); g.fillRect(x, 0, 1, n); }
    speckle(g, 900, n, 120, 255, 0.16);
    g.fillStyle = grey(90, 0.5); g.fillRect(0, 0, n, 5); g.fillRect(0, n - 5, n, 5);
    for (let i = 0; i < 9; i++) { g.fillStyle = grey(80, 0.1); g.fillRect(Math.random() * n, Math.random() * n, rand(8, 30), rand(30, 90)); }
  }),
  wood: makeTexture(256, (g, n) => { // planks with grain and nails
    const pw = n / 4;
    for (let p = 0; p < 4; p++) {
      g.fillStyle = grey((rand(205, 245)) | 0); g.fillRect(p * pw, 0, pw, n);
      for (let i = 0; i < 26; i++) { g.fillStyle = grey(120, 0.12); g.fillRect(p * pw + Math.random() * pw, 0, 1.5, n); }
      g.fillStyle = grey(70, 0.85); g.fillRect(p * pw, 0, 2.5, n);
      g.fillStyle = grey(60);
      for (const y of [12, n / 2, n - 12]) { g.beginPath(); g.arc(p * pw + pw / 2, y, 2.5, 0, 7); g.fill(); }
    }
    g.fillStyle = grey(70, 0.7); g.fillRect(0, n / 2 - 1, n, 2.5);
  }),
  plaster: makeTexture(256, (g, n) => { // roofs and decks: felt strips
    g.fillStyle = grey(222); g.fillRect(0, 0, n, n);
    speckle(g, 3200, n, 160, 255, 0.3);
    g.fillStyle = grey(110, 0.5);
    for (let y = 0; y < n; y += n / 4) g.fillRect(0, y, n, 2);
  }),
};
// one material per surface; every box is an instance of a unit cube. The shader maps the texture in world space
// (so it never stretches) and draws a light bevel along the edges of each box.
// Photographed surfaces (CC0, polyhaven.com) replace the painted ones as soon as they are loaded:
// colour, a normal map for the relief, and a packed map with ambient occlusion (red) and roughness (green).
const texLoader = new THREE.TextureLoader(), worldTex = [];
function loadTex(file, srgb) {
  return new Promise((ok) => texLoader.load(`tex/${file}.webp`, (t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    t.magFilter = retro ? THREE.NearestFilter : THREE.LinearFilter; worldTex.push(t);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    ok(t);
  }, undefined, () => ok(null)));
}
const loadPbr = (name) => Promise.all([loadTex(name + '_d', true), loadTex(name + '_n'), loadTex(name + '_a')]).then((l) => (l.every(Boolean) ? l : null));
const SURF_MAT = {}, SURF_SCALE = { concrete: 0.45, brick: 0.85, metal: 0.6, wood: 0.5, plaster: 0.5 };
for (const [name, tex] of Object.entries(SURFACE)) {
  const U = { uTex: { value: tex }, uNor: { value: null }, uArm: { value: null }, uPbr: { value: 0 }, uTile: { value: 0.5 } };
  loadPbr(name).then((l) => { if (l) { U.uTex.value = l[0]; U.uNor.value = l[1]; U.uArm.value = l[2]; U.uTile.value = SURF_SCALE[name]; U.uPbr.value = 1; } });
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: name === 'metal' ? 0.55 : 0.9, metalness: name === 'metal' ? 0.25 : 0 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWp; varying vec3 vWn; varying vec3 vLocal; varying vec3 vSize;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        mat4 wm = modelMatrix;
        #ifdef USE_INSTANCING
          wm = modelMatrix * instanceMatrix;
        #endif
        vWp = (wm * vec4(transformed, 1.0)).xyz; vWn = normal; vLocal = position;
        vSize = vec3(length(wm[0].xyz), length(wm[1].xyz), length(wm[2].xyz));`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uTex; uniform sampler2D uNor; uniform sampler2D uArm; uniform float uPbr; uniform float uTile; varying vec3 vWp; varying vec3 vWn; varying vec3 vLocal; varying vec3 vSize;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec3 an = abs(vWn);
        vec2 tuv = an.y > 0.5 ? vWp.xz : an.x > 0.5 ? vWp.zy : vWp.xy;
        tuv *= uTile;
        vec3 txc = texture2D(uTex, tuv).rgb, arm = texture2D(uArm, tuv).rgb;
        if (uPbr > 0.5) txc = mix(vec3(dot(txc, vec3(0.3, 0.6, 0.1))), txc, 0.6) * 1.45 * mix(1.0, arm.r, 0.85); // the theme tints the photo; crevices stay dark
        diffuseColor.rgb *= txc;
        vec3 ed = (0.5 - abs(vLocal)) * vSize;
        float edge = an.y > 0.5 ? min(ed.x, ed.z) : an.x > 0.5 ? min(ed.y, ed.z) : min(ed.x, ed.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.5 + 0.04, (1.0 - smoothstep(0.02, 0.07, edge)) * 0.6);
        if (an.y < 0.5) diffuseColor.rgb *= mix(0.68, 1.0, smoothstep(0.0, 0.8, (vLocal.y + 0.5) * vSize.y)); // grime and shade at the foot of every wall`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { // relief: from the normal map, or (until it is loaded) straight from the painted texture
          vec3 du = an.y > 0.5 ? vec3(1.0, 0.0, 0.0) : an.x > 0.5 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
          vec3 dv = an.y > 0.5 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
          vec3 bn;
          if (uPbr > 0.5) { vec3 tn = texture2D(uNor, tuv).xyz * 2.0 - 1.0; bn = normalize(vWn * tn.z + (du * tn.x + dv * tn.y) * 1.6); }
          else { float h0 = texture2D(uTex, tuv).r, hu = texture2D(uTex, tuv + vec2(0.015, 0.0)).r, hv = texture2D(uTex, tuv + vec2(0.0, 0.015)).r; bn = normalize(vWn - (du * (hu - h0) + dv * (hv - h0)) * 3.2); }
          normal = normalize((viewMatrix * vec4(bn, 0.0)).xyz);
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  if (uPbr > 0.5) roughnessFactor = clamp(roughnessFactor * (0.35 + arm.g), 0.08, 1.0);');
  };
  SURF_MAT[name] = m;
}
const unitBox = new THREE.BoxGeometry(1, 1, 1);
const _m4 = new THREE.Matrix4(), _col = new THREE.Color();

let curExt = 0; // ring * 10 of the element being built; decides at which arena size it appears
// hp > 0: destructible. needs = { of: [box indices], min }: collapses when fewer than min of its supports are left
function addBox(cx, cz, w, d, h, y0 = 0, color = COL.slate, hp = 0, needs = null, surf = 'concrete') {
  const min = new V3(cx - w / 2, y0, cz - d / 2), max = new V3(cx + w / 2, y0 + h, cz + d / 2);
  boxes.push({ min, max, home: { min: min.clone(), max: max.clone() }, ext: curExt, off: false, hide: false, hp, color, needs, surf, tint: 1, inst: null, slot: 0, dead: false });
  defs.push([cx, cz, w, d, h, y0, color, hp, needs, surf]);
  return boxes.length - 1;
}
// put a box where it belongs: at home, or out of the way of all collision tests when destroyed / outside the walls
function seatBox(b) {
  const gone = b.dead || b.off, a = b.home.min, z = b.home.max, show = !gone && !b.hide;
  b.min.copy(a); b.max.copy(z);
  if (gone) { b.min.y -= 1000; b.max.y -= 1000; }
  _m4.makeScale(show ? z.x - a.x : 0, show ? z.y - a.y : 0, show ? z.z - a.z : 0).setPosition((a.x + z.x) / 2, (a.y + z.y) / 2, (a.z + z.z) / 2);
  b.inst.setMatrixAt(b.slot, _m4);
  b.inst.instanceMatrix.needsUpdate = true;
}
function tintBox(b, k) { // visibly battered
  b.tint *= k;
  b.inst.setColorAt(b.slot, _col.setHex(b.color).multiplyScalar(b.tint));
  b.inst.instanceColor.needsUpdate = true;
}
// turn the collected boxes into a handful of instanced meshes (one draw call per surface)
function buildInstances() {
  for (const m of [...instGroup.children]) { instGroup.remove(m); m.dispose(); }
  const by = {};
  for (let i = 1; i < boxes.length; i++) (by[boxes[i].surf] ||= []).push(boxes[i]);
  for (const [surf, list] of Object.entries(by)) {
    const mesh = new THREE.InstancedMesh(unitBox, SURF_MAT[surf], list.length);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    list.forEach((b, k) => { b.inst = mesh; b.slot = k; mesh.setColorAt(k, _col.setHex(b.color)); });
    instGroup.add(mesh);
  }
}

// floor (collision box without mesh + textured plane; the texture is repainted per theme)
boxes.push({ min: new V3(-S_MAX - 2, -3, -S_MAX - 2), max: new V3(S_MAX + 2, 0, S_MAX + 2) });
const floorCv = document.createElement('canvas');
floorCv.width = floorCv.height = 512;
const floorTex = new THREE.CanvasTexture(floorCv);
floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
floorTex.repeat.set((S_MAX * 2 + 2) / 5, (S_MAX * 2 + 2) / 5);
floorTex.colorSpace = THREE.SRGBColorSpace;
floorTex.anisotropy = 8;
const floor = new THREE.Mesh(new THREE.PlaneGeometry(S_MAX * 2 + 2, S_MAX * 2 + 2), new THREE.MeshStandardMaterial({ map: floorTex, bumpMap: floorTex, bumpScale: 1.4, roughness: 0.95 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);
// the terrain mesh shares the height grid; colours come from height and steepness (grass, rock, snow)
const terrainGeo = new THREE.PlaneGeometry(TS * 2, TS * 2, TG - 1, TG - 1);
terrainGeo.rotateX(-Math.PI / 2);
terrainGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TG * TG * 3), 3));
const groundTex = makeTexture(256, (g, n) => { g.fillStyle = grey(225); g.fillRect(0, 0, n, n); speckle(g, 5000, n, 150, 255, 0.35); });
groundTex.repeat.set(70, 70);
const terrainMesh = new THREE.Mesh(terrainGeo, new THREE.MeshStandardMaterial({ vertexColors: true, map: groundTex, bumpMap: groundTex, bumpScale: 2.2, roughness: 0.95 }));
terrainMesh.receiveShadow = true; terrainMesh.visible = false;
scene.add(terrainMesh);
let floorPbr = false;
const floorTint = () => { if (floorPbr) floor.material.color.set(COL.floor[0]).lerp(_col.set(COL.floor[1]), 0.5).multiplyScalar(2.3); };
loadPbr('floor').then((l) => {
  if (!l) return;
  for (const t of l) t.repeat.set((S_MAX * 2 + 2) / 2, (S_MAX * 2 + 2) / 2);
  Object.assign(floor.material, { map: l[0], bumpMap: null, normalMap: l[1], roughnessMap: l[2] });
  floor.material.normalScale.set(1.5, 1.5);
  floor.material.needsUpdate = true; floorPbr = true; floorTint();
});
loadPbr('ground').then((l) => {
  if (!l) return;
  for (const t of l) t.repeat.set(36, 36);
  Object.assign(terrainMesh.material, { map: l[0], bumpMap: null, normalMap: l[1], roughnessMap: l[2] });
  terrainMesh.material.normalScale.set(1.8, 1.8); terrainMesh.material.color.setScalar(1.7);
  terrainMesh.material.needsUpdate = true;
});
function buildTerrain(rnd) {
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
  terrainTop = 0;
  for (let iz = 0; iz < TG; iz++) for (let ix = 0; ix < TG; ix++) {
    const x = -TS + ix * TSTEP, z = -TS + iz * TSTEP;
    let h = Math.max(0, (raw(x, z) + raw(-x, -z)) / 2 - 5) * 2.4;
    for (const [fx, fz, r, bl] of flats) { const t = clamp((Math.hypot(x - fx, z - fz) - r) / bl, 0, 1); h *= t * t * (3 - 2 * t); }
    const edge = Math.max(Math.abs(x), Math.abs(z)) - 118; // mountains wall the map in
    if (edge > 0) h += (edge / 32) ** 2 * 62 + noise(x * 0.07, z * 0.07) * edge * 0.35;
    heights[iz * TG + ix] = h;
    if (h > terrainTop) terrainTop = h;
  }
  const pos = terrainGeo.getAttribute('position'), col = terrainGeo.getAttribute('color');
  const grass = new THREE.Color(COL.teal).lerp(new THREE.Color(0x4f7a3a), 0.6), rock = new THREE.Color(COL.wall).lerp(new THREE.Color(0x8a8478), 0.5), snow = new THREE.Color(0xf2f4fa), dirt = new THREE.Color(COL.sand).lerp(new THREE.Color(0x6a5a44), 0.5), c = new THREE.Color();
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
function applyTheme(t) {
  COL = t;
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

// jump pads (the beam is an animated shader: rings travelling upwards)
const beamMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false, uniforms: { uTime },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform float uTime; varying vec2 vUv;
    void main(){
      float rings = smoothstep(0.72, 1.0, sin((vUv.y * 5.0 - uTime * 1.6) * 6.2831) * 0.5 + 0.5);
      float fade = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 1.5);
      gl_FragColor = vec4(vec3(0.37, 0.88, 0.82) * (0.5 + rings * 1.1), fade * (0.035 + rings * 0.2));
    }`,
});
let pads = [], allPads = [], SPAWNS = [], lootSpots = [], mapSeed = 0, mapName = '';

// ---------------------------------------------------------------- navigation grid (for bots)
let N = S * 2;
const NAV_CELLS = 4 * TS * TS;
const blocked = new Uint8Array(NAV_CELLS), roomy = new Uint8Array(NAV_CELLS), steep = new Uint8Array(NAV_CELLS), queue = new Int32Array(NAV_CELLS);
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const cellOf = (v) => clamp(Math.floor(v + S), 0, N - 1);
const cellCenter = (c) => c - S + 0.5;
function buildNav() {
  blocked.fill(0);
  for (let i = 1; i < boxes.length; i++) { // every obstacle marks the cells whose centre it comes within half a metre of
    const b = boxes[i];
    if (b.max.y < -100) continue;
    const x0 = Math.max(0, Math.ceil(b.min.x - 0.5 + S - 0.5 + 1e-6)), x1 = Math.min(N - 1, Math.floor(b.max.x + 0.5 + S - 0.5 - 1e-6));
    const z0 = Math.max(0, Math.ceil(b.min.z - 0.5 + S - 0.5 + 1e-6)), z1 = Math.min(N - 1, Math.floor(b.max.z + 0.5 + S - 0.5 - 1e-6));
    if (x1 < x0 || z1 < z0) continue;
    for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) {
      if (blocked[cz * N + cx]) continue;
      const g = land() ? groundH(cellCenter(cx), cellCenter(cz)) : 0;
      if (b.min.y < g + 1.7 && b.max.y > g + 0.55) blocked[cz * N + cx] = 1;
    }
  }
  if (land()) for (let cz = 0; cz < N; cz++) for (let cx = 0; cx < N; cx++) if (slopeAt(cellCenter(cx), cellCenter(cz)) > 1.05) blocked[cz * N + cx] = 1; // cliffs
  // how far is the next obstacle? Routes keep their distance from walls instead of scraping along them
  let qt = 0;
  for (let c = 0; c < N * N; c++) { const cx = c % N, cz = (c / N) | 0; if (blocked[c] || cx === 0 || cz === 0 || cx === N - 1 || cz === N - 1) { roomy[c] = blocked[c] ? 0 : 1; queue[qt++] = c; } else roomy[c] = 255; }
  for (let qh = 0; qh < qt; qh++) {
    const c = queue[qh], cx = c % N, cz = (c / N) | 0, d = roomy[c] + 1;
    if (d > 4) continue;
    for (let k = 0; k < 4; k++) {
      const nx = cx + DIRS[k][0], nz = cz + DIRS[k][1];
      if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
      const n = nz * N + nx;
      if (roomy[n] > d) { roomy[n] = d; queue[qt++] = n; }
    }
  }
  if (land()) for (let c = 0; c < N * N; c++) steep[c] = Math.min(255, slopeAt(cellCenter(c % N), cellCenter((c / N) | 0)) * 120); else steep.fill(0);
}
function freeCell(x, z) {
  const cx = cellOf(x), cz = cellOf(z);
  for (let r = 0; r <= 6; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
    const nx = cx + dx, nz = cz + dz;
    if (nx >= 0 && nz >= 0 && nx < N && nz < N && !blocked[nz * N + nx]) return nz * N + nx;
  }
  return -1;
}
const prev = new Int32Array(NAV_CELLS);
// breadth-first search from cell s; stops early at cell g (pass -1 to flood everything). Returns the number of cells reached.
function flood(s, g) {
  prev.fill(-1);
  let qh = 0, qt = 0;
  queue[qt++] = s; prev[s] = s;
  while (qh < qt) {
    const c = queue[qh++];
    if (c === g) break;
    const cx = c % N, cz = (c / N) | 0;
    for (const [dx, dz] of DIRS) {
      const nx = cx + dx, nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
      const n = nz * N + nx;
      if (blocked[n] || prev[n] >= 0) continue;
      if (dx && dz && (blocked[cz * N + nx] || blocked[nz * N + cx])) continue;
      prev[n] = c; queue[qt++] = n;
    }
  }
  return qt;
}
// ---- routes: A* over the grid. Squares next to a wall cost more, so a route runs down the middle of an alley and takes corners wide;
// afterwards every stretch that can be walked in a straight line is straightened.
const WALL_COST = [9, 2.2, 0.7, 0.15, 0, 0];
const gCost = new Float32Array(NAV_CELLS), came = new Int32Array(NAV_CELLS), stamp = new Uint32Array(NAV_CELLS), heap = [], heapF = [];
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
const freeAt = (x, z) => { const cx = Math.floor(x + S), cz = Math.floor(z + S); return cx >= 0 && cz >= 0 && cx < N && cz < N && !blocked[cz * N + cx]; };
// can a fighter walk from a to b in a straight line? (the line and a shoulder's width on both sides stay on free squares)
function walkable(ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
  if (len < 0.01) return true;
  const ux = dx / len, uz = dz / len, px = -uz * 0.38, pz = ux * 0.38;
  for (let t = 0; t <= len; t += 0.45) {
    const x = ax + ux * t, z = az + uz * t;
    if (!freeAt(x, z) || !freeAt(x + px, z + pz) || !freeAt(x - px, z - pz)) return false;
  }
  return freeAt(bx, bz);
}
function findPath(from, to) {
  const s = freeCell(from.x, from.z), g = freeCell(to.x, to.z);
  if (s < 0 || g < 0) return null;
  if (s === g) return [];
  const gx = g % N, gz = (g / N) | 0, no = ++stampNo;
  heap.length = heapF.length = 0;
  gCost[s] = 0; came[s] = s; stamp[s] = no;
  heapPush(s, 0);
  let found = false;
  while (heap.length) {
    const c = heapPop();
    if (c === g) { found = true; break; }
    const cx = c % N, cz = (c / N) | 0, base = gCost[c];
    for (let k = 0; k < 8; k++) {
      const dx = DIRS[k][0], dz = DIRS[k][1], nx = cx + dx, nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
      const n = nz * N + nx;
      if (blocked[n]) continue;
      if (k > 3 && (blocked[cz * N + nx] || blocked[nz * N + cx])) continue; // no cutting corners
      const cost = base + (k > 3 ? 1.4142 : 1) * (1 + WALL_COST[Math.min(roomy[n], 5)] + steep[n] * 0.03);
      if (stamp[n] === no && gCost[n] <= cost) continue;
      stamp[n] = no; gCost[n] = cost; came[n] = c;
      const hx = Math.abs(nx - gx), hz = Math.abs(nz - gz);
      heapPush(n, cost + Math.max(hx, hz) + 0.4142 * Math.min(hx, hz));
    }
  }
  if (!found) return null;
  const raw = [];
  for (let c = g; c !== s; c = came[c]) raw.push({ x: cellCenter(c % N), z: cellCenter((c / N) | 0) });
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

// ---------------------------------------------------------------- map generator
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
  boxes.length = 1; defs.length = 0; glowDefs.length = 0; vehicleDefs.length = 0; lootSpots = []; allPads = []; curExt = 0;
  const padDefs = [];
  const WARM = [1.7, 1.12, 0.5], COOL = [0.6, 1.25, 1.6];
  const glow = (parent, x, y, z, w, h, d, c, pool = null) => glowDefs.push({ parent, x, y, z, w, h, d, c, pool });
  const fixed = fixedMap();
  applyTheme(fixed ? (typeof fixed.theme === 'number' ? THEMES[fixed.theme] : fixed.theme) : THEMES[RI(0, THEMES.length - 1)]);
  mapName = fixed ? fixed.name : NAME_A[RI(0, NAME_A.length - 1)] + NAME_B[RI(0, NAME_B.length - 1)];
  for (let k = 0; k < 4; k++) boxes[addBox(0, 0, 1, 1, 8, 0, COL.wall, 0, null, 'concrete')].hide = land(); // outer walls, positioned by setSize
  const MR = land() ? 1 : 3; // rings of blocks: the outdoor map only has a small village in the middle
  floor.visible = !land(); terrainMesh.visible = land();
  if (land()) buildTerrain(rnd);

  // build an element and its point-mirrored twin, which keeps the map fair
  const sym = (ring, build) => {
    const b0 = defs.length, p0 = padDefs.length, l0 = lootSpots.length, g0 = glowDefs.length, v0 = vehicleDefs.length;
    curExt = ring * 10;
    build();
    const added = defs.length - b0;
    for (let i = v0, n = vehicleDefs.length; i < n; i++) { const v = vehicleDefs[i]; vehicleDefs.push({ kind: v.kind, x: -v.x, z: -v.z, yaw: v.yaw + Math.PI, team: 1 - v.team }); }
    for (let i = g0, n = glowDefs.length; i < n; i++) { const g = glowDefs[i]; glowDefs.push({ ...g, parent: g.parent + added, x: -g.x, z: -g.z, pool: g.pool && [-g.pool[0], -g.pool[1]] }); }
    for (let i = b0, n = defs.length; i < n; i++) { // the twin's supports are the twins of the original supports
      const d = defs[i];
      addBox(-d[0], -d[1], d[2], d[3], d[4], d[5], d[6], d[7], d[8] && { of: d[8].of.map((k) => k + n - b0), min: d[8].min }, d[9]);
    }
    for (let i = p0, n = padDefs.length; i < n; i++) padDefs.push([-padDefs[i][0], -padDefs[i][1], curExt]);
    for (let i = l0, n = lootSpots.length; i < n; i++) lootSpots.push({ ...lootSpots[i], x: -lootSpots[i].x, z: -lootSpots[i].z });
    curExt = 0;
  };
  const loot = (x, z, y = 0, rich = false) => lootSpots.push({ x, y, z, rich, ext: curExt });
  const H = 3, T = 0.4, HB = BLOCK / 2; // wall height and thickness, half block

  // a wall from (x0,z0) to (x1,z1) (axis aligned). kind: 'solid' | 'door' (2 m opening around `at`) | 'window'. Returns its load-bearing parts.
  let lastLintel = -1;
  function wall(x0, z0, x1, z1, kind, at = 0, color = COL.slate, surf = 'brick') {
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
    addBox(cx, cz, w + 0.2, d + 0.2, 0.3, H, COL.teal, 350, { of: parts, min: Math.ceil(parts.length * 0.6) }, 'plaster'); // roof falls when 40% of the walls are gone
    const k = sides.indexOf('door'); // a lantern over one of the doors
    if (k >= 0 && coin(0.75)) {
      const lx = k === 1 ? cx + w / 2 + 0.14 : k === 3 ? cx - w / 2 - 0.14 : doorAt[k], lz = k === 0 ? cz - d / 2 - 0.14 : k === 2 ? cz + d / 2 + 0.14 : doorAt[k];
      const out = [[0, -1], [1, 0], [0, 1], [-1, 0]][k];
      glow(doorLintel[k], lx, 2.5, lz, 0.26, 0.3, 0.26, WARM, [lx + out[0] * 1.1, lz + out[1] * 1.1]);
    }
  }
  const crates = (x, z) => { addBox(x, z, 1.5, 1.5, 1.5, 0, COL.sand, 120, null, 'wood'); if (coin(0.6)) addBox(x + 1.2, z + 0.2, 0.9, 0.9, 0.9, 0, COL.sand, 60, null, 'wood'); };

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
    const WALLS = [COL.slate, COL.sand, COL.coral, COL.dark, COL.slate, COL.plum];
    rects('#', 7, (cx, cz, w, d, h, x0, z0, nw, nd) => {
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
    rects('n', 9, (cx, cz, w, d) => addBox(cx, cz, w, d, 0.5, 3.2, COL.dark, 0, null, 'concrete')); // a roof overhead
    rects('d', 4, (cx, cz, w, d) => addBox(cx, cz, w, d, 1.8, 2.45, COL.dark, 0, null, fixed.surf)); // lintel
    rects('w', 4, (cx, cz, w, d) => { addBox(cx, cz, w, d, 1.05, 0, COL.dark, 0, null, fixed.surf); addBox(cx, cz, w, d, 2.1, 2.1, COL.dark, 0, null, fixed.surf); });
    rects('K', 3, (cx, cz, w, d, h) => addBox(cx, cz, w - 0.12, d - 0.12, 2.6, 0, h % 2 ? COL.coral : COL.teal, 700, null, 'metal'));
    rects('s', 5, (cx, cz, w, d) => addBox(cx, cz, w, d, 1.2, 0, COL.dark, 0, null, 'concrete'));
    rects('b', 6, (cx, cz, w, d) => addBox(cx, cz, w, d, 1.1, 0, COL.coral, 0, null, 'concrete'));
    for (let z = 0; z < GN; z++) for (let x = 0; x < GN; x++) {
      const ch = cell(x, z), px = at(x), pz = at(z), h = hash(x, z), ox = (h % 5 - 2) * 0.1, oz = ((h >> 3) % 5 - 2) * 0.1;
      if (ch === 'c') addBox(px + ox, pz + oz, 1.3, 1.3, 1.3, 0, COL.sand, 120, null, 'wood');
      else if (ch === 'C') { const low = addBox(px + ox, pz + oz, 1.6, 1.6, 1.4, 0, COL.sand, 160, null, 'wood'); addBox(px + ox + 0.1, pz + oz - 0.1, 1.2, 1.2, 1.2, 1.4, COL.sand, 110, { of: [low], min: 1 }, 'wood'); }
      else if (ch === 'p') addBox(px, pz, 1, 1, 4.8, 0, COL.plum, 0, null, 'concrete');
      else if (ch === '*') { const post = addBox(px, pz, 0.22, 0.22, 3.2, 0, COL.dark, 160, null, 'metal'); glow(post, px, 3.3, pz, 0.42, 0.36, 0.42, WARM, [px, pz]); }
      else if (ch === 'T' || ch === 't') fixedSpawns.push({ x: px, z: pz, team: ch === 'T' ? 0 : 1 });
      else if (ch === 'x') fixedSpawns.push({ x: px, z: pz, ffa: true });
      else if (ch === 'l' || ch === 'L') loot(px, pz, 0, ch === 'L');
      else if ('123'.includes(ch)) fixedPts['123'.indexOf(ch)] = [px, pz];
    }
  };
  fixedSpawns = []; fixedPts = [];
  city: {
  if (fixed) { drawn(); break city; }
  // ---- the centre block (symmetric by itself) holds the best loot
  if (coin()) { // open plaza: four pillars around a pedestal
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) addBox(sx * 2.55, sz * 2.55, 1.2, 1.2, 4.6, 0, COL.plum, 400);
    addBox(0, 0, 2.4, 2.4, 1.1, 0, COL.sand);
    loot(0, 0, 1.1, true);
  } else { // bunker: a pedestal between two thick walls with low cover in front
    addBox(2.95, 0, 0.6, 6.5, 2.7, 0, COL.dark, 500); addBox(-2.95, 0, 0.6, 6.5, 2.7, 0, COL.dark, 500);
    addBox(0, 0, 2.2, 2.2, 1.1, 0, COL.sand);
    addBox(0, 2.9, 2.6, 0.5, 1.15, 0, COL.coral, 200); addBox(0, -2.9, 2.6, 0.5, 1.15, 0, COL.coral, 200);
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
        house(cx, cz, BLOCK, BLOCK, sides, [cx, cz, cx, cz], pickOf([COL.slate, COL.coral, COL.sand]));
        if (ring === 1 || coin(0.3)) loot(cx, cz); else if (coin(0.6)) addBox(cx + pickOf([-1.6, 1.6]), cz + pickOf([-1.6, 1.6]), 1.3, 1.3, 1.2, 0, COL.sand, 90, null, 'wood');
      } else if (t === 'hallx' || t === 'hallz') {
        const lx = t === 'hallx', w = lx ? BLOCK + PITCH : BLOCK, d = lx ? BLOCK : BLOCK + PITCH, mx = cx + (lx ? PITCH / 2 : 0), mz = cz + (lx ? 0 : PITCH / 2);
        // doors at both ends and one in the middle of a long side; windows on the other long side
        const sides = lx ? [coin() ? 'door' : 'window', 'door', 'window', 'door'] : ['door', coin() ? 'door' : 'window', 'door', 'window'];
        if (coin()) { if (lx) [sides[0], sides[2]] = [sides[2], sides[0]]; else [sides[1], sides[3]] = [sides[3], sides[1]]; }
        house(mx, mz, w, d, sides, lx ? [cx + PITCH * RI(0, 1), cz, cx + PITCH * RI(0, 1), cz] : [cx, cz + PITCH * RI(0, 1), cx, cz + PITCH * RI(0, 1)], pickOf([COL.slate, COL.coral]));
        addBox(mx, mz, lx ? 0.5 : 2.6, lx ? 2.6 : 0.5, 1.15, 0, COL.coral, 200); // cover in the middle of the hall
        if (coin(0.5)) loot(cx, cz);
      } else if (t === 'solid') { // landmark tower block: tall, windowless, blocks sight
        const th = R(5, 8), tower = addBox(cx, cz, BLOCK, BLOCK, th, 0, pickOf([COL.plum, COL.dark]), 1500);
        for (let side = 0; side < 4; side++) for (const o of [-2, 0, 2]) for (let y = 1.7; y < th - 0.9; y += 1.5) {
          if (!coin(0.3)) continue; // some windows are lit
          const e = BLOCK / 2 + 0.02, c = coin(0.7) ? WARM : COOL;
          if (side % 2) glow(tower, cx + (side === 1 ? e : -e), y, cz + o, 0.06, 0.95, 0.75, c); else glow(tower, cx + o, y, cz + (side === 0 ? -e : e), 0.75, 0.95, 0.06, c);
        }
      } else if (t === 'stand') { // raised platform with stairs: the high ground, exposed on top
        const q = RI(0, 3), rot = (lx, lz) => (q === 0 ? [lx, lz] : q === 1 ? [-lz, lx] : q === 2 ? [-lx, -lz] : [lz, -lx]);
        const rb = (lx, lz, w, d, h, y0, color, hp, needs, surf) => { const [x, z] = rot(lx, lz); return addBox(cx + x, cz + z, q % 2 ? d : w, q % 2 ? w : d, h, y0, color, hp, needs, surf); };
        const deck = rb(0, -1.25, BLOCK, 4, 2.5, 0, COL.dark, 0, null, 'concrete');
        for (let k = 0; k < 4; k++) rb(2.25 - k * 1.25, 2, 1.25, 2.5, 2 - k * 0.5, 0, COL.dark, 0, null, 'concrete'); // steps along the front
        rb(0, -3.0, BLOCK, 0.5, 1.1, 2.5, COL.sand, 180, { of: [deck], min: 1 });
        rb(-3.0, -1.25, 0.5, 3, 1.1, 2.5, COL.sand, 180, { of: [deck], min: 1 });
      } else if (t === 'cans') { // container yard: an L of containers with a gap to slip through
        const q = coin();
        addBox(cx + (q ? -1.6 : 0), cz + (q ? 0 : -1.6), q ? 2.6 : 6.2, q ? 6.2 : 2.6, 2.6, 0, COL.coral, 700, null, 'metal');
        addBox(cx + (q ? 1.4 : -1.7), cz + (q ? -1.7 : 1.4), q ? 2.6 : 2.8, q ? 2.8 : 2.6, 2.6, 0, COL.teal, 700, null, 'metal');
        if (coin(0.5)) addBox(cx + (q ? -1.6 : 0), cz + (q ? 0 : -1.6), q ? 2.6 : 3, q ? 3 : 2.6, 2.4, 2.6, COL.sand, 500, null, 'metal'); // stacked
        crates(cx + (q ? 1.6 : 1.8), cz + (q ? 1.8 : 1.6));
      } else { // yard: an open square with cover at fighting distance
        const f = ring === 1 ? innerYards++ % 2 === 0 ? 1 : 0 : feature++ % 3; // inner ring: one jump pad yard, one loot yard
        if (f === 1) padDefs.push([cx, cz, curExt]); else if (f === 0) loot(cx, cz);
        const spots = [[-2.1, -2.1], [2.1, 2.1], [2.1, -2.1], [-2.1, 2.1]];
        for (let k = 0; k < 3; k++) {
          const [ox, oz] = spots[k], pick = RI(0, 2);
          if (pick === 0) { const ax = coin(); addBox(cx + ox, cz + oz, ax ? 2.3 : 0.5, ax ? 0.5 : 2.3, 1.15, 0, COL.coral, 200); }
          else if (pick === 1) crates(cx + ox, cz + oz);
          else addBox(cx + ox, cz + oz, 1.1, 1.1, 4, 0, COL.plum, 380);
        }
      }
    });
  }

  // ---- dress the alleys: gateways are choke points, things at the kerb break up straight runs without closing them
  const lane = (ax, mx, mz, ring) => sym(ring, () => {
    const r = rnd();
    if (r < 0.17) { // gateway: two piers and a lintel, 2.2 m clear
      const piers = [-1, 1].map((s) => (ax ? addBox(mx, mz + s * 1.425, 0.6, 0.65, 3.1, 0, COL.dark, 300) : addBox(mx + s * 1.425, mz, 0.65, 0.6, 3.1, 0, COL.dark, 300)));
      const beam = ax ? addBox(mx, mz, 0.6, 2.2, 0.6, 2.5, COL.dark, 200, { of: piers, min: 2 }) : addBox(mx, mz, 2.2, 0.6, 0.6, 2.5, COL.dark, 200, { of: piers, min: 2 });
      glow(beam, mx, 2.36, mz, 0.24, 0.26, 0.24, COOL, [mx, mz]);
    } else if (r < 0.42) { // something standing at the kerb
      const s = coin() ? 1 : -1, off = R(-2, 2);
      if (coin()) { if (ax) addBox(mx + off, mz + s * 1.15, 1.2, 1.2, 1.2, 0, COL.sand, 70, null, 'wood'); else addBox(mx + s * 1.15, mz + off, 1.2, 1.2, 1.2, 0, COL.sand, 70, null, 'wood'); }
      else if (ax) addBox(mx + off, mz + s * 1.3, 2.4, 0.5, 1.15, 0, COL.coral, 200); else addBox(mx + s * 1.3, mz + off, 0.5, 2.4, 1.15, 0, COL.coral, 200);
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
    for (const q of picks) sym(r, () => { wall(e, q, w + 0.1, q, 'crawl', 0, COL.dark, 'concrete'); wall(q, e, q, w + 0.1, 'crawl', 0, COL.dark, 'concrete'); });
  }
  if (land()) { // ---- outdoor content: bases, caves, rocks, trees
    const ROCK = 0x8d8a84;
    for (const [bx, bz] of [[0, 94]]) sym(0, () => { // a base (the other one is its mirror image)
      house(bx + 16, bz + 6, 13, BLOCK, ['door', 'window', 'door', 'solid'], [bx + 16, bz + 6, bx + 16, bz + 6], COL.slate);
      addBox(bx - 16, bz + 12, 9, 0.6, 2.6, 0, COL.dark, 500); addBox(bx - 20.2, bz + 8, 0.6, 8, 2.6, 0, COL.dark, 500); // revetment for the plane
      addBox(bx - 17, bz - 18, 0.6, 5, 1.2, 0, COL.coral, 220); addBox(bx + 19, bz - 18, 0.6, 5, 1.2, 0, COL.coral, 220);
      crates(bx + 26, bz + 16); crates(bx - 8, bz - 6);
      addBox(bx + 24, bz - 4, 6.2, 2.6, 2.6, 0, COL.coral, 700, null, 'metal');
      loot(bx + 16, bz + 6); loot(bx - 8, bz + 2);
      vehicleDefs.push({ kind: 'tank', x: bx - 13, z: bz - 10, yaw: 0, team: 1 }, { kind: 'tank', x: bx + 18, z: bz - 10, yaw: 0, team: 1 }, { kind: 'plane', x: bx + 6, z: bz + 20, yaw: 0, team: 1 }); // the plane faces down the runway
    });
    sym(0, () => { // a cave: a rock chamber you can only crawl into, with the good loot
      const cx = 62, cz = 38;
      const w = [addBox(cx, cz - 3, 6.6, 0.8, 2.4, 0, ROCK, 0), addBox(cx - 2.9, cz, 0.8, 5.2, 2.4, 0, ROCK, 0), addBox(cx + 2.9, cz, 0.8, 5.2, 2.4, 0, ROCK, 0),
        addBox(cx - 1.95, cz + 3, 2.7, 0.8, 2.4, 0, ROCK, 0), addBox(cx + 1.95, cz + 3, 2.7, 0.8, 2.4, 0, ROCK, 0)];
      addBox(cx, cz + 3, 1.2, 0.8, 1.25, 1.15, ROCK, 0); // above the crawl hole
      addBox(cx, cz + 5, 0.8, 3.2, 1.0, 1.15, ROCK, 0); addBox(cx - 0.95, cz + 5, 0.7, 3.2, 2.15, 0, ROCK, 0); addBox(cx + 0.95, cz + 5, 0.7, 3.2, 2.15, 0, ROCK, 0); // tunnel
      addBox(cx, cz, 7, 6.8, 0.8, 2.4, ROCK, 0, { of: w, min: 3 });
      lootSpots.push({ x: cx, y: 0, z: cz, rich: true, ext: 0, hidden: true }); // bots cannot get in here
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
      sym(0, () => { const t = addBox(x, z, 0.5, 0.5, th + 0.6, g - 0.6, 0x6b4a2e, 90, null, 'wood'); addBox(x, z, cw, cw, cw * 0.9, g + th, 0x3f7d3a, 60, { of: [t], min: 1 }, 'plaster'); });
      made++;
    }
  }
  }
  buildInstances();
  buildGlows();
  allPads = padDefs.map(([x, z, ext]) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.08, 2.4), new THREE.MeshBasicMaterial({ color: 0x5ee0d0 }));
    mesh.position.set(x, 0.04, z);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 5, 24, 1, true), beamMat);
    beam.position.set(x, 2.5, z);
    worldGroup.add(mesh, beam);
    return { x, z, ext, mesh, beam };
  });
  for (const size of sizes()) if (!setSize(size)) return false; // must be playable at every size
  return true;
}
// switch the arena to a size: move the outer walls and turn on exactly the rings of blocks that fit inside.
// Returns whether the result is one connected walkable area.
function setSize(size) {
  S = sizes().reduce((a, b) => (Math.abs(b - size) < Math.abs(a - size) ? b : a));
  N = S * 2;
  [[0, -S - 0.5, S * 2 + 2, 1], [0, S + 0.5, S * 2 + 2, 1], [-S - 0.5, 0, 1, S * 2], [S + 0.5, 0, 1, S * 2]].forEach(([cx, cz, w, d], k) => {
    boxes[k + 1].home.min.set(cx - w / 2, 0, cz - d / 2); boxes[k + 1].home.max.set(cx + w / 2, land() ? 400 : 8, cz + d / 2);
  });
  for (let i = 1; i < boxes.length; i++) { boxes[i].off = !fits(boxes[i]); seatBox(boxes[i]); }
  pads = allPads.filter((p) => (p.mesh.visible = p.beam.visible = fits(p)));
  refreshGlows();
  buildNav();
  let freeCount = 0;
  for (let c = 0; c < N * N; c++) if (!blocked[c]) freeCount++;
  const reached = flood(land() ? freeCell(0, 26) : fixedMap() ? freeCell(fixedSpawns[0].x, fixedSpawns[0].z) : freeCell(0, S - 0.5), -1);
  const ok = (x, z) => prev[cellOf(z) * N + cellOf(x)] >= 0;
  // a few walled-in corners do no harm (nobody spawns there); everything that matters must be reachable
  const good = (land() ? reached >= freeCount * 0.5 : freeCount - reached <= Math.max(freeCount * 0.03, 40)) && !pads.some((p) => !ok(p.x, p.z)) && !lootSpots.some((l) => fits(l) && l.y === 0 && !l.hidden && !ok(l.x, l.z));
  if (fixedMap()) { SPAWNS = fixedSpawns.filter((p) => ok(p.x, p.z)); return good && SPAWNS.length >= 8; } // drawn into the map
  // spawn points: reachable cells, spread as far apart as possible
  const open = [];
  for (let c = 0; c < N * N; c++) {
    if (prev[c] < 0) continue;
    const x = cellCenter(c % N), z = cellCenter((c / N) | 0);
    if (!pads.some((p) => Math.hypot(p.x - x, p.z - z) < 3)) open.push({ x, z });
  }
  if (land()) { // fixed places: around both bases and the village
    SPAWNS = [];
    for (const [x, z] of [[-10, 80], [10, 80], [-22, 92], [24, 100], [0, 108], [-6, 68], [16, 20], [-16, 20], [0, 26]]) for (const sgn of [1, -1]) {
      const c = freeCell(x * sgn, z * sgn);
      if (c >= 0 && prev[c] >= 0) SPAWNS.push({ x: cellCenter(c % N), z: cellCenter((c / N) | 0) });
    }
    return good && SPAWNS.length >= 8;
  }
  SPAWNS = [open[0]];
  while (SPAWNS.length < 12) {
    let best = null, bestD = -1;
    for (const c of open) {
      let d = 1e9;
      for (const sp of SPAWNS) d = Math.min(d, Math.hypot(sp.x - c.x, sp.z - c.z));
      if (d > bestD) { bestD = d; best = c; }
    }
    SPAWNS.push(best);
  }
  return good; // the spawn points are right for this size even if the map is turned down
}
let mapAttempts = 0;
function buildMap(seed, size = S) {
  seed >>>= 0;
  for (mapAttempts = 1; mapAttempts <= 120 && !generate((seed + mapAttempts * 7919) >>> 0); mapAttempts++);
  setSize(size);
  mapSeed = seed;
  onMapBuilt();
}

// ---------------------------------------------------------------- physics
const R = 0.4, H = 1.8, EYE = 1.6, G = 22, JUMP = 7.6, HC = 1.05, EYEC = 0.9, CROUCH_K = 0.6; // crouched: height, eye height, model scale
function collides(p, h = H) {
  for (const b of boxes) {
    if (p.x + R > b.min.x && p.x - R < b.max.x && p.y + h > b.min.y && p.y < b.max.y && p.z + R > b.min.z && p.z - R < b.max.z) return b;
  }
  return null;
}
function moveAxis(e, axis, d) {
  if (d === 0) return;
  e.pos[axis] += d;
  for (let i = 0; i < 4; i++) {
    const b = collides(e.pos, e.h);
    if (!b) break;
    if (axis === 'y') {
      if (d < 0) { e.pos.y = b.max.y; e.onGround = true; } else e.pos.y = b.min.y - e.h - 1e-3;
      e.vel.y = 0;
    } else {
      if (e.grounded && b.max.y - e.pos.y <= 0.55) { // step up small ledges / stairs
        const oy = e.pos.y;
        e.pos.y = b.max.y;
        if (!collides(e.pos, e.h)) break;
        e.pos.y = oy;
      }
      e.pos[axis] = d > 0 ? b.min[axis] - R - 1e-4 : b.max[axis] + R + 1e-4;
      e.vel[axis] = 0;
    }
  }
}
function accelerate(v, wx, wz, wishSpeed, cap, a, dt) {
  const add = Math.min(wishSpeed, cap) - (v.x * wx + v.z * wz);
  if (add <= 0) return;
  const s = Math.min(a * wishSpeed * dt, add);
  v.x += wx * s; v.z += wz * s;
}
// quake-style movement shared by player and bots
function stepFighter(e, wx, wz, speed, jump, dt) {
  e.h = e.crouch ? HC : H;
  const ox = e.pos.x, oz = e.pos.z, og = groundH(ox, oz);
  if (e.onGround) e.coyote = 0.1; else e.coyote = (e.coyote || 0) - dt;
  if (!e.onGround && jump && e.coyote > 0 && e.vel.y <= 0) { e.vel.y = JUMP; e.coyote = 0; }
  if (e.onGround) {
    if (jump) { e.vel.y = JUMP; e.onGround = false; e.coyote = 0; }
    else {
      const sp = Math.hypot(e.vel.x, e.vel.z);
      if (sp > 0) { const k = Math.max(sp - Math.max(sp, 2) * 8 * dt, 0) / sp; e.vel.x *= k; e.vel.z *= k; }
    }
  }
  if (e.onGround) accelerate(e.vel, wx, wz, speed, Infinity, 10, dt);
  else accelerate(e.vel, wx, wz, speed, 0.9, 14, dt);
  const sp = Math.hypot(e.vel.x, e.vel.z);
  if (sp > 15) { e.vel.x *= 15 / sp; e.vel.z *= 15 / sp; }
  e.vel.y -= G * dt;
  e.grounded = e.onGround;
  moveAxis(e, 'x', e.vel.x * dt);
  moveAxis(e, 'z', e.vel.z * dt);
  if (mapKind === 'land') { // cliffs are too steep to walk up
    const run = Math.hypot(e.pos.x - ox, e.pos.z - oz), ng = groundH(e.pos.x, e.pos.z);
    if (run > 1e-5 && ng > e.pos.y && (ng - og) / run > 1.25) { e.pos.x = ox; e.pos.z = oz; e.vel.x *= 0.5; e.vel.z *= 0.5; }
  }
  e.onGround = false;
  moveAxis(e, 'y', e.vel.y * dt);
  if (mapKind === 'land') {
    const g = groundH(e.pos.x, e.pos.z);
    if (e.pos.y <= g || (!e.onGround && e.grounded && e.vel.y <= 0 && e.pos.y - g < 0.4)) { e.pos.y = g; if (e.vel.y < 0) e.vel.y = 0; e.onGround = true; } // stand on (and stick to) the slope
  }
  for (const o of fighters) { // fighters are solid for each other
    if (o === e || !o.alive || !o.active || o.inVeh) continue;
    const dx = e.pos.x - o.pos.x, dz = e.pos.z - o.pos.z, d2 = dx * dx + dz * dz;
    if (d2 >= 0.64 || d2 < 1e-6 || Math.abs(e.pos.y - o.pos.y) > 1.6) continue;
    const d = Math.sqrt(d2), px = e.pos.x, pz = e.pos.z;
    e.pos.x += dx / d * (0.8 - d); e.pos.z += dz / d * (0.8 - d);
    if (collides(e.pos, e.h)) { e.pos.x = px; e.pos.z = pz; }
  }
  for (const v of vehicles) { // vehicles are solid too: walk around them or stand on top
    if (!v.alive || v.air || e.inVeh === v) continue;
    const s = VSPEC[v.kind], dx = e.pos.x - v.pos.x, dz = e.pos.z - v.pos.z, d = Math.hypot(dx, dz), top = v.pos.y + s.h - 0.5;
    if (d >= s.r + R || e.pos.y > top + 0.4 || e.pos.y + e.h < v.pos.y) continue;
    if (e.pos.y > top - 0.45 && e.vel.y <= 0) { e.pos.y = top; e.vel.y = 0; e.onGround = true; continue; }
    if (d > 1e-4) { const px = e.pos.x, pz = e.pos.z; e.pos.x = v.pos.x + dx / d * (s.r + R); e.pos.z = v.pos.z + dz / d * (s.r + R); if (collides(e.pos, e.h)) { e.pos.x = px; e.pos.z = pz; } }
  }
  if (e.onGround && !tac()) for (const p of pads) {
    if (Math.abs(e.pos.x - p.x) < 1.3 && Math.abs(e.pos.z - p.z) < 1.3 && e.pos.y < 0.2) {
      e.vel.y = 13; e.onGround = false;
      if (e.isPlayer) tone(220, 880, 0.25, 0.25, 'sine');
    }
  }
  if (e.pos.y < -30) fellOut(e);
}

// ray vs AABB (slab test); returns distance or Infinity
function rayBox(o, d, x0, y0, z0, x1, y1, z1) {
  let tmin = 0, tmax = Infinity;
  for (let i = 0; i < 3; i++) {
    const oo = i === 0 ? o.x : i === 1 ? o.y : o.z, dd = i === 0 ? d.x : i === 1 ? d.y : d.z;
    const lo = i === 0 ? x0 : i === 1 ? y0 : z0, hi = i === 0 ? x1 : i === 1 ? y1 : z1;
    if (Math.abs(dd) < 1e-9) { if (oo < lo || oo > hi) return Infinity; continue; }
    let t1 = (lo - oo) / dd, t2 = (hi - oo) / dd;
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return Infinity;
  }
  return tmin;
}
let rayHitBox = -1; // index of the box the last rayWorld call hit
function rayWorld(o, d) {
  let best = Infinity;
  rayHitBox = -1;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i], t = rayBox(o, d, b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z);
    if (t < best) { best = t; rayHitBox = i; }
  }
  if (mapKind === 'land') { // march along the ray until it dips under the ground, then refine
    const limit = Math.min(best, 420);
    for (let t = 1.5, last = 0; last < limit; last = t, t += 1.5) {
      const y = o.y + d.y * t;
      if (y > terrainTop && d.y >= 0) break;
      if (y < groundH(o.x + d.x * t, o.z + d.z * t)) {
        let a = last, b = t;
        for (let k = 0; k < 6; k++) { const m = (a + b) / 2; if (o.y + d.y * m < groundH(o.x + d.x * m, o.z + d.z * m)) b = m; else a = m; }
        if (b < best) { best = b; rayHitBox = 0; }
        break;
      }
    }
  }
  return best;
}
const _o = new V3(), _d = new V3(), _a = new V3(), _b = new V3(), _mz = new V3();
const viewFrustum = new THREE.Frustum(), _sph = new THREE.Sphere(), _pm = new THREE.Matrix4();
let frameNo = 0;
function hasLOS(a, b) {
  _o.set(a.pos.x, a.pos.y + EYE, a.pos.z);
  _d.set(b.pos.x - _o.x, b.pos.y + (b.crouch ? 0.7 : 1.1) - _o.y, b.pos.z - _o.z);
  const dist = _d.length();
  _d.multiplyScalar(1 / dist);
  if (rayWorld(_o, _d) < dist) return false;
  return !smokes.length || !smokeBetween(_o, _a.set(b.pos.x, b.pos.y + 1.1, b.pos.z));
}

// ---------------------------------------------------------------- audio (all synthesized)
let actx = null, master = null, noiseBuf = null;
function ensureAudio() {
  if (actx) { actx.resume(); return; }
  try {
    actx = new AudioContext();
    master = actx.createGain(); master.gain.value = volume;
    const limiter = actx.createDynamicsCompressor();
    limiter.threshold.value = -10; limiter.knee.value = 8; limiter.ratio.value = 12; limiter.attack.value = 0.003; limiter.release.value = 0.15;
    master.connect(limiter).connect(actx.destination);
    noiseBuf = actx.createBuffer(1, actx.sampleRate, actx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  } catch { actx = null; }
}
function tone(f0, f1, dur, vol, type = 'sine', delay = 0) {
  if (!actx || vol <= 0) return;
  const t = actx.currentTime + delay, o = actx.createOscillator(), g = actx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}
function outNode(at) { // 3D position via HRTF, so sounds can be located by ear: left/right and front/back
  if (!at) return master;
  const p = actx.createPanner();
  p.panningModel = 'HRTF'; p.distanceModel = 'linear'; p.rolloffFactor = 0; // loudness by distance is handled by the game
  if (p.positionX) { p.positionX.value = at.x; p.positionY.value = at.y; p.positionZ.value = at.z; } else p.setPosition(at.x, at.y, at.z);
  p.connect(master);
  return p;
}
function updateListener(x, y, z, yaw) {
  if (!actx) return;
  const l = actx.listener, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  if (l.positionX) {
    l.positionX.value = x; l.positionY.value = y; l.positionZ.value = z;
    l.forwardX.value = fx; l.forwardY.value = 0; l.forwardZ.value = fz;
    l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
  } else { l.setPosition(x, y, z); l.setOrientation(fx, 0, fz, 0, 1, 0); }
}
function noiseBurst(vol, f0, f1, dur, pan = 0, type = 'lowpass') {
  if (!actx || vol <= 0.01) return;
  const t = actx.currentTime, src = actx.createBufferSource(), f = actx.createBiquadFilter(), g = actx.createGain();
  src.buffer = noiseBuf;
  f.type = type;
  f.frequency.setValueAtTime(f0, t);
  f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f).connect(g).connect(outNode(pan));
  src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.02);
}
function sfxStep(vol, pan = 0) { // other players' steps get an extra crisp tick so they cut through
  noiseBurst(vol, 700, 160, 0.09, pan);
  if (pan) noiseBurst(vol * 0.7, 2400, 900, 0.035, pan, 'bandpass');
}
const sfxWhoosh = (vol) => noiseBurst(vol, 500, 2800, 0.17, 0, 'bandpass');
function sfxBoom(vol, pan = 0) { noiseBurst(vol * 1.2, 2200, 50, 1.0, pan); tone(95, 26, 0.8, vol, 'sine'); }
function sfxShot(vol, pitch = 1, pan = 0) {
  if (!actx || vol <= 0.01) return;
  const t = actx.currentTime, src = actx.createBufferSource(), f = actx.createBiquadFilter(), g = actx.createGain();
  src.buffer = noiseBuf;
  f.type = 'lowpass';
  f.frequency.setValueAtTime(4000 * pitch, t);
  f.frequency.exponentialRampToValueAtTime(300, t + 0.16);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
  src.connect(f).connect(g).connect(outNode(pan));
  src.start(t, Math.random() * 0.5); src.stop(t + 0.22);
  tone(170 * pitch, 45, 0.12, vol * 0.8, 'triangle');
}

// ---------------------------------------------------------------- effects
const tracers = [];
{
  const geo = new THREE.BoxGeometry(1, 1, 1);
  for (let i = 0; i < 48; i++) {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffe9a8, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    m.visible = false; scene.add(m);
    tracers.push({ mesh: m, life: 0, max: 0.08 });
  }
}
let tracerIdx = 0;
function addTracer(from, to, color = 0xffe9a8, life = 0.08, width = 0.022) {
  const tr = tracers[tracerIdx = (tracerIdx + 1) % tracers.length];
  const len = from.distanceTo(to);
  tr.mesh.position.copy(from).lerp(to, 0.5);
  tr.mesh.scale.set(width, width, len);
  tr.mesh.lookAt(to);
  tr.mesh.material.color.setHex(color).multiplyScalar(1.7); // HDR so the bloom picks it up
  tr.mesh.visible = true;
  tr.life = tr.max = life;
}
const sparks = [];
{
  const geo = new THREE.BoxGeometry(0.07, 0.07, 0.07);
  for (let i = 0; i < 140; i++) {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff }));
    m.visible = false; scene.add(m);
    sparks.push({ mesh: m, vel: new V3(), life: 0 });
  }
}
let sparkIdx = 0;
function addSparks(p, color, n = 5, boost = 1, speed = 1) {
  for (let i = 0; i < n; i++) {
    const s = sparks[sparkIdx = (sparkIdx + 1) % sparks.length];
    s.mesh.position.copy(p);
    s.mesh.material.color.setHex(color).multiplyScalar(boost);
    s.vel.set(rand(-3, 3), rand(1, 5), rand(-3, 3)).multiplyScalar(speed);
    s.life = rand(0.25, 0.5);
    s.mesh.visible = true;
  }
}
function updateEffects(dt) {
  for (const t of tracers) if (t.life > 0) { t.life -= dt; t.mesh.material.opacity = clamp(t.life / t.max, 0, 1); if (t.life <= 0) t.mesh.visible = false; }
  for (const s of sparks) if (s.life > 0) {
    s.life -= dt; s.vel.y -= 14 * dt;
    s.mesh.position.addScaledVector(s.vel, dt);
    if (s.life <= 0) s.mesh.visible = false;
  }
}

// ---------------------------------------------------------------- fighters
// kind: 'local' (this browser's player), 'bot' (AI, simulated by the authority), 'remote' (another human)
const fighters = [];
function makeFighter(id, name, color, kind) {
  const f = { id, name, color, kind, isPlayer: kind === 'local', active: true, pos: new V3(), vel: new V3(), yaw: 0, hp: 100, alive: false,
    onGround: false, grounded: false, kills: 0, deaths: 0, score: 0, respawnT: 0, lastHitT: -99, mesh: null, team: 0, look: color,
    net: { x: 0, y: 0, z: 0, yaw: 0, has: false }, animSpeed: 0, walkPhase: 0, deadT: 99, spawnSeq: 0, conn: null, radarT: 0, stepDist: 0, protectUntil: 0, prot: false, dmgT: 0, speedT: 0, lastSeen: performance.now() };
  fighters.push(f);
  return f;
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cleanName = (s) => String(s ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 14) || 'Spieler';
const r2 = (v) => Math.round(v * 100) / 100;
const player = makeFighter('p0', 'Du', 0xffffff, 'local');
let pitch = 0, recoilPitch = 0;

const hitFlashMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.3, 1.3, 1.3), transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
// spawn protection is shown as a shimmering energy shell (shader)
const shieldGeo = new THREE.SphereGeometry(1, 24, 16);
const shieldMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, uniforms: { uTime },
  vertexShader: 'varying vec3 vN; varying vec3 vV; varying float vY; void main(){ vY = position.y; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
  fragmentShader: `uniform float uTime; varying vec3 vN; varying vec3 vV; varying float vY;
    void main(){
      float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
      float scan = 0.65 + 0.35 * sin(vY * 20.0 - uTime * 7.0);
      gl_FragColor = vec4(vec3(0.37, 0.88, 0.82) * (0.7 + f * 2.4) * scan, f * 0.8 + 0.05);
    }`,
});
// fighters get a fresnel rim light so they read clearly against the dusk arena
const bodyMats = new Map();
function bodyMat(color) {
  if (!bodyMats.has(color)) {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n  float rim = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 2.4);\n  totalEmissiveRadiance += (diffuseColor.rgb + 0.15) * rim * 1.3;');
    };
    bodyMats.set(color, m);
  }
  return bodyMats.get(color);
}
const figMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 });
figMat.onBeforeCompile = (sh) => { // same rim light as before, so fighters stand out
  sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>',
    '#include <emissivemap_fragment>\n  float rim = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 2.4);\n  totalEmissiveRadiance += (diffuseColor.rgb + 0.12) * rim * 1.1;');
};
function colourBox(w, h, d, x, y, z, color) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  const c = new THREE.Color(color), n = g.getAttribute('position').count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}
const shade = (c, k) => new THREE.Color(c).multiplyScalar(k).getHex();
function boxBody(g, color) { // stand-in until the character models are loaded
  const B = colourBox, cloth = shade(color, 0.82), dark = shade(color, 0.5), gear = 0x23262f, boot = 0x15171c, metal = 0x2b2f3a, skin = 0xe8c9a0;
  const body = new THREE.Mesh(mergeGeometries([
    B(0.54, 0.62, 0.3, 0, 1.12, 0, cloth), B(0.58, 0.36, 0.35, 0, 1.2, 0, gear), B(0.3, 0.16, 0.06, 0, 1.2, -0.2, dark), // torso, vest, pouch
    B(0.5, 0.1, 0.33, 0, 0.8, 0, boot), B(0.34, 0.4, 0.16, 0, 1.16, 0.25, dark), // belt, backpack
    B(0.2, 0.12, 0.24, -0.37, 1.42, 0, gear), B(0.2, 0.12, 0.24, 0.37, 1.42, 0, gear), // shoulder pads
    B(0.14, 0.1, 0.14, 0, 1.46, 0, skin), B(0.34, 0.34, 0.36, 0, 1.66, 0, skin), // neck, head
    B(0.42, 0.2, 0.44, 0, 1.83, 0, color), B(0.46, 0.05, 0.5, 0, 1.74, -0.01, color), B(0.36, 0.1, 0.05, 0, 1.68, -0.19, 0x10131c), // helmet, rim, goggles
    B(0.15, 0.34, 0.17, 0.36, 1.23, -0.02, cloth), B(0.13, 0.14, 0.34, 0.3, 1.08, -0.22, cloth), B(0.12, 0.12, 0.12, 0.22, 1.08, -0.42, gear), // right arm to the grip
    B(0.15, 0.3, 0.17, -0.36, 1.26, -0.06, cloth), B(0.13, 0.13, 0.4, -0.2, 1.13, -0.3, cloth), B(0.12, 0.12, 0.12, -0.04, 1.12, -0.56, gear), // left arm to the handguard
    B(0.07, 0.11, 0.62, 0.1, 1.13, -0.5, metal), B(0.045, 0.045, 0.3, 0.1, 1.15, -0.94, metal), B(0.06, 0.16, 0.08, 0.1, 1.01, -0.44, gear), B(0.06, 0.1, 0.22, 0.13, 1.11, -0.1, gear), // rifle
  ]), figMat);
  body.castShadow = true;
  g.add(body);
  const legs = [-0.15, 0.15].map((x) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.78, 0);
    const leg = new THREE.Mesh(mergeGeometries([B(0.22, 0.4, 0.25, 0, -0.2, 0, dark), B(0.2, 0.3, 0.22, 0, -0.53, 0.01, dark), B(0.2, 0.1, 0.06, 0, -0.37, -0.13, gear), B(0.22, 0.13, 0.32, 0, -0.715, -0.04, boot)]), figMat);
    leg.castShadow = true;
    pivot.add(leg);
    g.add(pivot);
    return pivot;
  });
  return legs;
}
const markMats = new Map();
function markMat(color) {
  if (!markMats.has(color)) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    g.beginPath(); g.moveTo(8, 12); g.lineTo(56, 12); g.lineTo(32, 54); g.closePath();
    g.fillStyle = '#' + new THREE.Color(color).getHexString(); g.fill();
    g.lineWidth = 7; g.strokeStyle = '#000'; g.stroke(); g.lineWidth = 2.5; g.strokeStyle = '#fff'; g.stroke();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    markMats.set(color, new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false, depthWrite: false, fog: false }));
  }
  return markMats.get(color);
}
function makeBodyMesh(color, name, cos = null, tint = null) {
  const g = new THREE.Group();
  g.rotation.order = 'YXZ';
  let legs = null, fig = null;
  if (figures.ready) { fig = makeFigure(cos, tint); g.add(fig.root); } else legs = boxBody(g, color);
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.font = '700 34px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.strokeText(name, 128, 32);
  ctx.fillStyle = '#' + new THREE.Color(color).lerp(new THREE.Color(0xffffff), tint != null ? 0.15 : 0.5).getHexString(); ctx.fillText(name, 128, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  tag.scale.set(1.8, 0.45, 1); tag.position.y = fig && fig.hasHat ? 2.8 : 2.35;
  g.add(tag);
  const mark = new THREE.Sprite(markMat(color)); // team mates carry an arrow above their head that shows through walls
  mark.scale.set(0.62, 0.62, 1); mark.position.y = tag.position.y + 0.5; mark.renderOrder = 11; mark.visible = false;
  g.add(mark);
  const shield = new THREE.Mesh(shieldGeo, shieldMat);
  shield.scale.set(0.95, 1.2, 0.95); shield.position.y = 1.0; shield.visible = false;
  g.add(shield);
  const flash = new THREE.Mesh(shieldGeo, hitFlashMat);
  flash.scale.set(0.6, 1.05, 0.6); flash.position.y = 1.0; flash.visible = false;
  g.add(flash);
  g.visible = false;
  scene.add(g);
  return { group: g, legs, fig, tag, mark, shield, flash };
}
const BOT_DEFS = [['Kantenkarl', 0xe0705a], ['Voxelvera', 0x5ee0d0], ['Blockbert', 0xf2c14e], ['Quaderquinn', 0xb07cff], ['Würfelwanda', 0xff6fa8], ['Polyphil', 0x7fd35c], ['Pixelpaula', 0x5aa2ff]];
const BOT_LOOKS = [[2, 0, 0], [4, 2, 2], [3, 1, 1], [0, -1, 3], [1, -1, -1], [0, 5, -1], [2, 4, -1]]; // [skin, hat, cape]
const bots = BOT_DEFS.map(([name, color], i) => {
  const b = makeFighter('b' + i, name, color, 'bot');
  Object.assign(b, { cos: BOT_LOOKS[i], mesh: makeBodyMesh(color, name), path: null, pathIdx: 0, target: null, thinkT: Math.random() * 0.25, seeT: 0, fireCd: 0, burst: 4, pauseT: 0,
    repathT: 0, stuckT: 0, strafeDir: 1, strafeT: 0, attacker: null, attackerT: 0 });
  return b;
});
const PLAYER_COLORS = [0xffffff, 0xff9f43, 0x48dbfb, 0xff6b6b, 0x1dd1a1, 0xf368e0, 0xfeca57, 0x54a0ff];
function addRemote(id, name) {
  const color = PLAYER_COLORS[(parseInt(id.slice(1), 10) || 0) % PLAYER_COLORS.length];
  const f = makeFighter(id, name, color, 'remote');
  f.mesh = makeBodyMesh(color, name);
  return f;
}
function removeRemote(f) {
  if (votes.delete(f.id) && authority()) tallyVotes();
  for (const v of vehicles) if (v.driver === f) { v.driver = null; v.net = null; if (authority() && v.air) destroyVehicle(v, null); }
  scene.remove(f.mesh.group); if (f.mesh.fig) f.mesh.fig.dispose();
  fighters.splice(fighters.indexOf(f), 1);
}
// ---- teams (team deathmatch): fighters wear their team colour; team mates' name tags show through walls
const TEAM_COL = [0xff6b57, 0x3fd4c2], TEAM_NAME = ['Koralle', 'Mint'];
const MODES = ['ffa', 'tdm', 'conq', 'ops'], MODE_NAME = { ffa: 'Jeder gegen jeden', tdm: 'Team-Deathmatch', conq: 'Eroberung', ops: 'Einsatz' };
const tdm = () => gameMode !== 'ffa'; // any mode with two teams
const mate = (a, b) => tdm() && a !== b && a.team === b.team;
function refreshLooks() {
  for (const id of net.clowns || []) { const f = fighterById(id); if (f && !f.clown) { f.clown = true; f.look = f.lookKey = null; } } // late joiners learn who was caught
  for (const f of fighters) {
    if (!f.mesh) continue;
    const want = tdm() ? TEAM_COL[f.team] : f.color, key = want + '|' + (f.cos || []).join() + '|' + figures.ready + '|' + (story.on ? f.story : '');
    if (f.lookKey !== key) {
      const old = f.mesh.group;
      if (f.mesh.fig) f.mesh.fig.dispose();
      f.mesh = makeBodyMesh(want, (f.clown ? '🤡 ' : '') + f.name, f.cos, story.on ? (f.story === 'foe' ? want : null) : tdm() ? want : null); // in the story only the rank and file wear the team colour
      f.mesh.group.position.copy(old.position); f.mesh.group.rotation.copy(old.rotation); f.mesh.group.visible = old.visible;
      scene.remove(old);
      f.look = want; f.lookKey = key;
    }
    f.mesh.tag.material.depthTest = !mate(f, player);
    f.mesh.tag.renderOrder = mate(f, player) ? 10 : 0;
  }
}
function assignTeams() { // authority only: people keep their side, newcomers and bots even the teams out
  if (story.on) return storyTeams();
  if (coop.on) { for (const f of fighters) { f.team = 0; f.teamSet = true; } return refreshLooks(); }
  if (!tdm()) return;
  const size = [0, 0];
  for (const f of fighters) if (f.active && f.kind !== 'bot' && f.teamSet) size[f.team]++;
  for (const f of fighters) if (f.active && f.kind !== 'bot' && !f.teamSet) { f.team = size[0] <= size[1] ? 0 : 1; f.teamSet = true; size[f.team]++; }
  for (const f of fighters) if (f.active && f.kind === 'bot') { f.team = size[0] <= size[1] ? 0 : 1; size[f.team]++; }
  while (Math.abs(size[0] - size[1]) > 1) { // too few bots to even it out (somebody left, bots are off): the weakest player of the bigger team changes sides
    const big = size[0] > size[1] ? 0 : 1;
    const mover = fighters.filter((f) => f.active && f.kind !== 'bot' && f.team === big).sort((x, y) => x.score - y.score || y.id.localeCompare(x.id, undefined, { numeric: true }))[0];
    if (!mover) break;
    mover.team = 1 - big; size[big]--; size[1 - big]++;
    const note = `${mover.name} wechselt zum Ausgleich zu Team ${TEAM_NAME[1 - big]}`;
    broadcast({ t: 'note', m: note }); announce(note);
    if (running() && mover.alive) spawn(mover); // straight to the new side
  }
  refreshLooks();
}
const teamScore = (t) => fighters.reduce((sum, f) => sum + (f.active && f.team === t ? f.score : 0), 0);

// ---------------------------------------------------------------- session state
// mode: 'solo' | 'host' (simulates bots, owns hp/score/timer) | 'client' (sends own position + hits to the host)
let now = 0, timeLeft = 300, state = 'menu', mode = 'solo';
let kindPref = kindOk(localStorage.getItem('kf-kind'));
let gameMode = 'ffa', modePref = ['tdm', 'conq', 'ops'].includes(localStorage.getItem('kf-mode')) ? localStorage.getItem('kf-mode') : 'ffa'; // 'ffa' = everyone for themselves, 'tdm' = two teams
let botsOn = true, botLevel = 1; // bots of the running session: 0 = off, otherwise their strength. Anybody in the room may change it.
const skill = () => botLevel || 1;
let difficulty = +(localStorage.getItem('kf-diff') || 1), sens = +(localStorage.getItem('kf-sens') || 1), volume = +(localStorage.getItem('kf-vol') ?? 0.5);
let camDip = 0, camShake = 0, deathK = 0;
const net = { ws: null, myId: '', hostId: '', code: '', tick: 0, lastSeen: 0, rosterInit: false, joinTimer: 0 };
// all traffic goes through a small relay server, so it works behind any NAT; same origin unless configured otherwise
const RELAY = import.meta.env.VITE_RELAY_URL || (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
const MAX_FIGHTERS = 8;
const authority = () => mode !== 'client';
const running = () => state === 'playing' || (state === 'paused' && mode !== 'solo');
const fighterById = (id) => fighters.find((f) => f.id === id);
const sendTo = (to, m) => { const ws = net.ws; if (ws && ws.readyState === 1) ws.send(JSON.stringify({ to, d: m })); };
const sendHost = (m) => sendTo(net.hostId, m);
const broadcast = (m, except) => {
  if (mode !== 'host') return;
  if (!except) return sendTo('*', m);
  for (const f of fighters) if (f.kind === 'remote' && f.id !== except) sendTo(f.id, m);
};

function placeAt(f, x, z, yaw) {
  f.pos.set(x, groundH(x, z) + 0.01, z);
  f.vel.set(0, 0, 0);
  f.onGround = false; f.yaw = yaw; f.net.has = false;
  if (f.kind === 'local') {
    pitch = 0; recoilPitch = 0;
    for (let i = 0; i < WEAPONS.length; i++) ammo[i] = WEAPONS[i].mag;
    reloadT = 0; fireCd = 0; nades = 2; nadeCd = 0; buffs.dmg = buffs.speed = 0; special.s = special.f = 1; blindT = 0; player.crouch = false;
    equip();
    protGone = false;
    $('death').style.display = 'none';
  } else {
    if (f.kind === 'bot') { f.path = null; f.goal = null; f.target = null; f.seeT = 0; f.attacker = null; f.huntT = f.fleeT = 0; f.hunting = false; f.seen = null; f.stuckN = 0; }
    f.mesh.group.position.copy(f.pos);
    f.mesh.group.rotation.set(0, yaw, 0);
  }
}
function spawn(f) { // authority only
  let best = SPAWNS[0], bestD = -1e9;
  for (const s of SPAWNS) { // as far from enemies as possible; teams prefer their own half of the map
    if (tdm() ? s.ffa || (s.team !== undefined && s.team !== f.team) : false) continue; // fixed maps: each team has its base
    let d = 60;
    let seen = false;
    for (const o of fighters) {
      if (o === f || !o.alive || !o.active || mate(o, f)) continue;
      const dist = Math.hypot(o.pos.x - s.x, o.pos.z - s.z);
      d = Math.min(d, dist);
      if (!seen && dist < 45) { // line of sight from the spawn point to this enemy?
        _o.set(s.x, EYE, s.z); _d.set(o.pos.x - s.x, o.pos.y + 1.1 - EYE, o.pos.z - s.z);
        const len = _d.length();
        _d.multiplyScalar(1 / len);
        seen = rayWorld(_o, _d) >= len;
      }
    }
    if (seen) d -= 45;
    if (tdm() && (s.z > 0) === (f.team === 1)) d += 18;
    d += Math.random() * 6;
    if (d > bestD) { bestD = d; best = s; }
  }
  f.hp = 100; f.alive = true; f.lastHitT = -99; f.spawnSeq = Math.max(f.spawnSeq, 0) + 1;
  f.protectUntil = opsOn() ? 0 : now + SPAWN_PROTECT; f.prot = !opsOn(); f.dmgT = f.speedT = 0; f.bleed = f.legHit = false;
  f.spawnX = best.x; f.spawnZ = best.z;
  const yaw = Math.atan2(best.x, best.z); // face the centre
  placeAt(f, best.x, best.z, yaw);
  if (f.kind === 'remote') sendTo(f.id, { t: 'spawn', x: best.x, z: best.z, yaw, seq: f.spawnSeq });
  if (story.on) storySpawned(f);
}
const SPAWN_PROTECT = 2.5; // seconds of invulnerability after spawning; ends early as soon as you move or attack
let protGone = false; // the local player gave up their protection (moved or attacked) since the last spawn
function endProtection(f) { f.prot = false; f.protectUntil = 0; if (f === player) protGone = true; }
function fellOut(e) { if (authority()) spawn(e); else placeAt(e, SPAWNS[0].x, SPAWNS[0].z, 0); }

// where a sound is for the listener: volume by distance, direction from its 3D position
function spatial(x, z, range) {
  const dx = x - player.pos.x, dz = z - player.pos.z, d = Math.hypot(dx, dz) || 1e-3;
  return { vol: clamp(1 - d / range, 0, 1), pan: { x, y: player.pos.y + 1.4, z } };
}
// up to four damage indicators at once; each keeps pointing at its source while the player turns
const dmgInds = [...document.querySelectorAll('#dmgdirs .dd')].map((el) => ({ el, x: 0, z: 0, t: 0, src: null }));
function hurtFx(attacker, dmg) {
  vignette = Math.min(1, vignette + dmg / 40);
  camShake = Math.min(1.5, camShake + dmg / 30);
  if (attacker && attacker !== player) {
    attacker.radarT = 2.5;
    let ind = dmgInds.find((d) => d.src === attacker && d.t > 0);
    if (!ind) ind = dmgInds.reduce((a, b) => (b.t < a.t ? b : a));
    ind.src = attacker; ind.x = attacker.pos.x; ind.z = attacker.pos.z; ind.t = 1.8;
  }
  tone(160, 70, 0.14, 0.3, 'sawtooth');
}
function damage(target, attacker, dmg, head, zone = 1) { // authority only; zone: 0 head, 1 torso, 2 legs
  attacker.protectUntil = 0;
  if (target.inVeh) return target.inVeh.kind === 'tank' ? undefined : vehicleDamage(target.inVeh, attacker, dmg * 0.6); // bullets bounce off tanks
  if (mate(attacker, target)) return; // no friendly fire
  if (attacker.dmgT > 0) dmg *= 2; // loot: double damage
  if (target.tough && attacker !== target) dmg *= 0.92; // talent
  if (tac() && attacker !== target) dmg *= zone === 1 && target.item === 0 ? 1.35 * 0.65 : 1.35; // tactical: deadlier, a vest protects the torso
  if (!target.alive || !target.active || !running() || now < target.protectUntil) return;
  target.hp -= dmg;
  target.lastHitT = now;
  target.flashT = 0.09;
  if (tac() && dmg >= 8 && attacker !== target) { target.bleed = true; target.bandT = 0; target.lastAttacker = attacker; if (zone === 2) target.legHit = true; }
  if (target.kind === 'local') hurtFx(attacker, dmg);
  else if (target.kind === 'remote') sendTo(target.id, { t: 'dmg', from: attacker.id, dmg });
  else { target.attacker = attacker; target.attackerT = now; }
  if (target.hp <= 0) slay(target, attacker, head);
}
function slay(target, attacker, head) { // authority only
  target.hp = 0; target.deaths++; target.respawnT = 3;
  if (attacker !== target) { attacker.kills++; attacker.score += head ? 150 : 100; }
  broadcast({ t: 'kill', k: attacker.id, v: target.id, head: !!head });
  onKill(attacker, target, head);
}
// presentation of a kill; runs on every machine
// ---- the announcer: several kills in quick succession and long runs without dying are called out loud
const MULTI = { 2: ['DOPPEL-KILL', 'Doppel-Kill!'], 3: ['DREIFACH-KILL', 'Dreifach-Kill!'], 4: ['V-V-VIERKANT!', 'Vier-Vier-Vierkant!'], 5: ['K-K-K-KANTENGEWITTER!', 'Ka-Ka-Ka-Kantengewitter!'] };
const SPREE = { 5: ['HEISSGELAUFEN', 'Heißgelaufen!'], 8: ['FLÄCHENBRAND', 'Flächenbrand!'], 12: ['UNAUFHALTSAM', 'Unaufhaltsam!'], 16: ['KANTENLEGENDE', 'Kantenlegende!'] };
function shout([text, spoken], level) { // big letters, a fanfare and a deep voice
  const el = $('shout');
  el.textContent = text; el.dataset.l = level;
  el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');

  for (let i = 0; i <= level; i++) { tone(110 * 1.5 ** i, 55 * 1.5 ** i, 0.5, 0.3, 'sawtooth', i * 0.09); tone(220 * 1.5 ** i, 220 * 1.5 ** i, 0.16, 0.22, 'square', i * 0.09); }
  try {
    if (!window.speechSynthesis || volume <= 0) return;
    const u = new SpeechSynthesisUtterance(spoken);
    u.lang = 'de-DE'; u.pitch = 0.1; u.rate = 0.8; u.volume = Math.min(1, volume * 1.6);
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  } catch { /* no voice on this machine: the fanfare has to do */ }
}
function callOut(attacker, target) { // every browser keeps count for everybody, so all see who is on a run
  if (attacker !== target) {
    attacker.multiN = now - (attacker.multiT ?? -99) < 4 && now >= (attacker.multiT ?? 0) ? (attacker.multiN || 0) + 1 : 1;
    attacker.multiT = now; attacker.spree = (attacker.spree || 0) + 1;
    const n = Math.min(attacker.multiN, 5), call = MULTI[n] || SPREE[attacker.spree];
    if (call && attacker.isPlayer) shout(call, MULTI[n] ? n - 1 : 2);
    else if (call && (n >= 3 || SPREE[attacker.spree])) announce(`${attacker.name}: ${call[0]}`);
    if ((target.spree || 0) >= 5) announce(`${attacker.name} beendet die Serie von ${target.name} (${target.spree} in Folge)`, target.isPlayer);
  }
  target.spree = target.multiN = 0;
}
function onKill(attacker, target, head) {
  target.alive = false; target.deadT = 0;
  callOut(attacker, target);
  if (story.on) storyKill(attacker, target);
  const tag = (f) => `<b${f.isPlayer ? ' class="me"' : ''}${tdm() ? ` style="color:${hex(TEAM_COL[f.team])}"` : ''}>${f.clown ? '🤡 ' : ''}${esc(f.name)}</b>`;
  const row = document.createElement('div');
  const self = attacker === target;
  row.innerHTML = self ? `${tag(target)}<em>✸</em>Eigentor` : `${tag(attacker)}<em>${head ? '◎' : '▸'}</em>${tag(target)}`;
  $('feed').prepend(row);
  setTimeout(() => row.remove(), 5000);
  while ($('feed').children.length > 5) $('feed').lastChild.remove();
  if (attacker.isPlayer || target.isPlayer) row.className = 'mine';
  if (attacker.isPlayer && !self) {
    stat.streak++; stat.bestStreak = Math.max(stat.bestStreak, stat.streak);
    multi = now - lastKillT < 4 ? multi + 1 : 1;
    lastKillT = now;
    const kind = killKind.v === target.id && performance.now() - killKind.t < 2500 ? killKind.kind : '';
    const title = multi >= 3 ? 'Dreifach-Kill' : multi === 2 ? 'Doppel-Kill' : kind === 'knife' ? 'Messer-Kill' : kind === 'nade' ? 'Granaten-Kill' : kind === 'tank' ? 'Überrollt' : stat.streak >= 3 ? `Serie ×${stat.streak}` : head ? 'Kopftreffer' : 'Eliminiert';
    banner(title, `+${head ? 150 : 100}`, target.name);
    rushT = 4;
    killFlashT = 0.4; hitT = 0.4;
    tone(660, 660, 0.09, 0.3, 'square'); tone(990, 990, 0.14, 0.3, 'square', 0.09);
  }
  if (target.isPlayer) {
    stat.streak = 0; multi = 0;
    player.respawnT = 3;
    $('deathmsg').textContent = self ? 'durch eigenes Verschulden' : `von ${attacker.name}`;
    $('death').style.display = 'flex';
    input.fire = input.ads = false;
  }
  _a.set(target.pos.x, target.pos.y + 1.1, target.pos.z);
  addSparks(_a, target.isPlayer ? 0xff4030 : target.color, 14);
  if (!target.isPlayer) addChunks(_o.set(target.pos.x - 0.35, target.pos.y + 0.2, target.pos.z - 0.35), _d.set(target.pos.x + 0.35, target.pos.y + 1.8, target.pos.z + 0.35), target.look, 16, 0.9, 0.24);
}
function shotFx(m) { // tracer + sound of somebody else's shot
  const f = fighterById(m.id);
  if (f && !m.q) { f.radarT = 2.5; f.shotT = now; } // a silenced shot does not give the shooter away
  _a.fromArray(m.a); _b.fromArray(m.b);
  if (f && f.clown) { confetti(_a); confetti(_b); const sp = spatial(_a.x, _a.z, 80); if (sp.vol > 0.02) honk(); return; }
  const from = f && f !== player && f.alive && !f.inVeh && f.mesh && f.mesh.fig && f.mesh.group.visible && f.mesh.fig.root.visible ? f.mesh.fig.muzzle(_mz) : _a; // out of the barrel, not out of the head
  if (m.w === 1) addTracer(from, _b, 0xbfe8ff, 0.9, 0.035); else addTracer(from, _b, f && f.kind === 'bot' ? f.color : 0xffe9a8);
  muzzleLight(from, false);
  const sp = spatial(_a.x, _a.z, m.q ? 28 : 80);
  sfxShot(sp.vol * (m.q ? 0.2 : 0.7), m.q ? 1.8 : 1.15, sp.pan);
  _d.copy(_b).sub(_a); // leave a bullet hole where the shot ended on a wall
  const len = _d.length();
  if (len > 0.5) { _d.multiplyScalar(1 / len); const t = rayWorld(_a, _d); if (Math.abs(t - len) < 0.4) addDecal(_o.copy(_b), rayHitBox, rand(0.12, 0.2)); }
}
let bannerT = 0, announceT = 0, killFlashT = 0, lastKillT = -99, multi = 0, tipsShown = false;
const stat = { shots: 0, hits: 0, streak: 0, bestStreak: 0 };
// ---- profile: points come from the server (only for kills on other humans); talents and the equipped item are chosen here
const PID = (() => { let v = localStorage.getItem('kf-pid'); if (!/^[a-z0-9]{32}$/.test(v || '')) { v = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem('kf-pid', v); } return v; })();
const profile = { xp: 0, items: [], ok: false };
const levelOf = (xp) => Math.floor((1 + Math.sqrt(1 + xp / 25)) / 2), levelXp = (l) => 100 * l * (l - 1);
const TALENTS = [
  ['Präzision', [['Ruhige Hand', 'Streuung −15 %'], ['Rückstoßkontrolle', 'Rückstoß −25 %'], ['Adlerblick', 'Schneller im Anschlag, kein Streuen im Laufen']]],
  ['Tempo', [['Flinke Finger', 'Nachladen 12 % schneller'], ['Schneller Wechsel', 'Waffenwechsel deutlich kürzer'], ['Leichtfuß', '5 % schneller zu Fuß']]],
  ['Zähigkeit', [['Granatengurt', 'Granaten kommen schneller zurück'], ['Feldsanitäter', 'Verbinden und Rauch/Blitz schneller'], ['Zäher Hund', '8 % weniger Schaden']]],
];
const LEGENDS = [['Falkenauge', 'Streuung −25 %'], ['Geisterlader', 'Nachladen 20 % schneller'], ['Sturmstiefel', '6 % schneller zu Fuß'], ['Doppelzünder', 'Granaten kommen doppelt so schnell zurück'],
  ['Stahlnerven', 'Rückstoß −35 %'], ['Schnellspanner', 'Revolver lädt 35 % schneller auf'], ['Blutrausch', 'Nach einem Kill 4 s schneller laufen und laden']];
let talents = [0, 0, 0], legend = +(localStorage.getItem('kf-legend') ?? -1);
try { const t = JSON.parse(localStorage.getItem('kf-talents')); if (Array.isArray(t) && t.length === 3) talents = t.map((n) => clamp(n | 0, 0, 3)); } catch { /* keep the default */ }
const talentSum = () => talents[0] + talents[1] + talents[2];
const tal = (branch, tier) => talents[branch] >= tier && talentSum() <= levelOf(profile.xp) - 1;
const leg = (i) => legend === i && profile.items.includes(i);
const reloadK = () => (tal(1, 1) ? 0.88 : 1) * (leg(1) ? 0.8 : 1) * (leg(6) && rushT > 0 ? 0.8 : 1);
const recoilK = () => (tal(0, 2) ? 0.75 : 1) * (leg(4) ? 0.65 : 1);
const moveK = () => (tal(1, 3) ? 1.05 : 1) * (leg(2) ? 1.06 : 1) * (leg(6) && rushT > 0 ? 1.15 : 1);
// ---- the locker: skin, hat and cape. Everything but the first skin has to be found (the server keeps the finds)
let myLook = [0, -1, -1], preview = null, tab = 'play';
try { myLook = cleanLook(JSON.parse(localStorage.getItem('kf-look'))); } catch { /* keep the default */ }
const LOOK_KINDS = [['skin', 'lskin'], ['hat', 'lhat'], ['cape', 'lcape']];
const owns = (kind, i) => i < 0 || (kind === 'skin' && i === 0) || profile.items.includes(COSMETICS[kind][i][1]);
const wornLook = () => myLook.map((v, k) => (owns(LOOK_KINDS[k][0], v) ? v : k ? -1 : 0)); // only what really is in the locker
function applyLook() { // tell the others what we wear
  const l = wornLook(), changed = !player.cos || l.join() !== player.cos.join();
  player.cos = l;
  if (!changed) return;
  if (mode === 'client') sendHost({ t: 'look', l }); else if (mode === 'host') sendRoster();
}
function drawLocker() {
  let have = 1, all = 0;
  LOOK_KINDS.forEach(([kind, el], k) => {
    const list = COSMETICS[kind], worn = wornLook()[k];
    all += list.length; have += list.filter((e, i) => !(kind === 'skin' && i === 0) && owns(kind, i)).length;
    $(el).innerHTML = (k ? `<button data-i="-1" class="${worn < 0 ? 'on' : ''}"><b>Ohne</b><i>&nbsp;</i></button>` : '')
      + list.map(([n], i) => `<button data-i="${i}" class="${worn === i ? 'on' : ''}" ${owns(kind, i) ? '' : 'disabled'}><b>${owns(kind, i) ? n : '???'}</b><i>${owns(kind, i) ? (worn === i ? 'angezogen' : 'im Spind') : 'noch nicht gefunden'}</i></button>`).join('');
  });
  $('lookcount').textContent = profile.ok ? `${have} von ${all} gefunden` : 'Funde nur mit Spielserver';
  if (!figures.ready) return;
  preview ||= makePreview($('lookcv'));
  preview.setLook(wornLook());
}
function showTab(t) {
  tab = t;
  for (const b of $('tabs').children) b.classList.toggle('on', b.dataset.t === t);
  for (const p of document.querySelectorAll('#menu .tab')) p.classList.toggle('hidden', p.dataset.tab !== t);
  (t === 'locker' ? $('stagelocker') : $('stagehome')).prepend($('lookcv')); // the figure stands on the first page and in the locker
  if (t === 'locker') { $('tablocker').classList.remove('new'); drawLocker(); }
  if (t === 'story') drawStory();
}
function drawProfile() {
  const lv = levelOf(profile.xp), a = levelXp(lv), b = levelXp(lv + 1), free = Math.max(0, lv - 1 - talentSum());
  $('tabprofilesub').textContent = profile.ok ? `Stufe ${lv}${free ? ' · Talentpunkt frei' : ''}` : 'Talente und Gegenstände';
  $('tabprofile').classList.toggle('new', profile.ok && free > 0);
  $('psum').textContent = profile.ok ? `Stufe ${lv} · ${profile.xp - a} / ${b - a} Punkte${free ? ` · ${free} Talentpunkt${free > 1 ? 'e' : ''} frei` : ''}` : 'Profil – nur mit Spielserver';
  $('pbar').style.width = (profile.ok ? (profile.xp - a) / (b - a) * 100 : 0) + '%';
  $('ptree').innerHTML = TALENTS.map(([name, tiers], bi) => `<div><span class="lbl">${name}</span>${tiers.map(([n, h], ti) => `<button data-b="${bi}" data-t="${ti + 1}" class="${talents[bi] > ti ? 'on' : ''}" ${talents[bi] === ti && free > 0 ? '' : talents[bi] > ti ? '' : 'disabled'} title="${h}"><b>${n}</b><i>${h}</i></button>`).join('')}</div>`).join('');
  $('pitems').innerHTML = LEGENDS.map(([n, h], i) => `<button data-i="${i}" class="${legend === i && profile.items.includes(i) ? 'on' : ''}" ${profile.items.includes(i) ? '' : 'disabled'} title="${h}"><b>${profile.items.includes(i) ? n : '???'}</b><i>${profile.items.includes(i) ? h : 'noch nicht gefunden'}</i></button>`).join('');
}
function setProfile(p) {
  if (!p || !Number.isFinite(p.xp) || !Array.isArray(p.items)) return;
  profile.xp = p.xp; profile.items = p.items; profile.ok = true;
  drawProfile(); drawLocker(); applyLook();
}
function loadProfile() { fetch(`${RELAY.replace(/^ws/, 'http')}/api/profile?pid=${PID}`).then((r) => (r.ok ? r.json() : null)).then(setProfile).catch(() => drawProfile()); }
function onXp(m) { // the server paid out for a kill on another human
  const before = levelOf(profile.xp);
  setProfile(m);
  if (levelOf(profile.xp) > before) { announce(`Stufe ${levelOf(profile.xp)} erreicht – ein neuer Talentpunkt wartet im Menü`, true); tone(523, 523, 0.12, 0.3, 'triangle'); tone(784, 784, 0.25, 0.3, 'triangle', 0.12); }
  const found = m.find >= 100 && cosmeticName(m.find);
  if (found) { // a skin, a hat or a cape for the locker
    const what = { skin: 'Neue Figur', hat: 'Neuer Hut', cape: 'Neuer Umhang' }[found[0]];
    announce(`${what} gefunden: ${found[1]} – anziehen im Menü unter „Spind“`, true);
    banner('Fundstück', found[1], what + ' · im Spind anziehen');
    $('tablocker').classList.add('new');
    tone(659, 659, 0.12, 0.3, 'triangle'); tone(880, 880, 0.12, 0.3, 'triangle', 0.1); tone(1175, 1175, 0.3, 0.3, 'triangle', 0.2);
  }
  if (m.drop >= 0 && LEGENDS[m.drop]) { announce(`Legendärer Gegenstand gefunden: ${LEGENDS[m.drop][0]}`, true); if (legend < 0) { legend = m.drop; localStorage.setItem('kf-legend', legend); drawProfile(); } }
}
// ---- caught cheaters: the server strips their weapons, everybody hears and sees it
function honk() { tone(470, 300, 0.2, 0.35, 'sawtooth'); tone(700, 450, 0.2, 0.2, 'square'); }
function confetti(pos) { for (const c of [0xff5fa2, 0xffd84a, 0x5ee0d0, 0x7aa8ff, 0xff7a59]) addSparks(pos, c, 3, 3); }
const SHAME = ['Ich habe geschummelt. Es tut mir leid.', 'Ohne Hilfsprogramm treffe ich leider nichts.', 'Bitte nicht lachen, ich bin nur ein Clown.', 'Meine Waffe verschießt Konfetti. Verdient.', 'Mama hat gesagt, Schummeln lohnt sich nicht.', 'Hup hup!'];
const clownGeo = { nose: new THREE.SphereGeometry(0.13, 12, 10), hair: new THREE.SphereGeometry(0.17, 10, 8), beam: new THREE.CylinderGeometry(0.25, 0.25, 60, 8, 1, true) };
function clownSign() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d'); g.font = '900 58px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 10; g.strokeStyle = '#000'; g.strokeText('🤡 SCHUMMLER', 256, 68);
  g.fillStyle = '#ff3d8b'; g.fillText('🤡 SCHUMMLER', 256, 68);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
}
let clownSignMat = null;
function dressClown(f) { // red nose, rainbow wig, a sign and a beam of light everybody sees through walls
  const g = f.mesh && f.mesh.group;
  if (!g || g.userData.clown) return;
  const kit = (g.userData.clown = new THREE.Group());
  const hy = f.mesh.fig ? figures.headY : 1.63, hr = f.mesh.fig ? figures.headR : 0.26;
  const nose = new THREE.Mesh(clownGeo.nose, new THREE.MeshBasicMaterial({ color: 0xff1030 })); nose.position.set(0, hy - 0.05, -hr - 0.03);
  kit.add(nose);
  [0xff5fa2, 0xffd84a, 0x5ee0d0, 0x7aa8ff, 0xff7a59, 0xb06bff].forEach((c, i) => { const a = i / 6 * Math.PI * 2, h = new THREE.Mesh(clownGeo.hair, new THREE.MeshBasicMaterial({ color: c })); h.position.set(Math.cos(a) * hr, hy + hr * 1.1 + (i % 2) * 0.08, Math.sin(a) * hr + 0.04); kit.add(h); });
  const sign = new THREE.Sprite((clownSignMat ||= clownSign())); sign.scale.set(4.4, 1.1, 1); sign.position.y = 3.3; sign.renderOrder = 20;
  const beam = new THREE.Mesh(clownGeo.beam, new THREE.MeshBasicMaterial({ color: 0xff3d8b, transparent: true, opacity: 0.35, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false })); beam.position.y = 33; beam.renderOrder = 19;
  kit.add(sign, beam);
  g.add(kit);
}
function updateClowns(dt) { // clowns cannot hide: always on the radar, honking, wobbling
  for (const id of net.clowns || []) { const f = fighterById(id); if (f && !f.clown) { f.clown = true; f.look = f.lookKey = null; refreshLooks(); } } // caught before we knew them
  for (const f of fighters) {
    if (!f.clown || !f.active || f === player) continue;
    dressClown(f);
    f.radarT = 2.5;
    const kit = f.mesh.group.userData.clown;
    if (kit) { kit.rotation.y = Math.sin(now * 5) * 0.25; kit.children[kit.children.length - 2].scale.setScalar(1 + Math.sin(now * 7) * 0.08).multiply(_a.set(4.4, 1.1, 1)); }
    if ((f.honkT = (f.honkT || 0) - dt) <= 0 && f.alive) { f.honkT = rand(2.5, 4.5); const sp = spatial(f.pos.x, f.pos.z, 70); if (sp.vol > 0.03) { tone(470, 300, 0.2, 0.3 * sp.vol, 'sawtooth'); tone(700, 450, 0.2, 0.18 * sp.vol, 'square'); } }
  }
}
function setClown(id, why) {
  if (id === net.myId) { if (!net.clown) { announce(`Schummelei erkannt${why ? ' (' + why + ')' : ''} – du bist jetzt 12 Stunden der Clown: Konfetti statt Kugeln, 500 Punkte Abzug`, true); $('clownbar').style.display = 'block'; } net.clown = true; }
  (net.clowns ||= []).includes(id) || net.clowns.push(id);
  const f = fighterById(id);
  if (!f || f.clown) return;
  f.clown = true; f.look = f.lookKey = null;
  refreshLooks();
  if (f !== player) { announce(`🤡 ${f.name} wurde beim Schummeln erwischt${why ? ' (' + why + ')' : ''} – Clown-Jagd bringt doppelte Punkte`, true); honk(); }
}
const killKind = { v: '', kind: '', t: 0 }; // what the local player last hit somebody with (for the kill banner)
function resetStats() { stat.shots = stat.hits = stat.streak = stat.bestStreak = 0; multi = 0; lastKillT = -99; for (const f of fighters) { f.spree = f.multiN = 0; f.multiT = -99; } }
function announce(text, urgent = false) {
  $('announce').textContent = text;
  $('announce').classList.toggle('urgent', urgent);
  announceT = 2.6;
}
function banner(title, big, sub) {
  $('bannertitle').textContent = title; $('bannerbig').textContent = big; $('bannersub').textContent = sub;
  bannerT = 2.2;
  const b = $('banner');
  b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
}
function damageNumber(dmg, head) {
  const el = document.createElement('span');
  el.textContent = Math.round(dmg);
  if (head) el.className = 'head';
  el.style.left = rand(18, 44) + 'px'; el.style.top = rand(-48, -26) + 'px';
  $('dmgnums').append(el);
  setTimeout(() => el.remove(), 650);
}

// ---------------------------------------------------------------- weapons + viewmodel
const WEAPONS = [
  { name: 'VK-7 Sturmgewehr', short: 'VK-7', mag: 30, move: 1, dmg: 19, headMult: 1.7, rpm: 620, auto: true, spread: 0.014, adsSpread: 0.003, recoil: 0.011, reload: 1.5, adsFov: 58, pellets: 1, pitch: 1 },
  { name: 'Longbow Präzisionsgewehr', short: 'Longbow', mag: 5, move: 0.9, dmg: 85, headMult: 3.2, rpm: 48, auto: false, spread: 0.07, adsSpread: 0, recoil: 0.05, reload: 2.6, adsFov: 22, pellets: 1, scope: true, pitch: 0.65 },
  { name: 'Brecher Schrotflinte', short: 'Brecher', mag: 6, move: 0.95, dmg: 13, headMult: 1.5, rpm: 78, auto: false, spread: 0.075, adsSpread: 0.06, recoil: 0.055, reload: 2.3, adsFov: 70, pellets: 9, falloff: true, pitch: 0.8 },
  { name: 'Wurfmesser · Rechtsklick wirft', short: 'Messer', mag: 1, move: 1.12, melee: true, reload: 3.2, spread: 0, adsSpread: 0, adsFov: 88 },
  { name: 'Raketenwerfer · schwer', short: 'Rakete', mag: 1, move: 0.76, rocket: true, rpm: 60, auto: false, spread: 0.004, adsSpread: 0, recoil: 0.07, reload: 3.4, adsFov: 62, pellets: 1, pitch: 0.5 },
  { name: 'P9 Pistole', short: 'P9', mag: 12, move: 1.08, dmg: 28, headMult: 1.8, rpm: 340, auto: false, spread: 0.012, adsSpread: 0.004, recoil: 0.02, reload: 1.2, adsFov: 68, pellets: 1, pitch: 1.3 },
  { name: 'Wespe Maschinenpistole', short: 'Wespe', mag: 32, move: 1.05, dmg: 15, headMult: 1.6, rpm: 820, auto: true, spread: 0.02, adsSpread: 0.008, recoil: 0.008, reload: 1.4, adsFov: 64, pellets: 1, pitch: 1.2 },
  { name: 'Donner Revolver · halten lädt auf', short: 'Donner', mag: 6, move: 1.06, dmg: 40, headMult: 2, rpm: 110, auto: false, spread: 0.018, adsSpread: 0.005, recoil: 0.04, reload: 2.2, adsFov: 66, pellets: 1, pitch: 0.75, charge: 1.1, chargeMult: 2.4 },
];
const ammo = WEAPONS.map((w) => w.mag);
let nades = 2, nadeCd = 0, nadeRegen = 0, vmSlash = 0;
const special = { s: 1, f: 1, sT: 0, fT: 0 }; // smoke (Q) and flash (F): one each, they come back after a while
let charge = 0, reloadDur = 1, switchDur = 0.28, rushT = 0; // revolver charge 0..1
let cur = 0, fireCd = 0, reloadT = 0, switchT = 0, ads = 0, vmKick = 0, flashT = 0, bobT = 0;
let vignette = 0, dmgDirT = 0, dmgDirAngle = 0, hitT = 0;

const vmRoot = new THREE.Group();
vmScene.add(vmRoot);
// ---- first-person weapon models: built from boxes and cylinders, merged per material; magazine and bolt can move
const GUN_MAT = {};
for (const [k, color, rough, metal, emit] of [['st', 0x23262e, 0.5, 0.5], ['gm', 0x343a46, 0.55, 0.4], ['po', 0x17191e, 0.85, 0.02], ['wd', 0x7a4e2c, 0.7, 0], ['ol', 0x435140, 0.75, 0.05],
  ['sv', 0xaab2be, 0.38, 0.7], ['br', 0xc09a44, 0.4, 0.7], ['gl', 0x12325a, 0.1, 0.9], ['ac', 0xff7a59, 0.5, 0.1, 0.35], ['mt', 0x5ee0d0, 0.5, 0.1, 0.45], ['gv', 0x15171c, 0.95, 0], ['sl', 0x353f2e, 0.95, 0]]) {
  GUN_MAT[k] = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, emissive: emit ? color : 0x000000, emissiveIntensity: emit || 0, envMapIntensity: 0.5 });
}
const B = (w, h, d, x, y, z, m, rx = 0, rz = 0) => ({ m, geo: () => { const g = new THREE.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); return g.translate(x, y, z); } });
const C = (r, len, x, y, z, m, r2 = r) => ({ m, geo: () => new THREE.CylinderGeometry(r2, r, len, 14).rotateX(Math.PI / 2).translate(x, y, z) }); // along the barrel axis; r2 = radius at the muzzle end
const row = (n, z0, dz, fn) => Array.from({ length: n }, (_, i) => fn(z0 + i * dz));
function gunPart(parent, parts) { // one mesh per material
  const by = {};
  for (const p of parts) (by[p.m] ||= []).push(p.geo());
  for (const m in by) parent.add(new THREE.Mesh(mergeGeometries(by[m]), GUN_MAT[m]));
}
const hand = (x, y, z) => [B(0.06, 0.07, 0.085, x, y, z, 'gv'), B(0.035, 0.025, 0.07, x, y + 0.04, z - 0.03, 'gv')];
const sleeveR = (x, y, z) => [B(0.062, 0.062, 0.34, x + 0.04, y - 0.09, z + 0.19, 'sl', -0.28)];
const sleeveL = (x, y, z) => [B(0.055, 0.055, 0.24, x - 0.05, y - 0.13, z + 0.07, 'sl', -0.95)];
const GUN_SPECS = [
  { // 0 · VK-7 assault rifle
    ads: [0, -0.089, -0.34], muzzle: [0.006, -0.71], bolt: 0.035,
    body: [B(0.056, 0.078, 0.38, 0, 0, -0.02, 'gm'), B(0.034, 0.016, 0.36, 0, 0.046, -0.04, 'st'), ...row(9, -0.2, 0.04, (z) => B(0.036, 0.007, 0.014, 0, 0.057, z, 'st')),
      B(0.062, 0.062, 0.25, 0, -0.002, -0.33, 'po'), B(0.064, 0.012, 0.17, 0, 0.014, -0.33, 'ac'), ...row(4, -0.41, 0.05, (z) => B(0.066, 0.02, 0.018, 0, -0.012, z, 'st')),
      C(0.012, 0.27, 0, 0.006, -0.55, 'st'), C(0.02, 0.07, 0, 0.006, -0.675, 'st'), B(0.03, 0.03, 0.034, 0, 0.03, -0.47, 'st'),
      B(0.008, 0.036, 0.008, 0, 0.071, -0.43, 'st'), B(0.009, 0.03, 0.02, 0.012, 0.07, 0.1, 'st'), B(0.009, 0.03, 0.02, -0.012, 0.07, 0.1, 'st'), B(0.034, 0.012, 0.022, 0, 0.058, 0.1, 'st'),
      B(0.042, 0.115, 0.052, 0, -0.09, 0.11, 'po', 0.25), B(0.01, 0.008, 0.085, 0, -0.046, 0.03, 'st'), B(0.006, 0.03, 0.008, 0, -0.03, 0.05, 'st'),
      B(0.046, 0.066, 0.2, 0, -0.005, 0.27, 'po'), B(0.052, 0.094, 0.022, 0, -0.01, 0.38, 'po'), B(0.036, 0.022, 0.14, 0, 0.036, 0.25, 'po'), B(0.058, 0.013, 0.1, 0, 0.021, 0.1, 'ac'),
      B(0.004, 0.026, 0.065, 0.03, 0.014, 0, 'st')],
    mag: [B(0.04, 0.165, 0.066, 0, -0.115, -0.07, 'po', -0.16), B(0.045, 0.014, 0.072, 0, -0.197, -0.083, 'ac', -0.16)],
    boltParts: [B(0.022, 0.013, 0.032, 0.036, 0.02, -0.05, 'sv')],
    hands: [...hand(0.004, -0.115, 0.125), ...sleeveR(0.004, -0.115, 0.125), ...hand(-0.002, -0.06, -0.3), ...sleeveL(-0.002, -0.06, -0.3)],
  },
  { // 1 · Longbow precision rifle
    ads: [0, -0.12, -0.36], muzzle: [0.01, -0.9], bolt: 0.075,
    body: [B(0.05, 0.07, 0.42, 0, 0, 0, 'gm'), C(0.011, 0.66, 0, 0.01, -0.53, 'st'), B(0.032, 0.032, 0.075, 0, 0.01, -0.87, 'st'), ...row(3, -0.895, 0.022, (z) => B(0.036, 0.008, 0.008, 0, 0.01, z, 'po')),
      B(0.056, 0.05, 0.32, 0, -0.012, -0.3, 'ol'), B(0.012, 0.012, 0.2, 0.022, -0.045, -0.37, 'st'), B(0.012, 0.012, 0.2, -0.022, -0.045, -0.37, 'st'),
      C(0.026, 0.3, 0, 0.092, -0.03, 'st'), C(0.03, 0.075, 0, 0.092, -0.21, 'st', 0.037), C(0.026, 0.065, 0, 0.092, 0.15, 'st', 0.033), C(0.034, 0.004, 0, 0.092, -0.249, 'gl'), C(0.03, 0.004, 0, 0.092, 0.184, 'gl'),
      B(0.024, 0.03, 0.024, 0, 0.128, -0.03, 'st'), B(0.03, 0.024, 0.024, 0.034, 0.092, -0.03, 'st'), B(0.014, 0.05, 0.022, 0, 0.055, -0.12, 'st'), B(0.014, 0.05, 0.022, 0, 0.055, 0.07, 'st'),
      B(0.05, 0.082, 0.3, 0, -0.022, 0.34, 'ol'), B(0.04, 0.03, 0.16, 0, 0.036, 0.31, 'po'), B(0.056, 0.1, 0.022, 0, -0.022, 0.5, 'po'), B(0.042, 0.105, 0.05, 0, -0.088, 0.14, 'ol', 0.3),
      B(0.01, 0.008, 0.08, 0, -0.042, 0.05, 'st'), B(0.006, 0.028, 0.008, 0, -0.028, 0.07, 'st'), B(0.052, 0.012, 0.12, 0, 0.02, 0.2, 'mt')],
    mag: [B(0.04, 0.072, 0.092, 0, -0.068, -0.03, 'po'), B(0.044, 0.012, 0.096, 0, -0.106, -0.03, 'mt')],
    boltParts: [B(0.05, 0.013, 0.013, 0.046, 0.03, 0.1, 'sv'), B(0.02, 0.02, 0.02, 0.078, 0.026, 0.1, 'sv')],
    hands: [...hand(0.004, -0.112, 0.155), ...sleeveR(0.004, -0.112, 0.155), ...hand(-0.002, -0.07, -0.28), ...sleeveL(-0.002, -0.07, -0.28)],
  },
  { // 2 · Brecher shotgun
    ads: [0, -0.064, -0.36], muzzle: [0.022, -0.63], bolt: 0.09,
    body: [B(0.06, 0.088, 0.3, 0, 0, 0.02, 'gm'), C(0.019, 0.5, 0, 0.022, -0.37, 'st'), C(0.016, 0.42, 0, -0.018, -0.33, 'st'), C(0.019, 0.02, 0, -0.018, -0.545, 'sv'),
      B(0.012, 0.006, 0.5, 0, 0.045, -0.37, 'st'), B(0.008, 0.013, 0.008, 0, 0.054, -0.61, 'br'), B(0.022, 0.04, 0.03, 0, 0.002, -0.56, 'st'),
      B(0.05, 0.082, 0.26, 0, -0.026, 0.31, 'wd'), B(0.056, 0.104, 0.022, 0, -0.03, 0.45, 'po'), B(0.042, 0.095, 0.062, 0, -0.072, 0.16, 'wd', 0.5),
      B(0.01, 0.008, 0.085, 0, -0.05, 0.05, 'st'), B(0.006, 0.03, 0.008, 0, -0.034, 0.07, 'st'), B(0.004, 0.03, 0.08, 0.031, 0.01, 0.02, 'st'),
      ...row(3, -0.04, 0.03, (z) => B(0.016, 0.052, 0.016, 0.04, 0.0, z, 'ac')), ...row(3, -0.04, 0.03, (z) => B(0.018, 0.012, 0.018, 0.04, -0.03, z, 'br')), B(0.006, 0.07, 0.1, 0.034, 0, -0.01, 'po')],
    boltParts: [B(0.066, 0.058, 0.17, 0, -0.02, -0.3, 'wd'), ...row(5, -0.36, 0.03, (z) => B(0.068, 0.062, 0.008, 0, -0.02, z, 'po'))], // the pump
    hands: [...hand(0.004, -0.115, 0.17), ...sleeveR(0.004, -0.115, 0.17)], pumpHand: [...hand(-0.002, -0.075, -0.3), ...sleeveL(-0.002, -0.075, -0.3)],
  },
  { // 3 · throwing knife
    ads: [0.22, -0.2, -0.45], muzzle: [0, 0], bolt: 0,
    body: [B(0.006, 0.046, 0.19, 0, 0.012, -0.19, 'sv'), B(0.006, 0.03, 0.07, 0, 0.004, -0.31, 'sv', -0.12), B(0.008, 0.008, 0.15, 0, 0.022, -0.19, 'st'), B(0.004, 0.012, 0.2, 0, -0.012, -0.2, 'gl'),
      B(0.074, 0.022, 0.022, 0, 0, -0.085, 'st'), B(0.028, 0.042, 0.12, 0, 0, -0.02, 'po'), ...row(4, -0.06, 0.026, (z) => B(0.031, 0.045, 0.008, 0, 0, z, 'ac')), B(0.032, 0.048, 0.022, 0, 0, 0.048, 'st')],
    hands: [...hand(0.004, -0.02, -0.02), ...sleeveR(0.004, -0.02, -0.02)],
  },
  { // 4 · rocket launcher
    ads: [-0.078, -0.118, -0.3], muzzle: [0.02, -0.63], bolt: 0,
    body: [C(0.062, 0.92, 0, 0.02, -0.05, 'ol'), C(0.066, 0.1, 0, 0.02, -0.53, 'st', 0.082), C(0.09, 0.15, 0, 0.02, 0.46, 'st', 0.066), ...row(2, -0.36, 0.52, (z) => C(0.066, 0.03, 0, 0.02, z, 'ac')),
      B(0.042, 0.075, 0.13, 0.078, 0.1, -0.1, 'st'), C(0.016, 0.004, 0.078, 0.108, -0.166, 'gl'), B(0.02, 0.05, 0.03, 0.06, 0.06, -0.1, 'st'),
      B(0.042, 0.115, 0.052, 0, -0.1, -0.12, 'po', 0.22), B(0.036, 0.095, 0.042, 0, -0.092, -0.32, 'po', 0.1), B(0.01, 0.008, 0.09, 0, -0.058, -0.2, 'st'),
      B(0.11, 0.03, 0.17, 0, -0.056, 0.21, 'po'), B(0.016, 0.012, 0.6, 0, 0.088, -0.05, 'st')],
    mag: [C(0.04, 0.11, 0, 0.02, -0.58, 'ac', 0.012), C(0.044, 0.02, 0, 0.02, -0.525, 'sv')], // the loaded rocket peeking out
    hands: [...hand(0.004, -0.125, -0.105), ...sleeveR(0.004, -0.125, -0.105), ...hand(-0.002, -0.118, -0.31), ...sleeveL(-0.002, -0.118, -0.31)],
  },
  { // 5 · P9 pistol
    ads: [0, -0.073, -0.34], muzzle: [0.036, -0.22], bolt: 0.04,
    body: [B(0.03, 0.03, 0.17, 0, 0, -0.09, 'po'), B(0.034, 0.115, 0.052, 0, -0.064, -0.02, 'po', 0.2), ...row(4, -0.1, 0.02, (z) => B(0.036, 0.008, 0.03, 0, z, -0.012 - (z + 0.1) * 0.2, 'st')),
      B(0.01, 0.008, 0.07, 0, -0.022, -0.085, 'po'), B(0.006, 0.026, 0.008, 0, -0.012, -0.07, 'st'), B(0.036, 0.012, 0.056, 0, -0.124, -0.008, 'ac'), B(0.014, 0.012, 0.03, 0, -0.012, -0.16, 'po')],
    boltParts: [B(0.033, 0.04, 0.2, 0, 0.035, -0.1, 'gm'), ...row(5, -0.03, 0.012, (z) => B(0.035, 0.03, 0.005, 0, 0.035, z, 'st')), B(0.008, 0.012, 0.008, 0, 0.06, -0.19, 'sv'), B(0.022, 0.012, 0.008, 0, 0.06, -0.012, 'st'), C(0.008, 0.02, 0, 0.036, -0.205, 'st'), B(0.004, 0.018, 0.05, 0.016, 0.04, -0.1, 'st')],
    hands: [...hand(0.004, -0.07, -0.02), ...sleeveR(0.004, -0.07, -0.02), B(0.05, 0.06, 0.07, -0.03, -0.085, -0.025, 'gv'), ...sleeveL(-0.03, -0.09, 0.0)],
  },
  { // 6 · Wespe submachine gun
    ads: [0, -0.093, -0.34], muzzle: [0.005, -0.38], bolt: 0.03,
    body: [B(0.05, 0.072, 0.29, 0, 0, -0.03, 'gm'), C(0.022, 0.15, 0, 0.005, -0.25, 'st'), ...row(4, -0.3, 0.03, (z) => B(0.048, 0.012, 0.012, 0, 0.005, z, 'po')), C(0.01, 0.06, 0, 0.005, -0.35, 'st'),
      B(0.03, 0.014, 0.2, 0, 0.043, -0.04, 'st'), B(0.032, 0.02, 0.05, 0, 0.06, -0.02, 'st'), B(0.036, 0.04, 0.006, 0, 0.09, -0.02, 'st'), B(0.026, 0.03, 0.004, 0, 0.09, -0.02, 'mt'),
      B(0.04, 0.105, 0.052, 0, -0.088, 0.08, 'po', 0.25), B(0.01, 0.008, 0.08, 0, -0.045, 0.01, 'st'), B(0.006, 0.028, 0.008, 0, -0.03, 0.03, 'st'),
      B(0.008, 0.008, 0.23, 0.026, 0.02, 0.225, 'st'), B(0.008, 0.008, 0.23, -0.026, 0.02, 0.225, 'st'), B(0.064, 0.075, 0.014, 0, 0.0, 0.345, 'po'), B(0.052, 0.012, 0.1, 0, 0.02, 0.05, 'mt')],
    mag: [B(0.03, 0.21, 0.046, 0, -0.142, -0.09, 'po'), B(0.034, 0.012, 0.05, 0, -0.25, -0.09, 'mt')],
    boltParts: [B(0.02, 0.012, 0.03, 0.033, 0.018, -0.08, 'sv')],
    hands: [...hand(0.004, -0.11, 0.095), ...sleeveR(0.004, -0.11, 0.095), ...hand(-0.002, -0.115, -0.09), ...sleeveL(-0.002, -0.115, -0.09)],
  },
  { // 7 · Donner revolver: the cylinder turns and the hammer comes back while it is wound up
    ads: [0, -0.096, -0.34], muzzle: [0.045, -0.33], bolt: 0.022, cyl: [0, 0.036, -0.075],
    body: [B(0.028, 0.014, 0.12, 0, -0.004, -0.075, 'gm'), B(0.022, 0.012, 0.13, 0, 0.078, -0.075, 'gm'), B(0.03, 0.09, 0.03, 0, 0.036, 0.0, 'gm'), B(0.03, 0.09, 0.022, 0, 0.036, -0.135, 'gm'),
      C(0.014, 0.19, 0, 0.046, -0.235, 'st'), B(0.016, 0.022, 0.17, 0, 0.022, -0.225, 'st'), B(0.006, 0.016, 0.014, 0, 0.068, -0.32, 'ac'), C(0.016, 0.012, 0, 0.046, -0.325, 'sv'),
      B(0.007, 0.012, 0.01, 0.009, 0.09, -0.015, 'st'), B(0.007, 0.012, 0.01, -0.009, 0.09, -0.015, 'st'),
      B(0.034, 0.12, 0.05, 0, -0.07, 0.022, 'wd', 0.32), B(0.036, 0.014, 0.05, 0, -0.128, 0.042, 'br', 0.32), B(0.01, 0.008, 0.07, 0, -0.034, -0.07, 'st'), B(0.006, 0.026, 0.008, 0, -0.022, -0.05, 'st')],
    mag: [C(0.031, 0.075, 0, 0, 0, 'sv'), ...Array.from({ length: 6 }, (_, i) => B(0.01, 0.01, 0.05, Math.cos(i * Math.PI / 3) * 0.03, Math.sin(i * Math.PI / 3) * 0.03, -0.01, 'st')), C(0.008, 0.08, 0, 0, 0, 'br')],
    boltParts: [B(0.01, 0.03, 0.012, 0, 0.088, 0.012, 'st', -0.4), B(0.014, 0.008, 0.016, 0, 0.104, 0.02, 'st')],
    hands: [...hand(0.004, -0.075, 0.02), ...sleeveR(0.004, -0.075, 0.02), B(0.05, 0.06, 0.07, -0.03, -0.09, 0.015, 'gv'), ...sleeveL(-0.03, -0.095, 0.04)],
  },
];
const guns = GUN_SPECS.map((spec) => {
  const g = new THREE.Group();
  gunPart(g, [...spec.body, ...spec.hands]);
  for (const key of ['mag', 'boltParts']) {
    if (!spec[key]) continue;
    const sub = new THREE.Group();
    gunPart(sub, key === 'boltParts' && spec.pumpHand ? [...spec.boltParts, ...spec.pumpHand] : spec[key]);
    g.add(sub);
    g.userData[key === 'mag' ? 'mag' : 'bolt'] = sub;
  }
  vmRoot.add(g);
  return g;
});
const BIG_ROCKET = { r: 5.5, dmg: 150, veh: 230 };
// muzzle flash: a few glowing planes at random angles instead of a cube
const flashTex = makeTexture(64, (g, n) => {
  const grad = g.createRadialGradient(n / 2, n / 2, 1, n / 2, n / 2, n / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.3, 'rgba(255,225,150,0.85)'); grad.addColorStop(1, 'rgba(255,160,60,0)');
  g.clearRect(0, 0, n, n); g.fillStyle = grad; g.fillRect(0, 0, n, n);
});
const flash = new THREE.Group();
{
  const m = new THREE.MeshBasicMaterial({ map: flashTex, color: new THREE.Color(2.6, 2.1, 1.3), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  for (const [w, h, ry, rz] of [[0.34, 0.11, Math.PI / 2, 0], [0.34, 0.11, Math.PI / 2, Math.PI / 2], [0.2, 0.2, 0, 0], [0.26, 0.07, Math.PI / 2, Math.PI / 4]]) {
    const q = new THREE.Mesh(new THREE.PlaneGeometry(w, h).rotateZ(rz).rotateY(ry), m);
    if (ry) q.position.z = -0.1;
    flash.add(q);
  }
}
flash.visible = false;
vmRoot.add(flash);

function selectWeapon(i) {
  if (i === cur || !player.alive) return;
  cur = i; switchT = switchDur = tal(1, 2) ? 0.18 : 0.28; reloadT = 0; charge = 0; input.fresh = false;
  tone(500, 300, 0.05, 0.12, 'square');
  refreshWeaponHud();
}
function startReload() {
  const w = WEAPONS[cur];
  if (w.melee || reloadT > 0 || ammo[cur] >= w.mag || !player.alive) return;
  if (tac() && mags[cur] <= 0) { if (ammo[cur] === 0 && fireCd <= 0) { tone(900, 700, 0.03, 0.12, 'square'); fireCd = 0.3; } return; } // nothing left to load
  reloadT = reloadDur = w.reload * reloadK(); charge = 0;
  tone(320, 200, 0.04, 0.18, 'square'); tone(260, 420, 0.05, 0.18, 'square', reloadDur - 0.2);
}
function fireRocket(w) {
  endProtection(player);
  ammo[cur]--; fireCd = 60 / w.rpm; input.fresh = false; stat.shots++;
  _d.set(0, 0, -1).applyQuaternion(camera.quaternion);
  const muzzle = _a.set(0.2 * (1 - ads), -0.12, -0.9).applyQuaternion(camera.quaternion).add(camera.position).clone();
  launch('r', muzzle, _d.clone().multiplyScalar(52));
  muzzleLight(muzzle, true);
  dustBurst(camera.position.x - _d.x * 0.8, camera.position.y - 0.2, camera.position.z - _d.z * 0.8, 5, 0.3, 1.1, 0x9a9a9a, 0.4, 0.9); // back blast
  recoilPitch += w.recoil * recoilK(); vmKick = 1; flashT = 0.06;
  noiseBurst(0.5, 1400, 300, 0.5); tone(140, 60, 0.3, 0.3, 'sawtooth');
  startReload();
}
function playerShoot(w) {
  if (w.rocket) return fireRocket(w);
  endProtection(player);
  ammo[cur]--;
  fireCd = 60 / w.rpm;
  input.fresh = false;
  const moving = Math.hypot(player.vel.x, player.vel.z) > 2.5;
  const ck = w.charge ? charge : 0; // how far the revolver is wound up
  const spread = (lerp(w.spread, w.adsSpread, ads) + (moving && !tal(0, 3) ? 0.008 * (1 - ads * 0.6) : 0) + (player.onGround ? 0 : 0.02)) * (hasItem(player, 1) ? 0.5 : 1) * (tal(0, 1) ? 0.85 : 1) * (leg(0) ? 0.75 : 1) * (1 - ck * 0.6);
  const quiet = hasItem(player, 2) && w.pellets === 1; // no silencer for the shotgun
  const muzzle = _a.set(0.2 * (1 - ads), -0.14, -0.7).applyQuaternion(camera.quaternion).add(camera.position).clone();
  let hitAny = false, headAny = false, totalDmg = 0;
  stat.shots++;
  for (let p = 0; p < w.pellets; p++) {
    const sx = (Math.random() + Math.random() + Math.random() - 1.5) / 1.5 * spread;
    const sy = (Math.random() + Math.random() + Math.random() - 1.5) / 1.5 * spread;
    _d.set(sx, sy, -1).normalize().applyQuaternion(camera.quaternion);
    let best = rayWorld(camera.position, _d), victim = null, zone = 1; // zone: 0 head, 1 torso, 2 legs
    const wallBox = rayHitBox;
    for (const b of fighters) {
      if (b === player || !b.alive || !b.active || b.inVeh) continue;
      const k = b.crouch ? CROUCH_K : 1; // a crouched target is a smaller target
      const th = rayBox(camera.position, _d, b.pos.x - 0.23, b.pos.y + 1.45 * k, b.pos.z - 0.23, b.pos.x + 0.23, b.pos.y + 1.92 * k, b.pos.z + 0.23);
      const tt = rayBox(camera.position, _d, b.pos.x - 0.38, b.pos.y + 0.75 * k, b.pos.z - 0.38, b.pos.x + 0.38, b.pos.y + 1.45 * k, b.pos.z + 0.38);
      const tl = rayBox(camera.position, _d, b.pos.x - 0.3, b.pos.y, b.pos.z - 0.3, b.pos.x + 0.3, b.pos.y + 0.75 * k, b.pos.z + 0.3);
      const t = Math.min(th, tt, tl);
      if (t < best) { best = t; victim = b; zone = th <= t ? 0 : tt <= t ? 1 : 2; }
    }
    let hitV = null;
    for (const v of vehicles) { if (!v.alive) continue; const t = vehBox(camera.position, _d, v); if (t < best) { best = t; hitV = v; victim = null; } }
    const head = victim !== null && zone === 0;
    const end = _b.copy(camera.position).addScaledVector(_d, Math.min(best, 220));
    if (net.clown) confetti(end);
    else if (w.scope) addTracer(muzzle, end, 0xbfe8ff, 0.9, 0.035); else if (ck > 0.6) addTracer(muzzle, end, 0xffb070, 0.5, 0.03); else addTracer(muzzle, end); // the long rifle leaves a lingering trail
    if (p === 0 && !quiet) player.shotT = now; // bots hear it
    if (p === 0 && mode !== 'solo') {
      const m = { t: 'shot', id: player.id, w: cur, q: quiet ? 1 : 0, a: muzzle.toArray().map(r2), b: end.toArray().map(r2) };
      if (mode === 'host') broadcast(m); else sendHost(m);
    }
    if (hitV) { // bullets only hurt planes; on a tank they just spark off the armour
      addSparks(end, 0xffd9a0, 5, 2);
      if (hitV.kind === 'tank') { if (p === 0) tone(2100, 1500, 0.05, 0.12, 'triangle'); } else { vehHit(hitV, w.dmg * 0.6); hitAny = true; totalDmg += w.dmg * 0.6; }
    }
    else if (victim && (immune(victim) || net.clown)) addSparks(end, 0x5ee0d0, 4, 2); // shielded or team mate: no damage
    else if (victim) {
      let dmg = w.dmg * (zone === 0 ? w.headMult : zone === 2 ? 0.55 : 1) * (w.charge ? lerp(1, w.chargeMult, ck) : 1); // head hurts most, legs least
      if (w.falloff) dmg *= clamp(1 - (best - 8) / 26, 0.25, 1);
      addSparks(end, victim.color, 4);
      if (mode === 'client') { sendHost({ t: 'hit', v: victim.id, dmg: r2(dmg), head, z: zone }); noteHit(victim, dmg); }
      else damage(victim, player, dmg, head, zone);
      hitAny = true; headAny = headAny || head; totalDmg += dmg;
    } else if (best < 220) { addSparks(end, 0xffd9a0, 3); addDecal(end, wallBox, rand(0.12, 0.2)); hitBox(wallBox, w.falloff ? w.dmg * 0.7 : w.dmg); }
  }
  if (hitAny) {
    stat.hits++;
    damageNumber(totalDmg, headAny);
    hitT = Math.max(hitT, 0.18);
    $('hitmarker').classList.toggle('head', headAny);
    tone(headAny ? 1900 : 1250, headAny ? 1900 : 1250, 0.06, 0.22, 'square');
  }
  recoilPitch += w.recoil * recoilK() * (1 + ck);
  player.yaw += rand(-0.35, 0.35) * w.recoil * recoilK();
  vmKick = 1; flashT = 0.045;
  flash.rotation.z = Math.random() * 3; flash.scale.setScalar(rand(0.8, 1.25) * (w.pellets > 1 ? 1.5 : w.scope ? 1.4 : cur === 5 ? 0.7 : 1 + ck * 0.6));
  if (net.clown) honk(); else sfxShot(quiet ? 0.18 : 0.55 + ck * 0.25, (quiet ? w.pitch * 1.6 : w.pitch) * (1 - ck * 0.3));
  if (!w.charge) ejectCasing();
  muzzleLight(muzzle, true);
  if (ammo[cur] === 0) startReload();
}
// ---- knife, grenades and other thrown things
const immune = (f) => f.prot || mate(f, player);
function hitFeedback(dmg, head) {
  stat.hits++;
  damageNumber(dmg, head);
  hitT = Math.max(hitT, 0.18);
  $('hitmarker').classList.toggle('head', head);
  tone(1250, 1250, 0.06, 0.22, 'square');
}
function dealDamage(victim, dmg, head, kind) { // the local player hurt somebody (possibly themselves)
  if (net.clown && victim !== player) return;
  victim.flashT = 0.09;
  killKind.v = victim.id; killKind.kind = kind; killKind.t = performance.now();
  if (mode === 'client') { sendHost({ t: 'hit', v: victim.id, dmg: r2(dmg), head }); noteHit(victim, dmg); }
  else damage(victim, player, dmg, head);
}
function slash() {
  endProtection(player);
  fireCd = 0.45; input.fresh = false; vmSlash = 1;
  stat.shots++;
  sfxWhoosh(0.25);
  _d.set(0, 0, -1).applyQuaternion(camera.quaternion);
  let best = Math.min(rayWorld(camera.position, _d), 2.8), victim = null;
  for (const b of fighters) {
    if (b === player || !b.alive || !b.active || b.inVeh) continue;
    const t = rayBox(camera.position, _d, b.pos.x - 0.6, b.pos.y, b.pos.z - 0.6, b.pos.x + 0.6, b.pos.y + 1.95, b.pos.z + 0.6);
    if (t < best) { best = t; victim = b; }
  }
  if (!victim) return;
  addSparks(_b.copy(camera.position).addScaledVector(_d, best), immune(victim) ? 0x5ee0d0 : victim.color, 8, 1.6);
  if (immune(victim)) return;
  hitFeedback(55, false);
  dealDamage(victim, 55, false, 'knife');
}
function launch(kind, p, v) {
  endProtection(player);
  spawnProj(kind, player, p, v, true);
  if (mode === 'solo') return;
  const m = { t: 'proj', k: kind, id: player.id, p: p.toArray().map(r2), v: v.toArray().map(r2) };
  if (mode === 'host') broadcast(m); else sendHost(m);
}
function throwKnife() {
  ammo[cur] = 0; fireCd = 0.3; vmSlash = 1;
  stat.shots++;
  sfxWhoosh(0.32);
  _d.set(0, 0.035, -1).normalize().applyQuaternion(camera.quaternion);
  launch('k', camera.position.clone().addScaledVector(_d, 0.45), _d.clone().multiplyScalar(38).add(_b.set(player.vel.x * 0.3, 0, player.vel.z * 0.3)));
}
function throwSpecial(kind) { // 's' smoke, 'f' flash
  if (!player.alive || special[kind] <= 0 || nadeCd > 0 || state !== 'playing') return;
  special[kind]--; special[kind + 'T'] = 20; nadeCd = 0.7;
  sfxWhoosh(0.2);
  _d.set(0, 0.2, -1).normalize().applyQuaternion(camera.quaternion);
  launch(kind, camera.position.clone().addScaledVector(_d, 0.5), _d.clone().multiplyScalar(19).add(_b.set(player.vel.x * 0.5, 0, player.vel.z * 0.5)));
}
function throwNade() {
  if (!player.alive || nades <= 0 || nadeCd > 0 || state !== 'playing') return;
  if (nades === 2) nadeRegen = 14;
  nades--; nadeCd = 0.7;
  sfxWhoosh(0.2);
  _d.set(0, 0.2, -1).normalize().applyQuaternion(camera.quaternion);
  launch('g', camera.position.clone().addScaledVector(_d, 0.5), _d.clone().multiplyScalar(19).add(_b.set(player.vel.x * 0.5, 0, player.vel.z * 0.5)));
}
const projs = [];
const knifeMats = [new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.7, 2.1) }), mat(0x23263a)];
const nadeMats = [mat(0x2c3a36), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 0.25, 0.15) })];
const smokeLampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.7, 1.8) }), flashLampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 1.4, 1.8) });
const projGeo = { blade: new THREE.BoxGeometry(0.02, 0.07, 0.34), grip: new THREE.BoxGeometry(0.045, 0.06, 0.16), nade: new THREE.IcosahedronGeometry(0.13, 0), lamp: new THREE.BoxGeometry(0.07, 0.07, 0.07) };
function spawnProj(kind, owner, p, v, mine) {
  if (projs.length > 40) return;
  const g = new THREE.Group();
  if (kind === 'k') {
    const blade = new THREE.Mesh(projGeo.blade, knifeMats[0]); blade.position.z = 0.15;
    const grip = new THREE.Mesh(projGeo.grip, knifeMats[1]); grip.position.z = -0.1;
    g.add(blade, grip);
  } else {
    const lamp = new THREE.Mesh(projGeo.lamp, kind === 's' ? smokeLampMat : kind === 'f' ? flashLampMat : nadeMats[1]); lamp.position.y = 0.13;
    g.add(new THREE.Mesh(projGeo.nade, nadeMats[0]), lamp);
  }
  g.position.copy(p);
  scene.add(g);
  projs.push({ kind, owner, mine, mesh: g, pos: p.clone(), vel: v.clone(), life: { k: 5, g: 2.3, s: 1.5, f: 1.4, t: 5, b: 9, r: 6 }[kind], stuck: false, acc: 0, spin: 0, age: 0, tick: 0 });
}
function clearProjs() { for (const p of projs) scene.remove(p.mesh); projs.length = 0; }
const NADE_R = 7.5, NR = 0.14;
function nadeBlocked(q) {
  if (mapKind === 'land' && q.y < groundH(q.x, q.z) + NR) return true;
  for (const b of boxes) if (q.x > b.min.x - NR && q.x < b.max.x + NR && q.y > b.min.y - NR && q.y < b.max.y + NR && q.z > b.min.z - NR && q.z < b.max.z + NR) return true;
  return false;
}
function nadeStep(p, h) { // fixed steps so every machine sees (nearly) the same bounces
  p.vel.y -= 20 * h;
  p.pos.x += p.vel.x * h; if (nadeBlocked(p.pos)) { p.pos.x -= p.vel.x * h; p.vel.x *= -0.45; p.hit = true; }
  p.pos.z += p.vel.z * h; if (nadeBlocked(p.pos)) { p.pos.z -= p.vel.z * h; p.vel.z *= -0.45; p.hit = true; }
  p.pos.y += p.vel.y * h;
  if (nadeBlocked(p.pos)) { p.pos.y -= p.vel.y * h; if (Math.abs(p.vel.y) > 3) p.hit = true; p.vel.y *= -0.38; p.vel.x *= 0.8; p.vel.z *= 0.8; }
}
// explosion: fireball shader, shock ring, sparks, light flash, screen shock wave
const booms = [];
const boomGeo = { ball: new THREE.SphereGeometry(1, 24, 16), ring: new THREE.RingGeometry(0.86, 1, 56) };
const boomLights = [0, 1].map(() => { const l = new THREE.PointLight(0xffa860, 0, 26, 1.6); scene.add(l); return l; });
const shock = { x: 0.5, y: 0.5, t: 1, amp: 0 };
const fireVert = 'varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }';
const fireFrag = `uniform float uLife; varying vec3 vN; varying vec3 vV; varying vec3 vP;
  float hash(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float noise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }
  void main(){
    float n = noise(vP * 3.5 + uLife * 2.5) * 0.65 + noise(vP * 8.0 - uLife * 4.0) * 0.35;
    float core = pow(max(dot(vN, vV), 0.0), 1.4);
    float heat = clamp(core * 1.5 + n * 0.8 - uLife * 1.7, 0.0, 1.0);
    vec3 col = mix(vec3(1.0, 0.22, 0.04), vec3(1.0, 0.85, 0.5), heat) * (1.0 + heat * 3.5);
    gl_FragColor = vec4(col, smoothstep(0.0, 0.3, heat) * (1.0 - uLife * uLife));
  }`;
function explode(pos, owner, mine, big = null) { // big: tank shell or bomb
  const blastR = big ? big.r : NADE_R, blastDmg = big ? big.dmg : 135;
  const sp = spatial(pos.x, pos.z, 75), d3 = camera.position.distanceTo(pos);
  sfxBoom(sp.vol * 0.9, sp.pan);
  camShake = Math.min(1.8, camShake + clamp(1 - d3 / 28, 0, 1) * 1.8);
  const ball = new THREE.Mesh(boomGeo.ball, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uLife: { value: 0 } }, vertexShader: fireVert, fragmentShader: fireFrag }));
  const ring = new THREE.Mesh(boomGeo.ring, new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.5, 0.8), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
  ball.position.copy(pos); ring.position.copy(pos); ring.position.y += 0.06; ring.rotation.x = -Math.PI / 2;
  scene.add(ball, ring);
  const light = boomLights[booms.length % boomLights.length];
  light.position.copy(pos); light.position.y += 0.6;
  booms.push({ ball, ring, light, t: 0 });
  addSparks(pos, 0xffb060, 34, 3, 2.6);
  for (let i = 0; i < 8; i++) addPuff(pos.x + rand(-1, 1), pos.y + rand(0.2, 1.4), pos.z + rand(-1, 1), rand(-1, 1), rand(0.8, 2.2), rand(-1, 1), 1.2, rand(2.6, 4), rand(1.6, 2.8), 0x2a2622, 0.6);
  { const down = rayWorld(_o.copy(pos).setY(pos.y + 0.3), _d.set(0, -1, 0)); if (down < 3) addDecal(_o.setY(_o.y - down), rayHitBox, rand(3, 4), 0x0a0806); }
  _a.copy(pos).project(camera);
  if (_a.z < 1 && Math.abs(_a.x) < 1.4 && Math.abs(_a.y) < 1.4) { shock.x = _a.x * 0.5 + 0.5; shock.y = _a.y * 0.5 + 0.5; shock.t = 0; shock.amp = clamp(1.15 - d3 / 40, 0, 1); }
  if (player.alive && !driving && state === 'playing') { // every blast shoves the player away: fire a rocket at your feet and jump for a rocket jump
    _b.set(player.pos.x, player.pos.y + 0.9, player.pos.z);
    const d = _b.distanceTo(pos);
    if (d < blastR) {
      _o.copy(pos); _o.y += 0.3; _d.copy(_b).sub(_o);
      const len = _d.length() || 1;
      _d.multiplyScalar(1 / len);
      if (rayWorld(_o, _d) >= len - 0.05) {
        const push = 15 * (1 - d / blastR);
        player.vel.x += _d.x * push; player.vel.z += _d.z * push; player.vel.y = Math.max(player.vel.y, 0) + Math.max(_d.y, 0.35) * push;
        player.onGround = false;
      }
    }
  }
  if (!mine) return;
  for (const f of [...fighters]) { // the thrower decides who was caught in the blast (walls give cover)
    if (!f.alive || !f.active || f.inVeh || f.prot || (owner === player && immune(f))) continue;
    _b.set(f.pos.x, f.pos.y + 1.0, f.pos.z);
    const d = _b.distanceTo(pos);
    if (d >= blastR) continue;
    _o.copy(pos); _o.y += 0.3;
    _d.copy(_b).sub(_o);
    const len = _d.length();
    _d.multiplyScalar(1 / len);
    if (rayWorld(_o, _d) < len - 0.05) continue;
    const dmg = blastDmg * (1 - d / blastR) * (f === owner ? 0.3 : 1); // your own blast hurts little, so that rocket jumps pay off
    if (dmg < 3) continue;
    if (owner !== player) { if (!mate(owner, f)) damage(f, owner, dmg, false); continue; } // a bot's rocket (authority only)
    if (f !== player) hitFeedback(dmg, false);
    dealDamage(f, dmg, false, 'nade');
  }
  for (let i = 5; i < boxes.length; i++) { // blast damage to destructible cover
    const b = boxes[i];
    if (!(b.hp > 0) || b.dead) continue;
    const d = Math.hypot(Math.max(b.min.x - pos.x, 0, pos.x - b.max.x), Math.max(b.min.y - pos.y, 0, pos.y - b.max.y), Math.max(b.min.z - pos.z, 0, pos.z - b.max.z));
    if (d < blastR * 0.67) hitBox(i, (big ? 700 : 320) * (1 - d / (blastR * 0.67)));
  }
  for (const v of vehicles) { // vehicles caught in the blast
    if (!v.alive) continue;
    const d = Math.hypot(v.pos.x - pos.x, v.pos.y + 1 - pos.y, v.pos.z - pos.z);
    if (d < blastR + 1.5) vehHitBy(owner, v, (big ? big.veh : 150) * (1 - d / (blastR + 1.5)));
  }
}
function updateBooms(dt) {
  for (let i = booms.length - 1; i >= 0; i--) {
    const b = booms[i];
    b.t += dt;
    const k = Math.min(b.t / 0.6, 1), e = 1 - (1 - k) ** 3;
    b.ball.scale.setScalar(0.5 + e * 4.4);
    b.ball.material.uniforms.uLife.value = k;
    b.ring.scale.setScalar(0.4 + e * NADE_R);
    b.ring.material.opacity = (1 - k) ** 1.5;
    b.light.intensity = 260 * Math.max(0, 1 - b.t / 0.28);
    if (k >= 1) { scene.remove(b.ball, b.ring); b.ball.material.dispose(); b.ring.material.dispose(); b.light.intensity = 0; booms.splice(i, 1); }
  }
  if (shock.t < 1) shock.t = Math.min(1, shock.t + dt / 0.6);
}
function updateProjs(dt) {
  for (let i = projs.length - 1; i >= 0; i--) {
    const p = projs[i];
    p.life -= dt; p.age += dt;
    if (p.kind === 't' || p.kind === 'b' || p.kind === 'r') {
      if (p.life <= 0) { scene.remove(p.mesh); projs.splice(i, 1); continue; }
      p.vel.y -= (p.kind === 't' ? 5 : p.kind === 'r' ? 1.2 : 20) * dt;
      if (p.kind === 'r') addPuff(p.pos.x, p.pos.y, p.pos.z, rand(-0.4, 0.4), rand(0, 0.5), rand(-0.4, 0.4), 0.3, 1.1, 0.9, 0xb0b0b0, 0.5); // smoke trail
      const len = p.vel.length() * dt;
      _d.copy(p.vel).normalize();
      let best = rayWorld(p.pos, _d), direct = null;
      for (const v of vehicles) { if (!v.alive || v.driver === p.owner) continue; const t = vehBox(p.pos, _d, v); if (t < best) { best = t; direct = v; } }
      for (const f of fighters) {
        if (f === p.owner || !f.alive || !f.active || f.inVeh) continue;
        const t = rayBox(p.pos, _d, f.pos.x - 0.42, f.pos.y, f.pos.z - 0.42, f.pos.x + 0.42, f.pos.y + 1.92, f.pos.z + 0.42);
        if (t < best) best = t;
      }
      _a.copy(p.pos);
      p.pos.addScaledVector(_d, Math.min(best, len));
      addTracer(_a, p.pos, 0xffd9a0, 0.3, 0.07);
      p.mesh.position.copy(p.pos);
      if (best <= len) {
        if (p.mine && direct) vehHitBy(p.owner, direct, p.kind === 't' ? 330 : p.kind === 'r' ? 300 : 380);
        explode(p.pos.clone(), p.owner, p.mine, p.kind === 't' ? BIG_SHELL : p.kind === 'r' ? BIG_ROCKET : BIG_BOMB);
        scene.remove(p.mesh); projs.splice(i, 1);
      }
      continue;
    }
    if (p.kind !== 'k') {
      p.hit = false;
      for (p.acc += dt; p.acc >= 1 / 120; p.acc -= 1 / 120) nadeStep(p, 1 / 120);
      if (p.hit && p.age - p.tick > 0.12) { p.tick = p.age; const sp = spatial(p.pos.x, p.pos.z, 30); noiseBurst(sp.vol * 0.25, 1800, 700, 0.05, sp.pan); }
      p.mesh.position.copy(p.pos);
      p.mesh.rotation.x += dt * 9; p.mesh.rotation.z += dt * 6;
      p.mesh.children[1].visible = Math.sin(p.age * p.age * 14) > 0; // blinks faster and faster
      if (p.life <= 0) {
        if (p.kind === 'g') explode(p.pos, p.owner, p.mine); else if (p.kind === 's') smokeCloud(p.pos); else flashBang(p.pos);
        scene.remove(p.mesh); projs.splice(i, 1);
      }
      continue;
    }
    if (p.life <= 0) { scene.remove(p.mesh); projs.splice(i, 1); continue; }
    if (p.stuck) continue;
    p.vel.y -= 11 * dt;
    const len = p.vel.length() * dt;
    _d.copy(p.vel).normalize();
    let best = rayWorld(p.pos, _d), victim = null;
    const wallBox = rayHitBox;
    for (const f of fighters) {
      if (f === p.owner || !f.alive || !f.active || f.inVeh) continue;
      const t = rayBox(p.pos, _d, f.pos.x - 0.42, f.pos.y, f.pos.z - 0.42, f.pos.x + 0.42, f.pos.y + 1.92, f.pos.z + 0.42);
      if (t < best) { best = t; victim = f; }
    }
    _a.copy(p.pos);
    p.pos.addScaledVector(_d, Math.min(best, len));
    addTracer(_a, p.pos, 0xbfd0ff);
    p.mesh.position.copy(p.pos);
    p.mesh.lookAt(_b.copy(p.pos).add(_d));
    if (best > len) { p.mesh.rotateX(p.spin += dt * 32); continue; }
    const sp = spatial(p.pos.x, p.pos.z, 30);
    tone(victim ? 300 : 900, victim ? 120 : 500, 0.07, sp.vol * 0.25, 'triangle');
    if (victim) {
      addSparks(p.pos, victim.color, 10, 1.6);
      scene.remove(p.mesh); projs.splice(i, 1);
      if (p.mine && !immune(victim)) { hitFeedback(100, false); dealDamage(victim, 100, false, 'knife'); }
    } else { p.stuck = true; p.life = 4; addSparks(p.pos, 0xdfe6f5, 5, 1.6); if (p.mine) hitBox(wallBox, 45); }
  }
}
function projFx(m) { // somebody else threw something: show it, the thrower decides about damage
  const owner = fighterById(m.id);
  if (owner && owner !== player) spawnProj(m.k, owner, new V3().fromArray(m.p), new V3().fromArray(m.v), false);
}

function updateWeapon(dt) {
  const w = WEAPONS[cur];
  fireCd -= dt; switchT -= dt; nadeCd -= dt;
  if (!tac()) { // only the arcade game hands out new grenades
    if (nades < 2 && (nadeRegen -= dt * (tal(2, 1) ? 1.4 : 1) * (leg(3) ? 2 : 1)) <= 0) { nades++; nadeRegen = 14; }
    for (const k of ['s', 'f']) if (special[k] < 1 && (special[k + 'T'] -= dt * (tal(2, 2) ? 1.4 : 1)) <= 0) special[k] = 1;
  }
  if (reloadT > 0) { reloadT -= dt; if (reloadT <= 0) { ammo[cur] = w.mag; if (tac() && !w.melee) mags[cur]--; } } // a half-empty magazine is thrown away
  const busy = reloadT > 0 || switchT > 0 || bandT > 0;
  if (w.melee) {
    ads = Math.max(0, ads - dt * 7);
    if (ammo[cur] === 0 && reloadT <= 0) reloadT = reloadDur = w.reload; // a thrown knife comes back on its own
    if (player.alive && !busy && ammo[cur] > 0 && fireCd <= 0) {
      if (input.ads && input.adsFresh) throwKnife();
      else if (input.fire && input.fresh) slash();
    }
    input.adsFresh = false;
    return;
  }
  input.adsFresh = false;
  ads = clamp(ads + (input.ads && !busy && player.alive ? 1 : -1) * dt * (tal(0, 3) ? 10.5 : 7), 0, 1);
  rushT -= dt;
  if (w.charge) { // hold to wind up, let go to fire
    const can = player.alive && !busy && fireCd <= 0;
    if (input.fire && can && ammo[cur] > 0) {
      if (charge === 0) tone(180, 520, w.charge, 0.07, 'sawtooth');
      charge = Math.min(1, charge + dt / (w.charge * (leg(5) ? 0.65 : 1)));
    } else if (input.fire && can && input.fresh) startReload();
    else if (charge > 0) { if (can && ammo[cur] > 0) playerShoot(w); charge = 0; }
    return;
  }
  if (player.alive && input.fire && (w.auto || input.fresh) && fireCd <= 0 && !busy) {
    if (ammo[cur] > 0) playerShoot(w); else startReload();
  }
}
function updateViewmodel(dt) {
  const w = WEAPONS[cur];
  const scoped = w.scope && ads > 0.85;
  vmRoot.visible = player.alive && !scoped && !driving;
  $('scope').style.display = scoped && player.alive ? 'block' : 'none';
  guns.forEach((g, i) => (g.visible = i === cur && !(WEAPONS[i].melee && ammo[i] === 0)));
  vmSlash = Math.max(0, vmSlash - dt * 4);
  const sp = Math.hypot(player.vel.x, player.vel.z);
  if (player.onGround) bobT += dt * sp * 1.6;
  vmKick = Math.max(0, vmKick - dt * 9);
  const bob = (1 - ads * 0.85) * Math.min(sp / 7, 1);
  const spec = GUN_SPECS[cur], sway = Math.sin(uTime.value * 1.3) * 0.0025 * (1 - ads); // a hint of breathing
  let x = lerp(0.24, spec.ads[0], ads) + Math.cos(bobT * 0.5) * 0.008 * bob;
  let y = lerp(-0.23, spec.ads[1], ads) + Math.abs(Math.sin(bobT * 0.5)) * 0.012 * bob - player.vel.y * 0.0025 + sway;
  let z = lerp(-0.6, spec.ads[2], ads) + vmKick * 0.06;
  let rx = vmKick * 0.09, rz = 0;
  if (reloadT > 0) { const k = Math.sin(Math.PI * (1 - reloadT / reloadDur)); y -= k * 0.16; rx -= k * 0.7; rz = k * 0.4; }
  if (charge > 0) { x += rand(-1, 1) * 0.0025 * charge * charge; y += rand(-1, 1) * 0.0025 * charge * charge; rx += charge * 0.05; }
  if (switchT > 0) { const k = switchT / switchDur; y -= k * 0.3; rx -= k * 0.8; }
  if (w.melee) { const k = Math.sin(vmSlash * Math.PI); x -= k * 0.22; z -= k * 0.16; rx -= k * 0.9; rz += k * 0.9; }
  const g = guns[cur];
  g.position.set(x, y, z);
  g.rotation.set(rx, 0, rz);
  const u = g.userData;
  if (u.mag) { // the magazine drops out, a fresh one goes in; the launcher shows its rocket only when loaded
    const k = reloadT > 0 ? 1 - reloadT / reloadDur : -1;
    const out = k < 0 ? 0 : k < 0.15 ? 0 : k < 0.4 ? (k - 0.15) / 0.25 : k < 0.6 ? 1 : k < 0.85 ? 1 - (k - 0.6) / 0.25 : 0;
    if (spec.cyl) { u.mag.position.set(spec.cyl[0] - out * 0.07, spec.cyl[1] - out * 0.02, spec.cyl[2]); u.mag.rotation.z = (charge + (w.mag - ammo[cur])) * Math.PI / 3 + out * 4; }
    else { u.mag.position.y = w.rocket ? 0 : -out * 0.3; u.mag.position.z = w.rocket ? out * 0.12 : 0; }
    u.mag.visible = spec.cyl ? true : w.rocket ? (reloadT > 0 ? k > 0.6 : ammo[cur] > 0) : out < 0.97;
  }
  if (u.bolt) { // slide or charging handle snaps back with every shot; bolt and pump are worked between shots
    const cyc = w.charge ? charge : w.auto || cur === 5 ? vmKick : Math.sin(clamp(fireCd / (60 / w.rpm), 0, 1) * Math.PI);
    u.bolt.position.z = cyc * spec.bolt;
  }
  flashT -= dt;
  flash.visible = flashT > 0;
  flash.position.set(x, y + spec.muzzle[0], z + spec.muzzle[1] - 0.03);
}

// ---------------------------------------------------------------- extra effects
const _dummy = new THREE.Object3D();
// ---- billboard puffs: dust, smoke
const PUFFS = 420;
const puffGeo = new THREE.InstancedBufferGeometry();
{
  const q = new THREE.PlaneGeometry(1, 1);
  puffGeo.index = q.index;
  puffGeo.setAttribute('position', q.getAttribute('position'));
  puffGeo.setAttribute('uv', q.getAttribute('uv'));
}
const puffPos = new Float32Array(PUFFS * 3), puffCol = new Float32Array(PUFFS * 4), puffSize = new Float32Array(PUFFS);
puffGeo.setAttribute('iPos', new THREE.InstancedBufferAttribute(puffPos, 3));
puffGeo.setAttribute('iCol', new THREE.InstancedBufferAttribute(puffCol, 4));
puffGeo.setAttribute('iSize', new THREE.InstancedBufferAttribute(puffSize, 1));
puffGeo.instanceCount = PUFFS;
const puffMesh = new THREE.Mesh(puffGeo, new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, fog: false,
  vertexShader: `attribute vec3 iPos; attribute vec4 iCol; attribute float iSize; varying vec2 vUv; varying vec4 vCol;
    void main(){ vUv = uv; vCol = iCol; vec4 mv = viewMatrix * vec4(iPos, 1.0); mv.xy += position.xy * iSize; gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `varying vec2 vUv; varying vec4 vCol;
    void main(){ float a = smoothstep(1.0, 0.2, length(vUv - 0.5) * 2.0) * vCol.a; if (a < 0.004) discard; gl_FragColor = vec4(vCol.rgb, a); }`,
}));
puffMesh.frustumCulled = false;
puffMesh.renderOrder = 5;
scene.add(puffMesh);
const puffs = Array.from({ length: PUFFS }, () => ({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s0: 1, s1: 1, r: 1, g: 1, b: 1, a: 1 }));
let puffIdx = 0;
function addPuff(x, y, z, vx, vy, vz, s0, s1, life, color, alpha) {
  const p = puffs[puffIdx = (puffIdx + 1) % PUFFS];
  _col.setHex(color);
  Object.assign(p, { life, max: life, x, y, z, vx, vy, vz, s0, s1, r: _col.r, g: _col.g, b: _col.b, a: alpha });
}
function dustBurst(x, y, z, n, spread, size, color = 0xb8a890, alpha = 0.5, life = 1.6) {
  for (let i = 0; i < n; i++) addPuff(x + rand(-spread, spread), y + rand(0, spread * 0.6), z + rand(-spread, spread), rand(-1, 1), rand(0.2, 1), rand(-1, 1), size * 0.4, size * rand(0.9, 1.4), life * rand(0.7, 1.2), color, alpha);
}
function updatePuffs(dt) {
  for (let i = 0; i < PUFFS; i++) {
    const p = puffs[i];
    if (p.life <= 0) { puffSize[i] = 0; continue; }
    p.life -= dt;
    const k = 1 - Math.max(p.life, 0) / p.max, drag = Math.exp(-1.6 * dt);
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    p.vx *= drag; p.vy *= drag; p.vz *= drag;
    puffPos[i * 3] = p.x; puffPos[i * 3 + 1] = p.y; puffPos[i * 3 + 2] = p.z;
    puffSize[i] = p.life > 0 ? lerp(p.s0, p.s1, 1 - (1 - k) * (1 - k)) : 0;
    puffCol[i * 4] = p.r; puffCol[i * 4 + 1] = p.g; puffCol[i * 4 + 2] = p.b;
    puffCol[i * 4 + 3] = p.a * Math.min(1, k * 12) * Math.min(1, (1 - k) * 3.5);
  }
  for (const n of ['iPos', 'iCol', 'iSize']) puffGeo.getAttribute(n).needsUpdate = true;
}
// ---- debris chunks: what is left of walls (and fighters) for a few seconds
const CHUNKS = 150;
const chunkMesh = new THREE.InstancedMesh(unitBox, new THREE.MeshStandardMaterial({ roughness: 0.9 }), CHUNKS);
chunkMesh.frustumCulled = false; chunkMesh.receiveShadow = true;
scene.add(chunkMesh);
const chunks = Array.from({ length: CHUNKS }, () => ({ life: 0, p: new V3(), v: new V3(), rot: new THREE.Euler(), spin: new V3(), s: 0.2 }));
let chunkIdx = 0;
for (let i = 0; i < CHUNKS; i++) { chunkMesh.setMatrixAt(i, _m4.makeScale(0, 0, 0)); chunkMesh.setColorAt(i, _col.setHex(0xffffff)); }
function addChunks(min, max, color, n, speed = 1, size = 0.3) {
  const cx = (min.x + max.x) / 2, cy = (min.y + max.y) / 2, cz = (min.z + max.z) / 2;
  for (let k = 0; k < n; k++) {
    const i = chunkIdx = (chunkIdx + 1) % CHUNKS, c = chunks[i];
    c.p.set(rand(min.x, max.x), rand(min.y, max.y), rand(min.z, max.z));
    c.v.set(c.p.x - cx, 0, c.p.z - cz).normalize().multiplyScalar(rand(0.5, 3.5) * speed); c.v.y = rand(1, 5) * speed + (c.p.y - cy) * 0.5;
    c.spin.set(rand(-8, 8), rand(-8, 8), rand(-8, 8)); c.rot.set(rand(0, 6), rand(0, 6), rand(0, 6));
    c.s = size * rand(0.5, 1.3); c.life = rand(3, 4.5);
    chunkMesh.setColorAt(i, _col.setHex(color).multiplyScalar(rand(0.7, 1.05)));
  }
  chunkMesh.instanceColor.needsUpdate = true;
}
function updateChunks(dt) {
  for (let i = 0; i < CHUNKS; i++) {
    const c = chunks[i];
    if (c.life <= 0) continue;
    c.life -= dt;
    c.v.y -= 18 * dt;
    c.p.addScaledVector(c.v, dt);
    const gy = groundH(c.p.x, c.p.z) + c.s / 2;
    if (c.p.y < gy) { // rest on the ground: bounce a little, then lie still
      c.p.y = gy;
      if (Math.abs(c.v.y) > 1.2) { c.v.y *= -0.35; c.v.x *= 0.6; c.v.z *= 0.6; c.spin.multiplyScalar(0.5); } else { c.v.set(0, 0, 0); c.spin.set(0, 0, 0); }
    }
    c.rot.x += c.spin.x * dt; c.rot.y += c.spin.y * dt; c.rot.z += c.spin.z * dt;
    _dummy.position.copy(c.p); _dummy.rotation.copy(c.rot); _dummy.scale.setScalar(c.life > 0 ? c.s * Math.min(1, c.life * 2) : 0);
    _dummy.updateMatrix();
    chunkMesh.setMatrixAt(i, _dummy.matrix);
  }
  chunkMesh.instanceMatrix.needsUpdate = true;
}
// ---- decals: bullet holes and scorch marks
const DECALS = 200;
const blotTex = makeTexture(64, (g, n) => {
  const grad = g.createRadialGradient(n / 2, n / 2, 2, n / 2, n / 2, n / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.45, 'rgba(255,255,255,0.75)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.clearRect(0, 0, n, n); g.fillStyle = grad; g.fillRect(0, 0, n, n);
});
const decalMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blotTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }), DECALS);
decalMesh.frustumCulled = false;
decalMesh.renderOrder = 1;
scene.add(decalMesh);
const decalBox = new Int32Array(DECALS).fill(-1);
let decalIdx = 0;
function clearDecals() { for (let i = 0; i < DECALS; i++) { decalMesh.setMatrixAt(i, _m4.makeScale(0, 0, 0)); decalMesh.setColorAt(i, _col.setHex(0)); decalBox[i] = -1; } decalMesh.instanceMatrix.needsUpdate = true; decalMesh.instanceColor.needsUpdate = true; }
clearDecals();
function addDecal(p, boxIdx, size, color = 0x050505) {
  const b = boxes[boxIdx];
  if (!b) return;
  // which face of the box was hit: the one the point is closest to
  const d = [p.x - b.min.x, b.max.x - p.x, p.y - b.min.y, b.max.y - p.y, p.z - b.min.z, b.max.z - p.z];
  let f = 0;
  for (let k = 1; k < 6; k++) if (Math.abs(d[k]) < Math.abs(d[f])) f = k;
  const n = _b.set(f === 0 ? -1 : f === 1 ? 1 : 0, f === 2 ? -1 : f === 3 ? 1 : 0, f === 4 ? -1 : f === 5 ? 1 : 0);
  const i = decalIdx = (decalIdx + 1) % DECALS;
  _dummy.up.set(0, Math.abs(n.y) > 0.5 ? 0 : 1, Math.abs(n.y) > 0.5 ? 1 : 0);
  _dummy.position.copy(p).addScaledVector(n, 0.015);
  _dummy.lookAt(_dummy.position.x + n.x, _dummy.position.y + n.y, _dummy.position.z + n.z);
  _dummy.rotateZ(Math.random() * 6.28);
  _dummy.scale.set(size, size, 1);
  _dummy.updateMatrix();
  decalMesh.setMatrixAt(i, _dummy.matrix);
  decalMesh.setColorAt(i, _col.setHex(color));
  decalBox[i] = boxIdx;
  decalMesh.instanceMatrix.needsUpdate = true; decalMesh.instanceColor.needsUpdate = true;
}
function dropDecalsOf(boxIdx) {
  for (let i = 0; i < DECALS; i++) if (decalBox[i] === boxIdx) { decalMesh.setMatrixAt(i, _m4.makeScale(0, 0, 0)); decalBox[i] = -1; }
  decalMesh.instanceMatrix.needsUpdate = true;
}
// ---- shell casings
const CASINGS = 24;
const casingMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.022, 0.022, 0.06), new THREE.MeshStandardMaterial({ color: 0xd2a94a, metalness: 0.7, roughness: 0.35 }), CASINGS);
casingMesh.frustumCulled = false;
scene.add(casingMesh);
const casings = Array.from({ length: CASINGS }, () => ({ life: 0, p: new V3(), v: new V3(), rot: new THREE.Euler(), floor: 0, hit: false }));
let casingIdx = 0;
for (let i = 0; i < CASINGS; i++) casingMesh.setMatrixAt(i, _m4.makeScale(0, 0, 0));
function ejectCasing() {
  const c = casings[casingIdx = (casingIdx + 1) % CASINGS];
  c.p.set(0.24 * (1 - ads), -0.13, -0.42).applyQuaternion(camera.quaternion).add(camera.position);
  c.v.set(rand(1.6, 2.6), rand(1.6, 2.6), rand(-0.4, 0.4)).applyQuaternion(camera.quaternion).add(player.vel);
  c.rot.set(rand(0, 6), rand(0, 6), rand(0, 6));
  c.life = 1.8; c.floor = player.pos.y + 0.012; c.hit = false;
}
function updateCasings(dt) {
  for (let i = 0; i < CASINGS; i++) {
    const c = casings[i];
    if (c.life <= 0) continue;
    c.life -= dt;
    c.v.y -= 16 * dt;
    c.p.addScaledVector(c.v, dt);
    if (c.p.y < c.floor) {
      c.p.y = c.floor; c.v.y *= -0.4; c.v.x *= 0.5; c.v.z *= 0.5;
      if (!c.hit) { c.hit = true; noiseBurst(0.05, 5200, 3000, 0.03, 0, 'bandpass'); }
    }
    c.rot.x += 14 * dt * (c.hit ? 0.2 : 1); c.rot.z += 9 * dt * (c.hit ? 0.2 : 1);
    _dummy.position.copy(c.p); _dummy.rotation.copy(c.rot); _dummy.scale.setScalar(c.life > 0 ? 1 : 0);
    _dummy.updateMatrix();
    casingMesh.setMatrixAt(i, _dummy.matrix);
  }
  casingMesh.instanceMatrix.needsUpdate = true;
}
// ---- muzzle flash: a short burst of light at the gun, and a visible flash on other fighters' guns
const gunLights = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xffc880, 0, 11, 1.8); scene.add(l); return l; });
const otherFlashes = [0, 1, 2, 3, 4, 5].map(() => {
  const m = new THREE.Mesh(unitBox, new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.25, 0.5), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  m.visible = false; m.userData.t = 0; scene.add(m);
  return m;
});
let gunLightIdx = 0, otherFlashIdx = 0;
function muzzleLight(p, own) {
  const l = gunLights[gunLightIdx = (gunLightIdx + 1) % gunLights.length];
  l.position.copy(p); l.intensity = own ? 26 : 34;
  if (own) return;
  const m = otherFlashes[otherFlashIdx = (otherFlashIdx + 1) % otherFlashes.length];
  m.position.copy(p); m.scale.setScalar(rand(0.2, 0.32)); m.rotation.set(rand(0, 3), rand(0, 3), rand(0, 3));
  m.visible = true; m.userData.t = 0.055;
}
// ---- smoke and flash grenades
const smokes = []; // {x, y, z, r, t} clouds that block sight (also for bots)
function smokeBetween(a, b) { // does the straight line from a to b pass through a smoke cloud?
  for (const s of smokes) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, len2 = dx * dx + dy * dy + dz * dz || 1e-6;
    const k = clamp(((s.x - a.x) * dx + (s.y - a.y) * dy + (s.z - a.z) * dz) / len2, 0, 1);
    if (Math.hypot(a.x + dx * k - s.x, a.y + dy * k - s.y, a.z + dz * k - s.z) < s.r) return true;
  }
  return false;
}
function smokeCloud(pos) {
  smokes.push({ x: pos.x, y: pos.y + 1.2, z: pos.z, r: 3.6, t: 13, emit: 0, n: 0 });
  const sp = spatial(pos.x, pos.z, 45);
  noiseBurst(sp.vol * 0.5, 900, 2600, 0.9, sp.pan, 'bandpass');
}
let blindT = 0, blindAmp = 0; // the local player's flash blindness
function flashBang(pos) {
  const sp = spatial(pos.x, pos.z, 70);
  noiseBurst(sp.vol * 1.1, 6000, 500, 0.35, sp.pan);
  tone(1800, 600, 0.25, sp.vol * 0.5, 'square');
  const l = gunLights[gunLightIdx = (gunLightIdx + 1) % gunLights.length];
  l.position.copy(pos); l.intensity = 420;
  addSparks(pos, 0xffffff, 16, 4, 1.4);
  // everybody works out their own blindness: in sight? looking at it? how far away?
  const blind = (eye, yaw, limit) => {
    _o.copy(eye); _d.copy(pos).sub(eye);
    const dist = _d.length();
    if (dist > limit) return 0;
    _d.multiplyScalar(1 / (dist || 1));
    if (rayWorld(_o, _d) < dist - 0.3 || smokeBetween(eye, pos)) return 0;
    const facing = -Math.sin(yaw) * _d.x - Math.cos(yaw) * _d.z;
    return (0.3 + 0.7 * Math.max(facing, 0)) * clamp(1.25 - dist / limit, 0, 1);
  };
  if (player.alive) {
    const k = blind(camera.position, player.yaw, 30);
    if (k > 0.05) { blindAmp = Math.max(blindAmp, k); blindT = Math.max(blindT, 1.2 + k * 3); tone(3300, 3300, 1 + k * 2.5, 0.1 * k, 'sine'); }
  }
  if (authority()) for (const b of bots) {
    if (!b.alive || !b.active) continue;
    const k = blind(_a.set(b.pos.x, b.pos.y + EYE, b.pos.z), b.yaw, 24);
    if (k > 0.2) b.blindT = 1 + k * 3;
  }
}
// ---- weather: particles in a box that follows the camera (rain, snow, drifting embers)
const WEATHER = { dust: { vel: [1.3, -0.15, 0.5], size: 0.16, color: [1, 0.86, 0.62], alpha: 0.4, streak: 0, sway: 1.2, add: false },
  ash: { vel: [0.5, 0.45, 0.25], size: 0.2, color: [2.4, 0.95, 0.3], alpha: 0.85, streak: 0, sway: 0.9, add: true },
  rain: { vel: [1.6, -27, 0.6], size: 1.0, color: [0.72, 0.82, 1], alpha: 0.42, streak: 1, sway: 0, add: false },
  snow: { vel: [0.7, -1.7, 0.35], size: 0.24, color: [1, 1, 1], alpha: 0.85, streak: 0, sway: 0.7, add: false } };
const weatherGeo = new THREE.BufferGeometry();
{
  const p = new Float32Array(1800 * 3);
  for (let i = 0; i < p.length; i++) p[i] = Math.random();
  weatherGeo.setAttribute('position', new THREE.BufferAttribute(p, 3));
}
const ROOF_N = 2 * S_MAX;
const roofData = new Float32Array(ROOF_N * ROOF_N), roofTex = new THREE.DataTexture(roofData, ROOF_N, ROOF_N, THREE.RedFormat, THREE.FloatType);
roofTex.magFilter = roofTex.minFilter = THREE.NearestFilter;
function buildRoofMap() { // per square metre: how high is the lowest thing with air underneath it (roofs, decks, lintels)?
  roofData.fill(0);
  if (!land()) for (let i = 5; i < boxes.length; i++) {
    const b = boxes[i];
    if (b.dead || b.off || b.min.y < 1.5) continue;
    for (let z = Math.max(0, Math.floor(b.min.z + S_MAX)); z < Math.min(ROOF_N, Math.ceil(b.max.z + S_MAX)); z++) for (let x = Math.max(0, Math.floor(b.min.x + S_MAX)); x < Math.min(ROOF_N, Math.ceil(b.max.x + S_MAX)); x++) {
      roofData[z * ROOF_N + x] = Math.max(roofData[z * ROOF_N + x], b.max.y);
    }
  }
  roofTex.needsUpdate = true;
}
const weatherMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, fog: false,
  uniforms: { uRoof: { value: roofTex }, uRoofS: { value: S_MAX }, uTime, uVel: { value: new V3() }, uBox: { value: new V3(42, 24, 42) }, uSize: { value: 1 }, uColor: { value: new V3(1, 1, 1) }, uAlpha: { value: 0 }, uStreak: { value: 0 }, uSway: { value: 0 } },
  vertexShader: `uniform float uTime, uSize, uSway, uRoofS; uniform vec3 uVel, uBox; uniform sampler2D uRoof; varying float vA;
    void main(){
      vec3 p = position * uBox + uVel * uTime;
      p.x += sin(uTime * 0.8 + position.y * 50.0) * uSway; p.z += cos(uTime * 0.6 + position.x * 50.0) * uSway;
      p = mod(p - cameraPosition + uBox * 0.5, uBox) - uBox * 0.5 + cameraPosition;
      vec4 mv = viewMatrix * vec4(p, 1.0);
      gl_PointSize = uSize * 110.0 / max(-mv.z, 0.5);
      gl_Position = projectionMatrix * mv;
      vA = smoothstep(uBox.x * 0.5, uBox.x * 0.32, length(p.xz - cameraPosition.xz)) * step(0.0, p.y);
      vec2 ruv = (p.xz + uRoofS) / (2.0 * uRoofS);
      if (ruv.x > 0.0 && ruv.x < 1.0 && ruv.y > 0.0 && ruv.y < 1.0) vA *= step(texture2D(uRoof, ruv).r, p.y); // nothing falls under a roof
    }`,
  fragmentShader: `uniform vec3 uColor; uniform float uAlpha, uStreak; varying float vA;
    void main(){
      vec2 c = gl_PointCoord - 0.5;
      float a = uStreak > 0.5 ? smoothstep(0.07, 0.0, abs(c.x)) : smoothstep(0.5, 0.12, length(c));
      gl_FragColor = vec4(uColor, a * uAlpha * vA);
    }`,
});
const weather = new THREE.Points(weatherGeo, weatherMat);
weather.frustumCulled = false; weather.renderOrder = 6;
scene.add(weather);
// ---- ground fog: two drifting layers of noise just above the floor
const fogMat = [0.35, 0.85].map((y, k) => {
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
    uniforms: { uTime, uColor: { value: new THREE.Color() }, uAlpha: { value: 0 }, uShift: { value: k * 37.3 } },
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform float uTime, uAlpha, uShift; uniform vec3 uColor; varying vec3 vW;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      void main(){
        vec2 p = vW.xz * 0.1 + uShift + vec2(uTime * 0.05, uTime * 0.03);
        float n = noise(p) * 0.6 + noise(p * 2.3 - uTime * 0.04) * 0.4;
        float a = smoothstep(0.42, 0.85, n) * uAlpha * smoothstep(0.6, 3.5, distance(vW, cameraPosition));
        gl_FragColor = vec4(uColor, a);
      }`,
  });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(S_MAX * 2, S_MAX * 2), m);
  plane.rotation.x = -Math.PI / 2; plane.position.y = y; plane.renderOrder = 4;
  scene.add(plane);
  return { m, plane };
});
// ---- puddles (rain maps): flat mirrors that reflect the sky
const pmrem = new THREE.PMREMGenerator(renderer);
const skyOnly = new THREE.Scene();
skyOnly.add(new THREE.Mesh(new THREE.SphereGeometry(400, 24, 12), skyMat));
let skyEnv = null;
const puddleMat = new THREE.MeshStandardMaterial({ color: 0x1b2634, metalness: 1, roughness: 0.07, envMapIntensity: 1.6, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
const puddleGroup = new THREE.Group(), puddleGeo = new THREE.CircleGeometry(1, 22);
scene.add(puddleGroup);
function makePuddles(on) {
  puddleGroup.clear();
  if (!on) return;
  puddleMat.envMap = skyEnv.texture; puddleMat.needsUpdate = true;
  for (let i = 0, made = 0; i < 400 && made < 16; i++) {
    const x = rand(-S + 1.5, S - 1.5), z = rand(-S + 1.5, S - 1.5);
    if (blocked[cellOf(z) * N + cellOf(x)] || blocked[cellOf(z + 1) * N + cellOf(x)] || blocked[cellOf(z) * N + cellOf(x + 1)]) continue;
    const m = new THREE.Mesh(puddleGeo, puddleMat);
    m.rotation.x = -Math.PI / 2; m.rotation.z = rand(0, 3);
    m.position.set(x, 0.014, z); m.scale.set(rand(0.6, 1.3), rand(0.4, 0.9), 1);
    m.receiveShadow = true; m.renderOrder = 2;
    puddleGroup.add(m); made++;
  }
}
// ---- lanterns and lit windows: glowing boxes (picked up by the bloom) and pools of light on the ground
let glowBoxes = null, glowPools = null;
const poolMat = new THREE.MeshBasicMaterial({ map: blotTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3, fog: false });
const glowMat = new THREE.MeshBasicMaterial({ fog: false });
function buildGlows() {
  for (const m of [glowBoxes, glowPools]) if (m) { scene.remove(m); m.dispose(); }
  const lamps = glowDefs.filter((g) => g.pool);
  glowBoxes = new THREE.InstancedMesh(unitBox, glowMat, Math.max(glowDefs.length, 1));
  glowPools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), poolMat, Math.max(lamps.length, 1));
  glowBoxes.frustumCulled = glowPools.frustumCulled = false; glowPools.renderOrder = 3;
  glowDefs.forEach((g, i) => glowBoxes.setColorAt(i, _col.setRGB(g.c[0], g.c[1], g.c[2])));
  lamps.forEach((g, i) => { g.poolSlot = i; glowPools.setColorAt(i, _col.setRGB(g.c[0] * 0.16, g.c[1] * 0.16, g.c[2] * 0.16)); });
  scene.add(glowBoxes, glowPools);
}
function refreshGlows() { // a light goes out with the wall it hangs on
  if (!glowBoxes) return;
  glowDefs.forEach((g, i) => {
    const b = boxes[g.parent], on = b && !b.dead && !b.off;
    glowBoxes.setMatrixAt(i, _m4.makeScale(on ? g.w : 0, on ? g.h : 0, on ? g.d : 0).setPosition(g.x, g.y, g.z));
    if (g.pool) {
      _dummy.position.set(g.pool[0], 0.02, g.pool[1]); _dummy.rotation.set(-Math.PI / 2, 0, 0); _dummy.scale.setScalar(on ? 5.5 : 0);
      _dummy.updateMatrix();
      glowPools.setMatrixAt(g.poolSlot, _dummy.matrix);
    }
  });
  glowBoxes.instanceMatrix.needsUpdate = true; glowPools.instanceMatrix.needsUpdate = true;
  if (glowBoxes.instanceColor) glowBoxes.instanceColor.needsUpdate = true;
}
// ---- per-map atmosphere, and the per-frame update of everything above
const sunFar = new V3(0.8, 0.3, 0.5).normalize().multiplyScalar(300);
let sunRays = 0;
function applyAtmosphere() {
  const w = WEATHER[COL.weather], show = fxLevel > 0;
  weather.visible = show;
  const u = weatherMat.uniforms;
  u.uVel.value.fromArray(w.vel); u.uSize.value = w.size; u.uColor.value.fromArray(w.color); u.uAlpha.value = w.alpha; u.uStreak.value = w.streak; u.uSway.value = w.sway;
  weatherMat.blending = w.add ? THREE.AdditiveBlending : THREE.NormalBlending;
  scene.fog.near = land() ? 150 : 45; scene.fog.far = land() ? 640 : 170;
  for (const f of fogMat) { f.plane.visible = show && COL.mist > 0 && !land(); f.m.uniforms.uAlpha.value = COL.mist * 0.55; f.m.uniforms.uColor.value.setHex(COL.fog).lerp(_col.setHex(0xffffff), 0.12); }
  if (skyEnv) skyEnv.dispose(); // the sky lights and reflects in everything
  skyEnv = pmrem.fromScene(skyOnly, 0, 1, 1000);
  scene.environment = vmScene.environment = skyEnv.texture;
  scene.environmentIntensity = 0.42; vmScene.environmentIntensity = 0.35;
  sunRays = COL.rays;
  makePuddles(COL.weather === 'rain' && !land());
  buildRoofMap();
}
function updateFx(dt) {
  updatePuffs(dt); updateChunks(dt); updateCasings(dt);
  for (const l of gunLights) if (l.intensity > 0) l.intensity = l.intensity < 0.5 ? 0 : l.intensity * Math.exp(-38 * dt);
  for (const m of otherFlashes) if (m.visible && (m.userData.t -= dt) <= 0) m.visible = false;
  for (let i = smokes.length - 1; i >= 0; i--) {
    const s = smokes[i];
    s.t -= dt;
    for (s.emit += dt; s.emit > 0.07 && s.n < 46; s.emit -= 0.07, s.n++) { // the cloud builds up over the first seconds
      addPuff(s.x + rand(-1.6, 1.6), s.y + rand(-0.9, 1.3), s.z + rand(-1.6, 1.6), rand(-0.35, 0.35), rand(0, 0.25), rand(-0.35, 0.35), 1.6, rand(3.6, 5.2), Math.max(s.t - rand(0, 1.5), 1), 0xc9ccd4, 0.9);
    }
    if (s.t <= 0) smokes.splice(i, 1);
  }
  if (blindT > 0) blindT -= dt;
  $('flash').style.opacity = blindT > 0 ? Math.min(1, blindAmp * Math.min(1, blindT / 1.2) * 1.15) : 0;
  if (blindT <= 0) blindAmp = 0;
}

// ---------------------------------------------------------------- vehicles (outdoor map): tanks and planes
// Like a fighter's position, a vehicle is simulated by whoever drives it; the authority owns its hit points.
const VSPEC = { tank: { name: 'Panzer', hp: 700, r: 1.9, h: 2.5 }, plane: { name: 'Flugzeug', hp: 260, r: 2.4, h: 2.2 } };
const BIG_SHELL = { r: 7, dmg: 170, veh: 150 }, BIG_BOMB = { r: 9.5, dmg: 220, veh: 260 };
const vehicles = [];
let driving = null, exitGrace = 0; // the vehicle the local player sits in
const vGroup = new THREE.Group();
scene.add(vGroup);
const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));
function vbox(parent, w, h, d, x, y, z, color) {
  const m = new THREE.Mesh(unitBox, mat(color));
  m.scale.set(w, h, d); m.position.set(x, y, z); m.castShadow = true;
  parent.add(m);
  return m;
}
const vehMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
function fuse(parent, keep = null) { // all boxes hanging directly on this part become one mesh
  const list = parent.children.filter((c) => c.isMesh && c !== keep && c.geometry === unitBox);
  if (list.length < 2) return;
  const m = new THREE.Mesh(mergeGeometries(list.map((c) => colourBox(c.scale.x, c.scale.y, c.scale.z, c.position.x, c.position.y, c.position.z, c.material.color))), vehMat);
  m.castShadow = true;
  for (const c of list) parent.remove(c);
  parent.add(m);
}
function makeVehicle(def, i) {
  const g = new THREE.Group();
  g.rotation.order = 'YXZ';
  const tc = TEAM_COL[def.team], body = def.kind === 'tank' ? 0x5f6e4c : 0x8a94a6, dark = 0x2a2d33;
  const v = { id: 'v' + i, kind: def.kind, team: def.team, spawn: def, pos: new V3(), yaw: 0, pitch: 0, roll: 0, tyaw: 0, gpitch: 0, hp: 0, alive: true, air: false,
    driver: null, speed: 0, fireCd: 0, bombCd: 0, respawnT: 0, group: g, net: null };
  if (def.kind === 'tank') {
    vbox(g, 3.0, 0.9, 4.8, 0, 1.0, 0, body); vbox(g, 0.7, 0.9, 5.2, -1.5, 0.45, 0, dark); vbox(g, 0.7, 0.9, 5.2, 1.5, 0.45, 0, dark); vbox(g, 3.0, 0.12, 0.5, 0, 1.5, 2.0, tc);
    v.turret = new THREE.Group(); v.turret.position.y = 1.45; g.add(v.turret);
    vbox(v.turret, 2.0, 0.75, 2.3, 0, 0.38, 0.1, body); vbox(v.turret, 0.5, 0.3, 0.5, 0.5, 0.9, 0.3, dark);
    v.gun = new THREE.Group(); v.gun.position.set(0, 0.4, -0.9); v.turret.add(v.gun);
    vbox(v.gun, 0.26, 0.26, 3.2, 0, 0, -1.6, dark); vbox(v.gun, 0.36, 0.36, 0.5, 0, 0, -3.1, dark);
  } else {
    vbox(g, 0.95, 1.0, 5.6, 0, 1.2, 0, body); vbox(g, 9.2, 0.14, 1.7, 0, 1.25, -0.5, body); vbox(g, 3.2, 0.12, 0.9, 0, 1.4, 2.4, body); vbox(g, 0.12, 1.2, 1.0, 0, 2.0, 2.4, tc);
    vbox(g, 9.2, 0.15, 0.3, 0, 1.26, -1.2, tc); vbox(g, 0.7, 0.5, 1.2, 0, 1.85, -0.6, 0x1c2430);
    vbox(g, 0.2, 0.7, 0.2, -1.2, 0.35, -0.6, dark); vbox(g, 0.2, 0.7, 0.2, 1.2, 0.35, -0.6, dark);
    v.prop = vbox(g, 2.3, 0.14, 0.1, 0, 1.2, -2.9, dark);
  }
  fuse(g, v.prop); if (v.turret) { fuse(v.turret); fuse(v.gun); }
  vGroup.add(g);
  resetVehicle(v);
  return v;
}
function resetVehicle(v) {
  const d = v.spawn;
  v.pos.set(d.x, groundH(d.x, d.z), d.z);
  v.yaw = v.tyaw = d.yaw; v.pitch = v.roll = v.gpitch = 0;
  v.hp = VSPEC[v.kind].hp; v.alive = true; v.air = false; v.speed = 0; v.driver = null; v.net = null;
}
function setupVehicles() {
  vGroup.clear();
  vehicles.length = 0;
  stopDriving();
  for (const f of fighters) f.inVeh = null;
  vehicleDefs.forEach((d, i) => vehicles.push(makeVehicle(d, i)));
}
// ---- engine sound for the driver
let engine = null;
function engineSound(on) {
  if (!actx) return;
  if (!engine) {
    const osc = actx.createOscillator(), lp = actx.createBiquadFilter(), g = actx.createGain();
    osc.type = 'sawtooth'; lp.type = 'lowpass'; lp.frequency.value = 320; g.gain.value = 0;
    osc.connect(lp).connect(g).connect(master); osc.start();
    engine = { osc, g };
  }
  engine.g.gain.setTargetAtTime(on ? 0.085 : 0, actx.currentTime, 0.08);
}
// ---- getting in and out
function startDriving(v) {
  driving = v;
  player.yaw = v.kind === 'tank' ? v.tyaw : v.yaw; pitch = v.kind === 'tank' ? -0.1 : 0;
  player.crouch = false; input.fire = input.ads = false;
  engineSound(true);
}
function stopDriving() { if (driving) engineSound(false); driving = null; }
function seat(v, f) { v.driver = f; f.inVeh = v; f.protectUntil = 0; v.net = null; if (f === player) startDriving(v); } // authority
function unseat(v) { // authority
  const f = v.driver;
  v.driver = null; v.speed = 0; v.net = null;
  if (f) f.inVeh = null;
  if (v.air) destroyVehicle(v, null); // nobody at the controls
}
function nearVehicle() {
  let best = null, bd = 5;
  for (const v of vehicles) {
    if (!v.alive || v.driver) continue;
    const d = Math.hypot(v.pos.x - player.pos.x, v.pos.z - player.pos.z);
    if (d < bd && Math.abs(v.pos.y - player.pos.y) < 4) { bd = d; best = v; }
  }
  return best;
}
function useVehicle() { // E: get in / get out
  if (!player.alive || state !== 'playing') return;
  if (driving) {
    const v = driving, sx = v.pos.x - Math.cos(v.yaw) * 3.3, sz = v.pos.z + Math.sin(v.yaw) * 3.3; // step out on the left
    stopDriving(); exitGrace = performance.now() + 1200;
    player.pos.set(sx, Math.max(groundH(sx, sz), v.air ? v.pos.y : 0) + 0.1, sz); player.vel.set(0, 0, 0); viewPrev.copy(player.pos);
    if (mode === 'client') { player.inVeh = null; sendHost({ t: 'exit' }); } else unseat(v);
    return;
  }
  const v = nearVehicle();
  if (!v) return;
  if (mode === 'client') sendHost({ t: 'enter', v: v.id }); else seat(v, player);
}
// ---- damage
function vehicleDamage(v, attacker, dmg) { // authority only
  if (!v.alive || !running() || !(dmg > 0)) return;
  if (v.driver && attacker && mate(attacker, v.driver)) return;
  v.hp -= dmg;
  if (v.hp <= 0) destroyVehicle(v, attacker);
}
function destroyVehicle(v, attacker) { // authority only
  if (!v.alive) return;
  const d = v.driver, m = { t: 'vdes', id: v.id, p: v.pos.toArray().map(r2) };
  v.driver = null; v.respawnT = 22;
  if (story.on && v.team === 1) { story.wrecks++; if (story.wrecks < story.goal && story.m.type === 'wreck') { const note = `Fahrzeug ${story.wrecks} von ${story.goal} zerstört`; announce(note); broadcast({ t: 'note', m: note }); } }
  broadcast(m);
  vdesFx(m);
  if (d) { d.inVeh = null; d.protectUntil = 0; damage(d, attacker && !mate(attacker, d) ? attacker : d, 9999, false); } // whoever sat in it goes down with it
}
function vdesFx(m) {
  const v = vehicles.find((x) => x.id === m.id);
  if (!v) return;
  v.alive = false; v.hp = 0; v.group.visible = false;
  if (v === driving) stopDriving();
  const p = new V3().fromArray(m.p);
  addChunks(_o.set(p.x - 1.5, p.y + 0.3, p.z - 1.5), _d.set(p.x + 1.5, p.y + 2.2, p.z + 1.5), v.kind === 'tank' ? 0x5f6e4c : 0x8a94a6, 26, 1.8, 0.5);
  p.y += 1;
  explode(p, null, false, BIG_SHELL);
}
const vehHitBy = (owner, v, dmg) => (owner === player || !owner ? vehHit(v, dmg) : vehicleDamage(v, owner, dmg));
function vehHit(v, dmg) { // the local player damaged a vehicle
  if (mode === 'client') sendHost({ t: 'vhit', v: v.id, dmg: r2(dmg) }); else vehicleDamage(v, player, dmg);
}
const vehBox = (o, d, v) => { const s = VSPEC[v.kind]; return rayBox(o, d, v.pos.x - s.r, v.pos.y, v.pos.z - s.r, v.pos.x + s.r, v.pos.y + s.h, v.pos.z + s.r); };
// ---- driving (runs on the driver's machine)
function vehicleBlocked(v, x, z, r, h) { // is there something solid in the way? destructible things get rammed instead
  const g = Math.max(groundH(x, z), v.pos.y);
  let block = false;
  for (let i = 1; i < boxes.length; i++) {
    const b = boxes[i];
    if (x + r > b.min.x && x - r < b.max.x && z + r > b.min.z && z - r < b.max.z && g + h > b.min.y && g + 0.35 < b.max.y) {
      block = true;
      if (b.hp > 0 && v.kind === 'tank' && Math.abs(v.speed) > 1) hitBox(i, 26); // a tank pushes through walls
    }
  }
  for (const o of vehicles) { // other vehicles
    if (o === v || !o.alive || o.air !== v.air) continue;
    if (Math.hypot(o.pos.x - x, o.pos.z - z) < r + VSPEC[o.kind].r * 0.8 && Math.abs(o.pos.y - v.pos.y) < 3) block = true;
  }
  return block;
}
function updateDrive(dt) {
  const v = driving, th = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0), st = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
  v.fireCd -= dt; v.bombCd -= dt;
  let fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
  if (v.kind === 'tank') {
    v.speed += clamp(th * (th > 0 ? 9 : 5) - v.speed, -11 * dt, 9 * dt);
    v.yaw -= st * 1.15 * dt * (v.speed < -0.5 ? -1 : 1);
    fx = -Math.sin(v.yaw); fz = -Math.cos(v.yaw);
    const nx = v.pos.x + fx * v.speed * dt, nz = v.pos.z + fz * v.speed * dt;
    const steep = slopeAt(nx, nz) > 0.8 && groundH(nx, nz) > v.pos.y + 0.02;
    if (!steep && !vehicleBlocked(v, nx, nz, 1.6, 2.2)) { v.pos.x = nx; v.pos.z = nz; } else v.speed *= 0.6;
    v.pos.y = lerp(v.pos.y, groundH(v.pos.x, v.pos.z), 1 - Math.exp(-14 * dt));
    const k = 1 - Math.exp(-8 * dt);
    v.pitch = lerp(v.pitch, Math.atan2(groundH(v.pos.x + fx * 2.2, v.pos.z + fz * 2.2) - groundH(v.pos.x - fx * 2.2, v.pos.z - fz * 2.2), 4.4), k);
    v.roll = lerp(v.roll, Math.atan2(groundH(v.pos.x + fz * -1.5, v.pos.z + fx * 1.5) - groundH(v.pos.x + fz * 1.5, v.pos.z - fx * 1.5), 3), k);
    if (Math.abs(v.speed) > 3) for (const f of fighters) { // anybody in the way of a moving tank gets run over
      if (f === player || !f.alive || !f.active || f.inVeh || immune(f) || performance.now() < (f.runT || 0)) continue;
      if (Math.hypot(f.pos.x - v.pos.x, f.pos.z - v.pos.z) < 2.1 && Math.abs(f.pos.y - v.pos.y) < 2) { f.runT = performance.now() + 700; hitFeedback(200, false); dealDamage(f, 200, false, 'tank'); }
    }
    v.tyaw += clamp(wrapPi(player.yaw - v.tyaw), -1.9 * dt, 1.9 * dt); // the turret follows the view
    v.gpitch = clamp(pitch + 0.1, -0.12, 0.45);
    if (input.fire && v.fireCd <= 0) {
      v.fireCd = 2.8;
      const c = Math.cos(v.gpitch), dir = new V3(-Math.sin(v.tyaw) * c, Math.sin(v.gpitch), -Math.cos(v.tyaw) * c);
      const muzzle = new V3(v.pos.x, v.pos.y + 1.9, v.pos.z).addScaledVector(dir, 4.2);
      launch('t', muzzle, dir.clone().multiplyScalar(95));
      muzzleLight(muzzle, false);
      dustBurst(muzzle.x, muzzle.y, muzzle.z, 6, 0.6, 1.6, 0x8a8478, 0.45, 1.2);
      sfxBoom(0.55); camShake = Math.min(1.8, camShake + 0.7);
    }
  } else if (!v.air) { // plane on the ground: roll, steer, take off at speed
    v.speed += clamp((th > 0 ? 38 : 0) - v.speed, -(th < 0 ? 16 : 5) * dt, 11 * dt);
    v.yaw -= st * 0.9 * dt * Math.min(1, v.speed / 5);
    fx = -Math.sin(v.yaw); fz = -Math.cos(v.yaw);
    const nx = v.pos.x + fx * v.speed * dt, nz = v.pos.z + fz * v.speed * dt;
    if (vehicleBlocked(v, nx, nz, 1.4, 2) || slopeAt(nx, nz) > 0.7) { if (v.speed > 14) return vehHit(v, 99999); v.speed = 0; } else { v.pos.x = nx; v.pos.z = nz; }
    v.pos.y = groundH(v.pos.x, v.pos.z); v.pitch = lerp(v.pitch, 0, 0.2); v.roll = 0;
    if (v.speed > 23) { v.air = true; v.pitch = 0.25; player.yaw = v.yaw; pitch = 0.32; announce('Abgehoben – die Maus steuert, W/S regelt das Tempo'); }
  } else { // flying: the plane turns towards where the pilot looks
    v.speed += clamp((th > 0 ? 56 : th < 0 ? 27 : 40) - v.speed, -9 * dt, 9 * dt) - Math.sin(v.pitch) * 8 * dt;
    let wantYaw = player.yaw, wantPitch = clamp(pitch, -1.15, 1.15);
    if (Math.max(Math.abs(v.pos.x), Math.abs(v.pos.z)) > TS - 26) wantYaw = Math.atan2(v.pos.x, v.pos.z); // turn back before the mountains
    if (v.pos.y > 150) wantPitch = Math.min(wantPitch, -0.2);
    const yr = clamp(wrapPi(wantYaw - v.yaw) * 2.6, -1.5, 1.5);
    v.yaw += yr * dt;
    v.pitch += clamp((wantPitch - v.pitch) * 3.2, -1.4, 1.4) * dt;
    v.roll = lerp(v.roll, yr * 0.7, 1 - Math.exp(-4 * dt));
    const c = Math.cos(v.pitch), dir = _b.set(-Math.sin(v.yaw) * c, Math.sin(v.pitch), -Math.cos(v.yaw) * c).clone();
    v.pos.addScaledVector(dir, v.speed * dt);
    const g = groundH(v.pos.x, v.pos.z);
    if (v.pos.y <= g + 0.05) { // touched the ground: a shallow, slow approach is a landing, anything else a crash
      if (v.pitch > -0.3 && v.speed < 46 && slopeAt(v.pos.x, v.pos.z) < 0.35) { v.air = false; v.pos.y = g; v.pitch = 0; v.roll = 0; pitch = 0; } else return vehHit(v, 99999);
    } else if (vehicleBlocked(v, v.pos.x, v.pos.z, 1.3, 1.6)) return vehHit(v, 99999);
    { // look ahead: warn when the current course meets the ground within about a second and a half
      const t = rayWorld(_o.copy(v.pos).setY(v.pos.y + 0.5), _d.copy(dir));
      v.warn = t < v.speed * 1.5 && !(v.pitch > -0.3 && v.speed < 46 && t > 6);
    }
    if (input.fire && v.fireCd <= 0) { // machine guns
      v.fireCd = 0.085;
      _d.copy(dir); _d.x += rand(-0.012, 0.012); _d.y += rand(-0.012, 0.012); _d.z += rand(-0.012, 0.012); _d.normalize();
      const from = new V3(v.pos.x, v.pos.y + 1.2, v.pos.z).addScaledVector(dir, 3.4);
      let best = rayWorld(from, _d), victim = null, hv = null;
      const wall = rayHitBox;
      for (const f of fighters) {
        if (f === player || !f.alive || !f.active || f.inVeh) continue;
        const t = rayBox(from, _d, f.pos.x - 0.45, f.pos.y, f.pos.z - 0.45, f.pos.x + 0.45, f.pos.y + 1.9, f.pos.z + 0.45);
        if (t < best) { best = t; victim = f; }
      }
      for (const o of vehicles) { if (o === v || !o.alive) continue; const t = vehBox(from, _d, o); if (t < best) { best = t; hv = o; victim = null; } }
      const end = from.clone().addScaledVector(_d, Math.min(best, 260));
      addTracer(from, end, 0xffe9a8, 0.1, 0.05);
      muzzleLight(from, false);
      sfxShot(0.3, 0.8);
      if (hv) { addSparks(end, 0xffd9a0, 5, 2); if (hv.kind !== 'tank') { vehHit(hv, 22); hitFeedback(22, false); } }
      else if (victim) { addSparks(end, victim.color, 4); if (!immune(victim)) { hitFeedback(26, false); dealDamage(victim, 26, false, ''); } }
      else if (best < 260) { addSparks(end, 0xffd9a0, 3); addDecal(end, wall, rand(0.15, 0.25)); hitBox(wall, 26); }
    }
    if ((input.ads || keys.Space) && v.bombCd <= 0) { // bomb
      v.bombCd = 2.2;
      launch('b', new V3(v.pos.x, v.pos.y - 0.6, v.pos.z), dir.clone().multiplyScalar(v.speed * 0.22).setY(-16)); // bombs drop: they keep only a little of the plane's speed
      tone(900, 500, 0.12, 0.2, 'triangle');
    }
  }
  player.pos.copy(v.pos); player.vel.set(0, 0, 0); player.onGround = true;
  viewPrev.copy(player.pos);
  if (engine) engine.osc.frequency.setTargetAtTime(v.kind === 'tank' ? 42 + Math.abs(v.speed) * 4 : 60 + v.speed * 2.6, actx.currentTime, 0.05);
}
function updateVehicles(dt) {
  for (const v of vehicles) {
    if (!v.alive) {
      v.group.visible = false;
      if (authority() && (v.respawnT -= dt) <= 0) resetVehicle(v);
      continue;
    }
    v.group.visible = true;
    if (authority()) { // left standing somewhere with nobody in it: back to the base after a while
      const away = !v.driver && Math.hypot(v.pos.x - v.spawn.x, v.pos.z - v.spawn.z) > 4;
      v.idleT = away ? (v.idleT || 0) + dt : 0;
      if (v.idleT > 40) { resetVehicle(v); v.idleT = 0; }
    }
    if (v !== driving) {
      const n = v.net;
      if (n && v.driver) { // somebody else drives: glide to what we were told
        const k = 1 - Math.exp(-12 * dt);
        v.pos.set(lerp(v.pos.x, n[0], k), lerp(v.pos.y, n[1], k), lerp(v.pos.z, n[2], k));
        v.yaw += wrapPi(n[3] - v.yaw) * k; v.pitch = lerp(v.pitch, n[4], k); v.roll = lerp(v.roll, n[5], k); v.tyaw += wrapPi(n[6] - v.tyaw) * k; v.gpitch = lerp(v.gpitch, n[7], k);
      } else if (n) { v.pos.set(n[0], n[1], n[2]); v.yaw = n[3]; v.pitch = n[4]; v.roll = n[5]; v.tyaw = n[6]; v.gpitch = n[7]; }
    }
    v.group.position.copy(v.pos);
    v.group.rotation.set(v.pitch, v.yaw, v.roll);
    if (v.turret) { v.turret.rotation.y = v.tyaw - v.yaw; v.gun.rotation.x = v.gpitch - v.pitch; }
    if (v.prop && v.driver) v.prop.rotation.z += dt * 40;
  }
}
const vehState = (v) => [r2(v.pos.x), r2(v.pos.y), r2(v.pos.z), r2(v.yaw), r2(v.pitch), r2(v.roll), r2(v.tyaw), r2(v.gpitch)];

// ---------------------------------------------------------------- conquest: three points to capture and hold
const conq = { pts: [], score: [0, 0], goal: 400 };
const conqOn = () => gameMode === 'conq';
const modeScore = (t) => (conqOn() ? Math.floor(conq.score[t]) : gameMode === 'ops' ? ops.wins[t] : teamScore(t));
const conqGroup = new THREE.Group();
scene.add(conqGroup);
function setupConq() { // (re)place the points for the current map and size; who owns what is kept
  const where = land() ? [[6, 46], [5, 5], [-6, -46]] : fixedMap() && fixedPts.length === 3 ? fixedPts : [[5, S - 10], [-5, 5], [-5, -(S - 10)]], r = land() ? 8 : 4.5;
  conqGroup.clear();
  conq.pts = where.map(([x, z], i) => {
    const old = conq.pts[i], y = groundH(x, z);
    const ringMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const beamM = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.35, r, 48), ringMat); ring.rotation.x = -Math.PI / 2; ring.position.set(x, y + 0.06, z); ring.renderOrder = 3;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 26, 12, 1, true), beamM); beam.position.set(x, y + 13, z);
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'); g.font = '800 50px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 7; g.strokeStyle = 'rgba(0,0,0,.8)'; g.strokeText('ABC'[i], 32, 34); g.fillStyle = '#fff'; g.fillText('ABC'[i], 32, 34);
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false, depthWrite: false })); tag.scale.set(2.2, 2.2, 1); tag.position.set(x, y + 5, z); tag.renderOrder = 11;
    conqGroup.add(ring, beam, tag);
    return { x, z, y, r, own: old ? old.own : -1, prog: old ? old.prog : 0, ringMat, beamM, tag };
  });
}
function resetConq() { conq.score[0] = conq.score[1] = 0; for (const p of conq.pts) { p.own = -1; p.prog = 0; } }
function capFx(m) {
  const p = conq.pts[m.i];
  if (!p) return;
  p.own = m.own;
  announce(`Punkt ${'ABC'[m.i]} gehört jetzt Team ${TEAM_NAME[m.own]}`);
  tone(m.own === player.team ? 700 : 300, m.own === player.team ? 1050 : 200, 0.25, 0.22, 'triangle');
}
function updateConq(dt) {
  conqGroup.visible = conqOn();
  if (!conqOn()) return;
  for (let i = 0; i < conq.pts.length; i++) {
    const p = conq.pts[i];
    if (authority()) {
      let net = 0; // fighters of team 1 minus fighters of team 0 standing on the point
      for (const f of fighters) {
        if (!f.alive || !f.active || (f.inVeh && f.inVeh.air)) continue;
        if (Math.hypot(f.pos.x - p.x, f.pos.z - p.z) < p.r && Math.abs(f.pos.y - p.y) < 6) net += f.team === 1 ? 1 : -1;
      }
      if (net) p.prog = clamp(p.prog + Math.sign(net) * Math.min(Math.abs(net), 3) * dt / 7, -1, 1);
      else if (p.own >= 0) p.prog = clamp(p.prog + (p.own === 1 ? 1 : -1) * dt / 14, -1, 1); // left alone it settles back to its owner
      const own = p.prog >= 1 ? 1 : p.prog <= -1 ? 0 : p.own;
      if (own !== p.own) { const m = { t: 'cap', i, own }; broadcast(m); capFx(m); }
      if (p.own >= 0) conq.score[p.own] += dt;
    }
    const c = p.own < 0 ? 0xdddddd : TEAM_COL[p.own];
    p.ringMat.color.setHex(c); p.beamM.color.setHex(c); p.tag.material.color.setHex(c);
  }
}
// ---------------------------------------------------------------- chat
function chatShow(m) {
  const row = document.createElement('div'), b = document.createElement('b'), f = fighterById(m.id);
  b.textContent = String(m.name || '?').slice(0, 14) + ': ';
  if (f && tdm()) b.style.color = hex(TEAM_COL[f.team]);
  row.append(b, document.createTextNode(String(m.m).slice(0, 120)));
  $('chatlog').append(row);
  while ($('chatlog').children.length > 7) $('chatlog').firstChild.remove();
  setTimeout(() => row.classList.add('old'), 14000);
  tone(900, 900, 0.03, 0.08, 'sine');
}
function chatSend(text) {
  text = String(text).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 120);
  if (!text || mode === 'solo') return;
  if (mode === 'client') return sendHost({ t: 'chat', m: text });
  const m = { t: 'chat', id: player.id, name: player.name, m: text };
  broadcast(m);
  chatShow(m);
}
function chatClose() { $('chatin').value = ''; $('chatin').blur(); if (state === 'playing') $('chatin').classList.add('hidden'); }
$('chatin').addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Enter') { chatSend($('chatin').value); chatClose(); }
  if (e.key === 'Escape') chatClose();
});
$('chatin').addEventListener('keyup', (e) => e.stopPropagation());
// ---------------------------------------------------------------- lobby, teams, map vote
const LOBBY = !DEBUG || new URLSearchParams(location.search).has('lobby'); // rooms open in a waiting room (tests skip it)
let lobby = false, wantLockUntil = 0;
const votes = new Map(); // map vote for the next round: who wants which map
let voteCount = {};
function setVotes(c) { voteCount = {}; if (c && typeof c === 'object') for (const k of KINDS) if (c[k] > 0) voteCount[k] = c[k] | 0; showVotes(); }
function tallyVotes() {
  const c = {};
  for (const k of votes.values()) c[k] = (c[k] || 0) + 1;
  broadcast({ t: 'votes', c });
  setVotes(c);
}
function showVotes() { for (const b of $('skind').children) b.textContent = kindName(b.dataset.k) + (voteCount[b.dataset.k] ? ` · ${voteCount[b.dataset.k]}` : ''); }
function castVote(id, k) { if (KINDS.includes(k)) { votes.set(id, k); tallyVotes(); } }
function startRound() { // authority only: the majority decides the map, then everybody spawns
  if (coop.on) return startMission(coop.i);
  const top = Object.entries(voteCount).sort((a, b) => b[1] - a[1]);
  if (top.length && (top.length === 1 || top[0][1] > top[1][1])) mapKind = top[0][0];
  votes.clear(); tallyVotes();
  lobby = false;
  showMode();
  resetMatch();
  setState('paused');
  lock();
}
function switchTeam(f) { // authority only
  if (!tdm()) return;
  const n = [0, 0];
  for (const o of fighters) if (o.active && o.kind !== 'bot') n[o.team]++;
  const to = 1 - f.team;
  if (n[to] + 1 - (n[f.team] - 1) > 1) { const m = { t: 'note', m: 'Wechsel nicht möglich – die Teams wären unausgeglichen.' }; if (f === player) announce(m.m); else sendTo(f.id, m); return; }
  f.team = to; f.teamSet = true;
  assignTeams();
  sendRoster();
  if (running() && f.alive) spawn(f); // straight to the new side
  if (state === 'ended') setState('ended');
}
function lobbyHtml() {
  const list = fighters.filter((f) => f.active && f.kind !== 'bot');
  const row = (f) => `<tr${f.isPlayer ? ' class="me"' : ''}><td></td><td><i class="dot" style="background:${tdm() ? hex(TEAM_COL[f.team]) : '#fff'}"></i>${esc(f.name)}</td><td colspan="3">${tdm() ? 'Team ' + TEAM_NAME[f.team] : ''}</td></tr>`;
  return `<table class="score"><tr><th></th><th>Im Raum</th><th colspan="3">${MODE_NAME[gameMode]} · ${kindName(mapKind)}</th></tr>${list.map(row).join('')}</table>`;
}

// ---------------------------------------------------------------- tactical rules (the arcade game stays as it is next to them)
// Tactical: pick a loadout, no healing by itself, wounds bleed until bandaged, leg hits slow you down, magazines are limited.
let tactical = false, tacPref = localStorage.getItem('kf-tac') === '1';
const opsOn = () => gameMode === 'ops'; // "Einsatz": rounds without respawn, always tactical
const tac = () => tactical || opsOn();
const PRIMARIES = [0, 6, 1, 2, 4], ITEMS = ['Schutzweste', 'Laservisier', 'Schalldämpfer', 'Leise Sohlen', 'Munitionsgurt'];
const ITEM_HELP = ['Rumpftreffer ziehen ein Drittel weniger', 'Deutlich weniger Streuung', 'Kein Radar-Signal, leiser Schuss', 'Keine Schrittgeräusche', 'Zwei Magazine und eine Granate mehr'];
const loadout = { side: localStorage.getItem('kf-side') === '7' ? 7 : 5, prim: PRIMARIES.includes(+localStorage.getItem('kf-prim')) ? +localStorage.getItem('kf-prim') : 0, item: clamp(+(localStorage.getItem('kf-item') || 0) | 0, 0, 4) };
const SPARE = { 0: 3, 1: 3, 2: 3, 4: 2, 5: 3, 6: 4, 7: 3 }; // spare magazines per weapon
const mags = WEAPONS.map(() => 0);
let slots = [0, 1, 2, 3, 4], bandT = 0, flagGrace = 0, deadFor = 0;
const hasItem = (f, i) => tac() && f.item === i;
const BAND = () => (tal(2, 2) ? 1.6 : 2.4);
function equip() { // called when the local player spawns
  slots = tac() ? [loadout.prim, loadout.side, 3] : [0, 1, 2, 3, 4, 7];
  charge = 0; player.tough = tal(2, 3);
  if (!slots.includes(cur)) cur = slots[0];
  if (tac()) cur = slots[0];
  player.item = tac() ? loadout.item : -1;
  player.bleed = player.legHit = false; bandT = 0;
  const gurt = hasItem(player, 4);
  for (let i = 0; i < WEAPONS.length; i++) mags[i] = (SPARE[i] || 0) + (gurt && SPARE[i] ? (i === 4 ? 1 : 2) : 0);
  if (tac()) { nades = gurt ? 2 : 1; }
  if (mode === 'client') sendHost({ t: 'kit', i: player.item, g: player.tough ? 1 : 0 });
  refreshWeaponHud();
}
function applyRules() { // things that only exist in the arcade game
  for (const p of allPads) p.mesh.visible = p.beam.visible = fits(p) && !tac();
  $('loadout').classList.toggle('hidden', !tac());
  for (const b of $('srules').children) b.classList.toggle('on', (b.dataset.v === '1') === tac());
  for (const b of $('rules').children) b.classList.toggle('on', (b.dataset.v === '1') === tacPref);
  for (const b of $('lprim').children) b.classList.toggle('on', +b.dataset.w === loadout.prim);
  for (const b of $('lside').children) b.classList.toggle('on', +b.dataset.w === loadout.side);
  for (const b of $('litem').children) b.classList.toggle('on', +b.dataset.i === loadout.item);
  $('itemhelp').textContent = ITEM_HELP[loadout.item] + ' · gilt ab dem nächsten Einstieg';
}
function setRules(on, who) { // authority only
  if (opsOn() || on === tactical) return;
  tactical = on;
  applyRules();
  if (state === 'ended') { broadcast({ t: 'cfg', mode: gameMode, tac: tactical }); setState('ended'); } else resetMatch();
  announce(`${who}: ${on ? 'Taktik-Regeln' : 'Arcade-Regeln'}`);
}
// the laser sight shows where the weapon points
const laserDot = new THREE.Mesh(unitBox, new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 0.1, 0.1), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
laserDot.visible = false;
scene.add(laserDot);
function updateTactical(dt) {
  if (!player.alive) deadFor += dt; else deadFor = 0;
  // bandaging: hold B for a moment; it stops the bleeding and frees the leg
  const wounded = tac() && player.alive && (player.bleed || player.legHit);
  if (wounded && keys.KeyB && !driving) {
    bandT += dt;
    if (bandT >= BAND()) {
      bandT = 0; player.bleed = player.legHit = false; flagGrace = performance.now() + 900;
      if (mode === 'client') sendHost({ t: 'band' });
      tone(500, 760, 0.12, 0.2, 'triangle');
    }
  } else bandT = 0;
  laserDot.visible = false;
  if (hasItem(player, 1) && player.alive && !driving && !WEAPONS[cur].melee && state === 'playing') {
    _d.set(0, 0, -1).applyQuaternion(camera.quaternion);
    const t = rayWorld(camera.position, _d);
    if (t < 120) { laserDot.visible = true; laserDot.position.copy(camera.position).addScaledVector(_d, t - 0.03); laserDot.scale.setScalar(0.03 + t * 0.004); }
  }
  if (!authority()) return;
  for (const f of fighters) { // bleeding and bots that patch themselves up
    if (!tac() || !f.active || !f.alive) { f.bleed = f.legHit = false; continue; }
    if (f.kind === 'bot' && (f.bleed || f.legHit) && (f.bandT = (f.bandT || 0) + dt) > 6) { f.bleed = f.legHit = false; f.bandT = 0; }
    if (!f.bleed) continue;
    f.hp -= 2.2 * dt;
    if (f.hp <= 1) { f.hp = 0.5; const by = f.lastAttacker && f.lastAttacker.active ? f.lastAttacker : f; f.protectUntil = 0; damage(f, by, 5, false, 1); } // bled out: credit whoever caused the wound
  }
}
// ---- "Einsatz": short rounds, no respawn, first team to win five rounds
const ops = { wins: [0, 0], over: 0, goal: 5 };
function roundFx(m) {
  ops.wins[0] = m.wins[0]; ops.wins[1] = m.wins[1];
  announce(m.w < 0 ? 'Runde unentschieden' : `Runde an Team ${TEAM_NAME[m.w]}`);
  tone(m.w === player.team ? 620 : 300, m.w === player.team ? 930 : 220, 0.3, 0.25, 'triangle');
}
function updateOps(dt) { // authority only
  if (!opsOn()) return;
  if (ops.over > 0) {
    if ((ops.over -= dt) > 0) return;
    ops.over = 0; timeLeft = 150; // next round: same map, repaired; everybody back in
    buildMap(mapSeed, sizeFor());
    broadcast({ t: 'reset', seed: mapSeed, size: S, mode: gameMode, kind: mapKind, tac: tactical, keep: true });
    for (const f of fighters) if (f.active) spawn(f);
    return;
  }
  const n = [0, 0], alive = [0, 0];
  for (const f of fighters) if (f.active) { n[f.team]++; if (f.alive) alive[f.team]++; }
  if (!n[0] || !n[1]) return; // nobody to fight against
  if (alive[0] && alive[1] && timeLeft > 0) return;
  const w = alive[0] > alive[1] ? 0 : alive[1] > alive[0] ? 1 : -1;
  if (w >= 0) ops.wins[w]++;
  const m = { t: 'round', w, wins: ops.wins };
  broadcast(m); roundFx(m);
  if (w >= 0 && ops.wins[w] >= ops.goal) return endMatch();
  ops.over = 4.5;
}
function spectated() { // whom a fallen player watches in "Einsatz"
  if (player.alive || !opsOn() || deadFor < 1.4) return null;
  return fighters.find((f) => f !== player && f.alive && f.active && f.team === player.team && !f.inVeh) || fighters.find((f) => f !== player && f.alive && f.active && !f.inVeh) || null;
}

// ---------------------------------------------------------------- loot boxes
// floating crates on the map; walking into one opens it and gives a random item. The authority rolls the loot.
const LOOT = { heal: ['Verbandskasten', 0, '+60 Gesundheit'], ammo: ['Munitionskiste', 0, 'Magazine und Granaten voll'],
  armor: ['Panzerweste', 1, '+50 Gesundheit über das Maximum'], speed: ['Tempo-Schub', 1, '12 Sekunden schneller'], dmg: ['Doppelschaden', 2, '12 Sekunden doppelter Schaden'] };
const TIERS = [['Gewöhnlich', 0xdfe6f5], ['Selten', 0x5aa2ff], ['Episch', 0xc77dff]];
const loot = [];
const buffs = { dmg: 0, speed: 0 }; // remaining seconds, for the local player's HUD and movement
const lootGroup = new THREE.Group();
scene.add(lootGroup);
const lootGeo = { box: new THREE.BoxGeometry(0.8, 0.8, 0.8), trim: new THREE.BoxGeometry(0.87, 0.1, 0.87), ring: new THREE.RingGeometry(0.72, 0.95, 36) };
const lootMats = [new THREE.Color(1.8, 1.3, 0.5), new THREE.Color(1.5, 0.6, 1.8)].map((c) => ({ trim: new THREE.MeshBasicMaterial({ color: c }),
  ring: new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }) }));
const lootBoxGeo = lootMats.map((m) => mergeGeometries([colourBox(0.8, 0.8, 0.8, 0, 0, 0, 0x1e2136), colourBox(0.87, 0.1, 0.87, 0, -0.27, 0, m.trim.color), colourBox(0.87, 0.1, 0.87, 0, 0.27, 0, m.trim.color)]));
const lootBoxMat = new THREE.MeshBasicMaterial({ vertexColors: true });
function setupLoot() {
  lootGroup.clear();
  loot.length = 0;
  for (const s of lootSpots) {
    const m = lootMats[s.rich ? 1 : 0], g = new THREE.Group();
    g.add(new THREE.Mesh(lootBoxGeo[s.rich ? 1 : 0], lootBoxMat)); // crate and glowing trims in one piece
    const ring = new THREE.Mesh(lootGeo.ring, m.ring);
    ring.rotation.x = -Math.PI / 2; ring.position.set(s.x, s.y + 0.05, s.z);
    lootGroup.add(g, ring);
    loot.push({ x: s.x, y: s.y, z: s.z, rich: s.rich, ext: s.ext, off: !fits(s), active: true, respawnT: 0, mesh: g, ring });
  }
}
function openLoot(i, f) { // authority only
  const b = loot[i], r = Math.random();
  const tier = b.rich ? (r < 0.55 ? 1 : 2) : r < 0.6 ? 0 : r < 0.92 ? 1 : 2;
  const keys = Object.keys(LOOT).filter((k) => LOOT[k][1] === tier), k = keys[(Math.random() * keys.length) | 0];
  b.respawnT = 18;
  if (k === 'heal') f.hp = Math.max(f.hp, Math.min(100, f.hp + 60));
  if (k === 'armor') f.hp = Math.min(150, f.hp + 50);
  if (k === 'dmg') f.dmgT = 12;
  if (k === 'speed') f.speedT = 12;
  const m = { t: 'loot', b: i, id: f.id, k };
  broadcast(m);
  lootFx(m);
}
function lootFx(m) { // presentation + effects that live on the opener's own machine
  const b = loot[m.b], f = fighterById(m.id), def = LOOT[m.k];
  if (!b || !f || !def) return;
  const tier = TIERS[def[1]];
  b.active = false;
  addSparks(_a.set(b.x, b.y + 0.9, b.z), tier[1], 20, 2.4, 1.7);
  const sp = spatial(b.x, b.z, 30);
  for (let n = 0; n <= def[1] + 1; n++) tone(520 * 1.26 ** n, 520 * 1.26 ** n, 0.1, (f === player ? 0.25 : sp.vol * 0.15), 'triangle', n * 0.07);
  const row = document.createElement('div');
  row.innerHTML = `<b${f.isPlayer ? ' class="me"' : ''}>${esc(f.name)}</b><em>◆</em>${def[0]}`;
  if (f.isPlayer) row.className = 'mine';
  $('feed').prepend(row);
  setTimeout(() => row.remove(), 5000);
  while ($('feed').children.length > 5) $('feed').lastChild.remove();
  if (f !== player) return;
  banner(`Lootbox · ${tier[0]}`, def[0], def[2]);
  if (profile.ok) fetch(`${RELAY.replace(/^ws/, 'http')}/api/find?pid=${PID}`).then((r) => (r.ok ? r.json() : null)).then((m) => { if (m && m.find >= 100) setTimeout(() => onXp(m), 1800); else if (m) setProfile(m); }).catch(() => {}); // the server rolls whether the box also held a piece of clothing
  if (m.k === 'ammo') { for (let i = 0; i < WEAPONS.length; i++) ammo[i] = WEAPONS[i].mag; nades = 2; special.s = special.f = 1; reloadT = 0; }
  if (m.k === 'speed') buffs.speed = 12;
  if (m.k === 'dmg') buffs.dmg = 12;
}
function updateLoot(dt) {
  for (let i = 0; i < loot.length; i++) {
    const b = loot[i];
    b.mesh.visible = b.ring.visible = b.active && !b.off && !tac();
    if (b.off || tac()) continue;
    if (b.active) { b.mesh.rotation.y += dt * 1.6; b.mesh.position.set(b.x, b.y + 0.9 + Math.sin(uTime.value * 2.4 + i) * 0.12, b.z); }
    if (!authority()) continue;
    if (!b.active) { if ((b.respawnT -= dt) <= 0) b.active = true; continue; }
    for (const f of fighters) {
      if (f.alive && f.active && Math.abs(f.pos.x - b.x) < 1.1 && Math.abs(f.pos.z - b.z) < 1.1 && Math.abs(f.pos.y - b.y) < 1.4) { openLoot(i, f); break; }
    }
  }
}
// destructible environment: the shooter reports damage, the authority keeps the hit points and announces destruction
function hitBox(i, dmg) {
  const b = boxes[i];
  if (!b || !(b.hp > 0) || b.dead) return;
  tintBox(b, 0.95);
  if (mode === 'client') sendHost({ t: 'bhit', i, d: r2(dmg) }); else boxDamage(i, dmg);
}
function boxDamage(i, dmg) { // authority only
  const b = boxes[i];
  if (!b || !(b.hp > 0) || b.dead) return;
  b.hp -= dmg;
  if (b.hp <= 0) { broadcast({ t: 'bdes', i }); destroyBox(i); }
}
function destroyBox(i, quiet = false) {
  const b = boxes[i];
  if (!Number.isInteger(i) || !b || b.dead || !b.inst) return;
  b.dead = true;
  if (!quiet) {
    const vol = (b.max.x - b.min.x) * (b.max.y - b.min.y) * (b.max.z - b.min.z);
    _a.addVectors(b.min, b.max).multiplyScalar(0.5);
    addSparks(_a, b.color, 10, 1, 1.6);
    addChunks(b.home.min, b.home.max, b.color, clamp(Math.round(vol * 2.2), 6, 34), 1, clamp(Math.cbrt(vol) * 0.22, 0.18, 0.5));
    dustBurst(_a.x, b.home.min.y + 0.3, _a.z, clamp(Math.round(vol * 0.9), 4, 16), Math.min(2.2, Math.cbrt(vol) * 0.6), clamp(Math.cbrt(vol) * 1.1, 1.2, 3.6));
    const sp = spatial(_a.x, _a.z, 45);
    noiseBurst(sp.vol * 0.7, 1100, 110, 0.4, sp.pan);
  }
  seatBox(b);
  dropDecalsOf(i);
  refreshGlows();
  buildRoofMap();
  buildNav();
  drawMap();
  for (const bot of bots) bot.path = null;
  for (let k = 5; k < boxes.length; k++) { // whatever rested on it comes down too (same result on every machine)
    const o = boxes[k];
    if (!o.dead && o.needs && o.needs.of.filter((j) => !boxes[j].dead).length < o.needs.min) destroyBox(k, quiet);
  }
}
function onMapBuilt() { // called by buildMap once the world exists
  drawMap();
  setupLoot();
  clearProjs();
  setupVehicles();
  setupConq();
  clearDecals(); smokes.length = 0;
  for (const p of puffs) p.life = 0;
  applyAtmosphere();
}

// ---------------------------------------------------------------- input
const keys = {};
const input = { fire: false, ads: false, fresh: false, adsFresh: false };
const locked = () => DEBUG || document.pointerLockElement === canvas;
addEventListener('keydown', (e) => {
  if (state !== 'playing') return;
  if (e.code === 'Enter' && mode !== 'solo') { // open the chat line
    e.preventDefault();
    for (const k in keys) keys[k] = false;
    $('chatin').classList.remove('hidden'); $('chatin').focus();
    return;
  }
  keys[e.code] = true;
  if (e.code === 'Tab') { e.preventDefault(); showBoard(true); }
  if (e.code === 'KeyR') startReload();
  if (e.code === 'KeyE' && !e.repeat) useVehicle();
  if (driving) return; // the hand weapons stay holstered in a vehicle
  if (e.code === 'KeyG' && !e.repeat) throwNade();
  if (e.code === 'KeyQ' && !e.repeat) throwSpecial('s');
  if (e.code === 'KeyF' && !e.repeat) throwSpecial('f');
  if (e.code.startsWith('Digit')) { const i = +e.code[5] - 1; if (i >= 0 && i < slots.length) selectWeapon(slots[i]); }
  if (e.code === 'Space') e.preventDefault();
});
addEventListener('keyup', (e) => { keys[e.code] = false; if (e.code === 'Tab') showBoard(false); });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; input.fire = input.ads = false; });
addEventListener('mousemove', (e) => {
  if (state !== 'playing' || !locked() || !player.alive) return;
  const k = 0.0022 * sens * (camera.fov / BASE_FOV);
  player.yaw -= e.movementX * k;
  pitch = clamp(pitch - e.movementY * k, -1.55, 1.55);
});
addEventListener('mousedown', (e) => {
  if (state !== 'playing' || !locked()) return;
  if (e.button === 0) { input.fire = true; input.fresh = true; }
  if (e.button === 2) { input.ads = true; input.adsFresh = true; }
});
addEventListener('mouseup', (e) => {
  if (e.button === 0) { input.fire = false; input.fresh = false; }
  if (e.button === 2) input.ads = false;
});
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('wheel', (e) => {
  if (state === 'playing' && !driving) selectWeapon(slots[(Math.max(slots.indexOf(cur), 0) + (e.deltaY > 0 ? 1 : slots.length - 1)) % slots.length]);
}, { passive: true });

// ---------------------------------------------------------------- player, bots, puppets
const STEP = 1 / 120, viewPrev = new V3(), viewPos = new V3();
let simAcc = 0, eyeH = EYE;
function updatePlayer(dt) {
  if (!player.alive) return;
  const f = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
  const s = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
  let wx = -Math.sin(player.yaw) * f + Math.cos(player.yaw) * s;
  let wz = -Math.cos(player.yaw) * f - Math.sin(player.yaw) * s;
  const len = Math.hypot(wx, wz);
  if (len > 0) { wx /= len; wz /= len; }
  if (keys.KeyC || keys.ShiftLeft) player.crouch = true; else if (player.crouch && !collides(player.pos, H)) player.crouch = false; // stand up only where there is room
  if (player.prot && (len > 0 || keys.Space)) endProtection(player);
  const speed = len > 0 ? (player.crouch ? 0.5 : 1) * (tac() && player.legHit ? 0.6 : 1) * (bandT > 0 ? 0.5 : 1) * 7.2 * WEAPONS[cur].move * moveK() * (charge > 0 ? 0.8 : 1) * (buffs.speed > 0 ? 1.25 : 1) * (1 - ads * 0.4) : 0;
  for (simAcc = Math.min(simAcc + dt, 0.1); simAcc >= STEP; simAcc -= STEP) { viewPrev.copy(player.pos); stepFighter(player, wx, wz, speed, !!keys.Space, STEP); }
  const sp = Math.hypot(player.vel.x, player.vel.z);
  if (player.onGround && sp > 2 && (player.stepDist += sp * dt) > 2.5) { player.stepDist = 0; sfxStep(0.055); }
  recoilPitch *= Math.exp(-9 * dt);
}
const enemiesOf = (b) => fighters.filter((o) => o !== b && o.active && o.alive && !mate(o, b));
function goTo(b, to, min = 0) { // plan a route; false if there is none
  const p = findPath(b.pos, to);
  if (!p || p.length <= min) return false;
  b.path = p; b.pathIdx = 0; b.goal = { x: to.x, z: to.z };
  return true;
}
// where to next? Bots do not wander about: they go where something is to be had or where the fighting is
function newGoal(b) {
  for (let i = 0; i < 6; i++) {
    let near = null, sp = 14;
    const r = Math.random(), foes = enemiesOf(b);
    if (conqOn() && r < 0.75) { const open = conq.pts.filter((p) => p.own !== b.team); near = (open.length ? open : conq.pts)[(Math.random() * (open.length || conq.pts.length)) | 0]; sp = near.r * 0.6; }
    else if (b.story === 'ally' && r < 0.6) { // allies stay close to the people they fight for
      const humans = fighters.filter((f) => f.kind !== 'bot' && f.active && f.alive);
      if (humans.length) { near = humans[(Math.random() * humans.length) | 0].pos; sp = 7; }
    } else if (b.hp < 60 && r < 0.5 && !story.on) { // hurt: fetch a loot box
      const boxes = loot.filter((l) => l.active && !l.off && l.y < 0.5);
      if (boxes.length) { near = boxes.reduce((m, l) => (Math.hypot(l.x - b.pos.x, l.z - b.pos.z) < Math.hypot(m.x - b.pos.x, m.z - b.pos.z) ? l : m)); sp = 0.5; }
    } else if (foes.length && r < (opsOn() || story.on ? 0.85 : 0.6)) { // towards the enemy, roughly: nobody knows exactly where they are
      near = foes[(Math.random() * foes.length) | 0].pos; sp = land() ? 22 : 11;
    }
    if (!near && land()) near = SPAWNS[(Math.random() * SPAWNS.length) | 0]; // outdoors the bots stay around the bases and the village
    if (goTo(b, near ? { x: near.x + rand(-sp, sp), z: near.z + rand(-sp, sp) } : { x: rand(-S + 2, S - 2), z: rand(-S + 2, S - 2) }, near && sp < 1 ? 0 : 2)) return;
  }
  b.path = null; b.goal = null;
}
function pickTarget(b) {
  let best = null, bestD = 75;
  const fx = -Math.sin(b.yaw), fz = -Math.cos(b.yaw);
  for (const o of fighters) {
    if (o === b || !o.alive || !o.active || o.prot || mate(o, b)) continue;
    const dx = o.pos.x - b.pos.x, dz = o.pos.z - b.pos.z, d = Math.hypot(dx, dz);
    if (d >= bestD) continue;
    const inView = d < 9 || (dx * fx + dz * fz) / (d || 1) > 0.4 || (o === b.attacker && now - b.attackerT < 3);
    if (inView && hasLOS(b, o)) { best = o; bestD = d; }
  }
  return best;
}
function botShoot(b, t, dist) {
  const tSpeed = Math.hypot(t.vel.x, t.vel.z);
  const chance = clamp(0.6 - dist * 0.011, 0.1, 0.6) * (tSpeed > 5 ? 0.75 : 1) * (t.onGround ? 1 : 0.8) * skill();
  const hit = Math.random() < chance;
  const head = hit && Math.random() < 0.06, leg = !head && Math.random() < 0.25;
  _a.set(b.pos.x - Math.sin(b.yaw) * 0.7, b.pos.y + 1.25, b.pos.z - Math.cos(b.yaw) * 0.7);
  _b.set(t.pos.x, t.pos.y + 1.1, t.pos.z);
  if (!hit) { _b.x += rand(-1, 1); _b.y += rand(-0.3, 1.2); _b.z += rand(-1, 1); _b.sub(_a).multiplyScalar(1.4).add(_a); }
  b.protectUntil = 0;
  const m = { t: 'shot', id: b.id, a: _a.toArray().map(r2), b: _b.toArray().map(r2) };
  broadcast(m);
  shotFx(m);
  if (hit) damage(t, b, (head ? 18 : leg ? 7 : 11) * (b.dmgMul || 1), head, head ? 0 : leg ? 2 : 1);
}
function botAI(b, dt) {
  b.thinkT -= dt; b.repathT -= dt; b.fireCd -= dt; b.pauseT -= dt; b.strafeT -= dt; b.huntT = (b.huntT || 0) - dt; b.fleeT = (b.fleeT || 0) - dt;
  let think = false;
  if (b.blindT > 0) { b.blindT -= dt; b.target = null; b.seeT = 0; } // flashed: sees nothing
  else if (b.thinkT <= 0) { b.thinkT = 0.25; b.target = pickTarget(b); think = true; }
  const t = b.target && b.target.alive && b.target.active ? b.target : null;
  let wx = 0, wz = 0, speed = b.speedT > 0 ? 6.8 : 5.4, desiredYaw = b.yaw;

  if (t) {
    const dx = t.pos.x - b.pos.x, dz = t.pos.z - b.pos.z, dist = Math.hypot(dx, dz) || 1;
    desiredYaw = Math.atan2(-dx, -dz);
    b.seeT += dt;
    b.seen = { x: t.pos.x, z: t.pos.z }; b.huntT = 7; // remember where the enemy was: that is where to look when they slip away
    let diff = desiredYaw - b.yaw;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    b.rocketCd = (b.rocketCd || 0) - dt;
    if (t.inVeh && t.inVeh.kind === 'tank') { // bullets are useless against armour: answer with a rocket now and then
      if (b.seeT > 0.8 / skill() && Math.abs(diff) < 0.3 && b.rocketCd <= 0 && dist < 60 && dist > 7) {
        b.rocketCd = rand(5, 7.5) / skill();
        b.protectUntil = 0;
        const from = new V3(b.pos.x - Math.sin(b.yaw) * 0.8, b.pos.y + 1.4, b.pos.z - Math.cos(b.yaw) * 0.8);
        const vel = new V3(t.pos.x + rand(-1.6, 1.6) / skill(), t.pos.y + 1.1 + rand(-0.5, 0.9), t.pos.z + rand(-1.6, 1.6) / skill()).sub(from).normalize().multiplyScalar(52);
        spawnProj('r', b, from, vel, true);
        broadcast({ t: 'proj', k: 'r', id: b.id, p: from.toArray().map(r2), v: vel.toArray().map(r2) });
        const sp = spatial(from.x, from.z, 70);
        noiseBurst(sp.vol * 0.5, 1400, 300, 0.5, sp.pan);
      }
    } else if (b.seeT > 0.45 / skill() && Math.abs(diff) < 0.3 && b.fireCd <= 0 && b.pauseT <= 0) {
      botShoot(b, t, dist);
      b.fireCd = 0.115;
      if (--b.burst <= 0) { b.burst = 3 + ((Math.random() * 4) | 0); b.pauseT = rand(0.45, 1.0); }
    }
    if (b.hp < 32 && b.fleeT <= 0 && b.story !== 'boss' && !opsOn() && think) { // badly hurt: break off, out of sight, and come back healed
      let best = null, bestD = 0;
      for (let k = 0; k < 5; k++) { const sp = SPAWNS[(Math.random() * SPAWNS.length) | 0], d = Math.hypot(sp.x - t.pos.x, sp.z - t.pos.z) - Math.hypot(sp.x - b.pos.x, sp.z - b.pos.z) * 0.5; if (d > bestD) { bestD = d; best = sp; } }
      if (best && goTo(b, best, 2)) b.fleeT = 5;
    }
    if (b.fleeT > 0) { /* keeps running along its route, shooting over the shoulder */ }
    else if (dist < 14) { // close combat: circle the enemy, but never into a wall
      if (b.strafeT <= 0) { b.strafeT = rand(0.6, 1.5); b.strafeDir = Math.random() < 0.5 ? -1 : 1; }
      let sx = (-dz / dist) * b.strafeDir, sz = (dx / dist) * b.strafeDir;
      if (!walkable(b.pos.x, b.pos.z, b.pos.x + sx * 1.3, b.pos.z + sz * 1.3)) { b.strafeDir *= -1; sx = -sx; sz = -sz; if (!walkable(b.pos.x, b.pos.z, b.pos.x + sx * 1.3, b.pos.z + sz * 1.3)) sx = sz = 0; }
      const adv = dist > 7 ? 0.4 : dist < 4 ? -0.6 : 0, ok = adv === 0 || walkable(b.pos.x, b.pos.z, b.pos.x + dx / dist * Math.sign(adv) * 1.2, b.pos.z + dz / dist * Math.sign(adv) * 1.2);
      wx = sx + (ok ? dx / dist * adv : 0); wz = sz + (ok ? dz / dist * adv : 0);
      speed = 4.4; b.path = null; b.goal = null;
      if (wx === 0 && wz === 0) { wx = 1e-6; } // boxed in: stand and fight
    } else if (b.repathT <= 0) { b.repathT = 1.2; goTo(b, t.pos); }
  } else {
    b.seeT = 0;
    if (think) {
      const a = b.attacker && b.attacker.alive && now - b.attackerT < 2.5 ? b.attacker : null; // shot from somewhere unseen: go and look
      let heard = null, hd = 38; // gunfire nearby gives its position away
      if (!a) for (const o of fighters) { if (o === b || !o.alive || !o.active || mate(o, b) || now - (o.shotT ?? -99) > 1.2) continue; const d = Math.hypot(o.pos.x - b.pos.x, o.pos.z - b.pos.z); if (d < hd) { hd = d; heard = o; } }
      const src = a || heard;
      if (src && b.fleeT <= 0 && (b.huntT <= 5 || !b.path)) { b.seen = { x: src.pos.x, z: src.pos.z }; b.huntT = 7; b.hunting = false; }
      if (b.huntT > 0 && b.seen && !b.hunting && b.fleeT <= 0) { b.hunting = goTo(b, b.seen); if (!b.hunting) b.huntT = 0; }
    }
    if (b.huntT <= 0) b.hunting = false;
  }
  if (t) b.hunting = false;

  if (wx === 0 && wz === 0) {
    if (!b.path || b.pathIdx >= b.path.length) { b.hunting = false; b.huntT = Math.min(b.huntT, 0); newGoal(b); }
    if (b.path && b.pathIdx < b.path.length) {
      let n = b.path[b.pathIdx];
      const last = b.pathIdx === b.path.length - 1;
      if (Math.hypot(n.x - b.pos.x, n.z - b.pos.z) < (last ? 0.5 : 0.75)) { if (++b.pathIdx < b.path.length) n = b.path[b.pathIdx]; }
      else if (think && !last && walkable(b.pos.x, b.pos.z, b.path[b.pathIdx + 1].x, b.path[b.pathIdx + 1].z)) n = b.path[++b.pathIdx]; // the corner after next is already in reach
      wx = n.x - b.pos.x; wz = n.z - b.pos.z;
      if (!t) desiredYaw = Math.atan2(-wx, -wz);
    }
  }
  let len = Math.hypot(wx, wz);
  if (len > 1e-3) { wx /= len; wz /= len; } else { wx = wz = len = 0; }
  if (len > 0) for (const o of fighters) { // do not walk into each other
    if (o === b || !o.alive || !o.active) continue;
    const ox = b.pos.x - o.pos.x, oz = b.pos.z - o.pos.z, d = Math.hypot(ox, oz);
    if (d < 1.1 && d > 0.01 && Math.abs(o.pos.y - b.pos.y) < 1.5) { wx += ox / d * (1.1 - d) * 1.6; wz += oz / d * (1.1 - d) * 1.6; }
  }

  const sp = Math.hypot(b.vel.x, b.vel.z);
  b.stuckT = len > 0 && sp < 0.6 ? b.stuckT + dt : 0;
  if (sp > 2.5) b.stuckN = 0;
  let jump = false;
  if (b.stuckT > 0.45) { // something is in the way: hop first, then find another way round, then give the place up
    b.stuckT = 0; jump = true; b.strafeDir *= -1;
    b.stuckN = (b.stuckN || 0) + 1;
    if (b.stuckN >= 4 || !b.goal) { b.path = null; b.goal = null; b.stuckN = 0; b.hunting = false; b.huntT = 0; }
    else if (b.stuckN >= 2 && !goTo(b, b.goal)) { b.path = null; b.goal = null; }
  }

  let diff = desiredYaw - b.yaw;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  b.yaw += clamp(diff, -7 * dt, 7 * dt);
  stepFighter(b, wx, wz, len > 0 ? speed : 0, jump, dt);
  b.animSpeed = sp;
}
// fighters simulated elsewhere: glide towards the last position received over the network
function setNetTarget(f, x, y, z, yaw) {
  const n = f.net;
  if (n.has) f.vel.set((x - n.x) / 0.066, 0, (z - n.z) / 0.066); else f.vel.set(0, 0, 0);
  f.onGround = Math.abs(y - n.y) < 0.02;
  if (!n.has || Math.hypot(x - n.x, z - n.z) > 6) { n.buf = []; f.pos.set(x, y, z); f.yaw = yaw; } // spawned or teleported: no blending
  (n.buf ||= []).push({ t: performance.now(), x, y, z, yaw });
  if (n.buf.length > 8) n.buf.shift();
  n.x = x; n.y = y; n.z = z; n.yaw = yaw; n.has = true;
}
function updatePuppet(f, dt) {
  const n = f.net, buf = n.buf;
  if (!n.has || !f.alive || !buf || !buf.length) { f.animSpeed = 0; return; }
  const rt = performance.now() - (mode === 'host' ? 70 : 100);
  let a = buf[0], b = buf[buf.length - 1];
  for (let i = buf.length - 1; i > 0; i--) if (buf[i - 1].t <= rt) { a = buf[i - 1]; b = buf[i]; break; }
  const k = clamp((rt - a.t) / Math.max(b.t - a.t, 1), 0, 1.25); // a late packet is bridged by a little extrapolation
  const ox = f.pos.x, oz = f.pos.z;
  f.pos.set(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k);
  f.yaw = a.yaw + Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw)) * Math.min(k, 1);
  f.animSpeed = Math.hypot(f.pos.x - ox, f.pos.z - oz) / Math.max(dt, 1e-4);
}
function animate(f, dt) {
  const m = f.mesh;
  if (f.inVeh && f.alive) { m.group.visible = false; return; }
  if (!f.alive) {
    f.deadT += dt;
    const k = Math.max(0, 1 - f.deadT / 0.2); // the body collapses into the cubes spawned by onKill
    m.group.visible = k > 0;
    m.group.scale.set(1 + (1 - k) * 0.5, k, 1 + (1 - k) * 0.5);
    m.tag.visible = m.mark.visible = false; m.shield.visible = false; m.flash.visible = false;
    return;
  }
  { const z = f.size || 1; m.group.scale.set(z, (f.crouch ? CROUCH_K : 1) * z, z); }
  m.shield.visible = f.prot;
  m.flash.visible = (f.flashT = (f.flashT || 0) - dt) > 0;
  m.group.visible = true;
  m.mark.visible = mate(f, player);
  m.tag.visible = mate(f, player) || !smokes.length || !smokeBetween(camera.position, _a.set(f.pos.x, f.pos.y + 1.2, f.pos.z));
  m.group.position.copy(f.pos);
  m.group.rotation.set(0, f.yaw, 0);
  f.walkPhase += f.animSpeed * dt * 1.9;
  if (f.animSpeed > 2.5 && (f.stepDist += f.animSpeed * dt) > 2.4) { // audible, locatable footsteps
    f.stepDist = 0;
    const sp = spatial(f.pos.x, f.pos.z, 34);
    if (!hasItem(f, 3)) sfxStep(sp.vol * 1.1, sp.pan);
    addPuff(f.pos.x, f.pos.y + 0.08, f.pos.z, rand(-0.3, 0.3), 0.35, rand(-0.3, 0.3), 0.15, 0.6, 0.5, 0xb8a890, 0.3);
  }
  const swing = Math.sin(f.walkPhase) * 0.7 * Math.min(f.animSpeed / 5, 1);
  if (m.fig) {
    if (f.kind === 'bot' && authority()) { const t = f.target; f.pitch = t && t.alive ? Math.atan2(t.pos.y - f.pos.y, Math.hypot(t.pos.x - f.pos.x, t.pos.z - f.pos.z) || 1) : 0; }
    f.lookUp = lerp(f.lookUp || 0, f.pitch || 0, Math.min(1, dt * 12));
    const seen = viewFrustum.intersectsSphere(_sph.set(_o.set(f.pos.x, f.pos.y + 1, f.pos.z), 6)); // generous, so shadows falling into view stay
    m.fig.root.visible = seen;
    f.animAcc = (f.animAcc || 0) + dt;
    if (seen && (camera.position.distanceToSquared(f.pos) < 900 || (frameNo + fighters.indexOf(f)) % 2 === 0)) { m.fig.update(f.animAcc, f.animSpeed, !f.onGround && !f.grounded, f.lookUp); f.animAcc = 0; }
    else if (f.animAcc > 0.25) f.animAcc = 0.25;
  }
  else { m.legs[0].rotation.x = swing; m.legs[1].rotation.x = -swing; }
}

// ---------------------------------------------------------------- HUD
const ranked = () => fighters.filter((f) => f.active).sort((a, b) => b.score - a.score || a.deaths - b.deaths);
const hex = (c) => '#' + c.toString(16).padStart(6, '0');
function boardHtml() {
  const head = '<table class="score"><tr><th>#</th><th>Name</th><th>Kills</th><th>Tode</th><th>Punkte</th></tr>';
  const row = (f, i) => `<tr${f.isPlayer ? ' class="me"' : ''}><td>${i + 1}</td><td><i class="dot" style="background:${hex(f.look === undefined || !f.mesh ? (tdm() ? TEAM_COL[f.team] : f.color) : f.look)}"></i>${esc(f.name)}${f.kind === 'bot' ? '<small>Bot</small>' : ''}</td><td>${f.kills}</td><td>${f.deaths}</td><td>${f.score}</td></tr>`;
  if (tdm()) {
    const order = teamScore(0) >= teamScore(1) ? [0, 1] : [1, 0];
    return head + order.map((t) => `<tr class="team"><td colspan="4" style="color:${hex(TEAM_COL[t])}">Team ${TEAM_NAME[t]}</td><td style="color:${hex(TEAM_COL[t])}">${teamScore(t)}</td></tr>` +
      ranked().filter((f) => f.team === t).map(row).join('')).join('') + '</table>';
  }
  return head + ranked().map(row).join('') + '</table>';
}
function statsHtml() {
  const kd = player.deaths ? (player.kills / player.deaths).toFixed(2) : player.kills.toFixed(2);
  const acc = stat.shots ? Math.round(stat.hits / stat.shots * 100) + '%' : '–';
  return `<div class="stats"><div><b>${player.kills}</b><span>Kills</span></div><div><b>${player.deaths}</b><span>Tode</span></div><div><b>${kd}</b><span>K/D</span></div><div><b>${acc}</b><span>Trefferquote</span></div><div><b>${stat.bestStreak}</b><span>Beste Serie</span></div></div>`;
}
function showBoard(on) {
  if (on) $('board').innerHTML = boardHtml();
  $('board').classList.toggle('hidden', !on);
}
function refreshWeaponHud() {
  $('wname').textContent = WEAPONS[cur].name;
  $('slots').innerHTML = slots.map((wi, k) => `<span class="${wi === cur ? 'on' : ''}"><kbd>${k + 1}</kbd>${WEAPONS[wi].short}</span>`).join('');
}

// radar: static map layer drawn once, rotated around the player every frame
const radar = $('radar'), rctx = radar.getContext('2d');
const mapCv = document.createElement('canvas');
function drawMap() {
  mapCv.width = mapCv.height = (S * 2 + 2) * 4; // also clears it
  const g = mapCv.getContext('2d');
  g.scale(4, 4); g.translate(S + 1, S + 1);
  g.fillStyle = 'rgba(255,255,255,0.07)'; g.fillRect(-S, -S, S * 2, S * 2);
  for (let pass = 0; pass < 2; pass++) for (let i = 5; i < boxes.length; i++) {
    const b = boxes[i], raised = b.min.y >= 2;
    if (raised !== (pass === 0) || b.max.y < 0.9) continue;
    g.fillStyle = raised ? 'rgba(94,224,208,0.2)' : 'rgba(255,255,255,0.42)';
    g.fillRect(b.min.x, b.min.z, b.max.x - b.min.x, b.max.z - b.min.z);
  }
  g.fillStyle = 'rgba(94,224,208,0.9)';
  for (const p of pads) g.fillRect(p.x - 1, p.z - 1, 2, 2);
}
function drawRadar() {
  const R = radar.width / 2, sc = R / (land() ? 60 : 32);
  rctx.clearRect(0, 0, R * 2, R * 2);
  rctx.save();
  rctx.beginPath(); rctx.arc(R, R, R, 0, Math.PI * 2); rctx.clip();
  rctx.fillStyle = 'rgba(13,11,28,0.62)'; rctx.fillRect(0, 0, R * 2, R * 2);
  rctx.translate(R, R); rctx.rotate(player.yaw); rctx.scale(sc, sc); rctx.translate(-player.pos.x, -player.pos.z);
  rctx.drawImage(mapCv, -S - 1, -S - 1, S * 2 + 2, S * 2 + 2);
  if (conqOn()) for (const p of conq.pts) { rctx.fillStyle = p.own < 0 ? '#dddddd' : hex(TEAM_COL[p.own]); rctx.globalAlpha = 0.5; rctx.beginPath(); rctx.arc(p.x, p.z, p.r, 0, Math.PI * 2); rctx.fill(); rctx.globalAlpha = 1; }
  for (const v of vehicles) if (v.alive) { rctx.fillStyle = v === driving ? '#ffffff' : tdm() ? hex(TEAM_COL[v.driver ? v.driver.team : v.team]) : '#cfd3dc'; const q = v.kind === 'tank' ? 4 : 6; rctx.fillRect(v.pos.x - q / 2, v.pos.z - q / 2, q, q); }
  for (const b of loot) if (b.active && !b.off && !tac()) { rctx.fillStyle = b.rich ? '#c77dff' : '#ffd27a'; rctx.fillRect(b.x - 0.9, b.z - 0.9, 1.8, 1.8); }
  for (const f of fighters) { // enemies show up when they are close or have just fired
    if (f === player || !f.active || !f.alive) continue;
    const friend = mate(f, player), near = Math.hypot(f.pos.x - player.pos.x, f.pos.z - player.pos.z) < 10;
    const a = friend || (near && !tac()) ? 1 : clamp(f.radarT, 0, 1); // team mates are always on the radar; tactical: enemies only when they fire
    if (a <= 0) continue;
    rctx.globalAlpha = a; rctx.fillStyle = friend ? hex(TEAM_COL[f.team]) : '#ff5a4a';
    rctx.beginPath(); rctx.arc(f.pos.x, f.pos.z, 1.5, 0, Math.PI * 2); rctx.fill();
  }
  rctx.restore();
  rctx.fillStyle = '#fff';
  rctx.beginPath(); rctx.moveTo(R, R - 13); rctx.lineTo(R + 9, R + 10); rctx.lineTo(R, R + 5); rctx.lineTo(R - 9, R + 10); rctx.closePath(); rctx.fill();
}

let hudCache = '', lastRank = 0, lastTl = 999, speedCache = '';
function updateHud(dt) {
  const w = WEAPONS[cur], hp = Math.ceil(player.hp);
  const list = ranked(), rank = list.indexOf(player) + 1;
  const tl = Math.max(0, Math.ceil(timeLeft));
  const rival = list[rank === 1 ? 1 : 0];
  const lowAmmo = !w.melee && w.mag > 1 && ammo[cur] <= Math.ceil(w.mag * 0.25);
  const key = [hp, ammo[cur], cur, tl, rank, list.length, player.score, rival && rival.id, rival && rival.score, reloadT > 0, player.alive, net.code, nades, special.s, special.f, mags[cur], tac(), player.bleed, player.legHit, mapName, Math.ceil(buffs.dmg), Math.ceil(buffs.speed), gameMode, player.team, tdm() && modeScore(0), tdm() && modeScore(1), conqOn() && conq.pts.map((p) => p.own + ':' + Math.round(p.prog * 20)).join()].join('|');
  if (key !== hudCache) {
    hudCache = key;
    $('hp').textContent = hp;
    $('hpfill').style.width = $('hplag').style.width = Math.min(hp, 100) + '%';
    $('health').classList.toggle('over', hp > 100);
    $('buffs').innerHTML = (buffs.dmg > 0 ? `<span class="dmg">×2 Schaden <b>${Math.ceil(buffs.dmg)}</b></span>` : '') + (buffs.speed > 0 ? `<span>Tempo <b>${Math.ceil(buffs.speed)}</b></span>` : '');
    $('health').classList.toggle('low', hp <= 35);
    $('ammo').textContent = ammo[cur];
    $('mag').textContent = tac() && !w.melee ? ` · ${mags[cur]} Mag` : '/' + w.mag;
    $('ammofill').style.width = (ammo[cur] / w.mag * 100) + '%';
    $('weapon').classList.toggle('low', lowAmmo);
    $('timer').textContent = `${(tl / 60) | 0}:${String(tl % 60).padStart(2, '0')}`;
    $('timer').classList.toggle('urgent', tl <= 10);
    if (tdm()) {
      const me = player.team, foe = 1 - me;
      $('myscore').textContent = modeScore(me); $('myscore').style.color = hex(TEAM_COL[me]);
      $('rank').textContent = `Dein Team · ${TEAM_NAME[me]}`;
      $('leadscore').textContent = modeScore(foe); $('leadscore').style.color = hex(TEAM_COL[foe]);
      $('leadname').textContent = `Team ${TEAM_NAME[foe]}` + (conqOn() ? ` · Ziel ${conq.goal}` : opsOn() ? ` · bis ${ops.goal}` : '');
    } else {
      $('myscore').style.color = $('leadscore').style.color = '';
      $('myscore').textContent = player.score;
      $('rank').textContent = `Du · Platz ${rank}/${list.length}`;
      $('leadscore').textContent = rival ? rival.score : '';
      $('leadname').textContent = rival ? `${rank === 1 ? 'Verfolger' : 'Führt'} · ${rival.name}` : '';
    }
    $('conq').classList.toggle('hidden', !conqOn());
    if (conqOn()) $('conq').innerHTML = conq.pts.map((p, i) => `<span style="background:${p.own < 0 ? 'rgba(255,255,255,.25)' : hex(TEAM_COL[p.own])}">${'ABC'[i]}<i style="width:${Math.abs(p.prog) * 100}%;background:${hex(TEAM_COL[p.prog > 0 ? 1 : 0])}"></i></span>`).join('');
    $('roomtag').textContent = mapName + (net.code ? ` · Raum ${net.code}` : '');
    $('nades').children[1].classList.toggle('on', nades >= 1); $('nades').children[2].classList.toggle('on', nades >= 2);
    $('smokeI').classList.toggle('on', special.s > 0); $('flashI').classList.toggle('on', special.f > 0);
    $('hint').textContent = tac() && player.alive && (player.bleed || player.legHit) ? (player.bleed ? 'Blutung' : 'Beintreffer') + ' · B halten zum Verbinden' : !player.alive || reloadT > 0 || w.melee ? '' : ammo[cur] === 0 ? 'Magazin leer' : lowAmmo ? 'R · Nachladen' : '';
  }
  if (tl !== lastTl) {
    if (tl === 60) announce('Noch 60 Sekunden');
    else if (tl <= 10 && tl > 0) { announce(`Noch ${tl}`, true); tone(880, 880, 0.05, 0.14, 'square'); }
    lastTl = tl;
  }
  if (rank !== lastRank) {
    if (rank === 1 && lastRank > 1 && player.score > 0) announce('Du übernimmst die Führung!');
    lastRank = rank;
  }
  $('reloadring').style.opacity = reloadT > 0 || bandT > 0 || charge > 0 ? 1 : 0;
  if (bandT > 0) $('reloadarc').style.strokeDashoffset = 113 * (1 - bandT / BAND()); else if (charge > 0) $('reloadarc').style.strokeDashoffset = 113 * (1 - charge); else if (reloadT > 0) $('reloadarc').style.strokeDashoffset = 113 * (reloadT / reloadDur);
  const sp = Math.hypot(player.vel.x, player.vel.z);
  const gap = 5 + (lerp(w.spread, w.adsSpread, ads) + (sp > 2.5 ? 0.008 : 0) + (player.onGround ? 0 : 0.02)) * 420 + vmKick * 4;
  const ch = $('crosshair');
  ch.style.setProperty('--gap', gap.toFixed(1) + 'px');
  ch.style.opacity = driving ? 1 : !player.alive || reloadT > 0 || (w.scope && ads > 0.5) ? 0 : 1;
  hitT -= dt; killFlashT -= dt;
  $('hitmarker').style.opacity = player.alive ? clamp(hitT / 0.12, 0, 1) : 0;
  $('hitmarker').classList.toggle('kill', killFlashT > 0);
  vignette = Math.max(0, vignette - dt * 1.4); $('vignette').style.opacity = vignette;
  $('lowhp').style.opacity = player.alive ? Math.max(clamp((40 - player.hp) / 40, 0, 1) * 0.75, tac() && player.bleed ? 0.4 : 0) : 0;
  { const who = spectated(); $('death').style.opacity = who ? 0 : 1; const st = who ? `Zuschauer · ${who.name}` : ''; if ($('spec').textContent !== st) $('spec').textContent = st; }
  for (const d of dmgInds) {
    if (d.t <= 0) continue;
    d.t -= dt;
    const dx = d.x - player.pos.x, dz = d.z - player.pos.z;
    const ang = Math.atan2(dx * Math.cos(player.yaw) - dz * Math.sin(player.yaw), -dx * Math.sin(player.yaw) - dz * Math.cos(player.yaw));
    d.el.style.opacity = player.alive ? clamp(d.t / 0.5, 0, 1) : 0;
    d.el.style.transform = `rotate(${ang}rad)`;
  }
  bannerT -= dt; $('banner').style.opacity = clamp(bannerT / 0.4, 0, 1);
  announceT -= dt; $('announce').style.opacity = clamp(announceT / 0.4, 0, 1);
  const spTxt = player.alive && sp > 0.5 ? sp.toFixed(1) + ' m/s' : '';
  if (spTxt !== speedCache) { speedCache = spTxt; $('speed').textContent = spTxt; $('speed').classList.toggle('fast', sp > 8); }
  if (!player.alive) $('respawnfill').style.width = clamp(1 - player.respawnT / 3, 0, 1) * 100 + '%';
  $('shield').style.opacity = player.alive && player.prot ? 1 : 0;
  const nv = !driving && vehicles.length && player.alive ? nearVehicle() : null, vh = driving ? 'E · Aussteigen' : nv ? `E · ${VSPEC[nv.kind].name} besteigen` : '';
  if ($('vhint').textContent !== vh) $('vhint').textContent = vh;
  $('veh').classList.toggle('hidden', !driving);
  if (driving) {
    $('vname').textContent = VSPEC[driving.kind].name;
    $('vhp').style.width = clamp(driving.hp / VSPEC[driving.kind].hp * 100, 0, 100) + '%';
    $('vinfo').textContent = driving.kind === 'tank' ? (driving.fireCd > 0 ? `Lädt ${driving.fireCd.toFixed(1)} s` : 'Kanone bereit') : driving.air ? `${driving.warn ? 'HOCHZIEHEN! · ' : ''}${Math.round(driving.speed * 3.6)} km/h · ${Math.round(driving.pos.y - groundH(driving.pos.x, driving.pos.z))} m · Bombe ${driving.bombCd > 0 ? 'lädt' : 'bereit'}` : 'W halten zum Starten';
  }
  drawRadar();
}

// ---------------------------------------------------------------- game flow
const setStatus = (t) => { $('status').textContent = t || ''; };
const myName = () => { const n = cleanName($('name').value); localStorage.setItem('kf-name', n); return n; };
const humanCount = () => fighters.filter((f) => f.kind !== 'bot').length;
const wantBots = () => (story.on ? story.nAllies + story.nFoes : !botsOn ? 0 : mode === 'solo' ? bots.length : Math.max(0, MAX_FIGHTERS - humanCount()));
const sizeFor = () => { const n = humanCount() + wantBots(); const z = sizes(); return z.length === 1 ? z[0] : z[n <= 2 ? 0 : n <= 5 ? 1 : 2]; }; // one, two or three rings of blocks
// the arena follows the head count while the round keeps running: the walls move, the layout inside stays
function resizeArena(size) {
  if (size === S) return;
  const grew = size > S;
  setSize(size);
  drawMap();
  for (const b of loot) b.off = !fits(b);
  for (const b of bots) b.path = null;
  clearDecals(); makePuddles(COL.weather === 'rain' && !land());
  buildRoofMap();
  setupConq();
  announce(grew ? 'Die Arena wächst' : 'Die Arena schrumpft');
  if (!authority()) return;
  for (const f of fighters) { // nobody may end up outside the walls or inside something that just appeared
    if (f.active && f.alive && (Math.abs(f.pos.x) > S - 0.6 || Math.abs(f.pos.z) > S - 0.6 || collides(f.pos))) spawn(f);
  }
}
function maybeResize() {
  if (!authority() || state === 'menu' || story.on || coop.on || sizeFor() === S) return; // a mission keeps the size it was made for
  resizeArena(sizeFor());
  broadcast({ t: 'size', s: S });
}
// bots can be switched by anybody in the room, at any time
function setBots(level, who) { // authority only
  if (![0, 0.6, 1, 1.45].includes(level) || level === botLevel) return;
  botLevel = level; botsOn = level > 0;
  broadcast({ t: 'bots', d: level, who });
  showBots(who);
  updateBotCount();
  assignTeams();
  maybeResize();
}
// the game mode can be switched by anybody too; that starts a new round
function setMode(m, who) { // authority only
  if (!MODES.includes(m) || m === gameMode) return;
  gameMode = m;
  showMode();
  if (state === 'ended') { assignTeams(); if (!tdm()) refreshLooks(); broadcast({ t: 'cfg', mode: gameMode, tac: tactical }); sendRoster(); setState('ended'); } // waiting room: just note it
  else resetMatch();
  announce(`${who}: ${MODE_NAME[m]}`);
}
function previewMap() { // main menu: show the kind of map that is selected behind the menu
  if (state !== 'menu' || net.ws || mapKind === kindPref) return;
  mapKind = kindPref;
  buildMap(newSeed(), sizeFor());
  for (const b of bots) if (b.active) { spawn(b); animate(b, 0); }
}
function setKind(k, who) { // authority only
  if (!KINDS.includes(k) || k === mapKind) return;
  mapKind = k;
  showMode();
  resetMatch();
  if (state === 'ended') setState('paused');
  announce(`${who}: Karte ${kindName(k)}`);
}
function showMode() {
  for (const b of $('skind').children) b.classList.toggle('on', b.dataset.k === mapKind);
  for (const b of $('kind').children) b.classList.toggle('on', b.dataset.k === kindPref);
  for (const b of $('smode').children) b.classList.toggle('on', b.dataset.m === gameMode);
  for (const b of $('mode').children) b.classList.toggle('on', b.dataset.m === modePref);
  applyRules();
}
function showBots(who) {
  for (const b of $('sdiff').children) b.classList.toggle('on', +b.dataset.d === botLevel);
  if (who) announce(`${who}: Bots ${botLevel > 0 ? [...$('sdiff').children].find((b) => +b.dataset.d === botLevel).textContent : 'aus'}`);
}
function updateBotCount() { // bots fill the arena up to MAX_FIGHTERS
  const want = wantBots();
  bots.forEach((b, i) => {
    const on = i < want;
    if (on && !b.active) { b.active = true; b.kills = b.deaths = b.score = 0; spawn(b); }
    if (!on && b.active) { b.active = false; b.alive = false; b.mesh.group.visible = false; }
  });
}
function resetMatch(seed = newSeed(), size = sizeFor()) { // authority only
  timeLeft = opsOn() ? 150 : 300; now = 0;
  ops.wins[0] = ops.wins[1] = 0; ops.over = 0;
  resetStats();
  buildMap(seed, size); // a fresh map every round, sized for the players
  updateBotCount();
  assignTeams();
  if (!tdm()) refreshLooks();
  broadcast({ t: 'reset', seed: mapSeed, size: S, mode: gameMode, kind: mapKind, tac: tactical });
  resetConq();
  for (const f of fighters) { f.kills = f.deaths = f.score = 0; f.alive = false; }
  for (const f of fighters) if (f.active) spawn(f);
  cur = slots[0]; ads = 0;
  $('feed').innerHTML = '';
  refreshWeaponHud();
}
function setState(s) {
  if (s !== state) showTab('play'); // a new situation: back to the page with the next step
  state = s;
  const playing = s === 'playing', mp = mode !== 'solo';
  $('menu').classList.toggle('hidden', playing || s === 'cut');
  $('cut').classList.toggle('hidden', s !== 'cut');
  $('menu').classList.toggle('story', story.on || coop.on);
  $('hud').classList.toggle('hidden', !playing);
  $('menu').classList.toggle('ended', s === 'ended');
  $('lobby').classList.toggle('hidden', s !== 'menu');
  $('session').classList.toggle('hidden', s === 'menu');
  $('menuboard').classList.toggle('hidden', s !== 'ended');
  $('roominfo').classList.toggle('hidden', !mp);
  $('roomcode').textContent = net.code;
  $('play').disabled = false;
  if (!playing) { for (const k in keys) keys[k] = false; input.fire = input.ads = false; showBoard(false); }
  if (playing && !tipsShown && +(localStorage.getItem('kf-tips') || 0) < 3) {
    tipsShown = true;
    localStorage.setItem('kf-tips', +(localStorage.getItem('kf-tips') || 0) + 1);
    $('tips').classList.remove('hidden');
    setTimeout(() => $('tips').classList.add('hidden'), 10000);
  }
  if (s === 'menu') { $('mtitle').textContent = 'KANTENFEUER'; $('msub').textContent = subTitle(); }
  if (s === 'paused') {
    $('mtitle').textContent = mp ? 'MENÜ' : 'PAUSE';
    $('msub').textContent = story.on ? `Mission ${story.i + 1} · ${story.m.title} – ${story.m.brief}` : mp ? 'Achtung · Die Runde läuft weiter' : 'Die Runde ist angehalten';
    $('play').textContent = 'Weiter';
  }
  $('chat').classList.toggle('hidden', mode === 'solo' || s === 'menu');
  $('chatin').classList.toggle('hidden', playing);
  $('teambtn').classList.toggle('hidden', !tdm() || story.on || coop.on);
  if (s === 'ended' && story.on) storyResult();
  else if (s === 'ended' && lobby && coop.on) { // waiting room of a story room
    const list = fighters.filter((f) => f.active && f.kind !== 'bot'), m = MISSIONS[coop.i];
    $('mtitle').textContent = 'KOOP-LOBBY';
    $('msub').textContent = `Mission ${coop.i + 1} · ${m.title} · ${list.length} im Raum`;
    $('menuboard').innerHTML = `<table class="score"><tr><th></th><th>Freie Kanten</th><th colspan="3">Raum ${esc(net.code)}</th></tr>${list.map((f) => `<tr${f.isPlayer ? ' class="me"' : ''}><td></td><td><i class="dot" style="background:${hex(TEAM_COL[0])}"></i>${esc(f.name)}</td><td colspan="3">${f.id === net.hostId ? 'leitet den Einsatz' : ''}</td></tr>`).join('')}</table>`
      + `<p class="note">Gib den Raumcode weiter – Mitspieler treten unter „Spielen“ bei. Die Leben gehören allen gemeinsam, und mit jedem Mitspieler schickt Quadra mehr Leute. ${esc(m.brief)}</p>`;
    $('play').textContent = 'Mission starten';
  } else if (s === 'ended' && lobby) { // waiting room before the first round
    $('mtitle').textContent = 'LOBBY';
    $('msub').textContent = `${fighters.filter((f) => f.active && f.kind !== 'bot').length} im Raum · jeder kann starten`;
    $('menuboard').innerHTML = lobbyHtml();
    $('play').textContent = 'Runde starten';
  } else if (s === 'ended') {
    const rank = ranked().indexOf(player) + 1;
    let won = rank === 1;
    if (tdm()) {
      const mine = modeScore(player.team), theirs = modeScore(1 - player.team);
      won = mine > theirs;
      $('mtitle').textContent = won ? 'SIEG!' : mine === theirs ? 'UNENTSCHIEDEN' : 'NIEDERLAGE';
      $('msub').textContent = `Team ${TEAM_NAME[player.team]} ${mine} : ${theirs} Team ${TEAM_NAME[1 - player.team]}`;
    } else {
      $('mtitle').textContent = won ? 'SIEG!' : 'RUNDE VORBEI';
      $('msub').textContent = `Platz ${rank} von ${ranked().length}`;
    }
    $('menuboard').innerHTML = statsHtml() + boardHtml();
    $('play').textContent = 'Neue Runde';
    if (won) { tone(523, 523, 0.15, 0.3, 'square'); tone(659, 659, 0.15, 0.3, 'square', 0.15); tone(784, 784, 0.3, 0.3, 'square', 0.3); }
  }
}
function lock() {
  if (DEBUG) return setState('playing');
  const plain = () => { const q = canvas.requestPointerLock(); if (q && q.catch) q.catch(() => {}); };
  let p = null;
  try { p = canvas.requestPointerLock({ unadjustedMovement: true }); } catch { /* option unknown */ }
  if (p && p.catch) p.catch(plain); else if (!p && document.pointerLockElement !== canvas) plain();
}
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement === canvas) { if (state === 'paused' || state === 'playing') setState('playing'); }
  else if (state === 'playing') setState('paused');
});
function endMatch() {
  broadcast(snapshot());
  broadcast({ t: 'end' });
  setState('ended');
  if (document.pointerLockElement) document.exitPointerLock();
}

// ---------------------------------------------------------------- multiplayer (relay server; one browser is the authority, the "host")
const snapshot = () => ({ t: 'snap', time: r2(timeLeft), tm: tdm() ? 1 : 0, run: running() ? 1 : 0, o: opsOn() ? [ops.wins[0], ops.wins[1]] : undefined, c: conqOn() ? [Math.floor(conq.score[0]), Math.floor(conq.score[1]), ...conq.pts.flatMap((p) => [p.own, r2(p.prog)])] : undefined, v: vehicles.map((v) => [v.id, ...vehState(v), Math.ceil(v.hp), v.alive ? 1 : 0, v.driver ? v.driver.id : '', v.air ? 1 : 0]), l: loot.map((b) => (b.active ? 1 : 0)).join(''), st: story.on ? storyState() : undefined,
  f: fighters.filter((f) => f.active).map((f) => [f.id, r2(f.pos.x), r2(f.pos.y), r2(f.pos.z), r2(f.yaw), Math.ceil(f.hp), f.alive ? 1 : 0, f.kills, f.deaths, f.score, f.prot ? 1 : 0, f.team, f.crouch ? 1 : 0, f.item ?? -1, (f.bleed ? 1 : 0) | (f.legHit ? 2 : 0), f.spawnSeq, r2(f === player ? pitch : f.pitch || 0)]) });
const sendRoster = () => { broadcast({ t: 'roster', players: fighters.filter((f) => f.kind !== 'bot').map((f) => [f.id, f.name, f.team, f.cos || [0, -1, -1]]) }); if (state === 'ended') setState('ended'); };
const PROJ_KINDS = ['k', 'g', 's', 'f', 't', 'b', 'r'];
const okVec = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);

function sees(f, v) { // lenient line of sight: allows for lag and for leaning around a corner
  const dx = v.pos.x - f.pos.x, dz = v.pos.z - f.pos.z, d = Math.hypot(dx, dz) || 1, px = -dz / d, pz = dx / d;
  for (const so of [0, 1, -1]) for (const vo of [0, 1, -1]) for (const vy of [1.5, 0.5]) {
    _o.set(f.pos.x + px * so, f.pos.y + (f.crouch ? EYEC : EYE), f.pos.z + pz * so);
    _d.set(v.pos.x + px * vo - _o.x, v.pos.y + vy - _o.y, v.pos.z + pz * vo - _o.z);
    const dist = _d.length();
    _d.multiplyScalar(1 / dist);
    if (rayWorld(_o, _d) >= dist - 0.4) return true;
  }
  return false;
}
// ---- witnesses: every browser knows the map and watches the others; the server acts when enough of them agree
const watch = new Map();
let watchT = 0;
const watched = (id) => { let w = watch.get(id); if (!w) watch.set(id, (w = { bad: 0, air: 0, y: 0, miss: 0, pend: [], told: 0 })); return w; };
function report(w, id, why) { const t = performance.now(); if (t - w.told < 5000) return; w.told = t; sendTo('!', { t: 'sus', id, why }); }
function noteHit(victim, dmg) { // remember what a hit should have done
  if (victim === player || victim.inVeh || !/^p\d+$/.test(victim.id)) return;
  const w = watched(victim.id), t = performance.now(), last = w.pend[w.pend.length - 1];
  if (last && t - last.t < 120) last.dmg += dmg; else w.pend.push({ t, dmg, hp: victim.hp, deaths: victim.deaths });
}
function witness(dt) {
  if (mode === 'solo' || (watchT += dt) < 0.25) return;
  const step = watchT, lim = mapKind === 'land' ? TS : S + 3, t = performance.now();
  watchT = 0;
  for (const f of fighters) {
    if (f === player || !f.active || !/^p\d+$/.test(f.id)) continue;
    const w = watched(f.id), x = f.pos.x, y = f.pos.y, z = f.pos.z;
    if (!f.alive || f.inVeh || state !== 'playing') { w.bad = w.air = 0; w.pend.length = 0; w.y = y; continue; }
    let bad = Math.abs(x) > lim || Math.abs(z) > lim || y < groundH(x, z) - 1.2; // outside the map or under the ground
    if (!bad) for (const b of boxes) if (!b.dead && x > b.min.x + 0.2 && x < b.max.x - 0.2 && y + 0.5 > b.min.y + 0.2 && y + 0.5 < b.max.y - 0.2 && z > b.min.z + 0.2 && z < b.max.z - 0.2) { bad = true; break; } // inside a wall
    w.bad = bad ? w.bad + step : 0;
    const gap = Math.min(y - groundH(x, z), rayWorld(_o.set(x, y + 0.5, z), _d.set(0, -1, 0)) - 0.5); // hovering: nothing below and not falling
    w.air = gap > 3 ? (y >= w.y - 0.02 ? w.air + step : w.air) : 0;
    w.y = y;
    if (w.bad > 1.5) report(w, f.id, 'pos');
    if (w.air > 3) report(w, f.id, 'air');
    while (w.pend.length && t - w.pend[0].t > 900) { // hits that left no mark
      const p = w.pend.shift();
      if (p.dmg < 12 || net.clown) continue;
      w.miss = f.deaths !== p.deaths || f.hp <= p.hp - p.dmg * 0.35 ? 0 : w.miss + 1;
      if (w.miss >= 5) { w.miss = 0; report(w, f.id, 'god'); }
    }
  }
}
function hostOnData(from, m) {
  if (!m || typeof m !== 'object') return;
  const f = fighterById(from);
  if (m.t === 'join') {
    if (f) return;
    const nf = addRemote(from, cleanName(m.name));
    nf.cos = cleanLook(m.l);
    sendTo(from, { t: 'welcome', lobby, votes: voteCount, ended: state === 'ended', seed: mapSeed, size: S, bots: botLevel, mode: gameMode, kind: mapKind, tac: tactical, coop: coop.on ? coop.i : undefined, st: story.on ? { i: story.i, o: storyOpts() } : undefined, dead: boxes.map((b, i) => (b.dead ? i : -1)).filter((i) => i >= 0) });
    updateBotCount();
    assignTeams();
    sendRoster(); // after the teams are settled, so the waiting room shows them right
    if (state !== 'ended' && !opsOn()) spawn(nf); // in "Einsatz" newcomers watch until the next round
    announce(`${nf.name} ist beigetreten`);
    maybeResize();
    return;
  }
  if (!f || f.kind !== 'remote') { if (m.t === 's') sendTo(from, { t: 'kicked' }); return; }
  f.lastSeen = performance.now();
  if (m.t === 'hit' || m.t === 'shot' || m.t === 'proj' || m.t === 'bhit') f.protectUntil = 0; // attacking ends spawn protection
  if (m.t === 's') {
    if (f.spawnSeq < 0) f.spawnSeq = m.q; // first update after a host change
    if (m.q === f.spawnSeq && Array.isArray(m.p) && m.p.length >= 4 && m.p.length <= 6 && m.p.every(Number.isFinite)) { setNetTarget(f, m.p[0], m.p[1], m.p[2], m.p[3]); f.crouch = !!m.p[4]; f.pitch = clamp(m.p[5] || 0, -1.5, 1.5); }
    if (f.inVeh && Array.isArray(m.v) && m.v.length === 9 && m.v.every(Number.isFinite)) { f.inVeh.net = m.v; f.inVeh.air = !!m.v[8]; }
  } else if (m.t === 'hit') {
    const v = fighterById(m.v);
    const ok = v && (v === f || f.inVeh || performance.now() - (f.projT || -1e9) < 12000 || sees(f, v));
    if (v && !ok) sendTo('!', { t: 'veto', id: v.id, by: f.id }); // tell the referee why this hit does not count
    if (ok && f.alive && Number.isFinite(m.dmg)) damage(v, f, clamp(m.dmg, 0, 400), !!m.head, m.z === 0 ? 0 : m.z === 2 ? 2 : 1);
  } else if (m.t === 'shot' && okVec(m.a) && okVec(m.b)) {
    const s = { t: 'shot', id: f.id, w: m.w === 1 ? 1 : 0, q: m.q ? 1 : 0, a: m.a, b: m.b };
    shotFx(s);
    broadcast(s, f.id);
  } else if (m.t === 'proj' && PROJ_KINDS.includes(m.k) && okVec(m.p) && okVec(m.v)) {
    f.projT = performance.now();
    const s = { t: 'proj', k: m.k, id: f.id, p: m.p, v: m.v };
    projFx(s);
    broadcast(s, f.id);
  } else if (['bots', 'mode', 'vote', 'rules', 'team'].includes(m.t) && (story.on || coop.on)) { /* a mission has its own rules */ }
  else if (m.t === 'bots') setBots(+m.d, f.name);
  else if (m.t === 'mode') setMode(m.m, f.name);
  else if (m.t === 'vote') castVote(f.id, m.k);
  else if (m.t === 'rules') setRules(!!m.on, f.name);
  else if (m.t === 'kit') { f.item = clamp(m.i | 0, -1, 4); f.tough = !!m.g; }
  else if (m.t === 'band') { f.bleed = f.legHit = false; }
  else if (m.t === 'look') { f.cos = cleanLook(m.l); refreshLooks(); sendRoster(); }
  else if (m.t === 'start') { if (state === 'ended') { if (story.on) storyContinue(); else startRound(); } }
  else if (m.t === 'team') switchTeam(f);
  else if (m.t === 'chat' && typeof m.m === 'string' && performance.now() > (f.chatT || 0)) { f.chatT = performance.now() + 400; const c = { t: 'chat', id: f.id, name: f.name, m: m.m.replace(/[\u0000-\u001f]/g, ' ').slice(0, 120) }; broadcast(c); chatShow(c); }
  else if (m.t === 'enter') {
    const v = vehicles.find((x) => x.id === m.v);
    if (v && v.alive && !v.driver && !f.inVeh && f.alive && Math.hypot(v.pos.x - f.pos.x, v.pos.z - f.pos.z) < 9) seat(v, f);
  } else if (m.t === 'exit') { if (f.inVeh) unseat(f.inVeh); }
  else if (m.t === 'vhit' && Number.isFinite(m.dmg)) {
    const v = vehicles.find((x) => x.id === m.v);
    if (v) vehicleDamage(v, f, v.driver === f ? m.dmg : clamp(m.dmg, 0, 450)); // only the driver may wreck their own vehicle outright
  }
  else if (m.t === 'bhit' && Number.isInteger(m.i) && Number.isFinite(m.d)) boxDamage(m.i, clamp(m.d, 0, 400));
}
function hostOnClose(id) {
  const f = fighterById(id);
  if (mode !== 'host' || !f || f.kind !== 'remote') return;
  removeRemote(f);
  announce(`${f.name} hat die Runde verlassen`);
  updateBotCount();
  assignTeams();
  sendRoster();
  maybeResize();
}
function clientOnData(m) {
  if (!m || typeof m !== 'object') return;
  net.lastSeen = performance.now();
  if (m.t === 'welcome') {
    if (mode !== 'solo') return;
    clearInterval(net.joinTimer);
    mode = 'client';
    mapKind = kindOk(m.kind);
    if (Number.isFinite(m.seed)) buildMap(m.seed, m.size);
    if (Array.isArray(m.dead)) for (const i of m.dead) destroyBox(i, true);
    if (Number.isFinite(m.bots)) { botLevel = m.bots; showBots(); }
    gameMode = MODES.includes(m.mode) ? m.mode : 'ffa'; showMode(); refreshLooks();
    tactical = !!m.tac; applyRules();
    lobby = !!m.lobby; setVotes(m.votes);
    coop.on = Number.isInteger(m.coop) && !!MISSIONS[m.coop]; coop.i = coop.on ? m.coop : 0;
    if (m.st && MISSIONS[m.st.i]) { storySetup(m.st.i, m.st.o || {}); refreshLooks(); storyHud(); } // a mission is under way
    player.name = myName();
    player.alive = false; player.kills = player.deaths = player.score = 0; player.hp = 100;
    for (const b of bots) { b.active = false; b.alive = false; b.mesh.group.visible = false; b.net.has = false; }
    $('feed').innerHTML = '';
    resetStats(); net.rosterInit = false;
    cur = 0; refreshWeaponHud(); setStatus('');
    setState(m.ended ? 'ended' : 'paused');
    if (!m.ended) lock();
    return;
  }
  if (mode !== 'client') return;
  switch (m.t) {
    case 'kicked': leaveSession('Zeitüberschreitung – bitte erneut beitreten.'); break;
    case 'roster': {
      const ids = new Set(m.players.map((p) => p[0]));
      for (const [id, name] of m.players) if (id !== player.id && !fighterById(id)) { const f = addRemote(id, cleanName(name)); if (net.rosterInit) announce(`${f.name} ist beigetreten`); }
      for (const f of fighters.filter((f) => f.kind === 'remote' && !ids.has(f.id))) { removeRemote(f); announce(`${f.name} hat die Runde verlassen`); }
      net.rosterInit = true;
      for (const [id, , team, cos] of m.players) { const f = fighterById(id); if (!f) continue; if (team === 0 || team === 1) f.team = team; if (f !== player) f.cos = cleanLook(cos); }
      refreshLooks();
      if (state === 'ended') setState('ended');
      break;
    }
    case 'snap': {
      timeLeft = m.time;
      if (typeof m.l === 'string') for (let i = 0; i < loot.length; i++) loot[i].active = m.l[i] === '1';
      if (Array.isArray(m.st) && story.on) storySync(m.st);
      if (Array.isArray(m.o)) { ops.wins[0] = m.o[0] | 0; ops.wins[1] = m.o[1] | 0; }
      if (Array.isArray(m.c)) { conq.score[0] = m.c[0]; conq.score[1] = m.c[1]; conq.pts.forEach((p, i) => { p.own = m.c[2 + i * 2]; p.prog = m.c[3 + i * 2]; }); }
      if (Array.isArray(m.v)) {
        for (const f of fighters) if (f !== player) f.inVeh = null;
        for (const e of m.v) {
          const v = vehicles.find((x) => x.id === e[0]);
          if (!v) continue;
          const drv = e[11] ? fighterById(e[11]) || null : null;
          v.hp = e[9]; v.driver = drv;
          if (e[10] && !v.alive) { v.alive = true; v.net = null; v.pos.set(e[1], e[2], e[3]); } else if (!e[10]) v.alive = false;
          if (drv && drv !== player) drv.inVeh = v;
          if (v !== driving) { v.net = e.slice(1, 9); v.air = !!e[12]; }
          if (drv === player && !driving && performance.now() > exitGrace && player.alive) { player.inVeh = v; startDriving(v); }
          if (driving === v && drv !== player) { stopDriving(); player.inVeh = null; }
        }
      }
      const seen = new Set();
      let looks = false;
      for (const [id, x, y, z, yaw, hp, alive, kills, deaths, score, prot, team, crouch, item, fl, , look] of m.f) {
        const f = fighterById(id);
        if (!f) continue;
        seen.add(id);
        if (f.team !== team && (team === 0 || team === 1)) { f.team = team; looks = true; }
        if (f !== player) { f.crouch = !!crouch; f.item = item; f.pitch = clamp(+look || 0, -1.5, 1.5); } else if (performance.now() > flagGrace) { player.bleed = !!(fl & 1); player.legHit = !!(fl & 2); }
        f.active = true; f.hp = hp; f.kills = kills; f.deaths = deaths; f.score = score; f.prot = !!prot && !(f === player && protGone);
        if (f === player) continue;
        if (alive && !f.alive) f.net.has = false; // respawned: snap to the new position
        f.alive = !!alive;
        if (!alive && f.deadT > 50) f.deadT = 50;
        setNetTarget(f, x, y, z, yaw);
      }
      for (const b of bots) if (!seen.has(b.id) && b.active) { b.active = false; b.alive = false; b.mesh.group.visible = false; }
      if (looks) refreshLooks();
      break;
    }
    case 'spawn':
      player.spawnSeq = m.seq; player.hp = 100; player.alive = true; player.prot = true; protGone = false;
      placeAt(player, m.x, m.z, m.yaw);
      break;
    case 'dmg': hurtFx(fighterById(m.from), m.dmg); break;
    case 'kill': { const k = fighterById(m.k), v = fighterById(m.v); if (k && v) onKill(k, v, m.head); break; }
    case 'shot': if (okVec(m.a) && okVec(m.b)) shotFx(m); break;
    case 'loot': lootFx(m); break;
    case 'cap': capFx(m); break;
    case 'chat': chatShow(m); break;
    case 'note': announce(String(m.m)); break;
    case 'story':
      if (!MISSIONS[m.i]) break;
      storySetup(m.i, m.o || {}); coop.on = true; coop.i = m.i; lobby = false;
      refreshLooks(); storyHud();
      if (m.cut) playCut(missionCut(m.i), () => { setState('paused'); lock(); }); else setState(state);
      break;
    case 'cutend': if (state === 'cut' && story.on && !story.over) cutEnd(); break; // the host is through with the briefing: off we go
    case 'votes': setVotes(m.c); break;
    case 'round': if (Array.isArray(m.wins)) roundFx(m); break;
    case 'cfg': gameMode = MODES.includes(m.mode) ? m.mode : 'ffa'; tactical = !!m.tac; showMode(); refreshLooks(); if (state === 'ended') setState('ended'); break;
    case 'vdes': if (okVec(m.p)) vdesFx(m); break;
    case 'bdes': destroyBox(m.i); break;
    case 'proj': if (PROJ_KINDS.includes(m.k) && okVec(m.p) && okVec(m.v)) projFx(m); break;
    case 'end':
      setState('ended');
      if (document.pointerLockElement) document.exitPointerLock();
      break;
    case 'size': if (Number.isFinite(m.s)) resizeArena(m.s); break;
    case 'bots': if (Number.isFinite(m.d)) { botLevel = m.d; showBots(String(m.who || '')); } break;
    case 'reset':
      mapKind = kindOk(m.kind);
      if (Number.isFinite(m.seed)) buildMap(m.seed, m.size);
      { const was = gameMode; gameMode = MODES.includes(m.mode) ? m.mode : 'ffa'; showMode(); refreshLooks(); if (was !== gameMode) announce(MODE_NAME[gameMode]); }
      tactical = !!m.tac; applyRules();
      if (m.keep) break; // next round of the same match
      lobby = false; resetConq();
      if (performance.now() < wantLockUntil) { wantLockUntil = 0; setState('paused'); lock(); }
      $('feed').innerHTML = '';
      resetStats();
      if (state === 'ended') setState('paused');
      break;
  }
}
// the previous host left: this browser takes over the simulation from the state it has been mirroring
function promoteToHost() {
  mode = 'host';
  botsOn = botLevel > 0; // the session keeps its bot setting
  const t = performance.now();
  for (const f of fighters) {
    f.net.has = false; f.lastHitT = -99;
    if (f.kind === 'bot') {
      f.vel.set(0, 0, 0); f.onGround = false;
      f.path = null; f.target = null; f.seeT = 0; f.attacker = null; f.stuckT = 0;
      if (!f.alive) f.respawnT = 2;
    } else if (f.kind === 'remote') { f.lastSeen = t; f.spawnSeq = -1; if (!f.alive) f.respawnT = 1; }
  }
  if (!player.alive) player.respawnT = Math.max(player.respawnT, 0.5);
  sendRoster();
  updateBotCount();
  announce('Der Host ist gegangen – du bist jetzt Host');
  if (state !== 'playing') setState(state); // refresh the menu (e.g. "Neue Runde" becomes available)
}
function onRelay(ws, m, code, create) {
  if (!m || typeof m !== 'object') return;
  if (m.t === 'err') {
    net.ws = null;
    ws.close();
    if (m.e === 'taken' && create) return hostRoom();
    return setStatus(m.e === 'notfound' ? 'Raum ' + code + ' wurde nicht gefunden.' : m.e === 'full' ? 'Der Raum ist voll.' : 'Verbindungsfehler.');
  }
  if (m.t === 'xp') return onXp(m);
  if (m.t === 'die') { const v = fighterById(m.v); if (mode === 'host' && v && v.alive && v.active && running()) slay(v, fighterById(m.k) || v, false); return; } // the referee's account ran empty
  if (m.t === 'shame') { const f = fighterById(m.id); if (f) { chatShow({ id: f.id, name: '🤡 ' + f.name, m: SHAME[(Math.random() * SHAME.length) | 0] }); f.shameT = 3; } return; }
  if (m.t === 'clown') return setClown(m.id, m.why);
  if (m.t === 'hello') {
    net.clown = false; $('clownbar').style.display = 'none'; net.clowns = Array.isArray(m.clowns) ? m.clowns : [];
    if (net.clowns.includes(m.you)) setTimeout(() => setClown(m.you), 0);
    net.myId = m.you; net.hostId = m.host; net.code = code; net.lastSeen = performance.now();
    player.id = m.you;
    if (m.host === m.you) return startAsHost();
    const ask = () => { if (net.ws === ws && mode === 'solo') sendHost({ t: 'join', name: myName(), l: wornLook() }); };
    ask();
    clearInterval(net.joinTimer);
    net.joinTimer = setInterval(ask, 2000); // repeated in case the host changes while we are joining
    return;
  }
  if (m.t === 'peer-') {
    if (net.clowns) net.clowns = net.clowns.filter((id) => id !== m.id); // the id may be handed to somebody innocent next
    { const f = fighterById(m.id); if (f) f.clown = false; }
    if (mode === 'host') return hostOnClose(m.id);
    const wasHost = m.id === net.hostId;
    net.hostId = m.host; net.lastSeen = performance.now();
    if (m.host !== net.myId || !wasHost) return;
    if (mode === 'solo') return startAsHost(); // everybody left while we were still joining
    const old = fighterById(m.id);
    if (old && old.kind === 'remote') removeRemote(old);
    promoteToHost();
    return;
  }
  if (typeof m.from !== 'string') return;
  if (mode === 'host') hostOnData(m.from, m.d);
  else if (m.from === net.hostId) clientOnData(m.d);
}
function startAsHost() {
  clearInterval(net.joinTimer);
  mode = 'host';
  botLevel = difficulty; botsOn = botLevel > 0; showBots();
  gameMode = modePref; mapKind = kindPref; tactical = tacPref; showMode();
  for (const f of fighters) f.teamSet = false;
  player.name = myName();
  setStatus('');
  if (coop.want) { // a story room: wait for the comrades in front of the first mission's map
    const m = MISSIONS[coop.i];
    coop.want = false; coop.on = true; lobby = true; votes.clear(); setVotes();
    gameMode = m.type === 'conq' ? 'conq' : 'tdm'; mapKind = m.kind; tactical = false; showMode();
    buildMap(m.seed, m.size);
    updateBotCount();
    return setState('ended');
  }
  if (LOBBY) { // open the waiting room: map in the background, nobody spawned yet
    lobby = true; votes.clear(); setVotes();
    buildMap(newSeed(), sizeFor());
    assignTeams();
    return setState('ended');
  }
  resetMatch();
  setState('paused');
  lock();
}
function connect(code, create) {
  let ws;
  try { ws = new WebSocket(`${RELAY}/ws/${code}?mode=${create ? 'create' : 'join'}&pid=${PID}`); }
  catch { return setStatus('Der Spielserver ist nicht erreichbar.'); }
  net.ws = ws;
  ws.onmessage = (e) => {
    if (net.ws !== ws) return;
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    onRelay(ws, m, code, create);
  };
  ws.onclose = (e) => {
    if (net.ws !== ws) return;
    if (e.code === 4001) return leaveSession('🤡 Beim Schummeln erwischt. Der Raum läuft ohne dich als Leiter weiter.');
    if (mode === 'solo') { net.ws = null; clearInterval(net.joinTimer); setStatus('Der Spielserver ist nicht erreichbar.'); }
    else leaveSession('Die Verbindung zum Spielserver wurde getrennt.');
  };
}
function leaveSession(msg = '') {
  $('clownbar').style.display = 'none';
  const ws = net.ws;
  net.ws = null; net.code = ''; net.myId = net.hostId = '';
  lobby = false; coop.on = false; votes.clear(); setVotes(); $('chatlog').innerHTML = '';
  clearInterval(net.joinTimer);
  mode = 'solo';
  if (ws) ws.close();
  for (const f of fighters.filter((f) => f.kind === 'remote')) removeRemote(f);
  storyEnd();
  clearProjs();
  player.id = 'p0';
  if (document.pointerLockElement) document.exitPointerLock();
  setState('menu');
  setStatus(msg);
  previewMap();
}
// players whose browser froze or lost its network are detected by silence
function heartbeat() {
  const t = performance.now();
  if (mode === 'host') {
    broadcast({ t: 'ping' });
    for (const f of fighters.filter((f) => f.kind === 'remote')) if (t - f.lastSeen > 8000) hostOnClose(f.id);
  } else if (mode === 'client') {
    sendHost({ t: 'ping' });
    if (t - net.lastSeen > 10000) leaveSession('Die Verbindung zum Host ist abgerissen.');
  }
}
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const randomCode = () => Array.from({ length: 4 }, () => CODE_CHARS[(Math.random() * CODE_CHARS.length) | 0]).join('');
function hostRoom(fixedCode) {
  if (net.ws) return;
  setStatus('Erstelle Raum …');
  connect(fixedCode || randomCode(), true);
}
function joinRoom(raw) {
  if (net.ws) return;
  const code = String(raw).trim().toUpperCase();
  if (!/^[A-Z0-9]{4}$/.test(code)) return setStatus('Bitte den vierstelligen Raumcode eingeben.');
  setStatus('Verbinde mit Raum ' + code + ' …');
  connect(code, false);
  const ws = net.ws;
  setTimeout(() => { if (net.ws === ws && mode === 'solo') { net.ws = null; clearInterval(net.joinTimer); ws.close(); setStatus('Keine Antwort vom Raum. Bitte erneut versuchen.'); } }, 12000);
}
function startSolo() {
  if (net.ws) return;
  storyEnd();
  mode = 'solo';
  botLevel = difficulty; botsOn = botLevel > 0; showBots();
  gameMode = modePref; mapKind = kindPref; tactical = tacPref; showMode();
  for (const f of fighters) f.teamSet = false;
  player.name = myName();
  setStatus('');
  resetMatch();
  setState('paused');
  lock();
}

// ---------------------------------------------------------------- story mode: missions with goals of their own, cutscenes in between
// A mission is a solo round on a fixed map: the player and the allies are team 0, Quadra's people team 1.
const story = { on: false, i: -1, m: null, kills: 0, got: 0, wrecks: 0, lives: 0, reserve: 0, boss: null, core: null, over: 0, endT: 0, shown: false, elapsed: 0, why: '', hud: '' };
const storySave = { done: {}, diff: 1 };
try { const s = JSON.parse(localStorage.getItem('kf-story')); if (s && typeof s.done === 'object') { storySave.done = s.done || {}; storySave.diff = [0.75, 1, 1.3].includes(s.diff) ? s.diff : 1; } } catch { /* a fresh start */ }
const storyOpen = (i) => i === 0 || storySave.done[i - 1] !== undefined;
const mmss = (s) => `${(s / 60) | 0}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function drawStory() {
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
const coop = { on: false, want: false, i: 0 };
const fin = (v, d) => (Number.isFinite(v) ? v : d);
// every machine: who plays whom in this mission, and what has to be done. o: what the host worked out for the number of players
function storySetup(i, o) {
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
const storyOpts = () => ({ diff: story.diff, al: story.nAllies, foes: story.nFoes, lives: story.lives0, goal: story.goal, hp: story.bossHp });
const missionCut = (i) => { const m = MISSIONS[i]; return [['#', `Kapitel ${'I II III IV'.split(' ')[m.ch]} · ${CHAPTERS[m.ch]}\nMission ${i + 1}: ${m.title}`], ...m.intro, ['#', `Auftrag\n${m.brief}`]]; };
function startMission(i) { // alone, or as the host of a story room
  const together = mode === 'host';
  if ((net.ws && !together) || !MISSIONS[i]) return;
  const m = MISSIONS[i], x = together ? humanCount() - 1 : 0, diff = storySave.diff; // x: comrades. Each replaces an ally, brings a life and draws more of Quadra's people
  ensureAudio();
  if (!together) mode = 'solo';
  const al = Math.max(0, m.allies.length - x);
  storySetup(i, { diff, al, foes: Math.min(bots.length - al, m.foes + x), lives: m.lives + x, goal: m.type === 'kills' ? Math.round(m.goal * (1 + 0.5 * x)) : m.goal,
    hp: m.boss ? Math.round(m.boss.hp * (diff < 1 ? 0.8 : diff > 1 ? 1.2 : 1) * (1 + 0.6 * x)) : 0 });
  botLevel = m.skill * diff * (1 + 0.06 * x); botsOn = true;
  gameMode = m.type === 'conq' ? 'conq' : 'tdm'; mapKind = m.kind; tactical = false; lobby = false; coop.i = i;
  for (const f of fighters) f.teamSet = false;
  player.name = myName();
  showMode();
  setStatus('');
  resetMatch(m.seed, m.size);
  timeLeft = m.time;
  story.boss = bots.find((b) => b.story === 'boss' && b.active) || null;
  broadcast({ t: 'story', i, o: storyOpts(), cut: 1 });
  sendRoster();
  storyHud();
  playCut(missionCut(i), () => { broadcast({ t: 'cutend' }); setState('paused'); lock(); });
}
function storyEnd() { // back to the ordinary game: the bots get their own names and looks back
  if (story.core) { scene.remove(story.core.mesh); story.core = null; }
  if (!story.on) return;
  story.on = false; story.m = null;
  TEAM_NAME[0] = 'Koralle'; TEAM_NAME[1] = 'Mint';
  conq.goal = 400;
  for (const b of bots) { if (b.orig) { b.name = b.orig.name; b.cos = b.orig.cos; } b.story = ''; b.dmgMul = 1; b.size = 1; b.lookKey = null; }
  $('objective').classList.add('hidden');
  refreshLooks();
}
function storyTeams() { // called instead of the usual balancing
  for (const f of fighters) if (f.kind !== 'bot') { f.team = 0; f.teamSet = true; }
  bots.forEach((b, k) => { b.team = k < story.nAllies ? 0 : 1; });
  refreshLooks();
}
function storySpawned(f) { // a boss has far more health than anybody else
  if (f.story === 'boss') { f.hp = f.maxHp = story.bossHp; }
  else if (f.story === 'foe' && story.m.type === 'boss' && now > 1) story.reserve--;
}
function storyMayRespawn(f) {
  if (story.over) return false;
  if (f.kind !== 'bot') return story.lives >= 0;
  if (f.story === 'boss') return false;
  if (f.story !== 'foe') return true;
  if (story.m.type === 'kills') return story.goal - story.kills > storyFoes(); // nobody comes for a fight that is already decided
  if (story.m.type === 'boss') return story.reserve > 0;
  return true;
}
function storyKill(attacker, target) {
  if (story.over || !authority()) return; // the others learn the count from the host
  if (target.kind !== 'bot') { // the lives belong to the whole squad
    story.lives--;
    if (story.lives < 0) storyFinish(false, 'Keine Leben mehr');
    else { const note = story.lives ? `Noch ${story.lives} Leben in Reserve` : 'Letztes Leben!'; announce(note, true); broadcast({ t: 'note', m: note }); }
  } else if (target.story === 'foe' || target.story === 'boss') story.kills++;
}
function storyFinish(win, why = '') {
  if (story.over) return;
  story.over = win ? 1 : -1; story.why = why; story.endT = win ? 2 : 1.2;
  announce(win ? 'Auftrag erfüllt!' : `Mission gescheitert${why ? ' – ' + why : ''}`, true);
  if (win) { tone(523, 523, 0.15, 0.3, 'square'); tone(659, 659, 0.15, 0.3, 'square', 0.15); tone(784, 784, 0.4, 0.3, 'square', 0.3); }
}
// ---- data cores: one at a time somewhere on the map, marked by a pillar of light
const coreGeo = { box: new THREE.OctahedronGeometry(0.55), beam: new THREE.CylinderGeometry(0.35, 0.35, 70, 10, 1, true) };
const coreMat = { box: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 2.4, 2.2) }), beam: new THREE.MeshBasicMaterial({ color: 0x5ee0d0, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }) };
function placeCore() {
  let spots = lootSpots.filter(fits);
  if (!spots.length) spots = SPAWNS;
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
const storyState = () => [story.kills, story.got, story.wrecks, story.lives, story.reserve, story.over, Math.round(story.elapsed), story.why, ...(story.core ? [r2(story.core.x), r2(story.core.y), r2(story.core.z)] : [])];
function storySync(a) {
  const got = story.got;
  story.kills = a[0] | 0; story.got = a[1] | 0; story.wrecks = a[2] | 0; story.lives = a[3] | 0; story.reserve = a[4] | 0; story.elapsed = fin(a[6], 0);
  if (story.got > got && story.core) coreFx();
  if (Number.isFinite(a[8]) && Number.isFinite(a[9]) && Number.isFinite(a[10])) setCore(a[8], a[9], a[10]);
  if (a[5] && !story.over) storyFinish(a[5] > 0, String(a[7] || '').slice(0, 60));
}
function storyHud() { // the goal, how far we are, lives, and the boss's health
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
function storyUpdate(dt) {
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
  if (story.core) { story.core.box.rotation.y += dt * 2.2; story.core.box.position.y = Math.sin(now * 3) * 0.15; }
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
  else if (m.type === 'boss' && b && !b.alive && now > 1) storyFinish(true);
  else if (m.type === 'conq' && conq.score[0] >= story.goal) storyFinish(true);
  else if (m.type === 'conq' && conq.score[1] >= story.goal) storyFinish(false, 'Quadra hält die Punkte');
  else if (timeLeft <= 0) storyFinish(m.type === 'survive', 'Zeit abgelaufen');
  storyHud();
}
function storyResult() { // the page shown after a mission
  const m = story.m, win = story.over > 0, last = story.i === MISSIONS.length - 1;
  $('mtitle').textContent = win ? (last ? 'KANTENBURG IST FREI' : 'MISSION GESCHAFFT') : 'MISSION GESCHEITERT';
  $('msub').textContent = `Mission ${story.i + 1} · ${m.title}`;
  $('menuboard').innerHTML = `<div class="stats"><div><b>${mmss(story.elapsed)}</b><span>Zeit</span></div><div><b>${player.kills}</b><span>Kills</span></div><div><b>${player.deaths}</b><span>Tode</span></div><div><b>${Math.max(0, story.lives)}</b><span>Leben übrig</span></div><div><b>${stat.shots ? Math.round(stat.hits / stat.shots * 100) : 0}%</b><span>Treffer</span></div></div>`
    + `<p class="note">${win ? (last ? 'Du hast Operation Kantenbruch abgeschlossen. Alle Missionen lassen sich unter „Story“ noch einmal spielen – auch auf „Schwer“.' : `Als Nächstes: Mission ${story.i + 2} · ${MISSIONS[story.i + 1].title}`) : esc(story.why || 'Das war nichts.') + ' – ' + esc(m.brief)}</p>`;
  $('play').textContent = win ? (last ? 'Zurück zum Menü' : 'Nächste Mission') : 'Nochmal versuchen';
}
function storyContinue() { // the big button on the result page
  if (story.over > 0 && story.i === MISSIONS.length - 1) { leaveSession(''); showTab('story'); return; }
  if (mode === 'client') return sendHost({ t: 'start' }); // anybody in the room may go on
  startMission(story.over > 0 ? story.i + 1 : story.i);
}

// ---- cutscenes: the speakers stand where the player stands, the camera cuts from face to face; text is typed out
const cut = { lines: [], i: 0, t: 0, typed: 0, actors: {}, done: null, base: new V3(), dir: 0 };
function playCut(lines, done) {
  if (!lines || !lines.length) return done();
  if (cut.lines.length) { for (const fig of Object.values(cut.actors)) { scene.remove(fig.root); fig.dispose(); } cut.lines = []; } // a new scene cuts the old one short
  if (document.pointerLockElement) document.exitPointerLock();
  cut.lines = lines; cut.done = done; cut.actors = {};
  cut.base.copy(player.pos);
  let room = -1; // face the direction with the most room
  for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, d = rayWorld(_o.set(cut.base.x, cut.base.y + 1.2, cut.base.z), _d.set(-Math.sin(a), 0, -Math.cos(a))); if (d > room) { room = d; cut.dir = a; } }
  const cast = [...new Set(lines.map((l) => l[0]).filter((w) => w && w !== '#' && !w.startsWith('funk:')))].sort((a, b) => (b === 'hero') - (a === 'hero')); // the hero stands in the middle
  conqGroup.visible = conqOn();
  if (figures.ready) cast.forEach((who, k) => {
    const fig = makeFigure(who === 'hero' ? wornLook() : CHARS[who].look, null, 'show');
    if (k === 0) { fig.root.position.copy(cut.base); fig.root.rotation.y = cut.dir; }
    else { // the others stand in a loose half circle in front of the first
      const a = cut.dir + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.55 * (cast.length > 3 ? 0.8 : 1), d = Math.min(2.6, Math.max(1.2, room - 0.8));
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
function cutAdvance() {
  if (state !== 'cut') return;
  const [who, text] = cut.lines[cut.i];
  if (who !== '#' && cut.typed < text.length) { cut.t = 999; return; } // first click: show the whole line
  cutNext();
}
function cutEnd() {
  for (const fig of Object.values(cut.actors)) { scene.remove(fig.root); fig.dispose(); }
  cut.actors = {};
  for (const f of fighters) if (f.mesh) f.mesh.group.visible = f.alive && f.active && !f.inVeh;
  const done = cut.done;
  cut.done = null; cut.lines = [];
  if (done) done();
}
function updateCut(dt) {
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
    const p = actor.root.position, face = actor.root.rotation.y, h = 1.3 * actor.root.scale.y;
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
    const a = cut.i * 1.3 + cut.t * 0.05, r = land() ? 60 : S * 0.85, cx = land() ? cut.base.x : 0, cz = land() ? cut.base.z : 0;
    camera.position.set(cx + Math.cos(a) * r, groundH(cx, cz) + (land() ? 34 : S * 0.6), cz + Math.sin(a) * r);
    camera.lookAt(cx, groundH(cx, cz) + 2, cz);
  }
}
addEventListener('keydown', (e) => { // while a cutscene runs the keys belong to it
  if (state !== 'cut') return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.code === 'Escape') cutEnd(); else if ((e.code === 'Space' || e.code === 'Enter') && !e.repeat) cutAdvance();
}, true);
$('cut').addEventListener('click', cutAdvance);
$('cutskip').addEventListener('click', (e) => { e.stopPropagation(); cutEnd(); });
$('stlist').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && !b.disabled) startMission(+b.dataset.i); });
$('stgo').addEventListener('click', () => startMission(+$('stgo').dataset.i));
$('stcoop').addEventListener('click', () => { if (net.ws) return; ensureAudio(); coop.want = true; coop.i = +$('stgo').dataset.i; hostRoom(); });
$('stdiff').addEventListener('click', (e) => { if (!e.target.dataset.v) return; storySave.diff = +e.target.dataset.v; localStorage.setItem('kf-story', JSON.stringify(storySave)); drawStory(); });
drawStory();

// ---------------------------------------------------------------- menu wiring
$('solo').addEventListener('click', () => { ensureAudio(); startSolo(); });
$('host').addEventListener('click', () => { ensureAudio(); coop.want = false; hostRoom(); });
$('join').addEventListener('click', () => { ensureAudio(); joinRoom($('code').value); });
$('code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('join').click(); });
$('play').addEventListener('click', () => {
  ensureAudio();
  if (state === 'ended') { // anybody may start the (next) round
    if (story.on) return storyContinue();
    if (mode === 'client') { wantLockUntil = performance.now() + 4000; sendHost({ t: 'start' }); return; }
    return startRound();
  }
  lock();
});
$('leave').addEventListener('click', () => leaveSession(''));
$('srules').addEventListener('click', (e) => {
  if (e.target.dataset.v === undefined) return;
  const on = e.target.dataset.v === '1';
  if (mode === 'client') sendHost({ t: 'rules', on }); else setRules(on, player.name);
});
$('rules').addEventListener('click', (e) => {
  if (e.target.dataset.v === undefined) return;
  tacPref = e.target.dataset.v === '1'; localStorage.setItem('kf-tac', tacPref ? '1' : '0'); applyRules();
});
$('lprim').addEventListener('click', (e) => { if (e.target.dataset.w === undefined) return; loadout.prim = +e.target.dataset.w; localStorage.setItem('kf-prim', loadout.prim); applyRules(); });
$('lside').addEventListener('click', (e) => { if (e.target.dataset.w === undefined) return; loadout.side = +e.target.dataset.w; localStorage.setItem('kf-side', loadout.side); applyRules(); });
$('ptree').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b || b.disabled) return; const bi = +b.dataset.b, t = +b.dataset.t; talents[bi] = talents[bi] >= t ? t - 1 : t; localStorage.setItem('kf-talents', JSON.stringify(talents)); drawProfile(); });
$('pitems').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b || b.disabled) return; legend = legend === +b.dataset.i ? -1 : +b.dataset.i; localStorage.setItem('kf-legend', legend); drawProfile(); });
drawProfile();
loadProfile();
player.cos = wornLook();
$('tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { showTab(b.dataset.t); tone(520, 700, 0.04, 0.08, 'square'); } });
$('tolocker').addEventListener('click', () => showTab('locker'));
$('tostory').addEventListener('click', () => showTab('story'));
addEventListener('keydown', (e) => { // the main menu can be walked with the arrow keys, like in the old days
  if (state === 'playing' || state === 'cut' || /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '') || (e.code !== 'ArrowUp' && e.code !== 'ArrowDown')) return;
  e.preventDefault();
  const list = [...$('tabs').children], i = list.findIndex((b) => b.dataset.t === tab);
  showTab(list[(i + (e.code === 'ArrowDown' ? 1 : list.length - 1)) % list.length].dataset.t);
  tone(520, 700, 0.04, 0.08, 'square');
});
const BOT_NAME = { 0: 'ohne Bots', 0.6: 'Bots leicht', 1: 'Bots normal', 1.45: 'Bots schwer' };
function drawSetup() { $('setupsum').textContent = `${MODE_NAME[modePref]} · ${kindName(kindPref)} · ${tacPref ? 'Taktik' : 'Arcade'} · ${BOT_NAME[difficulty] || 'Bots'}`; }
$('setup').addEventListener('click', drawSetup);
drawSetup();
const TIPS = ['Rakete vor die Füße und springen: Der Raketensprung trägt dich auf jedes Dach.', 'Leertaste gedrückt halten und im Sprung lenken – so wirst du mit jedem Hüpfer schneller.', 'In Lootboxen stecken manchmal Figuren, Hüte und Umhänge für deinen Spind.', 'Im Story-Modus wartet Direktor Quader. Er hält sich für unbesiegbar.', 'Ducken (C) macht dich kleiner – und passt durch niedrige Löcher in der Wand.', 'Zwei Kills in vier Sekunden, und der Ansager wird laut. Bei fünf gibt es ein Kantengewitter.', 'Panzer lachen über Kugeln. Raketen, Granaten und Bomben finden sie weniger lustig.', 'Rauch (Q) verdeckt Namensschilder, die Blendgranate (F) nimmt Bots die Sicht.', 'Kopftreffer zählen 150 statt 100 Punkte.', 'Unter Optionen gibt es den Bildstil „Modern“ – falls dir 1998 zu pixelig ist.'];
let tipNo = (Math.random() * TIPS.length) | 0;
const nextTip = () => { $('tick').textContent = TIPS[tipNo++ % TIPS.length]; };
$('tick').addEventListener('animationiteration', nextTip);
nextTip();
LOOK_KINDS.forEach(([, el], k) => $(el).addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b || b.disabled) return; myLook[k] = +b.dataset.i; localStorage.setItem('kf-look', JSON.stringify(myLook)); drawLocker(); applyLook(); }));
drawLocker();
showTab('play');
loadFigures().then(() => { refreshLooks(); drawLocker(); }).catch(() => {}); // until then (or without the files) fighters are built from boxes
$('litem').addEventListener('click', (e) => { if (e.target.dataset.i === undefined) return; loadout.item = +e.target.dataset.i; localStorage.setItem('kf-item', loadout.item); applyRules(); });
$('teambtn').addEventListener('click', () => { if (mode === 'client') sendHost({ t: 'team' }); else switchTeam(player); });
$('smode').addEventListener('click', (e) => {
  if (!e.target.dataset.m) return;
  if (mode === 'client') sendHost({ t: 'mode', m: e.target.dataset.m }); else setMode(e.target.dataset.m, player.name);
});
$('skind').addEventListener('click', (e) => {
  if (!e.target.dataset.k) return;
  const k = e.target.dataset.k;
  if (mode === 'solo') setKind(k, player.name); else if (mode === 'client') sendHost({ t: 'vote', k }); else castVote(player.id, k); // in a room this is a vote for the next round
});
$('kind').addEventListener('click', (e) => {
  if (!e.target.dataset.k) return;
  kindPref = e.target.dataset.k; localStorage.setItem('kf-kind', kindPref); showMode();
  previewMap();
});
$('mode').addEventListener('click', (e) => {
  if (!e.target.dataset.m) return;
  modePref = e.target.dataset.m; localStorage.setItem('kf-mode', modePref); showMode();
});
showMode();
$('sdiff').addEventListener('click', (e) => {
  if (e.target.dataset.d === undefined) return;
  if (mode === 'client') sendHost({ t: 'bots', d: +e.target.dataset.d }); else setBots(+e.target.dataset.d, player.name);
});
$('copy').addEventListener('click', () => {
  const link = `${location.origin}${location.pathname}?room=${net.code}`;
  (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(() => setStatus('Einladungslink kopiert!'), () => setStatus(link));
});
function markDiff() { for (const b of $('diff').children) b.classList.toggle('on', +b.dataset.d === difficulty); }
$('diff').addEventListener('click', (e) => {
  if (!e.target.dataset.d) return;
  difficulty = +e.target.dataset.d; localStorage.setItem('kf-diff', difficulty); markDiff();
});
markDiff();
function showSettings() {
  $('sensv').textContent = sens.toFixed(2); $('fovv').textContent = BASE_FOV + '°'; $('volv').textContent = Math.round(volume * 100) + '%';
}
$('sens').value = sens; $('fov').value = BASE_FOV; $('vol').value = volume;
$('sens').addEventListener('input', (e) => { sens = +e.target.value; localStorage.setItem('kf-sens', sens); showSettings(); });
$('fov').addEventListener('input', (e) => { BASE_FOV = +e.target.value; localStorage.setItem('kf-fov', BASE_FOV); showSettings(); });
$('vol').addEventListener('input', (e) => {
  volume = +e.target.value; localStorage.setItem('kf-vol', volume); showSettings();
  ensureAudio(); if (master) master.gain.value = volume;
});
showSettings();
$('name').value = localStorage.getItem('kf-name') || '';
$('name').addEventListener('input', () => localStorage.setItem('kf-name', $('name').value.slice(0, 14))); // remembered as you type
{
  const room = new URLSearchParams(location.search).get('room');
  if (room) {
    $('code').value = room.toUpperCase().slice(0, 4);
    $('join').classList.replace('ghost', 'alt'); $('host').classList.replace('alt', 'ghost');
    setStatus('Du wurdest in Raum ' + $('code').value + ' eingeladen – Namen wählen und „Beitreten“ klicken.');
  }
}

// ---------------------------------------------------------------- post-processing shaders
let fxLevel = clamp(+(localStorage.getItem('kf-fx2') ?? 1), 0, 2); // 0 off, 1 standard, 2 high (adds ambient occlusion)
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
const vmPass = new RenderPass(vmScene, vmCamera);
vmPass.clear = false; vmPass.clearDepth = true;
const bloomPass = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.2, 0.5, 1.05); // a hint of glow around the really bright things only
// lens pass: chromatic aberration (stronger when hit), radial speed blur, death desaturation, vignette, film grain
const lensPass = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime, uHit: { value: 0 }, uSpeed: { value: 0 }, uDead: { value: 0 }, uLow: { value: 0 },
    uShockPos: { value: new THREE.Vector2(0.5, 0.5) }, uShockT: { value: 1 }, uShockAmp: { value: 0 }, uAspect: { value: 1 },
    uSun: { value: new THREE.Vector2(0.5, 0.5) }, uSunAmp: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uHit, uSpeed, uDead, uLow, uShockT, uShockAmp, uAspect, uSunAmp; uniform vec2 uShockPos, uSun; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 base = vUv;
      if (uShockAmp > 0.0) { // expanding ring that bends the image: explosion shock wave
        vec2 d = vUv - uShockPos; d.x *= uAspect;
        float w = smoothstep(0.1, 0.0, abs(length(d) - uShockT * 0.8)) * (1.0 - uShockT) * uShockAmp;
        base += normalize(d + 1e-5) * w * 0.05;
      }
      vec2 c = base - 0.5;
      float r2 = dot(c, c);
      vec2 off = c * (0.0025 + uHit * 0.035) * r2 * 4.0;
      float blur = uSpeed * 0.05 * smoothstep(0.04, 0.4, r2);
      vec3 col = vec3(0.0);
      if (uSpeed > 0.01) { // speed blur: only while sprinting
        for (int i = 0; i < 6; i++) {
          vec2 uv = base - c * blur * float(i) / 5.0;
          col.r += texture2D(tDiffuse, uv - off).r;
          col.g += texture2D(tDiffuse, uv).g;
          col.b += texture2D(tDiffuse, uv + off).b;
        }
        col /= 6.0;
      } else col = vec3(texture2D(tDiffuse, base - off).r, texture2D(tDiffuse, base).g, texture2D(tDiffuse, base + off).b);
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(col, vec3(l) * vec3(1.1, 0.85, 0.85), uDead * 0.85);
      col = mix(col, col * vec3(1.15, 0.8, 0.8), uLow * 0.5);
      if (uSunAmp > 0.0) { // light shafts: smear the very bright sun towards the viewer; anything in front of it casts a shadow streak
        vec2 stepv = (uSun - base) / 20.0, sp = base; vec3 rays = vec3(0.0); float wgt = 1.0;
        for (int i = 0; i < 20; i++) { sp += stepv; rays += clamp(texture2D(tDiffuse, sp).rgb - 2.1, 0.0, 3.0) * wgt; wgt *= 0.94; }
        col += rays * uSunAmp * 0.035;
      }
      col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, 1.03); // a touch more colour
      col *= 1.0 - r2 * (0.5 + uLow * 0.7);
      col += vec3(1.0, 0.8, 0.55) * uShockAmp * pow(1.0 - uShockT, 10.0) * 0.32;
      col += (hash(vUv * 900.0 + fract(uTime) * 31.0) - 0.5) * 0.012;
      gl_FragColor = vec4(col, 1.0);
    }`,
});
// ambient occlusion: darkens corners and contact edges; computed at half resolution on high-DPI screens
const aoPass = new GTAOPass(scene, camera, innerWidth, innerHeight);
aoPass.updateGtaoMaterial({ radius: 2.6, distanceExponent: 1, thickness: 2.2, scale: 2.1, samples: 16 });
aoPass.blendIntensity = 1;
aoPass._overrideVisibility = function () { // glow, sky and other see-through things must not cast occlusion
  const cache = this._visibilityCache;
  this.scene.traverse((o) => {
    const m = o.material;
    if (o.visible && (o.isPoints || o.isLine || o.isSprite || (o.isMesh && m && (m.transparent || m.side === THREE.BackSide)))) { o.visible = false; cache.push(o); }
  });
};
{
  const setSize = aoPass.setSize.bind(aoPass);
  aoPass.setSize = (w, h) => { const k = renderer.getPixelRatio() > 1.4 ? 0.5 : 1; setSize(Math.ceil(w * k), Math.ceil(h * k)); };
}
composer.addPass(new RenderPass(scene, camera));
composer.addPass(aoPass);
composer.addPass(vmPass);
composer.addPass(bloomPass);
composer.addPass(lensPass);
composer.addPass(new OutputPass());
// retro: the picture is reduced to 32 steps per colour channel ("High Color") with an ordered dither pattern.
// uMosaic > 1 turns it into big blocks (respawn, death, explosions); uHurt lets red pixels creep in from the edges.
const retroPass = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uRes: { value: new THREE.Vector2(640, 480) }, uMosaic: { value: 1 }, uHurt: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 uRes; uniform float uMosaic, uHurt; varying vec2 vUv;
    float b2(vec2 a){ a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
    float b4(vec2 a){ return b2(0.5 * a) * 0.25 + b2(a); }
    void main(){
      vec2 cell = floor(vUv * uRes / uMosaic);
      vec3 c = texture2D(tDiffuse, (cell + 0.5) * uMosaic / uRes).rgb;
      if (uHurt > 0.0) {
        vec2 e = abs(vUv - 0.5) * 2.0, blk = floor(vUv * uRes / 4.0);
        if (max(e.x, e.y) + (b4(blk) - 0.5) * 0.3 > 1.08 - uHurt * 0.42) c = mix(c, vec3(0.86, 0.07, 0.1), 0.8);
      }
      gl_FragColor = vec4(floor(c * 31.0 + b4(cell)) / 31.0, 1.0);
    }`,
});
let mosaicT = 0, wasAlive = false;
composer.addPass(retroPass);
function resizeFx() {
  composer.renderTarget1.samples = composer.renderTarget2.samples = retro ? 0 : renderer.getPixelRatio() >= 1.5 ? 2 : 4; // dense screens need less smoothing of edges; retro wants its staircases
  retroPass.enabled = retro; renderer.getDrawingBufferSize(retroPass.uniforms.uRes.value);
  composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(innerWidth, innerHeight);
}
addEventListener('resize', resizeFx);
resizeFx();
let speedFx = 0;
function applyStyle() {
  document.body.classList.toggle('retro', retro);
  for (const t of worldTex) { t.magFilter = retro ? THREE.NearestFilter : THREE.LinearFilter; t.needsUpdate = true; }
  for (const b of $('style').children) b.classList.toggle('on', (b.dataset.v === '1') === retro);
  resize(); resizeFx();
  if (state === 'menu') $('msub').textContent = subTitle();
}
const subTitle = () => (retro ? 'Arena-Shooter · wie auf der LAN-Party 1998' : 'Arena-Shooter · Jede Runde eine neue Karte');
$('style').addEventListener('click', (e) => {
  if (!e.target.dataset.v) return;
  retro = e.target.dataset.v === '1'; localStorage.setItem('kf-retro', retro ? '1' : '0'); applyStyle();
});
function markGfx() {
  for (const b of $('fps').children) b.classList.toggle('on', +b.dataset.v === fpsCap);
  for (const b of $('res').children) b.classList.toggle('on', +b.dataset.v === resScale);
  for (const b of $('shadow').children) b.classList.toggle('on', (b.dataset.v === '1') === sun.castShadow);
}
$('res').addEventListener('click', (e) => {
  if (!e.target.dataset.v) return;
  resScale = +e.target.dataset.v; localStorage.setItem('kf-res', resScale);
  resize(); resizeFx(); markGfx();
});
$('fps').addEventListener('click', (e) => {
  if (!e.target.dataset.v) return;
  fpsCap = +e.target.dataset.v; localStorage.setItem('kf-fps', fpsCap); markGfx();
});
$('shadow').addEventListener('click', (e) => {
  if (!e.target.dataset.v) return;
  sun.castShadow = e.target.dataset.v === '1'; localStorage.setItem('kf-shadow', sun.castShadow ? '1' : '0');
  markGfx();
});
markGfx();
function markFx() { for (const b of $('fx').children) b.classList.toggle('on', +b.dataset.v === fxLevel); aoPass.enabled = fxLevel >= 2; applyAtmosphere(); }
$('fx').addEventListener('click', (e) => {
  if (!e.target.dataset.v) return;
  fxLevel = +e.target.dataset.v; localStorage.setItem('kf-fx2', fxLevel); markFx();
});
markFx();
applyStyle();

// ---------------------------------------------------------------- main loop
function update(dt) {
  now += dt;
  if (authority()) timeLeft -= dt;
  else if (!player.alive) player.respawnT -= dt;
  const vy0 = player.vel.y, ground0 = player.onGround;
  if (driving && player.alive) updateDrive(dt); else updatePlayer(dt);
  updateVehicles(dt);
  if (player.onGround && !ground0 && vy0 < -7) { camDip = Math.min(0.3, -vy0 * 0.015); sfxStep(0.3); if (tac() && vy0 < -15 && !driving) dealDamage(player, (-vy0 - 15) * 7, false, ''); dustBurst(player.pos.x, player.pos.y + 0.1, player.pos.z, 5, 0.5, 0.9, 0xb8a890, 0.3, 0.7); } // landing dip
  for (const f of fighters) if (f.radarT > 0) f.radarT -= dt;
  for (const f of fighters) {
    if (f === player || !f.active) continue;
    if (f.kind === 'bot' && authority()) { if (f.alive) botAI(f, dt); }
    else updatePuppet(f, dt);
    animate(f, dt);
  }
  updateProjs(dt);
  updateBooms(dt);
  updateFx(dt);
  updateConq(dt);
  updateTactical(dt);
  updateLoot(dt);
  witness(dt);
  updateClowns(dt);
  buffs.dmg = Math.max(0, buffs.dmg - dt); buffs.speed = Math.max(0, buffs.speed - dt);
  if (authority()) for (const f of fighters) {
    if (!f.active) continue;
    if (now < f.protectUntil && Math.hypot(f.pos.x - f.spawnX, f.pos.z - f.spawnZ) > 0.5) f.protectUntil = 0; // walked off: protection over
    f.prot = f.alive && now < f.protectUntil;
    if (f.dmgT > 0) f.dmgT -= dt;
    if (f.speedT > 0) f.speedT -= dt;
    if (!f.alive) { if (!opsOn() && (!story.on || storyMayRespawn(f))) { f.respawnT -= dt; if (f.respawnT <= 0) spawn(f); } }
    else if (!tac() && f.hp < 100 && now - f.lastHitT > 4) f.hp = Math.min(100, f.hp + 22 * dt); // only the arcade game heals by itself
  }
  camDip *= Math.exp(-9 * dt); camShake *= Math.exp(-7 * dt);
  deathK = player.alive ? 0 : Math.min(1, deathK + dt * 2.5); // slump to the floor when eliminated
  if (viewPrev.distanceToSquared(player.pos) > 4) viewPrev.copy(player.pos); // teleported
  viewPos.copy(viewPrev).lerp(player.pos, player.alive ? clamp(simAcc / STEP, 0, 1) : 1);
  eyeH = lerp(eyeH, player.crouch ? EYEC : EYE, 1 - Math.exp(-14 * dt));
  camera.position.set(viewPos.x, viewPos.y + eyeH - camDip - deathK * Math.min(1.05, eyeH - 0.4), viewPos.z);
  const watch = spectated();
  if (watch) { camera.position.set(watch.pos.x, watch.pos.y + (watch.crouch ? EYEC : EYE), watch.pos.z); camera.rotation.set(watch.pitch || 0, watch.yaw, 0); }
  else camera.rotation.z = 0;
  if (driving) { // chase camera behind the vehicle, looking where the mouse points
    const back = driving.kind === 'tank' ? 9.5 : 14, cp = Math.cos(pitch), v = driving.pos;
    camera.position.set(v.x + Math.sin(player.yaw) * cp * back, v.y + (driving.kind === 'tank' ? 3.8 : 3.4) - Math.sin(pitch) * back * 0.55, v.z + Math.cos(player.yaw) * cp * back);
    camera.position.y = Math.max(camera.position.y, groundH(camera.position.x, camera.position.z) + 0.8);
  }
  camera.rotation.set(pitch + recoilPitch + rand(-1, 1) * 0.012 * camShake, player.yaw + rand(-1, 1) * 0.012 * camShake, deathK * 0.4);
  updateListener(camera.position.x, camera.position.y, camera.position.z, player.yaw);
  if (!driving) updateWeapon(dt);
  camera.fov = lerp(BASE_FOV, WEAPONS[cur].adsFov, ads * ads * (3 - 2 * ads));
  camera.updateProjectionMatrix();
  updateViewmodel(dt);
  updateEffects(dt);
  updateHud(dt);
  net.tick += dt;
  if (mode !== 'solo' && net.tick >= 0.066) {
    net.tick = 0;
    if (mode === 'host') broadcast(snapshot());
    else if (player.alive) sendHost({ t: 's', q: player.spawnSeq, p: [r2(player.pos.x), r2(player.pos.y), r2(player.pos.z), r2(player.yaw), player.crouch ? 1 : 0, r2(pitch)], v: driving ? [...vehState(driving), driving.air ? 1 : 0] : undefined });
  }
  if (authority()) updateOps(dt);
  if (story.on) storyUpdate(dt);
  else if (authority() && !opsOn() && (timeLeft <= 0 || (conqOn() && Math.max(conq.score[0], conq.score[1]) >= conq.goal))) endMatch();
}

let last = performance.now(), nextFrame = 0;
function frame(t) {
  requestAnimationFrame(frame);
  const gap = state !== 'playing' && state !== 'cut' ? 1000 / 30 : fpsCap ? 1000 / fpsCap : 0; // behind the menu 30 pictures a second are plenty
  if (gap) { // fast screens (120 Hz and more) would otherwise make the machine work twice as hard
    if (t < nextFrame - 1) return;
    nextFrame = Math.max(nextFrame + gap, t - gap);
  }
  frameNo++;
  const dt = Math.min((t - last) / 1000, 1 / 30);
  last = t;
  camera.updateMatrixWorld();
  viewFrustum.setFromProjectionMatrix(_pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  if (running()) update(dt);
  else if (state === 'cut') updateCut(dt);
  else if (state === 'menu') {
    const a = t * 0.00008;
    camera.position.set(Math.cos(a) * S * 0.9, S * 0.8, Math.sin(a) * S * 0.9);
    camera.lookAt(0, 2, 0);
  }
  if (preview && (tab === 'locker' || (tab === 'play' && state === 'menu'))) preview.frame(dt);
  const pulse = 0.75 + Math.sin(t * 0.005) * 0.25;
  for (const p of pads) p.mesh.material.color.setRGB(0.42 * pulse, 1.0 * pulse, 0.93 * pulse);
  uTime.value = t / 1000;
  skyDome.position.copy(camera.position);
  if (state !== 'playing' || frameNo % 2 === 0) { // the shadow map is redrawn every other frame; the light only moves when it is
    sun.target.position.copy(camera.position); sun.position.set(camera.position.x + 34, camera.position.y + 48, camera.position.z + 20);
    renderer.shadowMap.needsUpdate = true;
  }
  if (fxLevel > 0) {
    const inGame = state !== 'menu' && state !== 'cut';
    const sp = Math.hypot(player.vel.x, player.vel.z);
    speedFx = lerp(speedFx, inGame && player.alive ? clamp((sp - 8.2) / 6, 0, 1) : 0, 1 - Math.exp(-6 * dt));
    const u = lensPass.uniforms;
    u.uHit.value = inGame ? vignette : 0;
    u.uSpeed.value = speedFx;
    u.uDead.value = inGame ? deathK : 0;
    u.uLow.value = inGame && player.alive ? clamp((40 - player.hp) / 40, 0, 1) : 0;
    u.uShockPos.value.set(shock.x, shock.y); u.uShockT.value = shock.t; u.uShockAmp.value = inGame && shock.t < 1 ? shock.amp : 0; u.uAspect.value = camera.aspect;
    _a.copy(sunFar).add(camera.position).project(camera);
    u.uSun.value.set(_a.x * 0.5 + 0.5, _a.y * 0.5 + 0.5);
    u.uSunAmp.value = _a.z < 1 && Math.abs(_a.x) < 1.25 && Math.abs(_a.y) < 1.25 ? sunRays * clamp((1.25 - Math.max(Math.abs(_a.x), Math.abs(_a.y))) * 4, 0, 1) : 0;
    vmPass.enabled = inGame;
    if (retro) { // pixel effects: the world assembles itself out of big blocks on respawn, falls apart on death, jolts with every blast
      if (player.alive && !wasAlive && inGame) mosaicT = 1;
      wasAlive = player.alive;
      mosaicT = Math.max(0, mosaicT - dt / 0.45);
      const dead = inGame && !player.alive && !spectated() ? deathK : 0, blast = inGame && shock.t < 1 ? shock.amp * (1 - shock.t) : 0;
      retroPass.uniforms.uMosaic.value = Math.max(1, Math.round(1 + mosaicT * mosaicT * 15 + dead * 4 + blast * 4));
      retroPass.uniforms.uHurt.value = inGame && player.alive ? clamp(Math.max(vignette * 1.4, clamp((40 - player.hp) / 40, 0, 1) * (0.55 + 0.25 * Math.sin(t * 0.008))), 0, 1) : 0;
    }
    composer.render();
  } else {
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(scene, camera);
    if (state !== 'menu' && state !== 'cut') { renderer.clearDepth(); renderer.render(vmScene, vmCamera); }
  }
}
// a hidden tab gets no animation frames; keep the host's simulation alive for the other players
try {
  const worker = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 33)'], { type: 'text/javascript' })));
  let lastBg = 0, beat = 0;
  worker.onmessage = () => {
    if (++beat % 30 === 0) heartbeat();
    if (!document.hidden || mode !== 'host' || !running()) { lastBg = 0; return; }
    const t = performance.now();
    if (lastBg) for (let acc = Math.min((t - lastBg) / 1000, 0.25); acc > 0.001 && running(); acc -= 1 / 30) update(Math.min(acc, 1 / 30));
    lastBg = t;
  };
} catch { setInterval(heartbeat, 1000); /* no worker: the host simply pauses while hidden */ }

mapKind = kindPref;
buildMap(newSeed());
for (const b of bots) { spawn(b); animate(b, 0); }
refreshWeaponHud();
if (DEBUG) {
  window.game = { story, startMission, cut, cutEnd, storyFinish, get info() { return renderer.info; }, set pitch(v) { pitch = v; }, scene, player, onKill, fighters, profile, ammo, get charge() { return charge; }, ops, loadout, mags, get tac() { return tac(); }, get slots() { return slots; }, get cur() { return cur; }, setRules, conq, startRound, switchTeam, chatSend, castVote, get lobby() { return lobby; }, vehicles, useVehicle, get driving() { return driving; }, groundH, get mapKind() { return mapKind; }, setKind, get weather() { return COL.weather; }, smokes, special, throwSpecial, glowDefs, get blindT() { return blindT; }, get gameMode() { return gameMode; }, teamScore, aoPass, renderer, THREE, loot, boxes, isFree: (x, z) => !blocked[cellOf(z) * N + cellOf(x)], get info() { return renderer.info; }, get S() { return S; }, get attempts() { return mapAttempts; }, get botLevel() { return botLevel; }, get spawns() { return SPAWNS; }, get mapName() { return mapName; }, get mapSeed() { return mapSeed; }, get boxCount() { return boxes.length; }, player, bots, fighters, net, keys, input, sendTo, sendHost, projs, throwNade, selectWeapon, hurtFx, set pitch(v) { pitch = v; }, hostRoom, joinRoom, startSolo, leaveSession, update, setState,
    get state() { return state; }, get mode() { return mode; }, get timeLeft() { return timeLeft; }, set timeLeft(v) { timeLeft = v; } };
  if (location.search.includes('debug=auto')) {
    startSolo();
    const pre = document.body.appendChild(document.createElement('pre'));
    pre.id = 'dbg'; pre.style.display = 'none';
    const secs = +(new URLSearchParams(location.search).get('sim') || 0);
    let err = null, stuck = 0;
    try {
      for (let i = 0; i < secs * 60; i++) {
        if (state !== 'playing') break;
        if (i % 7 === 0) { input.fire = true; input.fresh = true; } // exercise the player's weapon too
        if (i % 900 === 0) selectWeapon((cur + 1) % WEAPONS.length);
        if (i % 240 === 0) throwNade();
        if (i % 50 === 0) { input.ads = true; input.adsFresh = true; } else input.ads = false;
        update(1 / 60);
        for (const b of bots) if (b.alive && Math.hypot(b.vel.x, b.vel.z) < 0.3) stuck++;
      }
    } catch (e) { err = String(e.stack || e); }
    input.fire = false;
    pre.textContent = JSON.stringify({ err, timeLeft, state, stuckFrames: stuck, f: fighters.map((f) => [f.name, f.kills, f.deaths, Math.round(f.hp), f.pos.x.toFixed(1), f.pos.y.toFixed(1), f.pos.z.toFixed(1)]) });
  }
}
requestAnimationFrame(frame);
