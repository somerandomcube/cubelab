// Which tracking network the camera page loads.
//
//   general  models/camera/b_seg.onnx — trained on rendered video, the Cubed Core dataset and the
//            user's own drills; since 2026-11-25 it also reads sticker COLOURS itself (colour head)
//   yours    models/camera/b_seg_user.onnx — trained on 63 of the user's solves with the GAN i4, filmed from the front
//            (b_seg_smart_w50, half and half with the general one). 30 Dec 2026, scoreboard log 24: on 14 sealed solves
//            with that cube 12 perfect live and 13 after (general 5 and 3); on the user's November clips with another
//            cube 43 of 96 live (general 47). So it is a choice, and general stays the default.
//
// 2026-11-24 a separate "yours" model existed (better on the user's clips, slightly worse on Cubed
// Core). The colour-head model (2026-11-25, docs/camera-cube-user-setup.md) is better on both, so it
// replaced the general model and the separate one was removed. The Train tab's choice shows when
// models/camera/index.json says "yours": true.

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

/** The model chosen ('general' | 'yours'): general, unless yours was picked and exists. */
export async function chosenModel() {
  let c = null;
  try { c = localStorage.getItem(KEY); } catch { /* ignore */ }
  return c === 'yours' && await userModelExists() ? 'yours' : 'general';
}
export async function modelUrl() { return MODELS[await chosenModel()]; }

export function saveModelChoice(c) { try { localStorage.setItem(KEY, c); } catch { /* ignore */ } }
