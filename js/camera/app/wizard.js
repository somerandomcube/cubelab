// Camera Cube setup wizard (camera.html): camera check → placement → hold (pose + mirror) →
// colours → move check → saved calibration (store.js). Logic lives in calib.js / tracker.js.

import { modelUrl } from './model.js';
import * as C from '../cube/cube.js';
import { FrontEndB } from '../track/frontB.js';
import { CameraModel } from '../track/camera.js';
import { COLOUR_NAMES, colourModelToJSON } from '../track/colour.js';
import { ClipRecorder, recordingSupported } from './recorder.js';
import { Capture } from './capture.js';
import { USB_PREFIX } from './phonecam.js';
import { makeRoom, noCard, cardAdvice } from './cores.js';
import { Calibrator, PLACEMENTS, expectedPose, defaultFovY, mirrorAlg } from './calib.js';
import { LiveTracker } from './tracker.js';
import { saveCalibration, loadCalibration, clearCalibration } from './store.js';
import { initLive } from './live.js';
import { initReplay } from './replay.js';
import { initDrills } from './drills.js';
import { initLabels, initSmart } from './smartrec.js';
import { ROUND1, drawing } from '../../record/spots.js';

const $ = (s) => document.querySelector(s);
const STEPS = ['camera', 'place', 'hold', 'faces', 'check', 'done'];
const CHECK_ALG = "R U R' U'";

const st = {
  cap: new Capture($('#video')), fe: null, cal: null, cam: null, flip: false,
  mode: null, pose: null, fit: null, check: null, devices: [],
};
window.__cam = st;   // for debugging / headless tests

// ---------- helpers ----------
const verdict = (el, items) => { el.innerHTML = items.map(([cls, html]) => `<div class="v ${cls}">${html}</div>`).join(''); };
const pct = (x) => `<span class="num">${(100 * x).toFixed(x > 0.995 ? 1 : 0)}%</span>`;
function show(step) {
  STEPS.forEach((s, i) => {
    const li = $(`#steps li[data-step="${s}"]`);
    li.classList.toggle('active', s === step);
    li.classList.toggle('done', i < STEPS.indexOf(step));
  });
  document.querySelectorAll('.step').forEach((d) => d.classList.toggle('active', d.dataset.step === step));
  st.step = step;
}
document.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => { st.mode = null; show(b.dataset.go); }; });

function labToRgb([L, a, b]) {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const inv = (t) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);
  const X = 0.95047 * inv(fx), Y = inv(fy), Z = 1.08883 * inv(fz);
  const lin = [3.2406 * X - 1.5372 * Y - 0.4986 * Z, -0.9689 * X + 1.8758 * Y + 0.0415 * Z, 0.0557 * X - 0.204 * Y + 1.057 * Z];
  return lin.map((v) => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055))));
}

