// Renderer, camera and resizing.
import * as THREE from 'three';
import { renderer, camera } from '../core.js';
import { gs } from '../state.js';

// 0 = as fast as the screen
export const pxRatio = () => (gs.retro ? Math.min(480 / innerHeight, Math.min(devicePixelRatio, 2)) : Math.min(devicePixelRatio, 2)) * gs.resScale;
export const scene = new THREE.Scene();
export const uTime = { value: 0 }; // shared clock for animated shaders
// viewmodel is rendered in its own pass so it never clips into walls
export const vmScene = new THREE.Scene();
export const vmCamera = new THREE.PerspectiveCamera(58, 1, 0.01, 10);
export const vmSun = new THREE.DirectionalLight(0xffd0a8, 1.5);
export function resize() {
  renderer.setPixelRatio(pxRatio());
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = vmCamera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  vmCamera.updateProjectionMatrix();
}
export const hemi = new THREE.HemisphereLight(0xa9b4ff, 0x5a3a4a, 1.7);
export const sun = new THREE.DirectionalLight(0xffc49a, 3.1);
