// Training-sample generator for front-end B: random cube scenes rendered as 192×192 crops
// with per-pixel targets: 0 background, 1 hand, 2 cube plastic, 3+s = sticker slot s
// (camera-snapped frame, cube-engine numbering), plus a "moving layer" flag.

import * as C from '../cube/cube.js';
import { axisAngle, mul, ORIENTATIONS, snap } from '../track/orient.js';
import { makeStyle, LABEL, NEON_PALETTE, DEFAULT_PALETTE } from './render.js';
import { Scenario } from './scenario.js';

const AXV = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const rotV = (R, p) => [R[0] * p[0] + R[1] * p[1] + R[2] * p[2], R[3] * p[0] + R[4] * p[1] + R[5] * p[2], R[6] * p[0] + R[7] * p[1] + R[8] * p[2]];

function randomRotation(rand) {
  const u1 = rand(), u2 = rand() * 2 * Math.PI, u3 = rand() * 2 * Math.PI;
  const a = Math.sqrt(1 - u1), b = Math.sqrt(u1);
  const [w, x, y, z] = [a * Math.sin(u2), a * Math.cos(u2), b * Math.sin(u3), b * Math.cos(u3)];
  return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
}

/**
 * Map body facelet → camera-snapped slot for a scene, using the camera's view basis.
 * view: { right, down, fwd } unit vectors (world) of the camera; returns { slot: Int16Array(54), moving: Uint8Array(54) }
 */
export function cameraSlots(scene, view) {
  // Snap the WHOLE cube's orientation in the camera's engine frame (x right, y up, z toward the
  // viewer) to the nearest of the 24 rotations, then name every sticker by that one rigid
  // rotation. (Snapping stickers one by one is wrong once the cube is tilted > ~20°: a face's
  // centre sticker sits 1.5 units out along the normal, so its off-axis offset rounds to an
  // edge cell. That bug made the first model's labels inconsistent with rigid geometry.)
  const R = scene.cube.R;
  const turn = scene.turn;
  const V = [view.right, view.down.map((v) => -v), view.fwd.map((v) => -v)].flat(); // world → camera-engine
  const G = snap(mul(V, R)).R;                                                       // body → camera-engine, snapped
  const slot = new Int16Array(54), moving = new Uint8Array(54);
  for (let i = 0; i < 54; i++) {
    let p = C.POS[i];
    if (turn) {
      const a = turn.angles[C.layerOf(i, turn.axis) + 1];
      if (a) {
        const q = Math.round(a / 90);                       // the layer's nearest 90° position
        if (q) p = rotV(axisAngle(AXV[turn.axis], q * 90), p).map((v) => Math.round(v));
        if (Math.abs(a - q * 90) > 8) moving[i] = 1;
      }
    }
    slot[i] = C.indexOfPos(rotV(G, p));
  }
  return { slot, moving };
}

/** Camera view basis from a lookAt camera. */
export function viewBasis(cam) {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const norm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const fwd = norm(sub(cam.at, cam.eye));
  const right = norm(cross(fwd, cam.up || [0, 1, 0]));
  const down = cross(fwd, right);
  return { right, down, fwd };
}

/** One random training scene (cube near the crop centre). */
export function randomScene(rand) {
  const pick = (a) => a[(rand() * a.length) | 0];
  // state
  let s = C.solved();
  for (let k = 0; k < 30; k++) s = C.apply(s, 'URFDLB'[(rand() * 6) | 0], 1 + ((rand() * 3) | 0));
  // orientation: mostly "held" poses (a 90° orientation plus wobble), sometimes anything
  let R;
  if (rand() < 0.7) {
    const o = pick(ORIENTATIONS).R;
    const w = randomRotation(rand);
    // blend toward identity: small random tilt up to ~35°
    const ax = [rand() - 0.5, rand() - 0.5, rand() - 0.5];
    R = mul(axisAngle(ax, (rand() ** 1.5) * 35), o);
    void w;
  } else R = randomRotation(rand);
  // a turning layer
  let turn = null;
  if (rand() < 0.4) {
    const axis = (rand() * 3) | 0;
    const kind = rand();
    const angles = [0, 0, 0];
    const ang = (rand() < 0.5 ? -1 : 1) * (5 + rand() * 85);
    if (kind < 0.75) angles[pick([0, 2])] = ang;
    else if (kind < 0.88) angles[1] = ang;
    else { const side = pick([0, 2]); angles[side] = ang; angles[1] = ang; }
    turn = { axis, angles };
  }
  // camera: anywhere on the upper/side hemisphere looking at the cube, cube filling 30–75% of the crop
  // where real cameras go: facing the solver (60%), over a shoulder (25%), anywhere above (15%)
  const mode = rand();
  let azD, elD;
  if (mode < 0.6) { azD = 120 + rand() * 120; elD = -5 + rand() * 60; }
  else if (mode < 0.85) { azD = (rand() - 0.5) * 80; elD = 40 + rand() * 35; }
  else { azD = rand() * 360; elD = 20 + rand() * 70; }
  const el = (elD * Math.PI) / 180, az = (azD * Math.PI) / 180;
  // a phone/webcam 20–55 cm from the cube (10–30 units): strong perspective when close
  const fill = 0.3 + rand() * 0.55;
  const dist = 10 + rand() * 20;
  const fovY = (2 * Math.atan(3 * 1.25 / (fill * 2 * dist)) * 180) / Math.PI;
  const eye = [Math.sin(az) * Math.cos(el) * dist, Math.sin(el) * dist, Math.cos(az) * Math.cos(el) * dist];
  const off = dist * Math.tan((fovY * Math.PI) / 360) * 0.35;
  const at = [(rand() - 0.5) * off, (rand() - 0.5) * off, (rand() - 0.5) * off];
  const up = Math.abs(Math.sin(el)) > 0.97 ? [0, 0, -1] : [0, 1, 0];
  // roll the camera a little
  const cam = { eye, at, up, fovY };
  return { state: s, R, turn, cam };
}