// ---------- 1. camera ----------
async function listDevices() {
  try {
    st.devices = await st.cap.devices();
    const pick = Capture.preferred(st.devices);
    $('#device').innerHTML = st.devices.map((d, i) => `<option value="${d.deviceId}" ${i === pick ? 'selected' : ''}>${d.label}</option>`).join('')
      || '<option value="">default camera</option>';
    $('#usbHint').classList.toggle('hidden', !st.devices.some((d) => d.deviceId.startsWith(USB_PREFIX)));
  } catch { $('#device').innerHTML = '<option value="">default camera</option>'; }
}
// the phone over USB: say so on the picture when it wants an answer or its cable is pulled, and when it is back
st.cap.onLink = (up, message, retrying) => {
  $('#camEmpty').classList.toggle('hidden', up); $('#camEmpty').classList.toggle('over', !up);
  if (!up) $('#camEmpty').innerHTML = `<div>${message}${retrying ? '<br>Trying again every 2 seconds…' : ''}</div>`;
};
$('#turned').onchange = (e) => st.cap.setTurned(e.target.checked);
$('#btnCam').onclick = async () => {
  $('#btnCam').disabled = true;
  const usb = $('#device').value.startsWith(USB_PREFIX);
  verdict($('#camVerdict'), [['ok', usb ? 'Starting the phone’s camera… (2–5 seconds)' : 'Opening the camera…']]);
  // the browser may be waiting for you to allow the camera (a small prompt by the address bar)
  const waiting = setTimeout(() => usb || verdict($('#camVerdict'), [['ok', 'Waiting for the browser: look for a camera prompt next to the address bar and choose Allow.']]), 2000);
  try {
    const s = await st.cap.open($('#device').value || undefined);
    clearTimeout(waiting);
    await listDevices();
    $('#camEmpty').classList.add('hidden'); $('#camEmpty').classList.remove('over');
    $('#stage').style.aspectRatio = `${s.width} / ${s.height}`;
    $('#btnCam').textContent = 'Restart camera';
    setTimeout(cameraVerdict, 2500);
  } catch (e) {
    clearTimeout(waiting); if (e.name === 'AbortError') return;   // switched off again while it started
    const denied = e.name === 'NotAllowedError';
    const busy = e.name === 'NotReadableError';
    verdict($('#camVerdict'), [['bad', e.name === 'PhoneError' ? e.message : denied
      ? `The browser didn't allow the camera (${e.message}). Press the icon at the left of the address bar, allow the camera there, then press Start camera again.`
      : busy ? 'The camera is busy: another app or browser tab is using it (close that one — only one can use the phone camera at a time), or the phone app isn’t connected. Then press Start camera again.'
      : `Couldn't open the camera: ${e.name}: ${e.message}. Is the phone app running and connected?`]]);
  } finally { $('#btnCam').disabled = false; }
};
function cameraVerdict() {
  const s = st.cap.settings(), fps = st.cap.fps();
  const items = [];
  if (fps === null) items.push(['bad', 'No frames yet — check the phone app.']);
  else if (st.cap.frozen()) items.push(['bad', `“${s.label || 'This camera'}” keeps sending the same still picture — its phone app probably isn’t running or connected. Start it, or pick another camera above and press Restart camera.`]);
  else if (fps >= 50) items.push(['good', `Frame rate <span class="num">${fps.toFixed(0)}</span> fps — good.`]);
  else if (fps >= 25) items.push(['ok', `Frame rate <span class="num">${fps.toFixed(0)}</span> fps — works; 60 fps tracks fast turns better (check the phone app's settings).`]);
  else items.push(['bad', `Frame rate only <span class="num">${fps.toFixed(0)}</span> fps — fast turns will be missed. Raise it in the phone app, or use USB.`]);
  const h = Math.min(s.width, s.height);
  items.push([h >= 720 ? 'good' : h >= 480 ? 'ok' : 'bad', `Resolution <span class="num">${s.width}×${s.height}</span>${h >= 720 ? '' : h >= 480 ? ' — OK; 720p or more is better' : ' — too low for reliable colours'}.`]);
  items.push(['ok', `Exposure control: ${st.cap.exposure}. Bright, even light keeps the picture sharp during fast turns.`]);
  if (st.cap.usb && st.cap.usb.fps > 60) items.push(['ok', 'At 120 fps each picture gets at most half the light of 60 fps. If it looks dark or grainy, add light or pick 60 fps.']);
  verdict($('#camVerdict'), items);
  $('#toPlace').disabled = fps === null;   // a frozen picture only warns (a very still, heavily compressed scene could look frozen)
}
setInterval(() => {
  const fps = st.cap.fps(), s = st.cap.settings();
  if (st.cap.stream) $('#camStats').textContent = `${s.width}×${s.height} · ${fps ? fps.toFixed(1) : '…'} fps measured` +
    (st.cap.running ? ` · analysed ${st.cap.delivered} frames, skipped ${st.cap.dropped}` : '') + (st.flip ? ' · un-mirroring' : '');
}, 500);
$('#toPlace').onclick = () => show('place');
$('#mirrorPreview').onchange = (e) => $('#stage').classList.toggle('mirror', e.target.checked);

