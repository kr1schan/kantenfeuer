// The composition root. Everything here runs once, top to bottom, when the game loads: it creates the renderer, the scene and the
// shared objects, wires up input and menu, and starts the loop. The order matters, which is why this part is one file;
// everything that is only called later lives in the modules next to it.
import { toggleBuild, pickPiece, buildClick } from './game/build.js';
import { perk, onPerks, buy, gift, drawShop, earn, coins } from './shop.js';
import { zone } from './modes/royale.js';
import { DEBUG, $, clamp, rand, V3, newSeed } from './util.js';
import * as THREE from 'three';
import { pxRatio, scene, vmScene, vmSun, resize, uTime, hemi, sun, vmCamera, uCloud, CLOUD_GLSL, withClouds, REFL } from './render/renderer.js';
import { KINDS, TS, THEMES, worldGroup, instGroup, makeTexture, grey, speckle, loadPbr, SURF_SCALE, SURF_MAT, boxes, S_MAX, floorCv, floorTint, kindOk, mat, unitBox, _m4, _col, groundH, glowDefs } from './world/world.js';
import { MAP_INFO } from './maps.js';
import { tracers, sparks, puffGeo, PUFFS, CHUNKS, DECALS, clearDecals, CASINGS, weatherGeo, skyOnly, puddleGroup, smokes } from './fx/effects.js';
import { makeFighter, figMat, BOT_DEFS, BOT_LOOKS, makeBodyMesh, colourBox, refreshLooks, fighters, teamScore } from './game/fighters.js';
import { cleanLook, loadFigures, zonesOf, heightOf } from './figures.js';
import { WEAPONS, WEAPONS_SOBER, ARCADE_SLOTS, vmRoot, GUN_MAT, GUN_SPECS, gunPart, sightLine, flash, startReload, throwNade, throwSpecial, selectWeapon, special, projs } from './game/weapons.js';
import { vGroup, useVehicle, vehicles } from './game/vehicles.js';
import { conqGroup, conq } from './modes/conquest.js';
import { chatSend, chatClose } from './net/chat.js';
import { PRIMARIES, setRules, applyRules, ops, tac } from './modes/tactical.js';
import { lootGroup, lootMats, loot, hitBox, boxDamage } from './game/loot.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BIND_DEF, drawKeys, keys, input, locked } from './ui/input.js';
import { tone, ensureAudio } from './fx/audio.js';
import { showBoard, refreshWeaponHud } from './ui/hud.js';
import { EYE } from './world/physics.js';
import { setState, lock, setMode, setKind, showMode, previewMap, setBots, setStatus } from './game/flow.js';
import { storySave, cutEnd, cutAdvance, startMission, coop, drawStory, story, storyContinue, storyFinish } from './modes/campaign.js';
import { net, sendHost, drawProfile, loadProfile, wornLook, showTab, LOOK_KINDS, drawLocker, applyLook, running, spawn, onKill, profile, sendTo, hurtFx } from './game/session.js';
import { hostRoom, startSolo, joinRoom, leaveSession, heartbeat } from './net/multiplayer.js';
import { startRound, switchTeam, castVote } from './net/lobby.js';
import { drawSetup, TIPS, nextTip, markDiff, showSettings } from './ui/menu.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { bloomPass, retroPass, resizeFx, applyStyle, markGfx, markFx } from './render/post.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { update, frame } from './game/loop.js';
import { buildMap } from './world/mapgen.js';
import { animate } from './game/bots.js';
import { cellOf } from './world/nav.js';
import { gs } from './state.js';
import '@fontsource/vt323/400.css';
import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/barlow-condensed/800.css';
import '@fontsource/barlow-condensed/800-italic.css';

export const SHOW_ZONES = DEBUG && new URLSearchParams(location.search).has('zones');
export const FIXED_SEED = DEBUG ? new URLSearchParams(location.search).get('seed') : null; // tests can pin the map

export const canvas = $('game');
export const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
gs.resScale = clamp(+(localStorage.getItem('kf-res') || 1), 0.5, 1); // render resolution; lower = faster on weak graphics chips

// render resolution; lower = faster on weak graphics chips
// picture style: "retro" draws the game 480 lines high and scales it up with hard pixels, as in the late nineties
gs.retro = localStorage.getItem('kf-retro') !== '0';
gs.fpsCap = +(localStorage.getItem('kf-fps') ?? 60); // 0 = as fast as the screen

renderer.setPixelRatio(pxRatio());
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false; // see frame()
// see frame()
renderer.autoClear = false;
renderer.toneMapping = THREE.ACESFilmicToneMapping; // filmic response: soft highlights, richer mid tones
// filmic response: soft highlights, richer mid tones
renderer.toneMappingExposure = 1.25;

// shared clock for animated shaders
scene.fog = new THREE.Fog(0x7a4f6a, 45, 170);
gs.BASE_FOV = clamp(+(localStorage.getItem('kf-fov') || 88), 70, 110);
export const camera = new THREE.PerspectiveCamera(gs.BASE_FOV, 1, 0.05, 1400);
camera.rotation.order = 'YXZ';

vmScene.add(new THREE.AmbientLight(0xffffff, 0.45));

vmSun.position.set(1, 2, 1.5);
vmScene.add(vmSun);

addEventListener('resize', resize);
resize();

// sky dome + lights
export const skyMat = new THREE.ShaderMaterial({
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
export const skyDome = new THREE.Mesh(new THREE.SphereGeometry(400, 24, 12), skyMat);
skyDome.scale.setScalar(3); // far enough out for the big outdoor map
// far enough out for the big outdoor map
scene.add(skyDome);

scene.add(hemi);

sun.position.set(34, 48, 20);
sun.castShadow = localStorage.getItem('kf-shadow') !== '0';
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 1, far: 140 });
sun.shadow.bias = -0.0006;
scene.add(sun.target); // the shadow area follows the camera
// the shadow area follows the camera
scene.add(sun);

// largest city arena; half size of the outdoor map
gs.mapKind = 'city'; // 'city' = blocks and alleys, 'land' = hills, mountains, vehicles; anything else names a fixed map (see maps.js)

gs.fixedSpawns = [];
gs.fixedPts = [];
$('kind').innerHTML = KINDS.map((k) => `<button data-k="${k}"><b>${MAP_INFO[k][0]}</b><small>${MAP_INFO[k][1]}</small></button>`).join('');
$('skind').innerHTML = KINDS.map((k) => `<button data-k="${k}">${MAP_INFO[k][0]}</button>`).join('');

// arena half sizes (city: 1, 2 or 3 rings of blocks)
gs.S = 35; // current half size of the arena

