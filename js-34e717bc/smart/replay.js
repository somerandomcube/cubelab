// Watch a recorded solve again at its real speed, turns and (if the cube has a gyro) how it was held.

import * as C from '../camera/cube/cube.js';
import { CubeView } from './view3d.js';
import { ORI } from './quat.js';

export function mountReplay(el, { state, turns, hold = 0 }) {
  el.innerHTML = '<canvas class="rp-cube" aria-label="Replay"></canvas><div class="rp-bar"><button type="button" class="btn sm" data-play>Play</button><input type="range" min="0" step="1" aria-label="Position" /><select class="select sm" aria-label="Speed"><option value="0.25">¼×</option><option value="0.5">½×</option><option value="1" selected>1×</option><option value="2">2×</option></select><span class="rp-t"></span></div>';
  const view = new CubeView(el.querySelector('canvas'), { home: hold }), btn = el.querySelector('[data-play]'), bar = el.querySelector('input'), speed = el.querySelector('select'), out = el.querySelector('.rp-t');
  const end = turns.length ? turns[turns.length - 1].t : 0, states = [state];
  for (const x of turns) states.push(C.apply(states[states.length - 1], x.m[0], x.m.length > 1 ? -1 : 1));
  bar.max = end;
  let t = 0, at = 0, raf = 0, last = 0;
  const aim = () => { const x = turns[Math.min(at, turns.length - 1)]; view.orient(x && x.q ? x.q : ORI[hold].q); };
  const label = () => { bar.value = t; out.textContent = `${(t / 1000).toFixed(2)} / ${(end / 1000).toFixed(2)}`; };
  const seek = (ms) => { t = ms; at = turns.findIndex((x) => x.t > t); if (at < 0) at = turns.length; view.set(states[at]); aim(); label(); };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; btn.textContent = t >= end ? 'Replay' : 'Play'; };
  const tick = (now) => {
    if (!el.isConnected) { view.destroy(); return; }
    t = Math.min(end, t + (now - last) * Number(speed.value)); last = now;
    while (at < turns.length && turns[at].t <= t) { view.turn(turns[at].m); at++; aim(); }
    label();
    if (t >= end) stop(); else raf = requestAnimationFrame(tick);
  };
  btn.addEventListener('click', () => { if (raf) { stop(); return; } if (t >= end) seek(0); last = performance.now(); btn.textContent = 'Pause'; raf = requestAnimationFrame(tick); });
  bar.addEventListener('input', () => { if (raf) stop(); seek(Number(bar.value)); });
  seek(0);
  return { destroy() { cancelAnimationFrame(raf); view.destroy(); el.innerHTML = ''; } };
}