// ---------- 2. placement + load tracker ----------
$('#placement').innerHTML = Object.entries(PLACEMENTS).map(([k, p]) => `<option value="${k}">${p.label}</option>`).join('');
function analysisCam(Rwc, z0) {
  const fov = +$('#fovY').value || defaultFovY(st.cap.aw, st.cap.ah);
  return CameraModel.fromFov(st.cap.aw, st.cap.ah, fov, Rwc, [0, 0, z0]);
}
const expected = () => expectedPose($('#placement').value);
$('#toHold').onclick = async () => {
  $('#toHold').disabled = true;
  verdict($('#placeVerdict'), [['ok', 'Loading the tracking model (~0.6 MB)…']]);
  try {
    st.cap.start(onFrame, { maxWidth: 960, flip: st.flip });
    const e = expected();
    st.cam = analysisCam(e.Rwc, e.z0);
    if (!st.fe) { st.fe = new FrontEndB(st.cam, null, { modelUrl: await modelUrl() }); st.ep = await st.fe.init(); }
    st.fe.cam = st.cam;
    st.cal = new Calibrator(st.fe, st.cam);
    st.cal.setFlipped(st.flip);
    verdict($('#placeVerdict'), [[st.ep === 'webgpu' ? 'good' : 'ok', st.ep === 'webgpu' ? 'Tracker loaded (GPU).' : 'Tracker loaded on the CPU (no WebGPU here) — it will be slower.']]);
    show('hold');
  } catch (err) {
    verdict($('#placeVerdict'), [['bad', `Couldn't load the tracker: ${err.message}`]]);
  } finally { $('#toHold').disabled = false; }
};

// ---------- frame loop + overlay ----------
const overlay = $('#overlay'), octx = overlay.getContext('2d');
st.onFrame = onFrame;
async function onFrame(img, t) {
  if (overlay.width !== img.width) { overlay.width = img.width; overlay.height = img.height; }
  if (st.mode) await st.mode(img, t);
  octx.clearRect(0, 0, overlay.width, overlay.height);
  const b = st.fe && st.fe.box;
  if (st.mode && b) {
    const cx = st.flip ? img.width - b.cx : b.cx;
    octx.strokeStyle = '#34d399'; octx.lineWidth = 3;
    octx.strokeRect(cx - b.size / 2, b.cy - b.size / 2, b.size, b.size);
  }
}
function setFlip(f) { st.flip = f; st.cap.setFlip(f); if (st.cal) st.cal.setFlipped(f); }

// ---------- 3. hold ----------
$('#btnHold').onclick = () => runHold();
function runHold(note = '') {
  $('#btnHold').disabled = true; $('#toFaces').classList.add('hidden');
  st.cal.holdPose = []; st.cal.resetTracking();
  let n = 0, decided = false; const target = 45;
  verdict($('#holdVerdict'), note ? [['ok', note]] : []);
  st.mode = async (img, t) => {
    const r = await st.cal.hold(img, t);
    if (r.ok) n++;
    if (!decided && n >= 30) {
      decided = true;
      const m = st.cal.mirrorResult();
      if (m.decision === 'mirrored') { setFlip(!st.flip); n = 0; verdict($('#holdVerdict'), [['ok', 'Your camera app mirrors the picture — corrected automatically. Keep holding…']]); return; }
    }
    $('#holdBar').style.width = `${Math.min(100, (100 * n) / target)}%`;
    if (n >= target) { st.mode = null; finishHold(); }
  };
}
function finishHold() {
  $('#btnHold').disabled = false; $('#btnHold').textContent = 'Again';
  const e = expected();
  const p = st.cal.poseResult(e);
  st.pose = p;
  const m = st.cal.mirrorResult();
  const items = [];
  if (!p.ok) {
    items.push(['bad', `Couldn't recognise the solved cube clearly (${p.frames} good frames). Check that it's solved, in view, well lit, and that your fingers aren't covering the top.`]);
    verdict($('#holdVerdict'), items); return;
  }
  items.push([p.agree >= 0.9 ? 'good' : p.agree >= 0.75 ? 'ok' : 'bad', `Sticker reads matching a solved cube: ${pct(p.agree)}${p.agree < 0.75 ? ' — low: more light, or move the camera closer.' : ''}`]);
  items.push(['good', `Camera measured at about <span class="num">${p.distCm.toFixed(0)} cm</span> from the cube, <span class="num">${p.elevationDeg.toFixed(0)}°</span> above it.`]);
  if (p.problem === 'white-not-up') items.push(['bad', 'White doesn’t look like it’s on top. Hold the cube <b>white on top, green facing you</b>, and press Again.']);
  if (p.problem === 'green-not-facing') items.push(['bad', `Green isn’t facing you the way “${PLACEMENTS[$('#placement').value].label}” expects (${p.yawOff.toFixed(0)}° off). Hold green toward you, or go back and pick the placement that matches (or “somewhere else”).`]);
  items.push(st.flip ? ['ok', 'The camera app mirrors the picture; tracking un-mirrors it.']
    : m.decision === 'normal' ? ['good', 'Picture is not mirrored.'] : ['ok', 'Mirroring: can\'t tell from two faces — the next steps check it.']);
  verdict($('#holdVerdict'), items);
  if (p.heldRight) $('#toFaces').classList.remove('hidden');
}
$('#toFaces').onclick = () => { show('faces'); drawSwatches(); };

