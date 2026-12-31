// Watch a recorded solve again at its real speed: the turns, and if the cube has a gyro, tilting as your hands tilted it.

import { CubeView } from './view3d.js';

const SPEEDS = [0.1, 0.25, 0.5, 1, 1.5, 2];
/** p: what to play (play.js playing()); onTime(ms) is called as it plays → { destroy, play(from, to) } */
export function mountReplay(el, p, { onTime = () => {} } = {}) {
  el.innerHTML = `<canvas class="rp-cube" aria-label="Replay"></canvas><div class="rp-bar"><button type="button" class="btn sm" data-play>Play</button><input type="range" min="0" step="1" aria-label="Position" /><select class="select sm" aria-label="Speed">${SPEEDS.map((s) => `<option value="${s}"${s === 1 ? ' selected' : ''}>${{ 0.25: '¼', 0.5: '½' }[s] || s}×</option>`).join('')}</select><span class="rp-t"></span></div>`;
  let view;
  try { view = new CubeView(el.querySelector('canvas')); } catch (e) { el.innerHTML = '<p class="no-3d"></p>'; el.firstChild.textContent = `No replay: ${e.message}.`; return { destroy() { el.textContent = ''; }, play() {} }; }
  const btn = el.querySelector('[data-play]'), bar = el.querySelector('input'), speed = el.querySelector('select'), out = el.querySelector('.rp-t'), end = p.end;
  bar.max = end;
  let t = 0, raf = 0, last = 0, until = end;
  const show = () => { const x = p.at(t); view.pose(x.state, x.q, x.face, x.quarters); bar.value = t; out.textContent = `${(t / 1000).toFixed(2)} / ${(end / 1000).toFixed(2)}`; onTime(t); };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; btn.textContent = t >= end ? 'Replay' : 'Play'; };
  const tick = (now) => {
    if (!el.isConnected) { view.destroy(); return; }
    t = Math.min(until, t + (now - last) * Number(speed.value)); last = now; show();
    if (t >= until) stop(); else raf = requestAnimationFrame(tick);
  };
  const run = () => { cancelAnimationFrame(raf); last = performance.now(); btn.textContent = 'Pause'; raf = requestAnimationFrame(tick); };
  btn.addEventListener('click', () => { if (raf) { stop(); return; } until = end; if (t >= end) t = 0; run(); });
  bar.addEventListener('input', () => { if (raf) stop(); t = Number(bar.value); show(); });
  show();
  return { destroy() { cancelAnimationFrame(raf); view.destroy(); el.innerHTML = ''; }, play(from = 0, to = end) { t = Math.max(0, from); until = Math.min(end, to); show(); run(); } };
}