// ext = 10 * ring of the element
// ---- terrain (outdoor map): a height grid; everything else asks groundH()
export const TG = 201, TSTEP = (TS * 2) / (TG - 1);
export const heights = new Float32Array(TG * TG);
gs.terrainTop = 0;

gs.COL = THEMES[0];

scene.add(worldGroup, instGroup);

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

for (const [name, tex] of Object.entries(SURFACE)) {
  const U = { uTex: { value: tex }, uNor: { value: null }, uArm: { value: null }, uPbr: { value: 0 }, uTile: { value: 0.5 }, uPlinth: { value: name === 'wood' || name === 'metal' ? 0 : 1 } };
  loadPbr(name).then((l) => { if (l) { U.uTex.value = l[0]; U.uNor.value = l[1]; U.uArm.value = l[2]; U.uTile.value = SURF_SCALE[name]; U.uPbr.value = 1; } });
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: name === 'metal' ? 0.55 : 0.9, metalness: name === 'metal' ? 0.25 : 0 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, { uCloudK: uCloud, uCloudT: uTime });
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
      .replace('#include <common>', '#include <common>\nuniform sampler2D uTex; uniform sampler2D uNor; uniform sampler2D uArm; uniform float uPbr; uniform float uTile; uniform float uPlinth; varying vec3 vWp; varying vec3 vWn; varying vec3 vLocal; varying vec3 vSize;\n' + CLOUD_GLSL)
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
        if (an.y < 0.5) diffuseColor.rgb *= mix(0.68, 1.0, smoothstep(0.0, 0.8, (vLocal.y + 0.5) * vSize.y)); // grime and shade at the foot of every wall
        float stain = texture2D(uTex, tuv * 0.061 + 0.37).r * 0.6 + texture2D(uTex, tuv * 0.19 + 0.11).r * 0.4; // big soft patches: no wall is one flat colour
        diffuseColor.rgb *= mix(0.8, 1.12, smoothstep(0.25, 0.8, stain));
        if (an.y < 0.5) {
          float top = (0.5 - vLocal.y) * vSize.y, run = texture2D(uTex, vec2((an.x > 0.5 ? vWp.z : vWp.x) * 0.9, 0.3)).r; // rain streaks running down from the top edge
          diffuseColor.rgb *= 1.0 - 0.22 * smoothstep(0.45, 0.9, run) * (1.0 - smoothstep(0.0, 1.6 + run * 1.4, top)) * step(1.5, vSize.y);
          float bottom = vWp.y - (vLocal.y + 0.5) * vSize.y; // a plinth where masonry stands on the ground
          if (uPlinth > 0.5 && abs(bottom) < 0.06) { diffuseColor.rgb *= mix(1.0, 0.74, 1.0 - smoothstep(0.235, 0.25, vWp.y)); diffuseColor.rgb += 0.07 * (1.0 - smoothstep(0.0, 0.014, abs(vWp.y - 0.262))); }
        } else diffuseColor.rgb *= mix(0.78, 1.0, smoothstep(0.0, 0.4, edge)); // dirt gathers along the edges of roofs and decks
        diffuseColor.rgb *= cloudShade(vWp.xz);`)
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

gs.curExt = 0; // ring * 10 of the element being built; decides at which arena size it appears

// floor (collision box without mesh + textured plane; the texture is repainted per theme)
boxes.push({ min: new V3(-S_MAX - 2, -3, -S_MAX - 2), max: new V3(S_MAX + 2, 0, S_MAX + 2) });

floorCv.width = floorCv.height = 512;
export const floorTex = new THREE.CanvasTexture(floorCv);
floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
floorTex.repeat.set((S_MAX * 2 + 2) / 5, (S_MAX * 2 + 2) / 5);
floorTex.colorSpace = THREE.SRGBColorSpace;
floorTex.anisotropy = 8;
export const floor = new THREE.Mesh(new THREE.PlaneGeometry(S_MAX * 2 + 2, S_MAX * 2 + 2), new THREE.MeshStandardMaterial({ map: floorTex, bumpMap: floorTex, bumpScale: 1.4, roughness: 0.95 }));
withClouds(floor.material, '', {}, REFL.uReflK); // the wet floor mirrors lanterns, tracers and explosions
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

// the terrain mesh shares the height grid; colours come from height and steepness (grass, rock, snow)
export const terrainGeo = new THREE.PlaneGeometry(TS * 2, TS * 2, TG - 1, TG - 1);
terrainGeo.rotateX(-Math.PI / 2);
terrainGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TG * TG * 3), 3));
const groundTex = makeTexture(256, (g, n) => { g.fillStyle = grey(225); g.fillRect(0, 0, n, n); speckle(g, 5000, n, 150, 255, 0.35); });
groundTex.repeat.set(70, 70);
export const terrainMesh = new THREE.Mesh(terrainGeo, withClouds(new THREE.MeshStandardMaterial({ vertexColors: true, map: groundTex, bumpMap: groundTex, bumpScale: 2.2, roughness: 0.95 })));
terrainMesh.layers.enable(2);
terrainMesh.receiveShadow = true;
terrainMesh.visible = false;
scene.add(terrainMesh);
gs.floorPbr = false;

loadPbr('floor').then((l) => {
  if (!l) return;
  for (const t of l) t.repeat.set((S_MAX * 2 + 2) / 2, (S_MAX * 2 + 2) / 2);
  Object.assign(floor.material, { map: l[0], bumpMap: null, normalMap: l[1], roughnessMap: l[2] });
  floor.material.normalScale.set(1.5, 1.5);
  floor.material.needsUpdate = true; gs.floorPbr = true; floorTint();
});
loadPbr('ground').then((l) => {
  if (!l) return;
  for (const t of l) t.repeat.set(36, 36);
  Object.assign(terrainMesh.material, { map: l[0], bumpMap: null, normalMap: l[1], roughnessMap: l[2] });
  terrainMesh.material.normalScale.set(1.8, 1.8); terrainMesh.material.color.setScalar(1.7);
  terrainMesh.material.needsUpdate = true;
});

// jump pads (the beam is an animated shader: rings travelling upwards)
export const beamMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false, uniforms: { uTime },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform float uTime; varying vec2 vUv;
    void main(){
      float rings = smoothstep(0.72, 1.0, sin((vUv.y * 5.0 - uTime * 1.6) * 6.2831) * 0.5 + 0.5);
      float fade = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 1.5);
      gl_FragColor = vec4(vec3(0.37, 0.88, 0.82) * (0.5 + rings * 1.1), fade * (0.035 + rings * 0.2));
    }`,
});
gs.pads = [];
gs.allPads = [];
gs.SPAWNS = [];
gs.lootSpots = [];
gs.mapSeed = 0;
gs.mapName = '';

