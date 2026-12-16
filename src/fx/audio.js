// All sound, synthesised at runtime.
import { gs } from '../state.js';

let noiseBuf = null;
export function ensureAudio() {
  if (gs.actx) { gs.actx.resume(); return; }
  try {
    gs.actx = new AudioContext();
    gs.master = gs.actx.createGain(); gs.master.gain.value = gs.volume;
    const limiter = gs.actx.createDynamicsCompressor();
    limiter.threshold.value = -10; limiter.knee.value = 8; limiter.ratio.value = 12; limiter.attack.value = 0.003; limiter.release.value = 0.15;
    gs.master.connect(limiter).connect(gs.actx.destination);
    noiseBuf = gs.actx.createBuffer(1, gs.actx.sampleRate, gs.actx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  } catch { gs.actx = null; }
}
export function tone(f0, f1, dur, vol, type = 'sine', delay = 0) {
  if (!gs.actx || vol <= 0) return;
  const t = gs.actx.currentTime + delay, o = gs.actx.createOscillator(), g = gs.actx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(gs.master);
  o.start(t); o.stop(t + dur + 0.02);
}
function outNode(at) { // 3D position via HRTF, so sounds can be located by ear: left/right and front/back
  if (!at) return gs.master;
  const p = gs.actx.createPanner();
  p.panningModel = 'HRTF'; p.distanceModel = 'linear'; p.rolloffFactor = 0; // loudness by distance is handled by the game
  if (p.positionX) { p.positionX.value = at.x; p.positionY.value = at.y; p.positionZ.value = at.z; } else p.setPosition(at.x, at.y, at.z);
  p.connect(gs.master);
  return p;
}
export function updateListener(x, y, z, yaw) {
  if (!gs.actx) return;
  const l = gs.actx.listener, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  if (l.positionX) {
    l.positionX.value = x; l.positionY.value = y; l.positionZ.value = z;
    l.forwardX.value = fx; l.forwardY.value = 0; l.forwardZ.value = fz;
    l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
  } else { l.setPosition(x, y, z); l.setOrientation(fx, 0, fz, 0, 1, 0); }
}
export function noiseBurst(vol, f0, f1, dur, pan = 0, type = 'lowpass') {
  if (!gs.actx || vol <= 0.01) return;
  const t = gs.actx.currentTime, src = gs.actx.createBufferSource(), f = gs.actx.createBiquadFilter(), g = gs.actx.createGain();
  src.buffer = noiseBuf;
  f.type = type;
  f.frequency.setValueAtTime(f0, t);
  f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f).connect(g).connect(outNode(pan));
  src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.02);
}
export function sfxStep(vol, pan = 0) { // other players' steps get an extra crisp tick so they cut through
  noiseBurst(vol, 700, 160, 0.09, pan);
  if (pan) noiseBurst(vol * 0.7, 2400, 900, 0.035, pan, 'bandpass');
}
export const sfxWhoosh = (vol) => noiseBurst(vol, 500, 2800, 0.17, 0, 'bandpass');
export function sfxBoom(vol, pan = 0) { noiseBurst(vol * 1.2, 2200, 50, 1.0, pan); tone(95, 26, 0.8, vol, 'sine'); }
export function sfxShot(vol, pitch = 1, pan = 0) {
  if (!gs.actx || vol <= 0.01) return;
  const t = gs.actx.currentTime, src = gs.actx.createBufferSource(), f = gs.actx.createBiquadFilter(), g = gs.actx.createGain();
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
