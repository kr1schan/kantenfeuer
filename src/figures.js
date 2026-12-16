// Fighter models: rigged, animated characters (KayKit Adventurers by Kay Lousberg, CC0) whose hats and capes
// are separate pieces, so every skin can wear every hat and every cape. A look is [skin, hat, cape]; -1 = none.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// [name, id in the player's profile, source]; the first skin belongs to everybody, the rest has to be found
export const SKINS = [['Schurke', 100, 'rogue'], ['Kapuzenschurke', 101, 'hooded'], ['Ritter', 102, 'knight'], ['Barbar', 103, 'barbarian'], ['Magier', 104, 'mage']];
export const HATS = [['Ritterhelm', 110, 'knight'], ['Barbarenhelm', 111, 'barbarian'], ['Zauberhut', 112, 'mage'], ['Zylinder', 113], ['Krone', 114], ['Cowboyhut', 115], ['Partyhut', 116], ['Heiligenschein', 117]];
export const CAPES = [['Ritterumhang', 120, 'knight'], ['Barbarenfell', 121, 'barbarian'], ['Magierumhang', 122, 'mage'], ['Schurkenumhang', 123, 'rogue']];
export const COSMETICS = { skin: SKINS, hat: HATS, cape: CAPES };
export const cosmeticName = (id) => { for (const [kind, list] of Object.entries(COSMETICS)) for (const e of list) if (e[1] === id) return [kind, e[0]]; return null; };
export const cleanLook = (l) => (Array.isArray(l) && l.length === 3 ? [Math.min(SKINS.length - 1, Math.max(0, l[0] | 0)), Math.min(HATS.length - 1, Math.max(-1, l[1] | 0)), Math.min(CAPES.length - 1, Math.max(-1, l[2] | 0))] : [0, -1, -1]);

const HEIGHT = 1.82; // metres from sole to crown
const lib = { ready: false, skins: [], hats: [], capes: [], clips: {}, scale: 1, headY: 1.5, headR: 0.3 };
export const figures = lib;
const plain = (n) => n.replace(/[._]/g, '').toLowerCase();
const findBone = (root, name) => { let hit = null; root.traverse((o) => { if (!hit && o.isBone && plain(o.name) === name) hit = o; }); return hit; };

// fighters get a rim light so they read clearly against the dusk arena
function rim(m) {
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n  float rim = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 2.4);\n  totalEmissiveRadiance += (diffuseColor.rgb + 0.06) * rim * 0.4;');
  };
  return m;
}
const tinted = new Map();
function matFor(src, tint) { // one material per texture and team colour
  const key = src.uuid + ':' + (tint ?? '');
  if (!tinted.has(key)) {
    const m = rim(src.clone());
    m.roughness = 0.75; m.metalness = 0;
    if (tint != null) { // team colour: the whole fighter is dyed, and glows a little in it so it also reads in the shade
      const c = new THREE.Color(tint);
      m.color.set(0xffffff).lerp(c, 0.9).multiplyScalar(1.25);
      if (m.emissive) { m.emissive.copy(c).multiplyScalar(0.16); m.emissiveMap = null; }
    }
    tinted.set(key, m);
  }
  return tinted.get(key);
}

// ---- small props are fused into a single mesh each (one draw call), coloured per vertex
function paint(geo, color) {
  const g = geo.index ? geo : geo.toNonIndexed(), c = new THREE.Color(color), n = g.getAttribute('position').count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}
const propMat = rim(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide }));
const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.9, 0.7) });
// hats that no model brought along: built around the top of the head (r = head radius)
function builtHat(kind, r) {
  const parts = [], add = (geo, color, y = 0, x = 0, z = 0, flat = false, sz = 1) => { if (flat) geo.rotateX(Math.PI / 2); geo.scale(1, 1, sz); geo.translate(x, y, z); parts.push(paint(geo, color)); };
  if (kind === 'Zylinder') {
    add(new THREE.CylinderGeometry(r * 1.3, r * 1.3, r * 0.07, 24), 0x16161c, 0);
    add(new THREE.CylinderGeometry(r * 0.82, r * 0.78, r * 1.25, 24), 0x16161c, r * 0.65);
    add(new THREE.CylinderGeometry(r * 0.8, r * 0.8, r * 0.2, 24), 0xc8323c, r * 0.16);
  } else if (kind === 'Krone') {
    add(new THREE.CylinderGeometry(r * 0.78, r * 0.72, r * 0.42, 20, 1, true), 0xffc93c, r * 0.2);
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; add(new THREE.ConeGeometry(r * 0.16, r * 0.42, 4), 0xffc93c, r * 0.6, Math.cos(a) * r * 0.72, Math.sin(a) * r * 0.72); add(new THREE.SphereGeometry(r * 0.09, 8, 6), i % 2 ? 0xe5334b : 0x3fd4c2, r * 0.84, Math.cos(a) * r * 0.72, Math.sin(a) * r * 0.72); }
  } else if (kind === 'Cowboyhut') {
    add(new THREE.CylinderGeometry(r * 1.55, r * 1.45, r * 0.08, 24), 0x8a5a32, 0, 0, 0, false, 0.82);
    add(new THREE.CylinderGeometry(r * 0.62, r * 0.85, r * 0.78, 20), 0x8a5a32, r * 0.4);
    add(new THREE.CylinderGeometry(r * 0.87, r * 0.87, r * 0.14, 20), 0x2a1a10, r * 0.11);
  } else if (kind === 'Partyhut') {
    add(new THREE.ConeGeometry(r * 0.62, r * 1.5, 20), 0xff5fa2, r * 0.72);
    add(new THREE.TorusGeometry(r * 0.6, r * 0.07, 8, 20), 0xffd84a, r * 0.02, 0, 0, true);
    add(new THREE.SphereGeometry(r * 0.17, 10, 8), 0x5ee0d0, r * 1.5);
  } else if (kind === 'Heiligenschein') {
    add(new THREE.TorusGeometry(r * 0.7, r * 0.075, 10, 32), 0xffffff, r * 0.55, 0, 0, true);
  }
  const m = new THREE.Mesh(mergeGeometries(parts), kind === 'Heiligenschein' ? glowMat : propMat);
  m.castShadow = kind !== 'Heiligenschein';
  return m;
}