gs.N = gs.S * 2;
export const NAV_CELLS = 4 * TS * TS, PAD_G = 22; // gravity, as in the physics below
// gravity, as in the physics below
export const blocked = new Uint8Array(NAV_CELLS), roomy = new Uint8Array(NAV_CELLS), steep = new Uint8Array(NAV_CELLS), queue = new Int32Array(NAV_CELLS);

export const prev = new Int32Array(NAV_CELLS);

export const gCost = new Float32Array(NAV_CELLS), came = new Int32Array(NAV_CELLS), stamp = new Uint32Array(NAV_CELLS), heap = [], heapF = [];

gs.mapAttempts = 0;

gs.hitZone = 1; // which part the last rayFighter call hit: 0 head, 1 body, 2 legs

gs.rayHitBox = -1; // index of the box the last rayWorld call hit

export const _o = new V3(), _d = new V3(), _a = new V3(), _b = new V3(), _mz = new V3();

gs.frameNo = 0;

gs.actx = null;
gs.master = null;

{
  const geo = new THREE.BoxGeometry(1, 1, 1);
  for (let i = 0; i < 48; i++) {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffe9a8, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    m.visible = false; scene.add(m);
    m.layers.enable(1); // glows: shows in the mirror image of wet floors
    tracers.push({ mesh: m, life: 0, max: 0.08 });
  }
}

{
  const geo = new THREE.BoxGeometry(0.07, 0.07, 0.07);
  for (let i = 0; i < 140; i++) {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff }));
    m.visible = false; scene.add(m);
    sparks.push({ mesh: m, vel: new V3(), life: 0 });
  }
}

export const player = makeFighter('p0', 'Du', 0xffffff, 'local');
gs.pitch = 0;
gs.recoilPitch = 0;

export const shieldMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, uniforms: { uTime },
  vertexShader: 'varying vec3 vN; varying vec3 vV; varying float vY; void main(){ vY = position.y; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
  fragmentShader: `uniform float uTime; varying vec3 vN; varying vec3 vV; varying float vY;
    void main(){
      float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
      float scan = 0.65 + 0.35 * sin(vY * 20.0 - uTime * 7.0);
      gl_FragColor = vec4(vec3(0.37, 0.88, 0.82) * (0.7 + f * 2.4) * scan, f * 0.8 + 0.05);
    }`,
});

figMat.onBeforeCompile = (sh) => { // same rim light as before, so fighters stand out
  sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>',
    '#include <emissivemap_fragment>\n  float rim = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 2.4);\n  totalEmissiveRadiance += (diffuseColor.rgb + 0.12) * rim * 1.1;');
};

// bots are monsters: the skeleton models that follow the players' skins (see MONSTERS in figures.js)
export const bots = BOT_DEFS.map(([name, color], i) => {
  const b = makeFighter('b' + i, name, color, 'bot');
  Object.assign(b, { cos: BOT_LOOKS[i], mesh: makeBodyMesh(color, name), path: null, pathIdx: 0, target: null, thinkT: Math.random() * 0.25, seeT: 0, fireCd: 0, burst: 4, pauseT: 0,
    repathT: 0, stuckT: 0, strafeDir: 1, strafeT: 0, attacker: null, attackerT: 0 });
  return b;
});

// mode: 'solo' | 'host' (simulates bots, owns hp/score/timer) | 'client' (sends own position + hits to the host)
gs.now = 0;
gs.timeLeft = 300;
gs.state = 'menu';
gs.mode = 'solo';
gs.kindPref = kindOk(localStorage.getItem('kf-kind'));
gs.gameMode = 'ffa';
gs.modePref = ['tdm', 'conq', 'ops'].includes(localStorage.getItem('kf-mode')) ? localStorage.getItem('kf-mode') : 'ffa'; // 'ffa' = everyone for themselves, 'tdm' = two teams
// 'ffa' = everyone for themselves, 'tdm' = two teams
gs.botsOn = true;
gs.botLevel = 1; // bots of the running session: 0 = off, otherwise their strength. Anybody in the room may change it.

gs.difficulty = +(localStorage.getItem('kf-diff') || 1);
gs.sens = +(localStorage.getItem('kf-sens') || 1);
gs.volume = +(localStorage.getItem('kf-vol') ?? 0.5);
gs.camDip = 0;
gs.camShake = 0;
gs.deathK = 0;

// seconds of invulnerability after spawning; ends early as soon as you move or attack
gs.protGone = false; // the local player gave up their protection (moved or attacked) since the last spawn

gs.bannerT = 0;
gs.announceT = 0;
gs.killFlashT = 0;
gs.tipsShown = false;

gs.talents = [0, 0, 0];
gs.legend = +(localStorage.getItem('kf-legend') ?? -1);
try { const t = JSON.parse(localStorage.getItem('kf-talents')); if (Array.isArray(t) && t.length === 3) gs.talents = t.map((n) => clamp(n | 0, 0, 3)); } catch { /* keep the default */ }

// ---- the locker: skin, hat and cape. Everything but the first skin has to be found (the server keeps the finds)
gs.myLook = [0, -1, -1];
gs.preview = null;
gs.tab = 'play';
try { gs.myLook = cleanLook(JSON.parse(localStorage.getItem('kf-look'))); } catch { /* keep the default */ }

WEAPONS.splice(7, 0, WEAPONS_SOBER[0]); // the revolver keeps its number
// the revolver keeps its number
export const ammo = WEAPONS.map((w) => w.mag);
gs.nades = 2;
gs.nadeCd = 0;

gs.charge = 0;
gs.reloadDur = 1;
gs.rushT = 0; // revolver charge 0..1
gs.cur = ARCADE_SLOTS[0];
gs.fireCd = 0;
gs.reloadT = 0;
gs.ads = 0;
gs.vmKick = 0;
gs.vignette = 0;
gs.hitT = 0;

vmScene.add(vmRoot);