/** Hands around the cube for a training scene (reuses the scenario hand model). */
export function sceneHands(rand, R, P) {
  if (rand() < 0.15) return {};
  // Build a throwaway scenario only for its hand geometry at a random wrist/finger variation.
  const sc = new Scenario(rand, { startState: C.solved(), events: [], end: 1000, hands: true });
  const a = { P, W: R, active: null };
  return sc._hands(0, a);
}

export function randomStyle(rand) {
  const shirts = [[0.93, 0.93, 0.92], [0.8, 0.1, 0.1], [0.1, 0.3, 0.85], [1, 0.5, 0.05], [0.95, 0.85, 0.1], [0.1, 0.6, 0.25],
    [0.1, 0.1, 0.12], [0.5, 0.5, 0.5], [0.4, 0.25, 0.15], [0.7, 0.6, 0.8],
    [0.42, 0.42, 0.44], [0.55, 0.53, 0.5], [0.32, 0.27, 0.22], [0.2, 0.25, 0.38], [0.6, 0.55, 0.45], [0.28, 0.3, 0.3]];
  const desks = [[0.45, 0.33, 0.22], [0.9, 0.9, 0.88], [0.15, 0.15, 0.15], [0.3, 0.5, 0.25], [0.55, 0.45, 0.35], [0.2, 0.25, 0.5]];
  const pick = (a) => a[(rand() * a.length) | 0];
  const stickerless = rand() < 0.85;
  return makeStyle(rand, {
    palette: rand() < 0.6 ? NEON_PALETTE : DEFAULT_PALETTE,
    shirt: pick(shirts), desk: pick(desks), stickerless,
    paletteJitter: 0.12, tint: 0.4, brightness: 0.45 + rand() * 1.0, noise: rand() * 0.035,
    exposure: 0.8 + rand() * 0.5, torso: rand() < 0.85 ? undefined : false,
    tileSpec: [0.15 + rand() * 0.7, 15 + rand() * 70],     // matte to very glossy
    caps: stickerless && rand() < 0.6, bevel: stickerless ? 0.05 + rand() * 0.2 : 0.03,
    blur: rand() < 0.6 ? rand() : 0, sharp: rand() < 0.5 ? rand() * 0.9 : 0,   // phone-camera softness / sharpening
  });
}

/** Encode targets: R = class (0 bg, 1 hand, 2 plastic, 3+slot), G = moving flag ×255,
 *  B = 10 + the sticker's colour index (0..5 = the solved cube's U R F D L B colours) where the pixel
 *  is a sticker, else 0 = no colour (older data has B = 0 everywhere: colour unknown). */
export function encodeTargets(labels, map, w, h, state = null) {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let k = 0; k < w * h; k++) {
    const id = labels[k];
    let cls = 0, mv = 0, col = 0;
    if (id < 54) { cls = 3 + map.slot[id]; mv = map.moving[id] ? 255 : 0; if (state) col = 10 + state[id]; }
    else if (id === LABEL.HAND) cls = 1;
    else if (id === LABEL.BODY) cls = 2;
    out[k * 4] = cls; out[k * 4 + 1] = mv; out[k * 4 + 2] = col; out[k * 4 + 3] = 255;
  }
  return out;
}