// ---- the weapon everybody carries: follows the right hand, always points where the fighter looks
const gunGeo = mergeGeometries([[0.075, 0.12, 0.66, 0, 0.03, -0.2, 0x3a3f4c], [0.045, 0.045, 0.34, 0, 0.045, -0.68, 0x3a3f4c], [0.06, 0.18, 0.09, 0, -0.1, -0.2, 0x15171c], [0.065, 0.11, 0.26, 0, 0.0, 0.24, 0x15171c], [0.03, 0.05, 0.2, 0, 0.115, -0.2, 0x15171c]]
  .map(([w, h, d, x, y, z, c]) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return paint(g, c); }));
const gunMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.5 });
function makeGun() {
  const g = new THREE.Mesh(gunGeo, gunMat);
  g.castShadow = true;
  return g;
}

let loading = null;
export function loadFigures() {
  if (loading) return loading;
  const loader = new GLTFLoader();
  loading = Promise.all(SKINS.map((s) => loader.loadAsync(`models/${s[2]}.glb`))).then((files) => {
    const take = (scene, re) => { let hit = null; scene.traverse((o) => { if (!hit && o.isMesh && re.test(o.name)) hit = o; }); if (hit) hit.removeFromParent(); return hit; };
    const pieces = {};
    files.forEach((f, i) => {
      const src = SKINS[i][2];
      f.scene.updateMatrixWorld(true);
      if (src === 'knight') { // measure the head while the helmet still sits on it
        const helmet = f.scene.getObjectByName('Knight_Helmet'), box = new THREE.Box3().setFromObject(helmet);
        lib.scale = HEIGHT / box.max.y; // the feet stand on y = 0
        lib.headR = (box.max.x - box.min.x) / 2 * lib.scale * 0.9;
        lib.headY = (box.max.y + box.min.y) / 2 * lib.scale;
        const inv = new THREE.Matrix4().copy(helmet.parent.matrixWorld).invert();
        lib.top = new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2).applyMatrix4(inv); // crown of the head, as the head bone sees it
        lib.boneR = (box.max.x - box.min.x) / 2 * 0.9;
        for (const c of f.animations) lib.clips[c.name] = c;
      }
      pieces[src] = { hat: take(f.scene, /_(Hat|Helmet)$/), cape: take(f.scene, /_Cape$/) };
      const parts = [];
      f.scene.traverse((o) => { if (o.isSkinnedMesh) parts.push(o); });
      if (parts.length > 1 && parts.every((o) => o.skeleton === parts[0].skeleton && o.material === parts[0].material)) { // arms, legs, body, head: one draw call instead of six
        const geo = mergeGeometries(parts.map((o) => o.geometry));
        if (geo) {
          const body = new THREE.SkinnedMesh(geo, parts[0].material);
          body.name = 'Body';
          parts[0].parent.add(body);
          body.bind(parts[0].skeleton, parts[0].bindMatrix);
          for (const o of parts) o.removeFromParent();
        }
      }
      lib.skins[i] = f.scene;
    });
    for (const p of Object.values(pieces)) for (const o of [p.hat, p.cape]) if (o) o.material = matFor(o.material, null);
    lib.hats = HATS.map(([name, , src]) => (src ? pieces[src].hat : null) || (() => { const g = builtHat(name, lib.boneR); g.position.copy(lib.top); g.position.y -= lib.boneR * 0.42; return g; })());
    lib.capes = CAPES.map(([, , src]) => pieces[src].cape);
    const LOWER = /^(root|hips|upperleg|lowerleg|foot|toes|kneeik|heelik|ikfoot|iktoe|control)/;
    const part = (name, lower) => { const c = lib.clips[name]; return new THREE.AnimationClip(name + (lower ? '_low' : '_up'), c.duration, c.tracks.filter((t) => LOWER.test(plain(t.name.split('.')[0])) === lower)); };
    lib.parts = { idle: part('Idle', true), run: part('Running_A', true), jump: part('Jump_Idle', true), aim: part('2H_Ranged_Aiming', false) };
    lib.ready = true;
  });
  return loading;
}

