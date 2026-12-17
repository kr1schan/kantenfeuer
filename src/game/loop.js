// The main loop: one simulation step, one frame.
import { updateBuild } from './build.js';
import { authority, updateClowns, spawn, net, broadcast, sendHost, running } from './session.js';
import { player, viewPrev, viewPos, STEP, camera, skyDome, renderer, lensPass, _a, sunFar, vmPass, composer, puffUniforms, aoPass } from '../core.js';
import { renderReflection, updateStreaks } from '../fx/extras.js';
import { brOn, updateRoyale, updateZoneFx } from '../modes/royale.js';
import { updateDrive, updateVehicles, vehState, VSPEC } from './vehicles.js';
import { updatePlayer, botAI, updatePuppet, animate } from './bots.js';
import { sfxStep, updateListener } from '../fx/audio.js';
import { tac, updateTactical, opsOn, spectated, updateOps } from '../modes/tactical.js';
import { dealDamage, updateProjs, updateBooms, updateWeapon, WEAPONS, updateViewmodel, shock, projs } from './weapons.js';
import { dustBurst, updateFx, updateEffects, heatUniforms } from '../fx/effects.js';
import { fighters, r2 } from './fighters.js';
import { updateConq, conqOn, conq } from '../modes/conquest.js';
import { updateLoot, buffs, updateWorld } from './loot.js';
import { witness, snapshot } from '../net/multiplayer.js';
import { story, storyMayRespawn, storyUpdate, updateCut } from '../modes/campaign.js';
import { clamp, lerp, rand } from '../util.js';
import { EYEC, EYE, viewFrustum, _pm } from '../world/physics.js';
import { groundH } from '../world/world.js';
import { updateHud } from '../ui/hud.js';
import { endMatch } from './flow.js';
import { uTime, sun, scene, vmScene, vmCamera } from '../render/renderer.js';
import { retroPass } from '../render/post.js';
import { gs } from '../state.js';

