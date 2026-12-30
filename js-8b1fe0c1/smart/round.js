// One layer turned all the way round (U4, any layer, either way) as a "next" button on the cube itself:
// it leaves the cube as it was and nobody does it by accident in the middle of something.

import { on } from './hub.js';

/** go(): four quarter turns of one layer in a row; when(): does it count now? (turns made before that don't);
 *  step(n): 0-4 of them done, to show on screen. Returns a function that stops it. */
export function onRound(go, { when = () => true, step = () => {} } = {}) {
  let m = '', n = 0, t = 0;
  const off = on('move', (e) => {
    if (t) return; if (document.hidden || document.querySelector('dialog[open]') || !when()) { if (n) { n = 0; step(0); } return; }
    n = e.m === m && n ? n + 1 : 1; m = e.m; step(n);
    if (n === 4) t = setTimeout(() => { t = 0; n = 0; step(0); if (when()) go(); }, 150); // a moment to see it counted
  });
  return () => { clearTimeout(t); off(); };
}
/** the line under a button that says so, with a dot for every turn (paint it with roundDots) */
export const roundHint = () => '<p class="u4-hint">U4: turn any layer all the way round <span class="u4"><i></i><i></i><i></i><i></i></span></p>';
export const roundDots = (el, n) => el.querySelectorAll('.u4 i').forEach((d, i) => d.classList.toggle('on', i < n));
