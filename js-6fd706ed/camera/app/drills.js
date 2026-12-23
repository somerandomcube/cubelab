// Training drills (camera.html → Train): known move sequences that start and end solved, recorded
// with the same camera, light and grip you solve with. Because the moves are known, every frame's
// true cube state can be worked out afterwards (forced alignment), which turns these clips into
// training labels for the tracking network — no smart cube needed. Each recording downloads two
// files (the clip and the tracker's readings); nothing is uploaded.

import { userModelExists, chosenModel, saveModelChoice, MODELS } from './model.js';
import * as C from '../cube/cube.js';
import { colourModelToJSON } from '../track/colour.js';
import { Capture } from './capture.js';
import { ClipRecorder, recordingSupported } from './recorder.js';
import { loadCalibration, cameraFrom } from './store.js';
import { readLabels } from './smartrec.js';

// two-face triggers of adjacent faces: each has order 6, so ×6 returns to solved; together they turn every face
export const DRILLS = [
  { id: 'sexy', name: "R U R' U'", alg: "R U R' U'" },
  { id: 'lefty', name: "L' U' L U", alg: "L' U' L U" },
  { id: 'sledge', name: "R' F R F'", alg: "R' F R F'" },
  { id: 'fu', name: "F U F' U'", alg: "F U F' U'" },
  { id: 'dr', name: "D R D' R'", alg: "D R D' R'" },
  { id: 'bu', name: "B U B' U'", alg: "B U B' U'" },
].map((d) => ({ ...d, moves: C.parseAlg(Array(6).fill(d.alg).join(' ')).map((m) => C.formatMove(m.face, m.amount)) }));
for (const d of DRILLS) if (!C.isSolved(C.applyAlg(C.solved(), d.moves.join(' ')))) throw new Error('drill does not return to solved: ' + d.name);

const $ = (s) => document.querySelector(s);