for (const [k, color, rough, metal, emit] of [['st', 0x23262e, 0.5, 0.5], ['gm', 0x343a46, 0.55, 0.4], ['po', 0x17191e, 0.85, 0.02], ['wd', 0x7a4e2c, 0.7, 0], ['ol', 0x435140, 0.75, 0.05],
  ['sv', 0xaab2be, 0.38, 0.7], ['br', 0xc09a44, 0.4, 0.7], ['gl', 0x12325a, 0.1, 0.9], ['ac', 0xff7a59, 0.5, 0.1, 0.35], ['mt', 0x5ee0d0, 0.5, 0.1, 0.45], ['gv', 0x15171c, 0.95, 0], ['kn', 0x2c303a, 0.8, 0.1], ['sl', 0x1f6f78, 0.95, 0], ['cf', 0x5ee0d0, 0.7, 0, 0.2],
  ['ye', 0xffd23c, 0.5, 0.1, 0.25], ['pk', 0xff5fa2, 0.5, 0.1, 0.3], ['bl', 0x49c8ff, 0.3, 0.1, 0.7], ['gn', 0x7fd35c, 0.5, 0.1, 0.2], ['rd', 0xe23b3b, 0.5, 0.1, 0.15], ['wh', 0xf4f1e8, 0.6, 0]]) {
  GUN_MAT[k] = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, emissive: emit ? color : 0x000000, emissiveIntensity: emit || 0, envMapIntensity: 0.5 });
}

export const guns = GUN_SPECS.map((spec, i) => {
  const g = new THREE.Group();
  sightLine(spec, WEAPONS[i].melee, WEAPONS[i].scope);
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

// muzzle flash: a few glowing planes at random angles instead of a cube
const flashTex = makeTexture(64, (g, n) => {
  const grad = g.createRadialGradient(n / 2, n / 2, 1, n / 2, n / 2, n / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.3, 'rgba(255,225,150,0.85)'); grad.addColorStop(1, 'rgba(255,160,60,0)');
  g.clearRect(0, 0, n, n); g.fillStyle = grad; g.fillRect(0, 0, n, n);
});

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

export const knifeMats = [new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.7, 2.1) }), mat(0x23263a)];
export const nadeMats = [mat(0x2c3a36), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 0.25, 0.15) })];

export const boomLights = [0, 1].map(() => { const l = new THREE.PointLight(0xffa860, 0, 26, 1.6); scene.add(l); return l; });

{
  const q = new THREE.PlaneGeometry(1, 1);
  puffGeo.index = q.index;
  puffGeo.setAttribute('position', q.getAttribute('position'));
  puffGeo.setAttribute('uv', q.getAttribute('uv'));
}
export const puffPos = new Float32Array(PUFFS * 3), puffCol = new Float32Array(PUFFS * 4), puffSize = new Float32Array(PUFFS);
puffGeo.setAttribute('iPos', new THREE.InstancedBufferAttribute(puffPos, 3));
puffGeo.setAttribute('iCol', new THREE.InstancedBufferAttribute(puffCol, 4));
puffGeo.setAttribute('iSize', new THREE.InstancedBufferAttribute(puffSize, 1));
puffGeo.instanceCount = PUFFS;
const puffMesh = new THREE.Mesh(puffGeo, new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, fog: false,
  // soft particles: a puff fades out where it meets the floor, and (with the depth picture of the occlusion pass, one frame old) where it meets a wall
  uniforms: { tDepth: { value: null }, uSoft: { value: 0 }, uFloor: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) }, uNear: { value: 0.1 }, uFar: { value: 1000 } },
  vertexShader: `attribute vec3 iPos; attribute vec4 iCol; attribute float iSize; varying vec2 vUv; varying vec4 vCol; varying float vZ; varying float vSize; varying float vY;
    void main(){ vUv = uv; vCol = iCol; vec4 mv = viewMatrix * vec4(iPos, 1.0); mv.xy += position.xy * iSize; vZ = mv.z; vSize = iSize; vY = iPos.y + position.y * iSize; gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform sampler2D tDepth; uniform float uSoft, uFloor, uNear, uFar; uniform vec2 uRes; varying vec2 vUv; varying vec4 vCol; varying float vZ; varying float vSize; varying float vY;
    void main(){ float a = smoothstep(1.0, 0.2, length(vUv - 0.5) * 2.0) * vCol.a;
      if (uFloor > 0.5) a *= smoothstep(0.0, vSize * 0.3, vY);
      if (uSoft > 0.5) { float d = texture2D(tDepth, gl_FragCoord.xy / uRes).x, z = uNear * uFar / ((uFar - uNear) * d - uFar); a *= clamp((vZ - z) / (vSize * 0.45), 0.0, 1.0); }
      if (a < 0.004) discard; gl_FragColor = vec4(vCol.rgb, a); }`,
}));
puffMesh.frustumCulled = false;
export const puffUniforms = puffMesh.material.uniforms;
puffMesh.renderOrder = 5;
scene.add(puffMesh);
export const puffs = Array.from({ length: PUFFS }, () => ({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s0: 1, s1: 1, r: 1, g: 1, b: 1, a: 1 }));

export const chunkMesh = new THREE.InstancedMesh(unitBox, new THREE.MeshStandardMaterial({ roughness: 0.9 }), CHUNKS);
chunkMesh.frustumCulled = false;
chunkMesh.receiveShadow = true;
scene.add(chunkMesh);
export const chunks = Array.from({ length: CHUNKS }, () => ({ life: 0, p: new V3(), v: new V3(), rot: new THREE.Euler(), spin: new V3(), s: 0.2 }));

for (let i = 0; i < CHUNKS; i++) { chunkMesh.setMatrixAt(i, _m4.makeScale(0, 0, 0)); chunkMesh.setColorAt(i, _col.setHex(0xffffff)); }

const blotTex = makeTexture(64, (g, n) => {
  const grad = g.createRadialGradient(n / 2, n / 2, 2, n / 2, n / 2, n / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.45, 'rgba(255,255,255,0.75)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.clearRect(0, 0, n, n); g.fillStyle = grad; g.fillRect(0, 0, n, n);
});
export const decalMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blotTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }), DECALS);
decalMesh.frustumCulled = false;
decalMesh.renderOrder = 1;
scene.add(decalMesh);
export const decalBox = new Int32Array(DECALS).fill(-1);

clearDecals();

export const casingMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.022, 0.022, 0.06), new THREE.MeshStandardMaterial({ color: 0xd2a94a, metalness: 0.7, roughness: 0.35 }), CASINGS);
casingMesh.frustumCulled = false;
scene.add(casingMesh);
export const casings = Array.from({ length: CASINGS }, () => ({ life: 0, p: new V3(), v: new V3(), rot: new THREE.Euler(), floor: 0, hit: false }));

for (let i = 0; i < CASINGS; i++) casingMesh.setMatrixAt(i, _m4.makeScale(0, 0, 0));