// ---------- 4. colours ----------
function drawSwatches(fit = null) {
  const cov = st.cal ? st.cal.coverage() : [0, 0, 0, 0, 0, 0];
  $('#swatches').innerHTML = COLOUR_NAMES.map((name, k) => {
    const pc = fit && fit.perColour[k];
    const col = pc && pc.mean ? `rgb(${labToRgb(pc.mean).join(',')})` : 'transparent';
    return `<div class="sw"><div class="chipc" style="background:${col}"></div>${name}` +
      `<div class="hint-inline">${pc && pc.accuracy !== null ? (100 * pc.accuracy).toFixed(0) + '%' : cov[k]}</div>` +
      `<div class="bar"><div style="width:${Math.min(100, (100 * cov[k]) / 150)}%"></div></div></div>`;
  }).join('');
}
$('#btnFaces').onclick = () => {
  $('#btnFaces').classList.add('hidden'); $('#btnFacesDone').classList.remove('hidden'); $('#toCheck').classList.add('hidden');
  st.cal.samples = []; st.cal.faceFrames = 0; st.cal.resetTracking();
  verdict($('#facesVerdict'), []);
  let last = 0;
  st.mode = async (img, t) => {
    const r = await st.cal.faces(img, t);
    if (t - last > 150) { last = t; drawSwatches(); }
    if (r.coverage.every((c) => c >= 150) && st.cal.faceFrames > 180) finishFaces();
  };
};
$('#btnFacesDone').onclick = () => finishFaces();
function finishFaces() {
  st.mode = null;
  $('#btnFacesDone').classList.add('hidden'); $('#btnFaces').classList.remove('hidden'); $('#btnFaces').textContent = 'Again';
  const cov = st.cal.coverage();
  const missing = COLOUR_NAMES.filter((_, k) => cov[k] < 40);
  const fit = st.cal.fit();
  st.fit = fit;
  drawSwatches(fit);
  const items = [];
  if (missing.length) items.push(['bad', `Not enough of: ${missing.join(', ')}. Press Again and show those faces longer.`]);
  if (fit.accuracy !== null) items.push([fit.accuracy >= 0.97 ? 'good' : fit.accuracy >= 0.9 ? 'ok' : 'bad',
    `Colours read correctly on frames not used for learning: ${pct(fit.accuracy)}.`]);
  const sepItem = (name, v) => (v === null ? null : [v >= 3 ? 'good' : v >= 2 ? 'ok' : 'bad',
    `${name} apart by <span class="num">${v.toFixed(1)}</span> spreads${v >= 3 ? '.' : v >= 2 ? ' — usually fine; whiter, brighter light separates them more.' : ' — they get confused. Use whiter (5000–6500 K), brighter light and avoid yellow lamps.'}`]);
  for (const it of [sepItem('Red and orange', fit.separation.redOrange), sepItem('White and yellow', fit.separation.whiteYellow), sepItem('Green and blue', fit.separation.greenBlue)]) if (it) items.push(it);
  if (fit.whiteL !== null) items.push(fit.whiteL < 55 ? ['bad', 'The picture is dim — add light (fast turns blur in dim light).'] : fit.whiteL > 97 ? ['ok', 'White is close to overexposed — watch for glare.'] : ['good', 'Brightness is fine.']);
  if (fit.needsFlip) {
    setFlip(!st.flip);
    items.unshift(['ok', 'Your camera app mirrors the picture — corrected. The camera position has to be measured again: hold the cube still once more.']);
    verdict($('#facesVerdict'), items);
    show('hold'); runHold('Mirroring corrected — hold the solved cube still again (white top, green front).');
    return;
  }
  verdict($('#facesVerdict'), items);
  if (!missing.length && (fit.accuracy ?? 0) >= 0.8) $('#toCheck').classList.remove('hidden');
}
$('#toCheck').onclick = () => show('check');

