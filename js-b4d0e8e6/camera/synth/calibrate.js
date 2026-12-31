// Synthetic colour calibration — does in the harness what the setup wizard does with a real
// camera: show the solved cube's faces (and your hands) under the current light, collect Lab
// samples per sticker colour / plastic / skin, fit the ColourModel.

import * as C from '../cube/cube.js';
import { rotationMatrix } from '../track/orient.js';
import { ColourModel, srgbToLab, NCLS, PLASTIC, SKIN } from '../track/colour.js';
import { LABEL } from './render.js';

export function calibrateSynthetic(R, style, cam, handsSnapshot) {
  const samples = Array.from({ length: NCLS }, () => []);
  const solved = C.solved();
  const views = ['', 'x', "x'", 'y', "y'", 'x2', 'z', "z'"];
  const collect = (snap, img, labels) => {
    for (let k = 0; k < labels.length; k += 7) {
      const id = labels[k];
      let cls = -1;
      if (id < 54) cls = snap.state[id];
      else if (id === LABEL.BODY) cls = PLASTIC;
      else if (id === LABEL.HAND) cls = SKIN;
      if (cls < 0 || samples[cls].length > 4000) continue;
      // avoid tile edges: require the same label 2px right and below
      const x = k % R.w, y = (k / R.w) | 0;
      if (x + 2 >= R.w || y + 2 >= R.h || labels[k + 2] !== id || labels[k + 2 * R.w] !== id) continue;
      const o = k * 4;
      samples[cls].push(srgbToLab(img.data[o], img.data[o + 1], img.data[o + 2]));
    }
  };
  for (const v of views) {
    const snap = { cam, cube: { R: v ? rotationMatrix(v) : [1, 0, 0, 0, 1, 0, 0, 0, 1], P: [0, 0, 0] }, state: solved, turn: null };
    R.render([snap], style, { seed: 1 });
    const img = R.readRGBA();
    collect(snap, img, R.labels(snap, style));
  }
  if (handsSnapshot) {
    R.render([handsSnapshot], style, { seed: 2 });
    const img = R.readRGBA();
    collect(handsSnapshot, img, R.labels(handsSnapshot, style));
  }
  return new ColourModel(samples);
}
