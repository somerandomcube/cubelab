// Official WCA random-state scrambles via cubing.js (vendored in vendor/cubing, see js/vendor.js).
// 2×2 has its own (js/scramble222.js): official ones only use R, U and F, those of cubing.js also L.
// Falls back to a naive random-move generator for NxN cubes when offline.

import { loadCubing } from './vendor.js';
import { scramble222 } from './scramble222.js';

let libPromise = null;

function lib() {
  if (!libPromise) {
    libPromise = loadCubing('scramble').catch((e) => {
      console.warn('cubing.js scramble lib failed to load', e);
      return null;
    });
  }
  return libPromise;
}

// warm the worker early so the first scramble is fast
export function preload() { lib(); }

const NXN_LAYERS = { 333: 3, 444: 4, 555: 5, 666: 6, 777: 7 };

function fallbackNxN(eventId) {
  const n = NXN_LAYERS[eventId];
  const len = { 3: 21, 4: 44, 5: 60, 6: 80, 7: 100 }[n];
  const faces = ['U', 'D', 'F', 'B', 'L', 'R'];
  const axis = { U: 0, D: 0, F: 1, B: 1, L: 2, R: 2 };
  const suffixes = ['', "'", '2'];
  const wideMax = Math.floor(n / 2);
  const out = [];
  let lastAxis = -1, prevAxis = -1, lastFace = '';
  while (out.length < len) {
    const f = faces[Math.floor(Math.random() * 6)];
    if (f === lastFace) continue;
    if (axis[f] === lastAxis && axis[f] === prevAxis) continue;
    const wide = n > 3 && Math.random() < 0.4 ? Math.ceil(Math.random() * (wideMax - 1)) + 1 : 1;
    const prefix = wide > 2 ? wide : '';
    out.push(`${prefix}${f}${wide > 1 ? 'w' : ''}${suffixes[Math.floor(Math.random() * 3)]}`);
    prevAxis = lastAxis; lastAxis = axis[f]; lastFace = f;
  }
  return out.join(' ');
}

// Returns { alg, official } — official=false means the offline fallback was used.
export async function newScramble(eventId) {
  if (eventId === '222') return { alg: scramble222(), official: true };
  const mod = await lib();
  if (mod) {
    try {
      const alg = await mod.randomScrambleForEvent(eventId);
      return { alg: alg.toString(), official: true };
    } catch (e) {
      console.warn('scramble generation failed', e);
    }
  }
  if (NXN_LAYERS[eventId]) return { alg: fallbackNxN(eventId), official: false };
  throw new Error('Scramble service unavailable (offline?)');
}
