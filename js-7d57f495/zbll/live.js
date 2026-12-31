// The cube in your hands on screen: yellow on top, green facing you. It is the site's own 3D cube, so it has
// your cube's colours, starts at once and shows every turn as it comes in.

import { CubeView } from '../smart/view3d.js';
import { oriFor } from '../smart/quat.js';

export class LiveCube {
  constructor(mount) {
    const c = document.createElement('canvas'); mount.replaceChildren(c);
    try { this.view = new CubeView(c, { home: oriFor('D', 'F'), turnMs: 110 }); } catch (e) { console.warn('live cube', e); this.view = null; mount.innerHTML = '<p class="hint">This browser can’t draw the 3D cube. Everything else works.</p>'; }
  }
  /** Jump to a state (no animation). */
  show(state) { if (this.view) this.view.set(state); }
  /** One turn as the cube reports it; state = the cube after it. */
  turn(m, state) {
    if (!this.view) return; this.view.turn(m);
    // a turn that got lost on the way: the picture follows what the cube says it is
    const v = this.view, last = v.queue.length ? v.queue[v.queue.length - 1].after : v.anim ? v.anim.after : v.state;
    if (state && last.some((x, i) => x !== state[i])) v.set(state);
  }
}