// ---------- 5. move check ----------
$('#btnCheck').onclick = () => {
  $('#btnCheck').disabled = true; $('#toDone').classList.add('hidden'); $('#btnCheckSkip').classList.add('hidden');
  st.fe.colour = st.fit.model;
  st.cam = analysisCam(st.pose.Rwc, st.pose.z0);
  st.fe.cam = st.cam;
  const tr = new LiveTracker(st.fe, st.cam);
  tr.reset(C.solved());
  tr.recording = true;   // keep the readings, so a failed check can be saved for analysis
  // and a short clip of what the camera saw (same clock as the readings)
  st.checkRec = null;
  if (recordingSupported()) {
    const rec = new ClipRecorder({ width: st.cap.aw, height: st.cap.ah, ...st.cap.clipRate() });
    st.checkRec = rec;
    st.cap.onCanvas = (canvas, t) => { if (st.checkRec === rec) rec.add(canvas, t); };
    rec.start().catch(() => { if (st.checkRec === rec) st.checkRec = null; });
  }
  $('#btnCheckSave').classList.add('hidden');
  // "Go" only once the cube is tracked steadily: on the user's first checks the turns were done
  // while the cube was still being found (the first ~1–2 s), so only the first R was ever seen
  let t0 = null, lastText = '', lastChange = 0, steady = 0, steadyT = null, tWait = null, slowSaid = false;
  verdict($('#checkVerdict'), [['ok', 'Hold the cube still — white on top, green in front — while it is found…']]);
  $('#btnCheckDone').classList.remove('hidden');
  $('#btnCheckDone').onclick = () => { if (st.mode) { st.mode = null; finishCheck(tr); } };
  st.mode = async (img, t) => {
    if (t0 === null) {
      if (tWait === null) tWait = t;
      const r = await tr.frame(img, t);
      // steady = tracked with ≥ 8 stickers for 300 ms of camera time (was 8 frames: 130 ms at 60 fps,
      // 400 ms at 20 fps) and at least 4 frames
      if (r.ok && r.obs.nVis >= 8) { steady++; if (steadyT === null) steadyT = t; } else { steady = 0; steadyT = null; }
      if (steady >= 4 && t - steadyT >= 300) {
        t0 = t; lastChange = t;
        verdict($('#checkVerdict'), [['good', 'Found it. <b>Go: R U R\' U\'</b>, then hold still. (Press Done if it doesn’t stop by itself.)']]);
      } else if (t - tWait > 6000 && !slowSaid) {
        slowSaid = true;
        verdict($('#checkVerdict'), [['bad', 'Still looking for the cube — keep it in the picture and still, white on top. More light helps.']]);
      }
      return;
    }
    await tr.frame(img, t);
    const text = tr.movesText();
    if (text !== lastText) { lastText = text; lastChange = t; $('#checkMoves').textContent = text || '—'; }
    const turns = text ? text.split(' ').filter((m) => !/^[xyz]/.test(m)).length : 0;
    // stop 1.5 s after the moves stop changing (at least 2.5 s in), or after 20 s
    if ((turns >= 4 && t - lastChange > 1500 && t - t0 > 2500) || t - t0 > 20000) { st.mode = null; finishCheck(tr); }
  };
};