// ---- muzzle flash: a short burst of light at the gun, and a visible flash on other fighters' guns
export const gunLights = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xffc880, 0, 11, 1.8); scene.add(l); return l; });
export const otherFlashes = [0, 1, 2, 3, 4, 5].map(() => {
  const m = new THREE.Mesh(unitBox, new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.25, 0.5), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  m.visible = false; m.userData.t = 0; scene.add(m);
  return m;
});

gs.blindT = 0; // the local player's flash blindness

{
  const p = new Float32Array(1800 * 3);
  for (let i = 0; i < p.length; i++) p[i] = Math.random();
  weatherGeo.setAttribute('position', new THREE.BufferAttribute(p, 3));
}
export const ROOF_N = 2 * S_MAX;
export const roofData = new Float32Array(ROOF_N * ROOF_N), roofTex = new THREE.DataTexture(roofData, ROOF_N, ROOF_N, THREE.RedFormat, THREE.FloatType);
roofTex.magFilter = roofTex.minFilter = THREE.NearestFilter;

export const weatherMat = new THREE.ShaderMaterial({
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
export const weather = new THREE.Points(weatherGeo, weatherMat);
weather.frustumCulled = false;
weather.renderOrder = 6;
scene.add(weather);

// ---- ground fog: two drifting layers of noise just above the floor
export const fogMat = [0.35, 0.85].map((y, k) => {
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
export const pmrem = new THREE.PMREMGenerator(renderer);

skyOnly.add(new THREE.Mesh(new THREE.SphereGeometry(400, 24, 12), skyMat));

scene.add(puddleGroup);

export const poolMat = new THREE.MeshBasicMaterial({ map: blotTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3, fog: false });

// ---- per-map atmosphere, and the per-frame update of everything above
export const sunFar = new V3(0.8, 0.3, 0.5).normalize().multiplyScalar(300);
gs.sunRays = 0;

gs.driving = null;
gs.exitGrace = 0; // the vehicle the local player sits in

scene.add(vGroup);

scene.add(conqGroup);

$('chatin').addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Enter') { chatSend($('chatin').value); chatClose(); }
  if (e.key === 'Escape') chatClose();
});
$('chatin').addEventListener('keyup', (e) => e.stopPropagation());

export const LOBBY = !DEBUG || new URLSearchParams(location.search).has('lobby'); // rooms open in a waiting room (tests skip it)
// rooms open in a waiting room (tests skip it)
gs.lobby = false;
gs.wantLockUntil = 0;

// map vote for the next round: who wants which map
gs.voteCount = {};

// Tactical: pick a loadout, no healing by itself, wounds bleed until bandaged, leg hits slow you down, magazines are limited.
gs.tactical = false;
gs.tacPref = localStorage.getItem('kf-tac') === '1';

export const loadout = { side: localStorage.getItem('kf-side') === '7' ? 7 : 5, prim: PRIMARIES.includes(+localStorage.getItem('kf-prim')) ? +localStorage.getItem('kf-prim') : 0, item: clamp(+(localStorage.getItem('kf-item') || 0) | 0, 0, 4) };

// spare magazines per weapon
export const mags = WEAPONS.map(() => 0);
gs.slots = ARCADE_SLOTS;
gs.bandT = 0;
gs.flagGrace = 0;

// the laser sight shows where the weapon points
export const laserDot = new THREE.Mesh(unitBox, new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 0.1, 0.1), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
laserDot.visible = false;
scene.add(laserDot);

scene.add(lootGroup);

export const lootBoxGeo = lootMats.map((m) => mergeGeometries([colourBox(0.8, 0.8, 0.8, 0, 0, 0, 0x1e2136), colourBox(0.87, 0.1, 0.87, 0, -0.27, 0, m.trim.color), colourBox(0.87, 0.1, 0.87, 0, 0.27, 0, m.trim.color)]));

export const bind = { ...BIND_DEF };
try { const saved = JSON.parse(localStorage.getItem('kf-keys')); for (const a in BIND_DEF) if (saved && typeof saved[a] === 'string' && /^[A-Za-z0-9]{1,20}$/.test(saved[a])) bind[a] = saved[a]; } catch { /* the defaults */ }

gs.rebinding = ''; // the action that is waiting for its new key

addEventListener('keydown', (e) => { // the next key pressed becomes the key of the action that is waiting
  if (!gs.rebinding) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.code !== 'Escape' && !/^(Digit[1-8]|Meta|OS)/.test(e.code)) {
    const other = Object.keys(bind).find((a) => bind[a] === e.code && a !== gs.rebinding);
    if (other) bind[other] = bind[gs.rebinding]; // two actions never share a key: they swap
    bind[gs.rebinding] = e.code;
    localStorage.setItem('kf-keys', JSON.stringify(bind));
    tone(700, 1000, 0.06, 0.12, 'square');
  }
  gs.rebinding = '';
  drawKeys();
}, true);

addEventListener('keydown', (e) => {
  if (gs.state !== 'playing') return;
  if (e.code === bind.chat && gs.mode !== 'solo') { // open the chat line
    e.preventDefault();
    for (const k in keys) keys[k] = false;
    $('chatin').classList.remove('hidden'); $('chatin').focus();
    return;
  }
  keys[e.code] = true;
  if (Object.values(bind).includes(e.code) || e.code === 'Tab' || e.code === 'Space') e.preventDefault(); // no scrolling, no jumping between buttons
  if (e.code === bind.board) showBoard(true);
  if (e.code === bind.reload) startReload();
  if (e.code === bind.use && !e.repeat) useVehicle();
  if (gs.driving) return; // the hand weapons stay holstered in a vehicle
  if (e.code === bind.build && !e.repeat) toggleBuild();
  if (gs.build && e.code.startsWith('Digit')) { pickPiece(+e.code[5] - 1); return; }
  if (e.code === bind.nade && !e.repeat) throwNade();
  if (e.code === bind.smoke && !e.repeat) throwSpecial('s');
  if (e.code === bind.flash && !e.repeat) throwSpecial('f');
  if (e.code.startsWith('Digit')) { const i = +e.code[5] - 1; if (i >= 0 && i < gs.slots.length) selectWeapon(gs.slots[i]); }
});
addEventListener('keyup', (e) => { keys[e.code] = false; if (e.code === bind.board) showBoard(false); });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; input.fire = input.ads = false; });
addEventListener('mousemove', (e) => {
  if (gs.state !== 'playing' || !locked() || !player.alive) return;
  const k = 0.0022 * gs.sens * (camera.fov / gs.BASE_FOV);
  player.yaw -= e.movementX * k;
  gs.pitch = clamp(gs.pitch - e.movementY * k, -1.55, 1.55);
});
addEventListener('mousedown', (e) => {
  if (gs.state !== 'playing' || !locked()) return;
  if (gs.build) { if (e.button === 0) buildClick(); else if (e.button === 2) toggleBuild(false); return; } // the trowel instead of the trigger
  if (e.button === 0) { input.fire = true; input.fresh = true; }
  if (e.button === 2) { input.ads = true; input.adsFresh = true; }
});
addEventListener('mouseup', (e) => {
  if (e.button === 0) { input.fire = false; input.fresh = false; }
  if (e.button === 2) input.ads = false;
});
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('wheel', (e) => {
  if (gs.state === 'playing' && gs.build) return pickPiece(gs.buildK + (e.deltaY > 0 ? 1 : -1));
  if (gs.state === 'playing' && !gs.driving) selectWeapon(gs.slots[(Math.max(gs.slots.indexOf(gs.cur), 0) + (e.deltaY > 0 ? 1 : gs.slots.length - 1)) % gs.slots.length]);
}, { passive: true });