export function update(dt) {
  gs.now += dt;
  if (authority()) gs.timeLeft -= dt;
  else if (!player.alive) player.respawnT -= dt;
  const vy0 = player.vel.y, ground0 = player.onGround;
  if (gs.driving && player.alive) updateDrive(dt); else updatePlayer(dt);
  updateVehicles(dt);
  updateWorld(dt);
  updateBuild(dt);
  if (player.onGround && !ground0 && vy0 < -7) { gs.camDip = Math.min(0.3, -vy0 * 0.015); sfxStep(0.3); if (tac() && vy0 < -15 && !gs.driving) dealDamage(player, (-vy0 - 15) * 7, false, ''); dustBurst(player.pos.x, player.pos.y + 0.1, player.pos.z, 5, 0.5, 0.9, 0xb8a890, 0.3, 0.7); } // landing dip
  for (const f of fighters) if (f.radarT > 0) f.radarT -= dt;
  for (const f of fighters) {
    if (f === player || !f.active) continue;
    if (f.kind === 'bot' && authority()) { if (f.alive) botAI(f, dt); }
    else updatePuppet(f, dt);
    animate(f, dt);
  }
  updateProjs(dt); updateStreaks(projs);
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
    if (gs.now < f.protectUntil && Math.hypot(f.pos.x - f.spawnX, f.pos.z - f.spawnZ) > 0.5) f.protectUntil = 0; // walked off: protection over
    f.prot = f.alive && gs.now < f.protectUntil;
    if (f.dmgT > 0) f.dmgT -= dt;
    if (f.speedT > 0) f.speedT -= dt;
    if (!f.alive) { if (!opsOn() && !brOn() && (!story.on || storyMayRespawn(f))) { f.respawnT -= dt; if (f.respawnT <= 0) spawn(f); } }
    else if (!tac() && f.hp < 100 && gs.now - f.lastHitT > 4) f.hp = Math.min(100, f.hp + 22 * dt); // only the arcade game heals by itself
  }
  gs.gunHeat = Math.max(0, (gs.gunHeat || 0) - dt * 0.35);
  gs.camDip *= Math.exp(-9 * dt); gs.camShake *= Math.exp(-7 * dt);
  gs.deathK = player.alive ? 0 : Math.min(1, gs.deathK + dt * 2.5); // slump to the floor when eliminated
  if (viewPrev.distanceToSquared(player.pos) > 4) viewPrev.copy(player.pos); // teleported
  viewPos.copy(viewPrev).lerp(player.pos, player.alive ? clamp(gs.simAcc / STEP, 0, 1) : 1);
  gs.eyeH = lerp(gs.eyeH, player.crouch ? EYEC : EYE, 1 - Math.exp(-14 * dt));
  camera.position.set(viewPos.x, viewPos.y + gs.eyeH - gs.camDip - gs.deathK * Math.min(1.05, gs.eyeH - 0.4), viewPos.z);
  const watch = spectated();
  if (watch) { camera.position.set(watch.pos.x, watch.pos.y + (watch.crouch ? EYEC : EYE), watch.pos.z); camera.rotation.set(watch.pitch || 0, watch.yaw, 0); }
  else camera.rotation.z = 0;
  if (gs.driving) { // chase camera behind the vehicle, looking where the mouse points
    const [back, up] = VSPEC[gs.driving.kind].cam, cp = Math.cos(gs.pitch), v = gs.driving.pos;
    camera.position.set(v.x + Math.sin(player.yaw) * cp * back, v.y + up - Math.sin(gs.pitch) * back * 0.55, v.z + Math.cos(player.yaw) * cp * back);
    camera.position.y = Math.max(camera.position.y, groundH(camera.position.x, camera.position.z) + 0.8);
  }
  camera.rotation.set(gs.pitch + gs.recoilPitch + rand(-1, 1) * 0.012 * gs.camShake, player.yaw + rand(-1, 1) * 0.012 * gs.camShake, gs.deathK * 0.4);
  updateListener(camera.position.x, camera.position.y, camera.position.z, player.yaw);
  if (!gs.driving) updateWeapon(dt);
  camera.fov = lerp(gs.BASE_FOV, WEAPONS[gs.cur].adsFov, gs.ads * gs.ads * (3 - 2 * gs.ads));
  camera.updateProjectionMatrix();
  updateViewmodel(dt);
  updateEffects(dt);
  updateHud(dt);
  net.tick += dt;
  if (gs.mode !== 'solo' && net.tick >= 0.066) {
    net.tick = 0;
    if (gs.mode === 'host') broadcast(snapshot());
    else if (player.alive) sendHost({ t: 's', q: player.spawnSeq, p: [r2(player.pos.x), r2(player.pos.y), r2(player.pos.z), r2(player.yaw), player.crouch ? 1 : 0, r2(gs.pitch)], v: gs.driving ? (gs.gunner ? [] : [...vehState(gs.driving), gs.driving.air ? 1 : 0]) : undefined });
  }
  if (authority()) { updateOps(dt); updateRoyale(dt); }
  updateZoneFx(dt);
  if (story.on) storyUpdate(dt);
  else if (authority() && !opsOn() && (gs.timeLeft <= 0 || (conqOn() && Math.max(conq.score[0], conq.score[1]) >= conq.goal))) endMatch();
}
let nextFrame = 0;
export function frame(t) {
  requestAnimationFrame(frame);
  const gap = gs.state !== 'playing' && gs.state !== 'cut' ? 1000 / 30 : gs.fpsCap ? 1000 / gs.fpsCap : 0; // behind the menu 30 pictures a second are plenty
  if (gap) { // fast screens (120 Hz and more) would otherwise make the machine work twice as hard
    if (t < nextFrame - 1) return;
    nextFrame = Math.max(nextFrame + gap, t - gap);
  }
  gs.frameNo++;
  const dt = Math.min((t - gs.last) / 1000, 1 / 30);
  gs.last = t;
  camera.updateMatrixWorld();
  viewFrustum.setFromProjectionMatrix(_pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  if (running()) update(dt);
  else if (gs.state === 'cut') updateCut(dt);
  else if (gs.state === 'menu') {
    const a = t * 0.00008;
    camera.position.set(Math.cos(a) * gs.S * 0.9, gs.S * 0.8, Math.sin(a) * gs.S * 0.9);
    camera.lookAt(0, 2, 0);
  }
  if (gs.preview && (gs.tab === 'locker' || (gs.tab === 'play' && gs.state === 'menu'))) gs.preview.frame(dt);
  const pulse = 0.75 + Math.sin(t * 0.005) * 0.25;
  for (const p of gs.pads) p.mesh.material.color.setRGB(0.42 * pulse, 1.0 * pulse, 0.93 * pulse);
  uTime.value = t / 1000;
  skyDome.position.copy(camera.position);
  if (gs.state !== 'playing' || gs.frameNo % 2 === 0) { // the shadow map is redrawn every other frame; the light only moves when it is
    sun.target.position.copy(camera.position); sun.position.set(camera.position.x + 34, camera.position.y + 48, camera.position.z + 20);
    renderer.shadowMap.needsUpdate = true;
  }
  if (gs.fxLevel > 0) {
    const inGame = gs.state !== 'menu' && gs.state !== 'cut';
    const sp = Math.hypot(player.vel.x, player.vel.z);
    gs.speedFx = lerp(gs.speedFx, inGame && player.alive ? (gs.driving ? (gs.driving.kind === 'tank' || gs.gunner ? 0 : clamp((Math.abs(gs.driving.speed) - 17) / 22, 0, 0.75)) : clamp((sp - 8.2) / 6, 0, 1)) : 0, 1 - Math.exp(-6 * dt)); // the edges of the picture smear when sprinting and at speed on wheels or wings
    const u = lensPass.uniforms;
    u.uHit.value = inGame ? gs.vignette : 0;
    u.uSpeed.value = gs.speedFx;
    u.uDead.value = inGame ? gs.deathK : 0;
    u.uLow.value = inGame && player.alive ? clamp((40 - player.hp) / 40, 0, 1) : 0;
    heatUniforms(u.uHeat.value, dt, inGame && player.alive && !gs.driving ? clamp(gs.gunHeat || 0, 0, 1) * 0.8 * (1 - gs.ads * 0.6) : 0);
    if (gs.grade) { u.uLift.value.fromArray(gs.grade[0]); u.uGain.value.fromArray(gs.grade[1]); u.uContrast.value = gs.grade[2]; u.uSat.value = gs.grade[3]; }
    puffUniforms.uSoft.value = aoPass.enabled && aoPass.depthTexture ? 1 : 0; puffUniforms.tDepth.value = aoPass.depthTexture || null; puffUniforms.uFloor.value = gs.mapKind === 'land' ? 0 : 1;
    renderer.getDrawingBufferSize(puffUniforms.uRes.value); puffUniforms.uNear.value = camera.near; puffUniforms.uFar.value = camera.far;
    u.uShockPos.value.set(shock.x, shock.y); u.uShockT.value = shock.t; u.uShockAmp.value = inGame && shock.t < 1 ? shock.amp : 0; u.uAspect.value = camera.aspect;
    _a.copy(sunFar).add(camera.position).project(camera);
    u.uSun.value.set(_a.x * 0.5 + 0.5, _a.y * 0.5 + 0.5);
    u.uSunAmp.value = _a.z < 1 && Math.abs(_a.x) < 1.25 && Math.abs(_a.y) < 1.25 ? gs.sunRays * clamp((1.25 - Math.max(Math.abs(_a.x), Math.abs(_a.y))) * 4, 0, 1) : 0;
    vmPass.enabled = inGame;
    if (gs.retro) { // pixel effects: the world assembles itself out of big blocks on respawn, falls apart on death, jolts with every blast
      if (player.alive && !gs.wasAlive && inGame) gs.mosaicT = 1;
      gs.wasAlive = player.alive;
      gs.mosaicT = Math.max(0, gs.mosaicT - dt / 0.45);
      const dead = inGame && !player.alive && !spectated() ? gs.deathK : 0, blast = inGame && shock.t < 1 ? shock.amp * (1 - shock.t) : 0;
      retroPass.uniforms.uMosaic.value = Math.max(1, Math.round(1 + gs.mosaicT * gs.mosaicT * 15 + dead * 4 + blast * 4));
      retroPass.uniforms.uHurt.value = inGame && player.alive ? clamp(Math.max(gs.vignette * 1.4, clamp((40 - player.hp) / 40, 0, 1) * (0.55 + 0.25 * Math.sin(t * 0.008))), 0, 1) : 0;
    }
    renderReflection();
    composer.render();
  } else {
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(scene, camera);
    if (gs.state !== 'menu' && gs.state !== 'cut') { renderer.clearDepth(); renderer.render(vmScene, vmCamera); }
  }
}