/** Everything needed to re-run this check offline: the clip and every frame's readings. */
async function keepCheckDebug(tr, got) {
  const rec = st.checkRec;
  st.checkRec = null; st.cap.onCanvas = null;
  let clip = null;
  try { clip = rec ? await rec.stop() : null; } catch { clip = null; }
  const pack = tr.log.map((o) => ({ t: o.t, v: Array.from(o.vis), P: Array.from(o.vis).map((j) => Array.from(o.P ? o.P.slice(j * 6, j * 6 + 6) : [], (x) => +x.toFixed(4))),
    w: Array.from(o.vis).map((j) => +(o.w ? o.w[j] : 0).toFixed(3)),
    e: +(o.pEvent || 0).toFixed(3), a: o.axisP ? o.axisP.map((x) => +x.toFixed(3)) : null, r: +(o.rotP || 0).toFixed(3), t0: o.t0, d: o.pDouble || 0 }));
  const mr = tr.misread();
  st.checkDebug = {
    clip,
    json: {
      kind: 'camera-cube-move-check', when: new Date().toISOString(), id: 'check-' + Date.now(),
      scramble: '', truth: C.parseAlg(CHECK_ALG).map((m) => C.formatMove(m.face, m.amount)), decoded: got,
      misread: mr.eps, tracked: tr.tracked / Math.max(1, tr.frames), inferMs: tr.inferMs / Math.max(1, tr.frames),
      fps: st.cap.fps(), size: [st.cap.aw, st.cap.ah], src: st.cap.settings(), flip: st.flip, placement: $('#placement').value,
      pose: st.pose && { Rwc: st.pose.Rwc, z0: st.pose.z0, agree: st.pose.agree, elevationDeg: st.pose.elevationDeg },
      fovY: st.cam && st.cam.fy ? (2 * Math.atan(st.cap.ah / 2 / st.cam.fy) * 180) / Math.PI : null,
      colour: st.fit && colourModelToJSON(st.fit.model), colourQuality: st.fit && { accuracy: st.fit.accuracy, separation: st.fit.separation },
      clipT0: clip ? clip.t0 : null, obs: pack,
    },
  };
  $('#btnCheckSave').classList.remove('hidden');
}
function saveCheckDebug() {
  const d = st.checkDebug; if (!d) return;
  const stamp = d.json.when.slice(0, 19).replace(/[:T]/g, '-');
  const dl = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); };
  dl(new Blob([JSON.stringify(d.json)], { type: 'application/json' }), `camera-check-${stamp}.json`);
  if (d.clip) setTimeout(() => dl(d.clip.blob, `camera-check-${stamp}.webm`), 300);
}
function finishCheck(tr) {
  $('#btnCheck').disabled = false; $('#btnCheck').textContent = 'Again';
  $('#btnCheckDone').classList.add('hidden');
  const got = tr.movesText().split(' ').filter((m) => m && !/^[xyz]/.test(m)).join(' ');
  keepCheckDebug(tr, got);
  const mr = tr.misread();
  st.check = { decoded: got, pass: got === CHECK_ALG, misread: mr.eps, tracked: tr.tracked / Math.max(1, tr.frames) };
  $('#checkMoves').textContent = got || '—';
  if (got === mirrorAlg(CHECK_ALG)) {
    setFlip(!st.flip);
    verdict($('#checkVerdict'), [['ok', 'That came out as L\' U\' L U — your camera app mirrors the picture. Corrected; please redo the hold and colour steps.']]);
    show('hold'); runHold('Mirroring corrected — hold the solved cube still again (white top, green front).');
    return;
  }
  const items = [];
  if (st.check.pass) items.push(['good', `Decoded exactly: <span class="num">${CHECK_ALG}</span>.`]);
  else items.push(['bad', `Expected <span class="num">${CHECK_ALG}</span>, got <span class="num">${got || 'nothing'}</span>. Try again a bit slower, keep the cube in view, and check the light. If it keeps failing, redo the colour step.`]);
  items.push([st.check.tracked >= 0.9 ? 'good' : 'ok', `Cube tracked in ${pct(st.check.tracked)} of frames; ${mr.eps === null ? '' : `about ${pct(mr.eps)} of sticker reads disagreed with the decoded state.`}`]);
  verdict($('#checkVerdict'), items);
  $('#toDone').classList.toggle('hidden', !st.check.pass);
  $('#btnCheckSkip').classList.toggle('hidden', st.check.pass);   // a cube the tracker can't follow yet is the one to film
}

$('#btnCheckSave').onclick = saveCheckDebug;