const _v = new THREE.Vector3(), _ax = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
// pose 'fight': legs follow the movement, arms hold the weapon. pose 'show': stands around (menu)
export function makeFigure(look, tint = null, pose = 'fight') {
  const [si, hi, ci] = cleanLook(look);
  const root = new THREE.Group(), model = cloneSkinned(lib.skins[si]);
  model.rotation.y = Math.PI; // the models look along +z, fighters along -z
  model.scale.setScalar(lib.scale);
  root.add(model);
  const skinned = [];
  model.traverse((o) => { if (o.isMesh) { o.material = matFor(o.material, tint); o.castShadow = true; o.frustumCulled = false; if (o.isSkinnedMesh) skinned.push(o); } });
  const head = findBone(model, 'head'), chest = findBone(model, 'chest'), spine = findBone(model, 'spine'), hand = findBone(model, 'handslotr');
  const piece = (src) => { const o = src.clone(); if (tint != null && o.material !== glowMat) o.material = matFor(o.material, tint); return o; }; // hat and cape wear the team colour too
  if (hi >= 0 && lib.hats[hi] && head) head.add(piece(lib.hats[hi]));
  if (ci >= 0 && lib.capes[ci] && chest) chest.add(piece(lib.capes[ci]));
  // the bones only go to the graphics card again when the pose has changed
  let dirty = true;
  for (const sk of new Set(skinned.map((o) => o.skeleton))) { const base = sk.update; sk.update = function () { if (dirty) { base.call(this); dirty = false; } }; }
  const mixer = new THREE.AnimationMixer(model), play = (clip, w = 1) => { const a = mixer.clipAction(clip); a.play(); a.setEffectiveWeight(w); return a; };
  let gun = null, act = null, wRun = 0, wAir = 0;
  if (pose === 'fight') {
    act = { idle: play(lib.parts.idle), run: play(lib.parts.run, 0), jump: play(lib.parts.jump, 0), aim: play(lib.parts.aim) };
    gun = makeGun();
    root.add(gun);
  } else play(lib.clips.Idle);
  function bend(bone, a) { // tilt a bone about the fighter's left-right axis, whatever its own axes are
    if (!bone || !a) return;
    bone.parent.getWorldQuaternion(_q).invert();
    _ax.set(1, 0, 0).applyQuaternion(root.getWorldQuaternion(_q2)).applyQuaternion(_q).normalize();
    bone.quaternion.premultiply(_q.setFromAxisAngle(_ax, a));
  }
  function update(dt, speed = 0, air = false, pitch = 0) {
    dirty = true;
    if (act) {
      const k = Math.min(1, dt * 10);
      wRun += (Math.min(1, speed / 2.5) - wRun) * k; wAir += ((air ? 1 : 0) - wAir) * k;
      act.run.setEffectiveWeight(wRun * (1 - wAir)); act.idle.setEffectiveWeight((1 - wRun) * (1 - wAir)); act.jump.setEffectiveWeight(wAir);
      act.run.timeScale = Math.min(1.8, Math.max(0.6, speed / 5));
    }
    mixer.update(dt);
    if (gun && hand) {
      root.updateMatrixWorld(true);
      if (pitch) { bend(spine, pitch * 0.45); spine.updateMatrixWorld(true); bend(chest, pitch * 0.4); chest.updateMatrixWorld(true); bend(head, pitch * 0.15); } // the upper body follows the eyes
      root.updateMatrixWorld(true);
      gun.position.copy(root.worldToLocal(hand.getWorldPosition(_v)));
      gun.rotation.x = pitch;
    }
  }
  const muzzle = (v) => (gun ? gun.localToWorld(v.set(0, 0.045, -0.86)) : root.localToWorld(v.set(0, 1.2, -0.6)));
  function dispose() { mixer.stopAllAction(); for (const o of skinned) o.skeleton.dispose(); }
  update(0);
  return { root, update, dispose, muzzle, hasHat: hi >= 0 };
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
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.95, 0.08, 40), new THREE.MeshStandardMaterial({ color: 0x2a2d48, roughness: 0.6 }));
  plate.position.y = -0.04;
  scene.add(plate);
  let fig = null, spin = Math.PI - 0.5;
  return {
    setLook(look) {
      if (!lib.ready) return;
      if (fig) { scene.remove(fig.root); fig.dispose(); }
      fig = makeFigure(look, null, 'show');
      scene.add(fig.root);
    },
    frame(dt) {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      if (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(h * renderer.getPixelRatio())) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
      camera.position.set(0, 1.25, 5.6); camera.lookAt(0, 1.08, 0);
      spin += dt * 0.5;
      if (fig) { fig.root.rotation.y = spin; fig.update(dt); }
      renderer.render(scene, camera);
    },
  };
}