export const STEP = 1 / 120, viewPrev = new V3(), viewPos = new V3();
gs.simAcc = 0;
gs.eyeH = EYE;

// radar: static map layer drawn once, rotated around the player every frame
export const radar = $('radar'), rctx = radar.getContext('2d');

document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement === canvas) { if (gs.state === 'paused' || gs.state === 'playing') setState('playing'); }
  else if (gs.state === 'playing') setState('paused');
});

try { const s = JSON.parse(localStorage.getItem('kf-story')); if (s && typeof s.done === 'object') { storySave.done = s.done || {}; storySave.diff = [0.75, 1, 1.3].includes(s.diff) ? s.diff : 1; } } catch { /* a fresh start */ }

// ---- cutscenes: the speakers stand where the player stands, the camera cuts from face to face; text is typed out
export const cut = { lines: [], i: 0, t: 0, typed: 0, actors: {}, done: null, base: new V3(), dir: 0 };

addEventListener('keydown', (e) => { // while a cutscene runs the keys belong to it
  if (gs.state !== 'cut') return;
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

$('keylist').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; gs.rebinding = gs.rebinding === b.dataset.a ? '' : b.dataset.a; drawKeys(); });
$('keyreset').addEventListener('click', () => { Object.assign(bind, BIND_DEF); localStorage.removeItem('kf-keys'); gs.rebinding = ''; drawKeys(); });
drawKeys();
$('solo').addEventListener('click', () => { ensureAudio(); startSolo(); });
$('host').addEventListener('click', () => { ensureAudio(); coop.want = false; hostRoom(); });
$('join').addEventListener('click', () => { ensureAudio(); joinRoom($('code').value); });
$('code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('join').click(); });
$('play').addEventListener('click', () => {
  ensureAudio();
  if (gs.state === 'ended') { // anybody may start the (next) round
    if (story.on) return storyContinue();
    if (gs.mode === 'client') { gs.wantLockUntil = performance.now() + 4000; sendHost({ t: 'start' }); return; }
    return startRound();
  }
  lock();
});
$('leave').addEventListener('click', () => leaveSession(''));
$('srules').addEventListener('click', (e) => {
  if (e.target.dataset.v === undefined) return;
  const on = e.target.dataset.v === '1';
  if (gs.mode === 'client') sendHost({ t: 'rules', on }); else setRules(on, player.name);
});
$('rules').addEventListener('click', (e) => {
  if (e.target.dataset.v === undefined) return;
  gs.tacPref = e.target.dataset.v === '1'; localStorage.setItem('kf-tac', gs.tacPref ? '1' : '0'); applyRules();
});
$('lprim').addEventListener('click', (e) => { if (e.target.dataset.w === undefined) return; loadout.prim = +e.target.dataset.w; localStorage.setItem('kf-prim', loadout.prim); applyRules(); });
$('lside').addEventListener('click', (e) => { if (e.target.dataset.w === undefined) return; loadout.side = +e.target.dataset.w; localStorage.setItem('kf-side', loadout.side); applyRules(); });
$('ptree').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b || b.disabled) return; const bi = +b.dataset.b, t = +b.dataset.t; gs.talents[bi] = gs.talents[bi] >= t ? t - 1 : t; localStorage.setItem('kf-talents', JSON.stringify(gs.talents)); drawProfile(); });
$('pitems').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b || b.disabled) return; gs.legend = gs.legend === +b.dataset.i ? -1 : +b.dataset.i; localStorage.setItem('kf-legend', gs.legend); drawProfile(); });
drawProfile();
loadProfile();
player.cos = wornLook();
$('tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { showTab(b.dataset.t); tone(520, 700, 0.04, 0.08, 'square'); } });
$('tolocker').addEventListener('click', () => showTab('locker'));
$('tostory').addEventListener('click', () => showTab('story'));
addEventListener('keydown', (e) => { // the main menu can be walked with the arrow keys, like in the old days
  if (gs.state === 'playing' || gs.state === 'cut' || /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '') || (e.code !== 'ArrowUp' && e.code !== 'ArrowDown')) return;
  e.preventDefault();
  const list = [...$('tabs').children], i = list.findIndex((b) => b.dataset.t === gs.tab);
  showTab(list[(i + (e.code === 'ArrowDown' ? 1 : list.length - 1)) % list.length].dataset.t);
  tone(520, 700, 0.04, 0.08, 'square');
});

$('setup').addEventListener('click', drawSetup);
drawSetup();

gs.tipNo = (Math.random() * TIPS.length) | 0;

