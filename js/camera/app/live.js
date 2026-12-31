// Camera Cube live view (camera.html, Live mode): tracking from a solved cube, 3D cube in your
// grip, move list, TPS, confidence, scramble guidance, and the timer with solve phases
// (free → scrambling → ready → [inspection] → solving → done). Solves go to the 3×3 session.

import * as C from '../cube/cube.js';
import { FrontEndB } from '../track/frontB.js';
import { BeamDecoder } from '../decode/beam.js';
import { Capture } from './capture.js';
import { LiveTracker, SOLVE_TRACKING } from './tracker.js';
import { ScrambleGuide } from './guide.js';
import { loadCalibration, saveCalibration, cameraFrom } from './store.js';
import { QuickStart, ColourLearner, withSaved } from './quick.js';
import { CameraModel } from '../track/camera.js';
import { USB_PREFIX } from './phonecam.js';
import { newScramble, preload as preloadScrambles } from '../../scramble.js';
import { createPlayer } from '../../vendor.js';
import { mergeQuarterTurns, writeMove } from '../recon/moves.js';
import { SolveTimer } from './solvetimer.js';
import { fmtClock } from '../../state.js';
import { say, awake } from '../../phone.js';
import { addCameraSolve, updateCameraSolve } from './sessions.js';
import { refineInWorker, buildReconstruction, movesDiffer, slimObs } from './reconstruct.js';
import { ClipRecorder, recordingSupported } from './recorder.js';
import { LiveCubeView, webgl2Available } from './cube3d.js';
import { reportStats, renderReport } from './livereport.js';
import { modelUrl } from './model.js';
import { colourModelToJSON } from '../track/colour.js';
import { frameClass, FramingMonitor, CoverageMonitor, facesInView } from './framing.js';
import { solvedAt, turnedEarly } from '../decode/refine.js';

const EARLY_TURN = 'face turn during inspection (WCA: +2)';

// written moves: quarter turns done in one motion become half turns (R R → R2; R R' stays)
const written = (moves) => mergeQuarterTurns(moves.map((m) => ({ face: m.face, amount: m.amount, t0: m.t0 ?? m.t, t1: m.t })));

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const verdict = (el, items) => { el.innerHTML = items.map(([cls, html]) => `<div class="v ${cls}">${html}</div>`).join(''); };

