// Small helpers used everywhere.
import * as THREE from 'three';
import { FIXED_SEED } from './core.js';

export const $ = (id) => document.getElementById(id);
export const rand = (a, b) => a + Math.random() * (b - a);
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const V3 = THREE.Vector3;
export const DEBUG = new URLSearchParams(location.search).has('debug');
// tests can pin the map
export const newSeed = () => (FIXED_SEED !== null ? +FIXED_SEED : (Math.random() * 4294967296) >>> 0);
