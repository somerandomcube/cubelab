// Watch a recorded solve again at its real speed, turns and (if the cube has a gyro) how it was held:
// tilting with your hands, or for solves from before that was kept, in whole quarter turns.

import * as C from '../camera/cube/cube.js';
import { CubeView } from './view3d.js';
import { ORI } from './quat.js';
import { gyroAt } from './gyro.js';

const SPEEDS = [0.1, 0.25, 0.5, 1, 1.5, 2];
/** onTime(ms) is called as it plays → { destroy, play(from, to) } */
export function mountReplay(el, { state, turns, hold = 0, gyro = [], onTime = () => {} }) {
  el.innerHTML = `<canvas class="rp-cube" aria-label="Replay"></canvas><div class="rp-bar"><button type="button" class="btn sm" data-play>Play</button><input type="range" min="0" step="1" aria-label="Position" /><select class="select sm" aria-label="Speed">${SPEEDS.map((s) => `<option value="${s}"${s === 1 ? ' selected' : ''}>${{ 0.25: '¼', 0.5: '½' }[s] || s}×</option>`).join('')}</select><span class="rp-t"></span></div>`;
  let view;
  try { view = new CubeView(el.querySelector('canvas'), { home: hold }); } catch (e) { el.innerHTML = '<p class="no-3d"></p>'; el.firstChild.textContent = `No replay: ${e.message}.`; return { destroy() { el.textContent = ''; }, play() {} }; }
  const btn = el.querySelector('[data-play]'), bar = el.querySelector('input'), speed = el.querySelector('select'), out = el.querySelector('.rp-t');
  const end = turns.length ? turns[turns.length - 1].t : 0, states = [state];
  for (const x of turns) states.push(C.apply(states[states.length - 1], x.m[0], x.m.length > 1 ? -1 : 1));
  bar.max = end;
  let t = 0, at = 0, raf = 0, last = 0, until = end;
  const aim = () => { if (gyro.length) { view.orient(gyroAt(gyro, t), true); return; } const x = turns[Math.min(at, turns.length - 1)]; view.orient(x && x.q ? x.q : ORI[hold].q); };
  const label = () => { bar.value = t; out.textContent = `${(t / 1000).toFixed(2)} / ${(end / 1000).toFixed(2)}`; onTime(t); };
  const seek = (ms) => { t = ms; at = turns.findIndex((x) => x.t > t); if (at < 0) at = turns.length; view.set(states[at]); aim(); label(); };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; btn.textContent = t >= end ? 'Replay' : 'Play'; };
  const tick = (now) => {
    if (!el.isConnected) { view.destroy(); return; }
    t = Math.min(until, t + (now - last) * Number(speed.value)); last = now;
    while (at < turns.length && turns[at].t <= t) { view.turn(turns[at].m); at++; if (!gyro.length) aim(); }
    if (gyro.length) aim();
    label();
    if (t >= until) stop(); else raf = requestAnimationFrame(tick);
  };
  const run = () => { cancelAnimationFrame(raf); last = performance.now(); btn.textContent = 'Pause'; raf = requestAnimationFrame(tick); };
  btn.addEventListener('click', () => { if (raf) { stop(); return; } until = end; if (t >= end) seek(0); run(); });
  bar.addEventListener('input', () => { if (raf) stop(); seek(Number(bar.value)); });
  seek(0);
  return { destroy() { cancelAnimationFrame(raf); view.destroy(); el.innerHTML = ''; }, play(from = 0, to = end) { seek(Math.max(0, from)); until = Math.min(end, to); run(); } };
}