export function initDrills(st) {
  const dr = { rec: null, tracker: null, drill: null, saved: 0, t0: null };
  st.drills = dr;
  $('#drillList').innerHTML = DRILLS.map((d) => `<button class="btn drill" data-id="${d.id}"><span class="mono">(${d.name}) ×6</span></button>`).join('') +
    '<button class="btn drill" data-id="custom"><span>Your own moves…</span></button>';
  // custom: any exact move sequence you type or paste (a PLL attack with your algs, a scramble and its
  // inverse, an OLL run) — the truth is what you wrote, so do exactly that, from solved
  const customDrill = () => {
    const text = $('#drillCustom').value.trim();
    let moves = null;
    try { moves = text ? C.parseAlg(text).map((m) => C.formatMove(m.face, m.amount)) : null; } catch { moves = null; }
    return moves && moves.length ? { id: 'custom', name: text, alg: text, moves } : null;
  };
  const select = (id) => {
    dr.custom = id === 'custom';
    dr.drill = dr.custom ? customDrill() : DRILLS.find((d) => d.id === id);
    $('#drillCustomRow').classList.toggle('hidden', !dr.custom);
    document.querySelectorAll('#drillList .drill').forEach((b) => b.classList.toggle('active', b.dataset.id === id));
    $('#drillNow').textContent = dr.custom ? (dr.drill ? `${dr.drill.moves.length} moves — from solved, white top, green front` : ($('#drillCustom').value.trim() ? 'can’t read those moves' : 'type or paste your moves'))
      : dr.drill ? `(${dr.drill.name}) ×6 — from solved, white top, green front` : '';
    $('#btnDrill').disabled = !dr.drill;
  };
  $('#drillCustom').addEventListener('input', () => { if (dr.custom && !dr.rec) select('custom'); });
  document.querySelectorAll('#drillList .drill').forEach((b) => { b.onclick = () => { if (!dr.rec) select(b.dataset.id); }; });
  select(DRILLS[0].id);
  initModelChoice(st);

  async function start() {
    const cal = loadCalibration();
    if (!cal) { $('#drillMsg').textContent = 'Press Start on the Live tab once: that finds your camera and your cube, which the drills need.'; return; }
    if (st.smart && st.smart.session) { $('#drillMsg').textContent = 'Stop the smart cube session first.'; return; }
    if (!recordingSupported()) { $('#drillMsg').textContent = 'This browser can’t record clips (no WebCodecs). Use Edge, Chrome or Opera.'; return; }
    $('#btnDrill').disabled = true;
    if (!st.cap.stream) {
      const devs = await st.cap.devices();
      const d = devs.find((x) => x.label === cal.device) || devs[Capture.preferred(devs)];
      await st.cap.open(d && d.deviceId, { like: cal });
      $('#camEmpty').classList.add('hidden');
    }
    st.flip = !!cal.flip;
    st.cap.start(st.onFrame, { maxWidth: cal.width, flip: st.flip, turned: !!cal.turned });
    // record every camera frame and skip live tracking: the clip is analysed offline anyway, and
    // live tracking (with its searches when the cube is lost) cost frames — 6–17 per second instead
    // of the camera's full rate
    st.cap.recordOnly = true;
    const rec = new ClipRecorder({ width: st.cap.aw, height: st.cap.ah, ...st.cap.clipRate() });
    await rec.start();
    dr.rec = rec; dr.cal = cal; dr.t0 = null; dr.frames = 0;
    st.cap.onCanvas = (canvas, t) => {
      if (dr.rec !== rec) return;
      if (dr.t0 === null) dr.t0 = t;
      if (rec.add(canvas, t)) dr.frames++;
      $('#drillTime').textContent = `${((t - dr.t0) / 1000).toFixed(1)} s · ${dr.frames} frames`;
    };
    $('#btnDrill').textContent = 'Stop and save'; $('#btnDrill').disabled = false;
    $('#drillMsg').textContent = 'Recording — do the drill at your normal pace, then hold the solved cube still for a second and press Stop.';
  }

  async function stop() {
    $('#btnDrill').disabled = true;
    st.mode = null; st.cap.onCanvas = null; st.cap.recordOnly = false;
    const rec = dr.rec; dr.rec = null;
    const clip = await rec.stop().catch(() => null);
    const d = dr.drill, cal = dr.cal;
    const when = new Date().toISOString();
    const json = {
      kind: 'camera-cube-drill', v: 2, when, drill: d.id, alg: d.alg, scramble: '', truth: d.moves, ...readLabels(), note: $('#drillNote').value.trim(),
      frames: clip ? clip.frames : 0, dropped: clip ? clip.dropped : 0,
      fps: st.cap.fps(), load: st.cap.load(), ua: navigator.userAgent, size: [st.cap.aw, st.cap.ah], src: st.cap.settings(), flip: st.flip, placement: cal.placement,
      pose: { Rwc: cal.Rwc, z0: cal.z0 }, fovY: cal.fovY, colour: colourModelToJSON(cal.colour),
      clipT0: clip ? clip.t0 : null, obs: [],   // readings are made offline from the clip (tools/camera/align_drills.py)
    };
    const stamp = when.slice(0, 19).replace(/[:T]/g, '-');
    const dl = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); };
    dl(new Blob([JSON.stringify(json)], { type: 'application/json' }), `camera-drill-${d.id}-${stamp}.json`);
    if (clip) setTimeout(() => dl(clip.blob, `camera-drill-${d.id}-${stamp}.webm`), 300);
    dr.saved++;
    $('#drillCount').textContent = `${dr.saved} drill${dr.saved === 1 ? '' : 's'} saved this visit`;
    $('#drillMsg').textContent = `Saved (two files): ${clip ? clip.frames : 0} frames, ${clip ? (clip.bytes / 1e6).toFixed(1) + ' MB' : 'no clip'}.`;
    $('#btnDrill').textContent = 'Start'; $('#btnDrill').disabled = false;
  }

  $('#btnDrill').onclick = () => (dr.rec ? stop() : start().catch((e) => { $('#drillMsg').textContent = 'Couldn’t start: ' + e.message; $('#btnDrill').disabled = false; }));
  return dr;
}

/** Train tab: pick the tracking network (shown once a model trained on this setup exists). */
async function initModelChoice(st) {
  if (!(await userModelExists())) return;
  $('#modelChoice').classList.remove('hidden');
  const cur = await chosenModel();
  document.querySelectorAll('input[name="camModel"]').forEach((r) => {
    r.checked = r.value === cur;
    r.onchange = async () => {
      if (!r.checked) return;
      saveModelChoice(r.value);
      if (st.fe) {   // swap the network in place; tracking carries on with the new one
        st.fe.o.modelUrl = MODELS[r.value];
        $('#modelMsg').textContent = 'Loading…';
        try { await st.fe.init(); $('#modelMsg').textContent = 'Switched.'; } catch (e) { $('#modelMsg').textContent = `Couldn't load it: ${e.message}`; }
      } else $('#modelMsg').textContent = 'Used from the next time the camera starts.';
    };
  });
}