$('tick').addEventListener('animationiteration', nextTip);
nextTip();
LOOK_KINDS.forEach(([, el], k) => $(el).addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b || b.disabled) return; gs.myLook[k] = +b.dataset.i; localStorage.setItem('kf-look', JSON.stringify(gs.myLook)); drawLocker(); applyLook(); }));
drawLocker();
showTab('play');
// ---- the shop: what is bought takes effect at once
const MAG0 = WEAPONS.map((w) => w.mag), GOLD0 = {};
onPerks(() => {
  WEAPONS.forEach((w, i) => { if (!w.melee && MAG0[i] > 1) w.mag = Math.round(MAG0[i] * (perk('mag') ? 1.5 : 1)); });
  for (const k of ['gm', 'po', 'st', 'ol']) { GOLD0[k] ??= [GUN_MAT[k].color.getHex(), GUN_MAT[k].metalness, GUN_MAT[k].roughness]; GUN_MAT[k].color.setHex(perk('gold') ? (k === 'st' ? 0xb8862a : 0xf0c040) : GOLD0[k][0]); GUN_MAT[k].metalness = perk('gold') ? 0.9 : GOLD0[k][1]; GUN_MAT[k].roughness = perk('gold') ? 0.28 : GOLD0[k][2]; }
  refreshWeaponHud();
});
$('shoplist').addEventListener('click', (e) => { const id = e.target.dataset.id; if (!id) return; const ok = buy(id); tone(ok ? 880 : 200, ok ? 1320 : 150, 0.12, 0.15, 'triangle'); });
$('shopgift').addEventListener('click', () => { if (gift()) tone(660, 990, 0.12, 0.15, 'triangle'); });
drawShop();
loadFigures().then(() => { refreshLooks(); drawLocker(); }).catch(() => {}); // until then (or without the files) fighters are built from boxes
// until then (or without the files) fighters are built from boxes
$('litem').addEventListener('click', (e) => { if (e.target.dataset.i === undefined) return; loadout.item = +e.target.dataset.i; localStorage.setItem('kf-item', loadout.item); applyRules(); });
$('teambtn').addEventListener('click', () => { if (gs.mode === 'client') sendHost({ t: 'team' }); else switchTeam(player); });
$('smode').addEventListener('click', (e) => {
  if (!e.target.dataset.m) return;
  if (gs.mode === 'client') sendHost({ t: 'mode', m: e.target.dataset.m }); else setMode(e.target.dataset.m, player.name);
});
$('skind').addEventListener('click', (e) => {
  if (!e.target.dataset.k) return;
  const k = e.target.dataset.k;
  if (gs.mode === 'solo') setKind(k, player.name); else if (gs.mode === 'client') sendHost({ t: 'vote', k }); else castVote(player.id, k); // in a room this is a vote for the next round
});
$('kind').addEventListener('click', (e) => {
  if (!e.target.dataset.k) return;
  gs.kindPref = e.target.dataset.k; localStorage.setItem('kf-kind', gs.kindPref); showMode();
  previewMap();
});
$('mode').addEventListener('click', (e) => {
  if (!e.target.dataset.m) return;
  gs.modePref = e.target.dataset.m; localStorage.setItem('kf-mode', gs.modePref); showMode();
});
showMode();
$('sdiff').addEventListener('click', (e) => {
  if (e.target.dataset.d === undefined) return;
  if (gs.mode === 'client') sendHost({ t: 'bots', d: +e.target.dataset.d }); else setBots(+e.target.dataset.d, player.name);
});
$('copy').addEventListener('click', () => {
  const link = `${location.origin}${location.pathname}?room=${net.code}`;
  (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(() => setStatus('Einladungslink kopiert!'), () => setStatus(link));
});

$('diff').addEventListener('click', (e) => {
  if (!e.target.dataset.d) return;
  gs.difficulty = +e.target.dataset.d; localStorage.setItem('kf-diff', gs.difficulty); markDiff();
});
markDiff();

$('sens').value = gs.sens;
$('fov').value = gs.BASE_FOV;
$('vol').value = gs.volume;
$('sens').addEventListener('input', (e) => { gs.sens = +e.target.value; localStorage.setItem('kf-sens', gs.sens); showSettings(); });
$('fov').addEventListener('input', (e) => { gs.BASE_FOV = +e.target.value; localStorage.setItem('kf-fov', gs.BASE_FOV); showSettings(); });
$('vol').addEventListener('input', (e) => {
  gs.volume = +e.target.value; localStorage.setItem('kf-vol', gs.volume); showSettings();
  ensureAudio(); if (gs.master) gs.master.gain.value = gs.volume;
});
showSettings();
$('name').value = localStorage.getItem('kf-name') || '';
$('name').addEventListener('input', () => localStorage.setItem('kf-name', $('name').value.slice(0, 14))); // remembered as you type
// remembered as you type
{
  const room = new URLSearchParams(location.search).get('room');
  if (room) {
    $('code').value = room.toUpperCase().slice(0, 4);
    $('join').classList.replace('ghost', 'alt'); $('host').classList.replace('alt', 'ghost');
    setStatus('Du wurdest in Raum ' + $('code').value + ' eingeladen – Namen wählen und „Beitreten“ klicken.');
  }
}

gs.fxLevel = clamp(+(localStorage.getItem('kf-fx2') ?? 1), 0, 2); // 0 off, 1 standard, 2 high (adds ambient occlusion)
// 0 off, 1 standard, 2 high (adds ambient occlusion)
export const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
export const vmPass = new RenderPass(vmScene, vmCamera);
vmPass.clear = false;
vmPass.clearDepth = true;

// a hint of glow around the really bright things only
// lens pass: chromatic aberration (stronger when hit), radial speed blur, death desaturation, vignette, film grain
export const lensPass = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime, uHit: { value: 0 }, uSpeed: { value: 0 }, uDead: { value: 0 }, uLow: { value: 0 },
    uShockPos: { value: new THREE.Vector2(0.5, 0.5) }, uShockT: { value: 1 }, uShockAmp: { value: 0 }, uAspect: { value: 1 },
    uSun: { value: new THREE.Vector2(0.5, 0.5) }, uSunAmp: { value: 0 },
    uHeat: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) }, // x, y on screen, strength, radius
    uLift: { value: new THREE.Vector3() }, uGain: { value: new THREE.Vector3(1, 1, 1) }, uContrast: { value: 1 }, uSat: { value: 1.03 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uHit, uSpeed, uDead, uLow, uShockT, uShockAmp, uAspect, uSunAmp; uniform vec2 uShockPos, uSun; uniform vec4 uHeat[4]; uniform vec3 uLift, uGain; uniform float uContrast, uSat; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 base = vUv;
      if (uShockAmp > 0.0) { // expanding ring that bends the image: explosion shock wave
        vec2 d = vUv - uShockPos; d.x *= uAspect;
        float w = smoothstep(0.1, 0.0, abs(length(d) - uShockT * 0.8)) * (1.0 - uShockT) * uShockAmp;
        base += normalize(d + 1e-5) * w * 0.05;
      }
      for (int i = 0; i < 4; i++) { // hot air: the picture wobbles and rises over fires, blasts and a hot barrel
        if (uHeat[i].z <= 0.0) continue;
        vec2 d = vUv - uHeat[i].xy; d.x *= uAspect; d.y = d.y > 0.0 ? d.y * 0.55 : d.y * 1.3; // the column reaches upwards
        float f = smoothstep(uHeat[i].w, 0.0, length(d)) * uHeat[i].z;
        base += vec2(sin(vUv.y * 110.0 - uTime * 11.0 + vUv.x * 37.0), cos(vUv.y * 83.0 - uTime * 8.0 + vUv.x * 21.0) * 0.6) * f * 0.0045;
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
      { // the mood of the map: tinted shadows, tinted lights, contrast around mid grey, saturation
        float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = col * uGain + uLift * (1.0 - smoothstep(0.0, 0.5, lum));
        col = (col - 0.18) * uContrast + 0.18;
        col = max(mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, uSat), 0.0);
      }
      col *= 1.0 - r2 * (0.5 + uLow * 0.7);
      col += vec3(1.0, 0.8, 0.55) * uShockAmp * pow(1.0 - uShockT, 10.0) * 0.32;
      col += (hash(vUv * 900.0 + fract(uTime) * 31.0) - 0.5) * 0.012;
      gl_FragColor = vec4(col, 1.0);
    }`,
});

// ambient occlusion: darkens corners and contact edges; computed at half resolution on high-DPI screens
export const aoPass = new GTAOPass(scene, camera, innerWidth, innerHeight);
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

gs.mosaicT = 0;
gs.wasAlive = false;
composer.addPass(retroPass);

addEventListener('resize', resizeFx);
resizeFx();
gs.speedFx = 0;

$('style').addEventListener('click', (e) => {
  if (!e.target.dataset.v) return;
  gs.retro = e.target.dataset.v === '1'; localStorage.setItem('kf-retro', gs.retro ? '1' : '0'); applyStyle();
});

$('res').addEventListener('click', (e) => {
  if (!e.target.dataset.v) return;
  gs.resScale = +e.target.dataset.v; localStorage.setItem('kf-res', gs.resScale);
  resize(); resizeFx(); markGfx();
});
$('fps').addEventListener('click', (e) => {
  if (!e.target.dataset.v) return;
  gs.fpsCap = +e.target.dataset.v; localStorage.setItem('kf-fps', gs.fpsCap); markGfx();
});
$('shadow').addEventListener('click', (e) => {
  if (!e.target.dataset.v) return;
  sun.castShadow = e.target.dataset.v === '1'; localStorage.setItem('kf-shadow', sun.castShadow ? '1' : '0');
  markGfx();
});
markGfx();

$('fx').addEventListener('click', (e) => {
  if (!e.target.dataset.v) return;
  gs.fxLevel = +e.target.dataset.v; localStorage.setItem('kf-fx2', gs.fxLevel); markFx();
});
markFx();
applyStyle();

gs.last = performance.now();

// a hidden tab gets no animation frames; keep the host's simulation alive for the other players
try {
  const worker = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 33)'], { type: 'text/javascript' })));
  let lastBg = 0, beat = 0;
  worker.onmessage = () => {
    if (++beat % 30 === 0) heartbeat();
    if (!document.hidden || gs.mode !== 'host' || !running()) { lastBg = 0; return; }
    const t = performance.now();
    if (lastBg) for (let acc = Math.min((t - lastBg) / 1000, 0.25); acc > 0.001 && running(); acc -= 1 / 30) update(Math.min(acc, 1 / 30));
    lastBg = t;
  };
} catch { setInterval(heartbeat, 1000); /* no worker: the host simply pauses while hidden */ }

gs.mapKind = gs.kindPref;
buildMap(newSeed());
for (const b of bots) { spawn(b); animate(b, 0); }
refreshWeaponHud();
if (DEBUG) {
  window.game = { WEAPONS, setMode, zone, toggleBuild, pickPiece, buildClick, shop: { perk, buy, gift, earn, coins }, get mats() { return gs.mats; }, get build() { return gs.build; }, hitBox, boxDamage, get worldOps() { return gs.worldOps; }, get gunner() { return gs.gunner; }, camera, get pads() { return gs.pads; }, refreshLooks, zonesOf, heightOf, story, startMission, cut, cutEnd, storyFinish, get info() { return renderer.info; }, set pitch(v) { gs.pitch = v; }, scene, player, onKill, fighters, profile, ammo, get charge() { return gs.charge; }, ops, loadout, mags, get tac() { return tac(); }, get slots() { return gs.slots; }, get cur() { return gs.cur; }, setRules, conq, startRound, switchTeam, chatSend, castVote, get lobby() { return gs.lobby; }, vehicles, useVehicle, get driving() { return gs.driving; }, groundH, get mapKind() { return gs.mapKind; }, setKind, get weather() { return gs.COL.weather; }, smokes, special, throwSpecial, glowDefs, get blindT() { return gs.blindT; }, get gameMode() { return gs.gameMode; }, teamScore, aoPass, renderer, THREE, loot, boxes, isFree: (x, z) => !blocked[cellOf(z) * gs.N + cellOf(x)], get info() { return renderer.info; }, get S() { return gs.S; }, get attempts() { return gs.mapAttempts; }, get botLevel() { return gs.botLevel; }, get spawns() { return gs.SPAWNS; }, get mapName() { return gs.mapName; }, get mapSeed() { return gs.mapSeed; }, get boxCount() { return boxes.length; }, player, bots, fighters, net, keys, input, sendTo, sendHost, projs, throwNade, selectWeapon, hurtFx, set pitch(v) { gs.pitch = v; }, hostRoom, joinRoom, startSolo, leaveSession, update, setState,
    get state() { return gs.state; }, get mode() { return gs.mode; }, get timeLeft() { return gs.timeLeft; }, set timeLeft(v) { gs.timeLeft = v; } };
  if (location.search.includes('debug=auto')) {
    startSolo();
    const pre = document.body.appendChild(document.createElement('pre'));
    pre.id = 'dbg'; pre.style.display = 'none';
    const secs = +(new URLSearchParams(location.search).get('sim') || 0);
    let err = null, stuck = 0;
    try {
      for (let i = 0; i < secs * 60; i++) {
        if (gs.state !== 'playing') break;
        if (i % 7 === 0) { input.fire = true; input.fresh = true; } // exercise the player's weapon too
        if (i % 900 === 0) selectWeapon((gs.cur + 1) % WEAPONS.length);
        if (i % 240 === 0) throwNade();
        if (i % 50 === 0) { input.ads = true; input.adsFresh = true; } else input.ads = false;
        update(1 / 60);
        for (const b of bots) if (b.alive && Math.hypot(b.vel.x, b.vel.z) < 0.3) stuck++;
      }
    } catch (e) { err = String(e.stack || e); }
    input.fire = false;
    pre.textContent = JSON.stringify({ err, timeLeft: gs.timeLeft, state: gs.state, stuckFrames: stuck, f: fighters.map((f) => [f.name, f.kills, f.deaths, Math.round(f.hp), f.pos.x.toFixed(1), f.pos.y.toFixed(1), f.pos.z.toFixed(1)]) });
  }
}
requestAnimationFrame(frame);
