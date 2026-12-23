// The share window: makes the video of a solve or a group of solves straight away, plays it, and shares or
// saves the file; for one solve it also copies a link that replays it (share.js). Opened by "Share" in the
// solve window (one solve) and the average window on the timer (any run of solves in the session: ao5, ao12,
// or the numbers you type).

import { film, encode, howFor, FORMATS } from './video.js';
import { toast, copyText } from '../state.js';
import { linkOf } from './share.js';
import { withGyro } from '../gyro-store.js';

const KEY = 'cubelab.video.v1', pref = { format: 'square' };
try { Object.assign(pref, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { /* fine */ }
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(pref)); } catch { /* storage off */ } };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mmss = (ms) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const mb = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} kB`);

let open = null; // the window on screen: only one at a time

/**
 * @param solves  the solves, in order (one = a single)
 * @param list    optional: every solve of the session, so other numbers can be typed (from, to: 1-based, inclusive)
 */
export function openVideo({ solves, event = '333', mean = false, list = null, from = 1 }) {
  if (open) open.shut();
  const d = document.createElement('dialog'); d.className = 'site-dialog vid-dialog';
  const to = from + solves.length - 1;
  d.innerHTML = `<div class="sd-body">
    <header class="sd-head"><h2>Share</h2><button type="button" class="icon-btn" data-x aria-label="Close">✕</button></header>
    <div class="vid-opts"><div class="seg-ctl" role="radiogroup" aria-label="Shape">${Object.entries(FORMATS).map(([k, f]) => `<label title="${f.w}×${f.h}"><input type="radio" name="vf" value="${k}"${k === pref.format ? ' checked' : ''} /><span>${f.name}</span></label>`).join('')}</div>
      ${list ? `<label class="vid-range">Solves <input type="number" class="text-input" data-from min="1" max="${list.length}" value="${from}" aria-label="First solve" /> to <input type="number" class="text-input" data-to min="1" max="${list.length}" value="${to}" aria-label="Last solve" /></label>` : ''}</div>
    <div class="vid-stage"></div>
    <div class="vid-state"><progress max="1" value="0"></progress><span class="vid-msg"></span></div>
    <div class="btn-row"><button type="button" class="btn primary" data-share hidden>Share video</button><button type="button" class="btn" data-save hidden>Download video</button>${solves.length === 1 && solves[0].bt ? '<button type="button" class="btn ghost" data-link title="A link that replays this solve: the solve is in the link itself">Copy link</button>' : ''}<div class="spacer"></div><button type="button" class="btn ghost" data-stop>Stop</button></div>
  </div>`;
  document.body.append(d);
  const $ = (s) => d.querySelector(s), stage = $('.vid-stage'), bar = $('progress'), msg = $('.vid-msg'), share = $('[data-share]'), save = $('[data-save]'), stop = $('[data-stop]');
  // how the cube was tilted can be kept apart from the solve: fetched now, so the link has it at the click
  let one = solves[0]; withGyro(one).then((x) => { one = x; });
  let job = null, f = null, url = '', file = null, title = '', caption = '', picked = solves, mode = mean, run = 0;
  const say = (t, bad = false) => { msg.textContent = t; msg.classList.toggle('bad', bad); };
  const done = () => { if (job) job.abort(); job = null; if (f) f.destroy(); f = null; };
  const clear = () => { if (url) URL.revokeObjectURL(url); url = ''; file = null; share.hidden = save.hidden = true; };

  async function make() {
    const id = ++run; done(); clear(); stop.hidden = false; bar.hidden = false; bar.value = 0;
    if (!picked.some((s) => s.bt)) { stage.innerHTML = ''; say('None of these solves were recorded from the cube.', true); stop.hidden = true; return; }
    if (picked.length > 25) { stage.innerHTML = ''; say('Pick at most 25 solves for one video.', true); stop.hidden = true; return; }
    say('Getting the solves ready…');
    try {
      const how = await howFor(pref.format); if (id !== run) return;
      if (!how) throw new Error('this browser can’t make videos');
      const fl = await film({ solves: picked, event, mean: mode }, pref.format); if (id !== run) { fl.destroy(); return; }
      const flat = fl.clips.filter((c) => c.cube && !c.tilts).length, level = !flat ? '' : fl.clips.length === 1 ? ' · no gyro was saved with this solve, so the cube stays level' : ` · no gyro was saved with ${flat} of these solves: there the cube stays level`;
      f = fl; f.draw(0); stage.replaceChildren(f.canvas); f.canvas.className = 'vid-pic';
      const ctl = new AbortController(); job = ctl; const t0 = performance.now(); let shown = 0;
      const r = await encode(f, {
        signal: ctl.signal,
        onProgress: (p) => { if (id !== run) return; bar.value = p; const now = performance.now(); if (now - shown < 250 && p < 1) return; shown = now; say(how === 'live' ? `Recording in real time: ${mmss(p * f.ms)} of ${mmss(f.ms)}` : `Making a ${mmss(f.ms)} video… ${Math.round(p * 100)}%`); },
      });
      if (id !== run) return;
      file = new File([r.blob], `${f.name}.${r.ext}`, { type: r.type }); url = URL.createObjectURL(r.blob); title = f.title; caption = f.caption;
      const v = document.createElement('video'); v.className = 'vid-pic'; v.src = url; v.controls = true; v.loop = true; v.muted = true; v.playsInline = true; v.autoplay = true; stage.replaceChildren(v);
      bar.hidden = true; stop.hidden = true; save.hidden = false; share.hidden = !(navigator.canShare && navigator.canShare({ files: [file] }));
      say(`${mmss(f.ms)} · ${mb(r.blob.size)} · ${r.ext.toUpperCase()}${r.how === 'mp4' ? `, made in ${Math.round((performance.now() - t0) / 1000)} s` : ''}${level}`);
      d.dataset.ready = '1';
    } catch (e) {
      if (id !== run) return;
      if (e && e.name === 'AbortError') { say('Stopped.'); bar.hidden = true; stop.hidden = true; return; }
      console.error(e); say(`The video couldn’t be made: ${e && e.message ? e.message : e}`, true); stop.hidden = true;
    } finally { if (id === run) { job = null; if (f) { f.destroy(); f = null; } } }
  }
  d.addEventListener('change', (e) => {
    if (e.target.name === 'vf') { pref.format = e.target.value; keep(); make(); return; }
    if (list && e.target.matches('[data-from], [data-to]')) {
      const a = Math.max(1, Math.min(list.length, Math.round(Number($('[data-from]').value) || 1))), b = Math.max(a, Math.min(list.length, Math.round(Number($('[data-to]').value) || a)));
      $('[data-from]').value = a; $('[data-to]').value = b; picked = list.slice(a - 1, b); mode = b - a + 1 === solves.length ? mean : false; make();
    }
  });
  share.addEventListener('click', async () => {
    if (!file) return;
    // a caption for the post, where the app takes one
    try { await navigator.share({ files: [file], title: title || file.name, text: caption }); } catch (e) { if (e && e.name !== 'AbortError') { console.error(e); toast('Sharing didn’t work here: use Download'); } }
  });
  // made at the click, so the copy still counts as the click's (Safari refuses it after a wait)
  $('[data-link]')?.addEventListener('click', () => { let l; try { l = linkOf(one, event); } catch (e) { console.error(e); toast('The link couldn’t be made'); return; } copyText(l.text, l.gyro === 'none' ? 'Link copied (without the hand movement: too long for a link)' : 'Link copied'); });
  save.addEventListener('click', () => { if (!file) return; const a = document.createElement('a'); a.href = url; a.download = file.name; document.body.append(a); a.click(); a.remove(); });
  stop.addEventListener('click', () => { run++; done(); say('Stopped.'); bar.hidden = true; stop.hidden = true; });
  $('[data-x]').addEventListener('click', () => d.close());
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  const shut = () => { run++; done(); clear(); if (d.open) d.close(); d.remove(); if (open === api) open = null; };
  d.addEventListener('close', shut);
  const api = { close: () => d.close(), shut, dialog: d };
  open = api; d.showModal(); make();
  return api;
}