export function initLive(st) {
  const lv = { tracker: null, guide: null, phase: 'off', player: null, lastUi: 0, lastCube: '', solvedChk: [], t0: null };
  st.live = lv;
  // One canvas hook feeds both recorders (the bug report's and the solve's replay clip). They used to
  // replace each other's hook, so a bug report lost its video from the moment a solve started (5 of the
  // 6 reports of 12 Dec 2026 have no video of the solve).
  const sink = (canvas, t) => { if (lv.dbg && lv.dbg.rec) lv.dbg.rec.add(canvas, t); if (lv.rec) lv.rec.add(canvas, t); };
  const hook = () => { st.cap.onCanvas = lv.rec || (lv.dbg && lv.dbg.rec) ? sink : null; };
  // one clock for key events, camera frames and the display (all on the performance.now() timeline);
  // replaceable so tests can run the timer on rendered frames' time
  lv.now = () => performance.now();
  const setPhase = (p) => {
    lv.phase = p;
    $('#btnScrambledOk').classList.toggle('hidden', p !== 'scrambling');
    const names = { off: 'Off', finding: 'Finding your cube', free: 'Tracking', scrambling: 'Scrambling', ready: 'Scrambled — ready', inspection: 'Inspection', solving: 'Solving', done: 'Done' };
    $('#phasePill').textContent = names[p] || p;
    $('#phasePill').className = 'pill ' + (p === 'ready' || p === 'done' ? 'good' : p === 'scrambling' || p === 'inspection' ? 'warn' : p === 'solving' ? 'good' : '');
  };

  // ---------------- start: camera on, hold the solved cube still for a second, go ----------------
  const say = (t) => { $('#holdSay').textContent = t; };
  async function listCameras(pick = null) {
    let devs = []; try { devs = await st.cap.devices(); } catch { /* the default camera then */ }
    const saved = loadCalibration(), i = devs.findIndex((d) => d.label === (pick || (saved && saved.device))), best = i >= 0 ? i : Capture.preferred(devs);
    $('#liveDevice').innerHTML = devs.map((d, k) => `<option value="${esc(d.deviceId)}"${k === best ? ' selected' : ''}>${esc(d.label)}</option>`).join('') || '<option value="">Default camera</option>';
    return devs;
  }
  /** off: the introduction; hold: finding the cube; on: tracking */
  function show(how) {
    $('#livePanel').dataset.on = how; $('#holdNote').classList.toggle('hidden', how !== 'hold');
    $('#btnLiveStop').classList.toggle('hidden', how === 'off'); $('#btnLiveAgain').classList.toggle('hidden', how !== 'on');
    $('#btnLiveStart').disabled = how !== 'off';
  }

  async function start() {
    if ($('#livePanel').dataset.on !== 'off') return;
    show('hold'); $('#holdNote').classList.add('hidden'); verdict($('#liveMsg'), []);
    try {
      const saved = loadCalibration();
      if (!st.cap.stream) {
        const usb = $('#liveDevice').value.startsWith(USB_PREFIX);
        verdict($('#liveMsg'), [['ok', usb ? 'Starting the phone’s camera… (2–5 seconds)' : 'Starting the camera…']]);
        lv.camWait = setTimeout(() => usb || verdict($('#liveMsg'), [['ok', 'Waiting for the browser: look for a camera prompt next to the address bar and choose Allow.']]), 2000);
        const name = $('#liveDevice').selectedOptions[0]?.textContent;
        await st.cap.open($('#liveDevice').value || undefined, { like: saved && saved.device === name ? saved : null });
        clearTimeout(lv.camWait);
        $('#camEmpty').classList.add('hidden'); $('#camEmpty').classList.remove('over');
      }
      const s = st.cap.settings(); listCameras(s.label);
      $('#stage').style.aspectRatio = `${s.width} / ${s.height}`;
      // what an earlier start or Setup found out, if it was this camera with this picture
      lv.saved = saved && saved.device === s.label && Math.abs(s.width / s.height - saved.srcWidth / saved.srcHeight) <= 0.02 ? saved : null;
      st.flip = !!(lv.saved && lv.saved.flip);
      st.cap.start(st.onFrame, { maxWidth: lv.saved ? lv.saved.width : 960, flip: st.flip, ...(lv.saved ? { turned: !!lv.saved.turned } : {}), more: () => st.mode === frame && lv.tracker.ready() });
      if (!st.fe) { verdict($('#liveMsg'), [['ok', 'Loading…']]); st.fe = new FrontEndB(CameraModel.fromFov(st.cap.aw, st.cap.ah, 44, [1, 0, 0, 0, 1, 0, 0, 0, 1], [0, 0, 20]), null, { modelUrl: await modelUrl() }); st.ep = await st.fe.init(); }
      preloadScrambles();
      findCube();
      // the camera may be a phone app that isn't connected right now (a still placeholder)
      setTimeout(() => {
        if (st.mode && st.cap.frozen()) verdict($('#liveMsg'), [['bad', `“${esc(st.cap.settings().label || 'The camera')}” keeps sending the same still picture. Its phone app probably isn’t running or connected: start it, or press Stop and choose another camera.`]]);
      }, 2600);
    } catch (e) {
      if (e.name === 'AbortError') return;   // Stop was pressed while it started
      clearTimeout(lv.camWait); st.cap.close(); $('#video').srcObject = null; $('#camEmpty').classList.remove('hidden'); show('off');
      verdict($('#liveMsg'), [['bad', e.name === 'PhoneError' ? e.message : e.name === 'NotAllowedError'
        ? 'The browser didn’t allow the camera. Press the icon at the left of the address bar, allow the camera there, then press Start again.'
        : e.name === 'NotReadableError' ? 'The camera is busy: another app or browser tab is using it (close that one), or the phone app isn’t connected. Then press Start again.'
        : e.name === 'NotFoundError' ? 'No camera found. Plug one in, or connect your phone with a USB cable, then press Start again.'
        : `The camera didn’t start: ${esc(e.message)}`]]);
    }
  }
  function stop() {
    if (['inspection', 'solving'].includes(lv.phase) || (lv.phase === 'done' && !lv.finished)) return;   // not in the middle of a solve
    if (lv.dbg) toggleDebug();   // saves the bug report
    clearTimeout(lv.camWait); st.mode = null; st.cap.close(); $('#video').srcObject = null; lv.tracker = null; lv.guide = null; lv.quick = null;
    $('#camEmpty').classList.remove('hidden', 'over'); $('#camEmpty').textContent = 'Camera off'; $('#frameWarn').classList.add('hidden');
    show('off'); setPhase('off'); verdict($('#liveMsg'), []);
  }

  /** the solved cube, held still: gives the camera's place, mirroring and colours (quick.js) */
  function findCube() {
    if (['inspection', 'solving'].includes(lv.phase) || (lv.phase === 'done' && !lv.finished)) return;
    lv.quick = new QuickStart(st.fe, st.cap.aw, st.cap.ah, { mirrorKnown: !!lv.saved }); lv.quickT = null; lv.lostT = null; st.mode = hold; setPhase('finding');
    show('hold'); $('#holdBarLive').style.width = '0'; say('Hold the solved cube still'); verdict($('#liveMsg'), []);
  }
  const HOLD = {
    find: 'Hold the solved cube still, white on top, green toward you', still: 'Keep it still…', white: 'White goes on top, green toward you',
    third: 'Tilt it a little, so that the camera sees three sides', solved: 'This only works with a solved cube. Is it solved?',
  };
  async function hold(img, t) {
    const q = lv.quick, r = await q.frame(img, t);
    if (st.mode !== hold || lv.quick !== q) return;
    if (lv.quickT === null) lv.quickT = t;
    if (r.flip) { st.flip = !st.flip; st.cap.setFlip(st.flip); }
    if (r.say) say(r.say === 'find' && t - lv.quickT > 6000 ? 'No cube found yet. Bring it closer, or turn on a light' : HOLD[r.say]);
    $('#holdBarLive').style.width = `${Math.round(100 * r.share)}%`;
    $('#btnTurnPicture').classList.toggle('hidden', !(r.say === 'white' && r.upsideDown));
    if (r.done) {
      const s = st.cap.settings(), old = lv.saved, p = old ? withSaved(old, q.pose) : { ...q.pose, moved: true };
      const cal = old && !old.quick ? { ...old, Rwc: p.Rwc, z0: p.z0, flip: st.flip } : {
        v: 1, quick: true, device: s.label, width: st.cap.aw, height: st.cap.ah, srcWidth: s.width, srcHeight: s.height, fpsMeasured: st.cap.fps(), flip: st.flip, turned: st.cap.turned,
        placement: 'other', fovY: q.fovY, Rwc: p.Rwc, z0: p.z0, colour: q.colour(), quality: { holdAgree: q.pose.agree } };
      saveCalibration(cal); lv.saved = cal; track(cal, true);
    } else if (lv.saved && t - lv.quickT > 4000 && !q.looks.length) track(lv.saved, false);   // not held up to be found: as last time then
  }

  /** go: the camera is where cal says; sure: the solved cube was just seen */
  function track(cal, sure) {
    const cam = cameraFrom(cal), box = st.fe.box && { ...st.fe.box };
    st.fe.cam = cam; st.fe.colour = cal.colour; lv.cal = cal;
    lv.tracker = new LiveTracker(st.fe, cam, { acquireRuns: acquireRuns() });
    lv.framing = new FramingMonitor(); lv.coverage = new CoverageMonitor();
    lv.learn = cal.quick && !cal.sixColours ? new ColourLearner() : null; lv.lastUi = lv.learnT = 0;
    show('on'); reset();
    if (sure) { st.fe.box = box; lv.solvedChk = null; verdict($('#liveMsg'), [['good', 'Got it. Turn away, or press New scramble.']]); }
    // the cube as you hold it, every frame (WebGL2); the plain player only where that isn't available
    if (!lv.view3d && !lv.player && webgl2Available()) {
      let view = 'you';
      try { view = localStorage.getItem('cubelab.camera.view3d') || 'you'; } catch { /* ignore */ }
      lv.view3d = new LiveCubeView($('#liveCube3d'), { view, cam });
      $('#liveCube3d').classList.remove('hidden'); $('#cubeViewToggle').classList.remove('hidden'); $('#liveCube').classList.add('hidden');
      const mark = () => $('#cubeViewToggle').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.view === lv.view3d.view));
      mark();
      $('#cubeViewToggle').addEventListener('click', (e) => {
        const v = e.target.closest('button')?.dataset.view; if (!v) return;
        lv.view3d.view = v; mark();
        try { localStorage.setItem('cubelab.camera.view3d', v); } catch { /* ignore */ }
      });
    }
    if (lv.view3d) { lv.view3d.cam = cam; lv.view3d.reset(null); } else if (!lv.player) lv.player = createPlayer($('#liveCube'), { background: 'none', 'control-panel': 'none' });
    st.mode = frame;
  }

  /** Tracking always starts from a solved cube (any grip). */
  function reset() {
    lv.tracker.reset(C.solved());   // (a fresh decoder: no plan prior)
    if (lv.view3d) lv.view3d.reset(null);
    lv.guide = null; lv.g = null; lv.solvedChk = []; lv.solvedChkT = null; lv.t0 = null; lv.vouched = false;
    $('#scrMoves').textContent = '—'; $('#scrFix').textContent = '';
    setPhase('free');
    verdict($('#liveMsg'), [['ok', 'Tracking from a solved cube. Hold it in view.']]);
  }

  function frame(img, t) {
    const fStart = performance.now(); return lv.tracker.frame(img, t, (r) => tracked(r, img, t, fStart));
  }
  /** what the page does with a tracked picture (before the next one is decoded) */
  function tracked({ obs, ok, nCorr, rms }, img, t, fStart) {
    const tr = lv.tracker;
    // camera frames during the solve: rate and the longest stall (a phone app over Wi-Fi can stop
    // sending for over a second; turns inside a stall are only filled in from the frames around it)
    if (lv.phase === 'solving' && lv.cam) {
      const c = lv.cam;
      if (c.last !== null && t - c.last > c.gap) { c.gap = t - c.last; c.gapAt = c.last; }
      if (c.t0 === null) c.t0 = t;
      c.last = t; c.n++;
    }
    lv.trMs = performance.now() - fStart;
    if (lv.dbg) logDebugFrame(t, obs, ok, nCorr, rms);
    // is the cube well placed in the picture? (a warning on the video when it isn't)
    if (lv.framing) {
      // framing problems first; else: does the camera see more than one face?
      const fmsg = lv.framing.push(t, ok ? frameClass(st.fe.prevPose, st.fe.cam, img.width, img.height) : null);
      const cmsg = lv.coverage ? lv.coverage.push(t, ok ? facesInView(obs.w) : null) : null;
      const msg = fmsg || cmsg;
      if (msg !== lv.framingMsg) { lv.framingMsg = msg; $('#frameWarn').textContent = msg || ''; $('#frameWarn').classList.toggle('hidden', !msg); }
    }
    if (lv.view3d) { const b = tr.dec.best(); lv.view3d.update({ state: b.s, node: b.hist, S: obs.S, Rw: obs.Rw, ok, rotated: !!obs.rotated, nCorr, rms, size: st.fe.box ? st.fe.box.size : 0, t }); }
    // the first second of tracked frames (≥ 10 of them): does it really look solved? (tracking assumes it)
    if (lv.solvedChk !== null && obs.nVis > 6) {
      const s = tr.state();
      let n = 0, ok = 0;
      for (const j of obs.vis) { let b = 0; for (let c = 1; c < 6; c++) if (obs.L[j * 6 + c] > obs.L[j * 6 + b]) b = c; n++; if (b === s[j]) ok++; }
      lv.solvedChk.push(ok / n);
      if (lv.solvedChkT == null) lv.solvedChkT = t;
      if (lv.solvedChk.length >= 10 && t - lv.solvedChkT >= 1000) {
        const m = lv.solvedChk.sort((a, b) => a - b)[lv.solvedChk.length >> 1];
        verdict($('#liveMsg'), m >= 0.7 ? [['good', 'Cube recognised. Turn away — or press New scramble.']]
          : [['bad', `Only ${(100 * m).toFixed(0)}% of sticker reads fit a solved cube. Tracking assumes the cube starts solved: solve it, then press “The cube is solved: start over”.`]]);
        lv.solvedChk = null;
      }
    }
    if (lv.timer) {
      lv.timer.poll(t);
      // after the stop: keep tracking ~1 s (post-roll), then finish the solve
      if (lv.phase === 'done' && !lv.finished && t >= lv.timer.stopT + 1000) finishSolve();
    }
    if (lv.guide && !lv.vouched && (lv.phase === 'scrambling' || lv.phase === 'ready')) {
      const best = tr.dec.best();
      const phys = BeamDecoder.path(best.hist).filter((n) => !C.isRotation(n.face)).map((n) => ({ face: n.face, amount: n.amount }));
      const wasOff = lv.g && lv.g.off;
      lv.g = lv.guide.update(best.s, phys.slice(lv.guideFrom));
      // off the scramble's path for 0.5 s of camera time: let the colours re-sync it to a nearby
      // scramble state, then again every 250 ms while it stays off (was 30 / 15 frames)
      if (!lv.g.off) { lv.offSince = null; lv.lastResync = null; }
      else if (lv.offSince == null) lv.offSince = t;
      if (lv.g.off && t - lv.offSince >= 500 && (lv.lastResync == null || t - lv.lastResync >= 250) && lv.phase === 'scrambling') {
        lv.lastResync = t;
        if (lv.guide.resync(tr.dec)) lv.injectedAt = t;
      }
      // back on the path right after a re-sync offer (not through a turn you made): say so
      if (wasOff && !lv.g.off && lv.injectedAt && t - lv.injectedAt <= 330) {
        lv.resyncs = (lv.resyncs || 0) + 1;
        verdict($('#liveMsg'), [['ok', `Tracking had lost the scramble and re-synced from the colours (${lv.resyncs}×). If the guide looks wrong, trust your cube — or press “I scrambled it correctly”.`]]);
      }
    }
    if (lv.learn && ok && (lv.phase === 'free' || lv.phase === 'scrambling') && Math.abs(t - (lv.learnT || 0)) > 30) learnColours(tr, obs, t);
    if (Math.abs(t - lv.lastUi) > 120) { lv.lastUi = t; render(t); }
    lv.frameMs = performance.now() - fStart;   // this frame's whole time in the page (logged with the next one)
  }

  /** after a quick start: the other sides' colours, as they come by. Used from the next time tracking starts over. */
  function learnColours(tr, obs, t) {
    lv.learnT = t; const h = tr.dec.hyps; if (h.length > 1 && h[1].score > -4) return;   // only while the tracker is sure
    lv.learn.push(st.fe.lastLabs, obs, tr.state());
    if (!lv.learn.ready()) return;
    lv.cal = { ...lv.cal, colour: lv.learn.model(), sixColours: true }; lv.learn = null; st.fe.colour = lv.cal.colour; saveCalibration(lv.cal); lv.saved = lv.cal;
  }

  function render(t) {
    const tr = lv.tracker, dec = tr.dec;
    const best = dec.best();
    const all = tr.moves();
    const w = written(all), wConf = written(tr.moves({ confirmed: true }));
    const turns = w.filter((m) => !C.isRotation(m.face));
    // move list: confirmed solid, provisional faded
    const shown = w.slice(-60), off = w.length - shown.length;
    $('#moveList').innerHTML = shown.map((m, i) => `<span class="${i + off < wConf.length ? 'cf' : 'pv'}">${writeMove(m)}</span>`).join(' ') || '<span class="pv">—</span>';
    let tps = '';
    if (turns.length >= 2) { const dt = (turns[turns.length - 1].t1 - turns[0].t0) / 1000; if (dt > 0.3) tps = ` · ${(turns.length / dt).toFixed(2)} TPS`; }
    $('#moveStats').textContent = `${turns.length} turns${tps}`;
    // confidence: how far ahead the best state is of the next-best one, and the misread rate
    const margin = dec.hyps.length > 1 ? -dec.hyps[1].score : 99;
    const mr = tr.misread();
    const recentTracked = tr.lastObs && tr.lastObs.nVis > 0;
    const level = !recentTracked ? 'lost' : margin > 8 ? 'high' : margin > 3 ? 'medium' : 'low';
    $('#confPill').textContent = { high: 'Reads it clearly', medium: 'Reads it fairly well', low: 'Not sure', lost: 'Can’t see the cube' }[level];
    $('#confPill').title = mr.recentEps !== null ? `${(100 * mr.recentEps).toFixed(0)}% of the stickers read differently from the cube it follows` : '';
    $('#confPill').className = 'pill ' + (level === 'high' ? 'good' : level === 'medium' ? 'warn' : 'bad');
    // 3D cube in your grip: the start grip, then everything you did (rotations included)
    const cube = [C.ROTATIONS[best.start].alg, all.map((m) => C.formatMove(m.face, m.amount)).join(' ')].filter(Boolean).join(' ');
    if (lv.player && cube !== lv.lastCube) { lv.lastCube = cube; lv.player.setAttribute('experimental-setup-alg', cube); lv.player.setAttribute('alg', ''); }
    // live solve report while solving (built from the live track, "now" as the stop)
    if ((lv.phase === 'solving' || (lv.phase === 'done' && !lv.finished)) && lv.attempt && lv.attempt.start && !lv.reportBusy) {
      const tm = lv.timer, stopT = lv.phase === 'done' ? tm.stopT : t;
      lv.reportBusy = true;
      buildReconstruction({ path: BeamDecoder.path(best.hist), startIdx: best.start, start: lv.attempt.start, scramble: lv.attempt.scramble, startT: tm.startT, stopT })
        .then((rec) => { $('#liveReport').classList.remove('hidden'); renderReport($('#liveReport'), reportStats(rec, stopT - tm.startT, { live: lv.phase === 'solving' }), { live: lv.phase === 'solving', note: 'live — may still change' }); })
        .catch(() => { /* a half-built step table mid-solve: try again next tick */ })
        .finally(() => { lv.reportBusy = false; });
    }
    // scramble guidance (physical turn names: U = up, F = toward you)
    if (lv.guide && lv.g && !lv.vouched && (lv.phase === 'scrambling' || lv.phase === 'ready')) {
      const g = lv.g;
      $('#scrMoves').innerHTML = lv.guide.moves.map((m, i) =>
        `<span class="${i < g.k ? 'done' : i === g.k && !g.off ? (g.half ? 'next half' : 'next') : ''}">${C.formatMove(m.face, m.amount)}</span>`).join(' ');
      $('#scrFix').innerHTML = g.off ? `Off the scramble — undo with <b class="mono">${g.correction}</b>${g.strayCount > 6 ? ' (or solve and start a new scramble)' : ''}`
        : g.holdHint && g.k < g.n ? 'Hold it white on top, green in front — the scramble assumes that.' : '';
      if (g.done && lv.phase !== 'ready') { setPhase('ready'); lv.tracker.dec.clearPlan(); verdict($('#liveMsg'), [['good', say('Scrambled correctly — hold space to start.', 'Scrambled correctly — hold the timer to start.')]]); }
      else if (!g.done && lv.phase === 'ready') setPhase('scrambling');
    }
  }

  /** next: the one that comes by itself after a solve that ended solved; what the solve gave stays on screen */
  async function scramble({ next = false } = {}) {
    if (!lv.tracker || st.mode !== frame) return;
    if (['inspection', 'solving'].includes(lv.phase)) return;
    const s = lv.tracker.state();
    if (C.sameUpToRotation(s, C.solved()) === null) {
      if (next) return;
      verdict($('#liveMsg'), [['bad', 'The tracked cube isn’t solved. Solve it first — or, if it is solved, press “The cube is solved: start over”.']]);
      return;
    }
    $('#btnScramble').disabled = true;
    try {
      const { alg } = await newScramble('333');
      if (next && (lv.phase !== 'done' || !lv.tracker || st.mode !== frame)) return;   // you were quicker
      lv.guide = new ScrambleGuide(alg); lv.g = null; lv.offSince = null; lv.lastResync = null; lv.resyncs = 0; lv.injectedAt = null; lv.vouched = false;
      lv.tracker.dec.setPlan(lv.guide.planKeys);
      lv.guideFrom = BeamDecoder.path(lv.tracker.dec.best().hist).filter((n) => !C.isRotation(n.face)).length;
      setPhase('scrambling');
      if (next) $('#timerHint').textContent = 'scramble for the next one'; else verdict($('#liveMsg'), [['ok', 'Scramble with white on top and green in front. The highlighted move is next.']]);
    } finally { $('#btnScramble').disabled = false; }
  }

  /** You vouch for the scramble: tracking restarts from the scrambled state (any grip). The
   *  solve is tracked from there either way, so the guidance never has to be perfect. */
  function scrambledOk() {
    if (!lv.guide) return;
    lv.tracker.reset(C.applyAlg(C.solved(), lv.guide.scramble));
    if (lv.view3d) lv.view3d.reset(lv.tracker.state());
    lv.solvedChk = null;
    lv.guide.k = lv.guide.moves.length; lv.guide.matchAt = 0; lv.guideFrom = 0;
    lv.g = null; lv.offSince = null; lv.lastResync = null; lv.injectedAt = null;
    lv.vouched = true;   // you vouched for it: the guide stops second-guessing until the next scramble
    $('#scrMoves').innerHTML = lv.guide.moves.map((m) => `<span class="done">${C.formatMove(m.face, m.amount)}</span>`).join(' ');
    $('#scrFix').textContent = '';
    setPhase('ready');
    verdict($('#liveMsg'), [['good', say('Tracking from the scrambled state — hold space to start.', 'Tracking from the scrambled state — hold the timer to start.')]]);
  }

  // ---------------- timer + solve ----------------
  const TIMER_CLS = { holding: 'holding', armed: 'armed', inspection: 'insp' };
  function timerChange(phase, t) {
    const el = $('#timerTime');
    el.className = 't mono ' + (TIMER_CLS[phase] || '');
    if (phase === 'holding') {
      if (!lv.attempt) beginAttempt(t);
      el.textContent = '0.00'; $('#timerHint').textContent = 'keep holding…';
    } else if (phase === 'armed') $('#timerHint').textContent = 'release to start';
    else if (phase === 'idle') { endAttempt(); $('#timerHint').textContent = say('hold space to start (any key stops)', 'hold here, let go to start (a tap stops)'); }
    else if (phase === 'inspection') { trackFromScramble(); lv.tracker.inspecting = true; setPhase('inspection'); $('#timerHint').textContent = say('inspect — hold space and release to start', 'inspect — hold here, let go to start'); tickLoop(); }
    else if (phase === 'solving') {
      trackFromScramble(); lv.tracker.inspecting = false; setPhase('solving'); lv.solveT0 = t; lv.cam = { n: 0, t0: null, last: null, gap: 0, gapAt: null };
      $('#timerHint').textContent = say('any key stops', 'tap to stop'); tickLoop();
    } else if (phase === 'done') {
      setPhase('done'); lv.finished = false;
      el.textContent = fmtClock(lv.timer.ms());
      $('#timerHint').textContent = 'finishing…';
    }
  }
  function tickLoop() {
    const step = () => {
      const tm = lv.timer;
      if (!tm || (tm.phase !== 'solving' && tm.phase !== 'inspection')) return;
      const now = lv.now();
      tm.poll(now);
      $('#timerTime').textContent = tm.phase === 'inspection' ? String(Math.max(0, Math.ceil((15000 - tm.elapsed(now)) / 1000))) : fmtClock(tm.elapsed(now));
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  const holdLoop = () => { const tm = lv.timer; if (tm && (tm.phase === 'holding')) { tm.poll(lv.now()); requestAnimationFrame(holdLoop); } };

  /** Space pressed for a new attempt (nothing is changed yet: a short tap or Escape cancels). */
  function beginAttempt(t) {
    lv.attempt = { scramble: lv.guide ? lv.guide.scramble : '', wasPhase: lv.phase, flags: [], tracking: false };
    if (!lv.guide) lv.attempt.flags.push('no scramble — tracked from the cube as it was');
    else if (lv.phase !== 'ready') lv.attempt.flags.push('started before the scramble was confirmed');
    startClip();   // the clip starts at the key press, so it shows the cube before the start
    holdLoop();
  }
  /** Inspection or the solve has begun: track it from the known scrambled state (any grip), exactly
   *  as in the held-out evaluation — not from whatever the scramble guidance believed. */
  function trackFromScramble() {
    const a = lv.attempt;
    if (!a || a.tracking) return;
    const tr = lv.tracker;
    a.start = a.scramble ? C.applyAlg(C.solved(), a.scramble) : tr.state();
    tr.reset(a.start, SOLVE_TRACKING);   // solves are made of triggers and algs; scrambles aren't
    tr.recording = true;
    a.tracking = true;
    if (!lv.rec) startClip();
    lv.solvedChk = null;
  }
  function endAttempt() {   // cancelled before the solve started
    if (!lv.attempt || lv.phase === 'solving' || lv.phase === 'done') return;
    const restore = lv.attempt.tracking;   // cancelled during inspection: tracking already restarted
    lv.tracker.recording = false; lv.tracker.inspecting = false;
    if (lv.rec) { lv.rec.cancel(); lv.rec = null; hook(); }
    lv.attempt = null;
    setPhase(lv.guide ? (restore ? 'ready' : lv.phase === 'inspection' ? 'ready' : lv.phase) : 'free');
  }

  /** the moves as read live, whole-cube turns and all, for the pass after the solve */
  function readLive(tr) { const b = tr.dec.best(); return { startIdx: b.start, path: BeamDecoder.path(b.hist).map((n) => ({ face: n.face, amount: n.amount, t: n.t, t0: n.t0 })) }; }

  function finishSolve() {
    lv.finished = true;
    const tr = lv.tracker, tm = lv.timer, a = lv.attempt || { flags: [], scramble: '' };
    tr.recording = false;
    // the reading ends where the cube was solved: turns read after that are your hands putting it down (decode/refine.js)
    const mr = tr.misread(), read = readLive(tr), till = a.start ? solvedAt(read, a.start, tr.log, mr.scale) : 0;
    const all = till ? tr.movesOf(read.path.slice(0, till)) : tr.moves();
    const insp = written(all.filter((m) => m.t < tm.startT));
    const solve = written(all.filter((m) => m.t >= tm.startT && m.t <= tm.stopT + 150));
    const turns = solve.filter((m) => !C.isRotation(m.face)).length;
    const ms = tm.ms();
    const solvedNow = C.sameUpToRotation(tr.state(), C.solved()) !== null, endSolved = till > 0 || solvedNow;
    const flags = [...a.flags, ...tm.flags];
    if (tm.inspection && a.start && turnedEarly(tr.log, read, a.start, tm.startT, mr.scale)) flags.push(EARLY_TURN);
    if (!endSolved) flags.push('review: the tracked cube is not solved at the stop');
    if (till && read.path.slice(till).some((n) => !C.isRotation(n.face) && n.t <= tm.stopT)) flags.push('a turn read after the cube was solved was left out: it was hardly seen');
    const rel = (m) => ({ m: writeMove(m), t: Math.round(m.t0 - tm.startT), t1: Math.round(m.t1 - tm.startT) });
    const camera = {
      v: 1, live: solve.map(rel), inspection: insp.map(rel), startIdx: tr.dec.best().start, stm: turns, tps: ms ? +(turns / (ms / 1000)).toFixed(2) : null,
      endSolved, flags, tracked: +(tr.tracked / Math.max(1, tr.frames)).toFixed(3), misread: mr.eps === null ? null : +mr.eps.toFixed(3),
      ...(lv.cam && lv.cam.n > 1 ? { fps: +((lv.cam.n - 1) / ((lv.cam.last - lv.cam.t0) / 1000)).toFixed(1), maxGapMs: Math.round(lv.cam.gap) } : {}),
    };
    const saved = addCameraSolve({ ms, scr: a.scramble, camera });
    lv.lastSolve = { ms, scramble: a.scramble, camera, obs: tr.log, start: a.start, scale: mr.scale, read, startT: tm.startT, stopT: tm.stopT, inspected: tm.inspection, id: saved && saved.id };
    tr.log = [];
    // the tracked cube goes on from solved, not from what was read while it was put down: the next scramble starts there
    if (endSolved && !solvedNow) { const box = st.fe.box && { ...st.fe.box }; tr.reset(C.solved()); st.fe.box = box; if (lv.view3d) lv.view3d.reset(null); }
    saveClip(lv.lastSolve);
    refineLast(lv.lastSolve);
    lv.attempt = null; lv.guide = null; lv.g = null; lv.vouched = false;
    $('#scrMoves').textContent = '—'; $('#scrFix').textContent = '';
    $('#timerHint').textContent = endSolved ? '' : 'solve the cube, then press New scramble';
    const items = [[endSolved ? 'good' : 'bad',
      `<span class="num">${fmtClock(ms)}</span> · ${turns} turns · ${camera.tps ?? '—'} TPS · ${endSolved ? 'ends solved ✓' : 'tracked cube not solved at the stop — marked for review'}`]];
    if (flags.length) items.push(['ok', flags.filter((f) => !f.startsWith('review')).join(' · ') || 'flagged for review']);
    // the camera itself as the limit: a stall or a low frame rate hides turns no tracker can see
    if (camera.maxGapMs > 300 || (camera.fps && camera.fps < 15)) {
      const at = lv.cam.gapAt !== null ? ` at ${((lv.cam.gapAt - tm.startT) / 1000).toFixed(1)} s` : '';
      items.push(['bad', `The camera ${camera.maxGapMs > 300 ? `stopped sending for ${(camera.maxGapMs / 1000).toFixed(1)} s${at}` : 'was slow'} (${camera.fps} fps over the solve). Turns in a stall are filled in from the frames on both sides — up to 4 of them; more than that can't be recovered. A USB camera, or the phone app on USB, avoids stalls.`]);
    }
    items.push([saved ? 'good' : 'bad', saved ? 'Saved to your 3×3 session (marked with a small camera in the timer’s list).' : 'Could not save (browser storage unavailable).']);
    verdict($('#liveMsg'), items);
    if (endSolved && lv.autoNext !== false) setTimeout(() => { if (lv.phase === 'done' && lv.finished) scramble({ next: true }); }, 1500);
  }

  // ---------------- clip recording (WebCodecs; the analysed frames, exact timestamps) ----------------
  // ---------------- bug-report recording: the clip + every frame's readings ----------------
  function toggleDebug() {
    if (lv.dbg) { finishDebug(); return; }
    if (lv.rec || ['inspection', 'solving', 'done'].includes(lv.phase)) {
      verdict($('#liveMsg'), [['ok', 'Finish the solve first — then record.']]); return;
    }
    if (!recordingSupported()) { verdict($('#liveMsg'), [['bad', 'This browser can’t record video (no WebCodecs encoder).']]); return; }
    const rec = new ClipRecorder({ width: st.cap.aw, height: st.cap.ah, ...st.cap.clipRate() });
    lv.dbg = { rec, frames: [], t0: lv.now(), when: new Date().toISOString(), cam0: st.cap.camFrames || 0, del0: st.cap.delivered, drop0: st.cap.dropped };
    hook();
    rec.start().catch((e) => { verdict($('#liveMsg'), [['bad', 'Recording failed: ' + e.message]]); lv.dbg = null; hook(); });
    $('#btnLiveDebug').textContent = '■ Stop and save';
    verdict($('#liveMsg'), [['ok', 'Recording (up to 60 s): do what goes wrong, then press Stop and save.']]);
  }
  function logDebugFrame(t, o, ok, nCorr, rms) {
    const d = lv.dbg, tr = lv.tracker, fe = st.fe, v = lv.view3d;
    const r3 = (a) => (a ? a.map((x) => +x.toFixed(4)) : null);
    d.frames.push({ t: Math.round(t * 10) / 10, ok, nCorr, rms: rms === null || rms === undefined ? null : +rms.toFixed(2),
      box: fe.box ? [Math.round(fe.box.cx), Math.round(fe.box.cy), Math.round(fe.box.size)] : null, acq: tr.acq.last, fail: fe.lastFail || '',
      Rw: r3(o.Rw), S: o.S || null, rotated: !!o.rotated, suspect: !!o.suspect, nVis: o.nVis || 0,
      v: Array.from(o.vis || []), P: Array.from(o.vis || []).map((j) => Array.from(o.P ? o.P.slice(j * 6, j * 6 + 6) : [], (x) => +x.toFixed(3))),
      e: +(o.pEvent || 0).toFixed(3), a: o.axisP ? r3(o.axisP) : null, rP: +(o.rotP || 0).toFixed(3),
      moves: tr.movesText(), state: C.toFaceletString(tr.state()), shown: v ? C.toFaceletString(v.final || v.shown) : null,
      // ms: grabbing the camera frame, the tracker, the previous frame's whole time in the page (tracker + UI)
      ms: [+(st.cap.lastGrabMs || 0).toFixed(1), +(lv.trMs || 0).toFixed(1), +(lv.frameMs || 0).toFixed(1)] });
    if (t - d.t0 > 60000) finishDebug();
  }
  async function finishDebug() {
    const d = lv.dbg; if (!d) return;
    lv.dbg = null; hook();
    $('#btnLiveDebug').textContent = '● Record for a bug report';
    let clip = null;
    try { clip = await d.rec.stop(); } catch { clip = null; }
    const cal = lv.cal, tr = lv.tracker; // no tracker yet when the cube was never found: that is worth a report too
    const json = { kind: 'camera-cube-live-debug', v: 1, when: d.when, phase: lv.phase, fps: st.cap.fps(), size: [st.cap.aw, st.cap.ah],
      src: st.cap.settings(), flip: st.flip, model: st.fe && st.fe.o.modelUrl, view: lv.view3d ? { stats: lv.view3d.stats, view: lv.view3d.view } : null,
      calibration: cal && { placement: cal.placement, Rwc: cal.Rwc, z0: cal.z0, fovY: cal.fovY, width: cal.width, height: cal.height, srcWidth: cal.srcWidth, srcHeight: cal.srcHeight },
      colour: cal && cal.colour ? colourModelToJSON(cal.colour) : null, misread: tr ? tr.misread().eps : null,
      // which lost-cube search was on: 'all' = all at once (default), a number = the spread search's runs per frame
      acquireRuns: !tr ? null : tr.acquireRuns === Infinity ? 'all' : tr.acquireRuns,
      // where the time goes on this computer and browser: camera frames vs analysed ones, tracker stages
      perf: { ua: navigator.userAgent, ep: st.ep || null, camFrames: st.cap.camFrames - d.cam0, analysed: st.cap.delivered - d.del0, dropped: st.cap.dropped - d.drop0,
        tracker: tr ? { ...tr.prof } : null, frontEnd: st.fe && st.fe.prof ? { ...st.fe.prof } : null },
      clipT0: clip ? clip.t0 : null, frames: d.frames };
    const stamp = d.when.slice(0, 19).replace(/[:T]/g, '-');
    const dl = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); };
    dl(new Blob([JSON.stringify(json)], { type: 'application/json' }), `camera-live-${stamp}.json`);
    if (clip) setTimeout(() => dl(clip.blob, `camera-live-${stamp}.webm`), 300);
    verdict($('#liveMsg'), [['good', `Saved camera-live-${stamp}.json${clip ? ' and .webm' : ''} (${d.frames.length} frames) to your downloads — tell me where they are.`]]);
  }

  function startClip() {
    if (!recordingSupported()) { lv.clipNote = 'no replay clip: this browser has no WebCodecs video encoder'; return; }
    const rec = new ClipRecorder({ width: st.cap.aw, height: st.cap.ah, ...st.cap.clipRate() });
    lv.rec = rec;
    hook();
    rec.start().catch((e) => { lv.clipNote = 'no replay clip: ' + e.message; if (lv.rec === rec) lv.rec = null; hook(); });
  }
  async function saveClip(ls) {
    const rec = lv.rec;
    lv.rec = null; hook();
    if (!rec || !ls.id) return;
    try {
      const clip = await rec.stop();
      if (!clip || !clip.frames) return;
      await st.replay.store.put({ id: ls.id, blob: clip.blob, t0: clip.t0, startOffsetMs: ls.startT - clip.t0, stopOffsetMs: ls.stopT - clip.t0,
        width: clip.width, height: clip.height, codec: clip.codec, frames: clip.frames, dropped: clip.dropped, bytes: clip.bytes,
        durationMs: Math.round(ls.stopT - clip.t0 + 1000) }, ls.obs.map(slimObs));
      lv.clipNote = `replay clip saved (${(clip.bytes / 1e6).toFixed(1)} MB, ${clip.frames} frames) — see Replays`;
    } catch (e) { lv.clipNote = 'replay clip not saved: ' + e.message; }
    const el = $('#liveMsg');
    if (lv.clipNote) el.insertAdjacentHTML('beforeend', `<div class="v ok">${lv.clipNote}</div>`);
  }

  // ---------------- after the solve: refine + reconstruct ----------------
  async function refineLast(ls) {
    const panel = $('#reconPanel');
    panel.classList.remove('hidden');
    $('#reconSteps').innerHTML = ''; $('#reconText').textContent = '';
    const status = (s) => { $('#reconStatus').textContent = s; };
    if (!ls.obs.length || !ls.start) { status('nothing recorded'); return; }
    status('decoding the recording again (both directions)…');
    try {
      const r = await refineInWorker({ obs: ls.obs, start: ls.start, scale: ls.scale, live: ls.read }, (p) => status(`decoding the recording again… ${p}`));
      const rec = await buildReconstruction({ path: r.path, startIdx: r.startIdx, start: ls.start, scramble: ls.scramble, startT: ls.startT, stopT: ls.stopT, evidence: r.evidence });
      const differs = movesDiffer(ls.camera.live.map((x) => x.m).join(' '), rec.solution);
      const endSolved = r.endSolved && rec.stateSolved;
      ls.recon = { ...rec, endSolved, differsFromLive: differs, refineMs: r.ms, keptLive: !!r.keptLive && endSolved };   // (a turn after the stop can be what solved it)
      showRecon(ls);
      $('#liveReport').classList.remove('hidden');
      renderReport($('#liveReport'), reportStats(rec, ls.stopT - ls.startT), { note: (r.keptLive && endSolved ? 'as read during the solve, which ended solved' : 'decoded again after the solve') + (endSolved ? '' : ' — does not end solved, see review') });
      if (ls.id) {
        const flags = ls.camera.flags.filter((f) => !f.startsWith('review'));
        if (!endSolved) flags.push('review: the camera’s best reading does not end solved');
        if (ls.inspected && endSolved && !flags.includes(EARLY_TURN) && turnedEarly(ls.obs, r, ls.start, ls.startT, ls.scale)) flags.push(EARLY_TURN);
        updateCameraSolve(ls.id, { endSolved, flags, recon: { text: rec.text, steps: rec.steps, inspection: rec.inspection, solution: rec.solution,
          alg: rec.alg, stm: rec.stm, etm: rec.etm, endSolved, differsFromLive: differs, refined: true, timeline: rec.timeline, startIdx: rec.startIdx } });
      }
      lv.lastRecon = ls.recon;
    } catch (e) {
      status('refinement failed — the live moves are kept: ' + e.message);
    }
  }
  function showRecon(ls) {
    const rec = ls.recon;
    $('#reconStatus').textContent = (rec.endSolved ? 'ends solved ✓' : 'does not end solved — marked for review; shown as read, nothing filled in') +
      (rec.keptLive ? ' · read right the first time' : ` · decoded again in ${(rec.refineMs / 1000).toFixed(1)} s`) + (rec.keptLive && !rec.differsFromLive ? '' : rec.differsFromLive ? ` · ${rec.differsFromLive} move${rec.differsFromLive === 1 ? '' : 's'} differ from the live track` : ' · same as the live track');
    const f2 = (ms) => (ms / 1000).toFixed(2);
    $('#reconSteps').innerHTML = (rec.inspection ? `<tr><td>inspection</td><td class="mv">${rec.inspection}</td><td class="num"></td><td class="num"></td></tr>` : '') +
      rec.steps.map((s) => `<tr><td>${s.label}</td><td class="mv">${s.moves}</td><td class="num">${s.moves ? f2(s.time) + 's' : ''}</td>` +
        `<td class="num">${s.moves ? s.tps.toFixed(1) + ' TPS' : ''}</td></tr>`).join('');
    $('#reconText').textContent = rec.text;
    const q = new URLSearchParams();
    if (ls.scramble) q.set('setup', ls.scramble);
    q.set('alg', rec.alg);
    $('#reconAcn').href = 'https://alg.cubing.net/?' + q.toString().replaceAll('+', '%20');
  }
  $('#btnReconCopyCam').onclick = () => { if (lv.lastRecon) navigator.clipboard.writeText(lv.lastRecon.text).catch(() => {}); };

  // test switch (13 Dec 2026, scoreboard log 13): the spread lost-cube search, ≤ ACQ_SPREAD_RUNS network runs a
  // frame, against the all-at-once one (~0.4 s freezes in Opera GX on 12 Dec). The benchmark couldn't decide it.
  const ACQ_SPREAD_RUNS = 3;
  function acquireRuns() { return $('#acqSpreadToggle').checked ? ACQ_SPREAD_RUNS : Infinity; }
  try { $('#acqSpreadToggle').checked = localStorage.getItem('cubelab.camera.acqSpread') === '1'; } catch { /* ignore */ }
  $('#acqSpreadToggle').onchange = (e) => {
    try { localStorage.setItem('cubelab.camera.acqSpread', e.target.checked ? '1' : '0'); } catch { /* ignore */ }
    if (lv.tracker) lv.tracker.acquireRuns = acquireRuns();
  };

  lv.timer = new SolveTimer({ inspection: false, onChange: timerChange });
  try { $('#inspToggle').checked = localStorage.getItem('cubelab.camera.inspection') === '1'; } catch { /* ignore */ }
  lv.timer.inspection = $('#inspToggle').checked;
  $('#inspToggle').onchange = (e) => { lv.timer.inspection = e.target.checked; try { localStorage.setItem('cubelab.camera.inspection', e.target.checked ? '1' : '0'); } catch { /* ignore */ } };
  const live = () => st.viewMode === 'live' && lv.tracker && st.mode === frame;
  // Space on the Live tab is the timer, never the page's: it must not scroll (held Space sends repeated
  // keydowns, and those used to get through), nor press a button that still has focus (Start tracking).
  // Text fields keep their Space; checkboxes don't (Space there starts the timer, not a toggle).
  const typing = (e) => e.target.closest && e.target.closest('textarea, select, input:not([type=checkbox]):not([type=radio]):not([type=button])');
  window.addEventListener('keydown', (e) => {
    if (st.viewMode !== 'live' || typing(e)) return;
    if (e.code === 'Space') e.preventDefault();
    if (!live()) return;
    if (e.code === 'Escape') { lv.timer.cancel(e.timeStamp); return; }
    if (lv.timer.phase === 'solving') { e.preventDefault(); lv.timer.down(e.timeStamp); return; }   // any key stops
    if (e.code !== 'Space' || e.repeat) return;
    lv.timer.down(e.timeStamp);
  });
  window.addEventListener('keyup', (e) => {
    if (st.viewMode !== 'live' || e.code !== 'Space' || typing(e)) return;
    e.preventDefault();
    if (live()) lv.timer.up(e.timeStamp);
  });
  const tz = $('#camTimer');
  tz.addEventListener('pointerdown', (e) => { if (live()) { e.preventDefault(); lv.timer.down(e.timeStamp); } });
  tz.addEventListener('pointerup', (e) => { if (live()) lv.timer.up(e.timeStamp); });
  $('#btnScrambledOk').onclick = scrambledOk;
  lv.scrambledOk = scrambledOk;
  lv.frame = frame;
  lv.start = start; lv.reset = reset; lv.scramble = scramble;
  $('#btnLiveStart').onclick = start; $('#btnLiveStop').onclick = stop; $('#btnLiveAgain').onclick = findCube;
  $('#btnTurnPicture').onclick = () => { st.cap.setTurned(!st.cap.turned); $('#turned').checked = st.cap.turned; findCube(); };
  $('#liveDevice').onchange = () => { if ($('#livePanel').dataset.on !== 'off') { stop(); start(); } };
  lv.stop = stop; lv.resume = () => { if (lv.tracker) st.mode = frame; else if (lv.quick) st.mode = hold; };
  listCameras(); show('off');
  $('#btnLiveDebug').onclick = toggleDebug;
  $('#btnSolvedReset').onclick = () => { if (lv.tracker) reset(); };
  $('#btnScramble').onclick = () => scramble();
  setPhase('off');
  return lv;
}
