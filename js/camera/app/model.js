// Which tracking network the camera page loads.
//
//   general  models/camera/b_seg.onnx — trained on rendered video, the Cubed Core dataset and the
//            user's own drills; since 2026-11-25 it also reads sticker COLOURS itself (colour head)
//   yours    models/camera/b_seg_user.onnx — only when a later round (tools/camera/user_round.sh)
//            produces a model that beats the general one on the user's clips but not on others'
//
// 2026-11-24 a separate "yours" model existed (better on the user's clips, slightly worse on Cubed
// Core). The colour-head model (2026-11-25, docs/camera-cube-user-setup.md) is better on both, so it
// replaced the general model and the separate one was removed: the Train tab's choice only shows
// when a b_seg_user.onnx exists and models/camera/index.json says "yours": true.

const KEY = 'cubelab.camera.model';
// Resolved from this file, not the site root: online the site lives under /cubelab/, where
// '/models/…' is a 404 (the tracker failed to load there with "failed to load external data file").
const M = (f) => new URL(`../../../models/camera/${f}`, import.meta.url).href;
// b_seg_fast.onnx = b_seg.onnx with the per-pixel class probabilities reduced on the GPU (tools/camera/fast_model.py):
// identical reads, ~4 ms less per frame (measured 2026-12-12, docs/camera-cube-scoreboard.md)
export const MODELS = { general: M('b_seg_fast.onnx'), yours: M('b_seg_user.onnx') };

let existsP = null;
/** Is a model trained on this setup installed? models/camera/index.json says so ({ "yours": true }): asking for the
 *  file itself put a "not found" error on every visit. */
export function userModelExists() {
  existsP ||= fetch(M('index.json')).then((r) => r.json()).then((j) => !!j.yours).catch(() => false);
  return existsP;
}

/** The model chosen ('general' | 'yours'): the saved choice, else yours when it exists. */
export async function chosenModel() {
  let c = null;
  try { c = localStorage.getItem(KEY); } catch { /* ignore */ }
  const has = await userModelExists();
  if (c === 'yours' && has) return 'yours';
  if (c === 'general') return 'general';
  return has ? 'yours' : 'general';
}
export async function modelUrl() { return MODELS[await chosenModel()]; }

export function saveModelChoice(c) { try { localStorage.setItem(KEY, c); } catch { /* ignore */ } }