// ---------- done / saved ----------
$('#toDone').onclick = () => {
  const s = st.cap.settings();
  const cal = {
    v: 1, device: s.label, width: st.cap.aw, height: st.cap.ah, srcWidth: s.width, srcHeight: s.height, fpsMeasured: st.cap.fps(),
    flip: st.flip, turned: st.cap.turned, placement: $('#placement').value,
    fovY: st.cam.fy ? +((2 * Math.atan(st.cap.ah / 2 / st.cam.fy) * 180) / Math.PI).toFixed(1) : defaultFovY(st.cap.aw, st.cap.ah),
    Rwc: st.pose.Rwc, z0: st.pose.z0,
    colour: st.fit.model,
    quality: { holdAgree: st.pose.agree, colourAccuracy: st.fit.accuracy, separation: st.fit.separation, check: st.check },
  };
  const ok = saveCalibration(cal);
  summary(loadCalibration(), ok);
  show('done');
};
$('#btnCheckSkip').onclick = () => { $('#toDone').onclick(); setMode('train'); };
function summary(cal, saved = true) {
  if (!cal) { verdict($('#doneSummary'), [['bad', 'Not saved (browser storage unavailable).']]); return; }
  const q = cal.quality || {};
  verdict($('#doneSummary'), [
    [saved ? 'good' : 'bad', `${saved ? 'Saved' : 'Not saved'} ${cal.savedAt ? new Date(cal.savedAt).toLocaleString() : ''} · ${cal.device || 'camera'} · ${cal.srcWidth}×${cal.srcHeight} @ ${cal.fpsMeasured ? cal.fpsMeasured.toFixed(0) : '?'} fps${cal.flip ? ' · un-mirrored' : ''}`],
    ['good', `Camera about <span class="num">${(cal.z0 * 1.87).toFixed(0)} cm</span> from the cube · colours ${q.colourAccuracy ? pct(q.colourAccuracy) : '?'} on held-out frames · move check ${q.check && q.check.pass ? 'passed' : 'not passed'}`],
  ]);
}
$('#btnRedo').onclick = () => { clearCalibration(); show('camera'); };
$('#btnGoLive').onclick = () => setMode('live');

// ---------- Live / Setup modes ----------
function setMode(mode) {
  st.mode = null;
  document.querySelectorAll('#modeTabs .tab-btn[data-mode]').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  $('#livePanel').classList.toggle('hidden', mode !== 'live');
  $('#replayPanel').classList.toggle('hidden', mode !== 'replays');
  $('#trainPanel').classList.toggle('hidden', mode !== 'train');
  if (mode !== 'train' && st.drills && st.drills.rec) $('#btnDrill').click();   // leaving mid-recording saves it
  if (mode !== 'train' && st.smart && st.smart.session && !st.smart.busy) $('#btnSmGo').click();
  $('#setupPanel').classList.toggle('hidden', mode !== 'setup');
  if (mode !== 'replays') { $('#stage').classList.remove('replaying'); $('#rpVideo').pause(); }
  else { st.replay.refreshList(); if (st.replay.cur && st.replay.cur.clip) $('#stage').classList.add('replaying'); }
  if (mode === 'live') st.live.resume();
  if (mode !== 'live') $('#frameWarn').classList.add('hidden');
  st.viewMode = mode;
}
document.querySelectorAll('#modeTabs .tab-btn[data-mode]').forEach((b) => { b.onclick = () => setMode(b.dataset.mode); });

// ---------- start ----------
$('#introSpot').innerHTML = drawing(ROUND1[0]).replace('0 0 100 100', '20 32 66 66');
listDevices();
initLive(st);
initReplay(st);
initLabels();
initDrills(st);
initSmart(st);
const saved = loadCalibration();
if (saved && saved.turned) { $('#turned').checked = true; st.cap.setTurned(true); }
if (saved) { summary(saved); show('done'); } else show('camera');
const hashReplay = (location.hash.match(/^#replay=(.+)$/) || [])[1];
if (hashReplay) { setMode('replays'); st.replay.open(decodeURIComponent(hashReplay)); }
else setMode('live');
if (noCard()) { $('#gpuNote').hidden = false; $('#gpuNote').textContent = cardAdvice(); }
makeRoom(() => !!st.cap.stream || !!st.cap.usb);
window.__ready = true;
