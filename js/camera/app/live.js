// Camera Cube live view (camera.html, Live mode): tracking from a solved cube, 3D cube in your
// grip, move list, TPS, confidence, scramble guidance, and the timer with solve phases
// (free → scrambling → ready → [inspection] → solving → done). Solves go to the 3×3 session.

import * as C from '../cube/cube.js';
import { FrontEndB } from '../track/frontB.js';
import { BeamDecoder } from '../decode/beam.js';
import { Capture } from './capture.js';
import { LiveTracker } from './tracker.js';
import { ScrambleGuide } from './guide.js';
import { loadCalibration, cameraFrom } from './store.js';
import { newScramble, preload as preloadScrambles } from '../../scramble.js';
import { createPlayer } from '../../vendor.js';
import { mergeQuarterTurns, writeMove } from '../recon/moves.js';
import { SolveTimer } from './solvetimer.js';
import { fmtClock } from '../../state.js';
import { addCameraSolve, updateCameraSolve } from './sessions.js';
import { refineInWorker, buildReconstruction, movesDiffer, slimObs } from './reconstruct.js';
import { ClipRecorder, recordingSupported } from './recorder.js';
import { LiveCubeView, webgl2Available } from './cube3d.js';
import { reportStats, renderReport } from './livereport.js';
import { modelUrl } from './model.js';
import { colourModelToJSON } from '../track/colour.js';
import { frameClass, FramingMonitor, CoverageMonitor, facesInView } from './framing.js';
import { SOLVE_PRIOR } from '../decode/ngram.js';

// written moves: quarter turns done in one motion become half turns (R R → R2; R R' stays)
const written = (moves) => mergeQuarterTurns(moves.map((m) => ({ face: m.face, amount: m.amount, t0: m.t0 ?? m.t, t1: m.t })));

const $ = (s) => document.querySelector(s);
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
    const names = { off: 'Off', free: 'Free', scrambling: 'Scrambling', ready: 'Scrambled — ready', inspection: 'Inspection', solving: 'Solving', done: 'Done' };
    $('#phasePill').textContent = names[p] || p;
    $('#phasePill').className = 'pill ' + (p === 'ready' || p === 'done' ? 'good' : p === 'scrambling' || p === 'inspection' ? 'warn' : p === 'solving' ? 'good' : '');
  };

  async function start() {
    const cal = loadCalibration();
    if (!cal) { verdict($('#liveMsg'), [['bad', 'No saved setup — run Setup first.']]); return; }
    $('#btnLiveStart').disabled = true;
    try {
      if (!st.cap.stream) {
        const waiting = setTimeout(() => st.cap.usb || verdict($('#liveMsg'), [['ok', 'Waiting for the browser: look for a camera prompt next to the address bar and choose Allow.']]), 2000);
        lv.camWait = waiting;
        const devs = await st.cap.devices();
        const d = devs.find((x) => x.label === cal.device) || devs[Capture.preferred(devs)];
        await st.cap.open(d && d.deviceId);
        clearTimeout(waiting);
        $('#camEmpty').classList.add('hidden');
      }
      const s = st.cap.settings();
      $('#stage').style.aspectRatio = `${s.width} / ${s.height}`;
      if (Math.abs(s.width / s.height - cal.srcWidth / cal.srcHeight) > 0.02) {
        verdict($('#liveMsg'), [['bad', `The camera now sends ${s.width}×${s.height}, but setup was done at ${cal.srcWidth}×${cal.srcHeight}. Run Setup again.`]]);
        return;
      }
      st.flip = !!cal.flip;
      st.cap.start(st.onFrame, { maxWidth: cal.width, flip: st.flip, turned: !!cal.turned, more: () => st.mode === frame && lv.tracker.ready() });
      const cam = cameraFrom(cal);
      if (!st.fe) { st.fe = new FrontEndB(cam, cal.colour, { modelUrl: await modelUrl() }); st.ep = await st.fe.init(); }
      st.fe.cam = cam; st.fe.colour = cal.colour;
      lv.tracker = new LiveTracker(st.fe, cam, { acquireRuns: acquireRuns() });
      lv.framing = new FramingMonitor(); lv.coverage = new CoverageMonitor();
      reset();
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
      if (lv.view3d) lv.view3d.cam = cam;
      else if (!lv.player) lv.player = createPlayer($('#liveCube'), { background: 'none', 'control-panel': 'none' });
      preloadScrambles();
      st.mode = frame;
      $('#btnLiveStart').textContent = 'Tracking';
      $('#btnLiveDebug').classList.remove('hidden');
      // the saved camera may be a phone app that isn't connected right now (a still placeholder)
      setTimeout(() => {
        if (st.cap.frozen()) verdict($('#liveMsg'), [['bad', `“${st.cap.settings().label || 'The camera'}” keeps sending the same still picture — its phone app probably isn’t running or connected. Start it and reload — or, to use another camera, run Setup again with it.`]]);
      }, 2600);
    } catch (e) {
      clearTimeout(lv.camWait);
      verdict($('#liveMsg'), [['bad', e.name === 'NotAllowedError'
        ? `The browser didn't allow the camera (${e.message}). Click the camera icon in the address bar, choose Allow, then press Start tracking again.`
        : e.name === 'NotReadableError' ? 'The camera is busy: another app or browser tab is using it (close that one), or the phone app isn’t connected. Then press Start tracking again.'
        : `Couldn't start: ${e.message}`]]);
      $('#btnLiveStart').disabled = false;
    }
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
          : [['bad', `Only ${(100 * m).toFixed(0)}% of sticker reads fit a solved cube. Tracking assumes the cube starts solved: solve it, then press “Cube is solved — reset”.`]]);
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
    if (t - lv.lastUi > 120) { lv.lastUi = t; render(t); }
    lv.frameMs = performance.now() - fStart;   // this frame's whole time in the page (logged with the next one)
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
    $('#confPill').textContent = `confidence ${level}${mr.recentEps !== null ? ` · ${(100 * mr.recentEps).toFixed(0)}% misreads` : ''}`;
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
      if (g.done && lv.phase !== 'ready') { setPhase('ready'); lv.tracker.dec.clearPlan(); verdict($('#liveMsg'), [['good', 'Scrambled correctly — hold space to start.']]); }
      else if (!g.done && lv.phase === 'ready') setPhase('scrambling');
    }
  }

  async function scramble() {
    if (!lv.tracker) { await start(); if (!lv.tracker) return; }
    if (['inspection', 'solving'].includes(lv.phase)) return;
    const s = lv.tracker.state();
    if (C.sameUpToRotation(s, C.solved()) === null) {
      verdict($('#liveMsg'), [['bad', 'The tracked cube isn’t solved. Solve it first — or, if it is solved, press “Cube is solved — reset”.']]);
      return;
    }
    $('#btnScramble').disabled = true;
    try {
      const { alg } = await newScramble('333');
      lv.guide = new ScrambleGuide(alg); lv.g = null; lv.offSince = null; lv.lastResync = null; lv.resyncs = 0; lv.injectedAt = null; lv.vouched = false;
      lv.tracker.dec.setPlan(lv.guide.planKeys);
      lv.guideFrom = BeamDecoder.path(lv.tracker.dec.best().hist).filter((n) => !C.isRotation(n.face)).length;
      setPhase('scrambling');
      verdict($('#liveMsg'), [['ok', 'Scramble with white on top and green in front. The highlighted move is next.']]);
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
    verdict($('#liveMsg'), [['good', 'Tracking from the scrambled state — hold space to start.']]);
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
    else if (phase === 'idle') { endAttempt(); $('#timerHint').textContent = 'hold space to start (any key stops)'; }
    else if (phase === 'inspection') { trackFromScramble(); setPhase('inspection'); $('#timerHint').textContent = 'inspect — hold space and release to start'; tickLoop(); }
    else if (phase === 'solving') {
      trackFromScramble(); setPhase('solving'); lv.solveT0 = t; lv.cam = { n: 0, t0: null, last: null, gap: 0, gapAt: null };
      $('#timerHint').textContent = 'any key stops'; tickLoop();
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
    tr.reset(a.start, { ngram: SOLVE_PRIOR });   // solves are made of triggers and algs; scrambles aren't
    tr.recording = true;
    a.tracking = true;
    if (!lv.rec) startClip();
    lv.solvedChk = null;
  }
  function endAttempt() {   // cancelled before the solve started
    if (!lv.attempt || lv.phase === 'solving' || lv.phase === 'done') return;
    const restore = lv.attempt.tracking;   // cancelled during inspection: tracking already restarted
    lv.tracker.recording = false;
    if (lv.rec) { lv.rec.cancel(); lv.rec = null; hook(); }
    lv.attempt = null;
    setPhase(lv.guide ? (restore ? 'ready' : lv.phase === 'inspection' ? 'ready' : lv.phase) : 'free');
  }

  function finishSolve() {
    lv.finished = true;
    const tr = lv.tracker, tm = lv.timer, a = lv.attempt || { flags: [], scramble: '' };
    tr.recording = false;
    const all = tr.moves();
    const insp = written(all.filter((m) => m.t < tm.startT));
    const solve = written(all.filter((m) => m.t >= tm.startT && m.t <= tm.stopT + 150));
    const turns = solve.filter((m) => !C.isRotation(m.face)).length;
    const ms = tm.ms();
    const endSolved = C.sameUpToRotation(tr.state(), C.solved()) !== null;
    const flags = [...a.flags, ...tm.flags];
    if (tm.inspection && insp.some((m) => !C.isRotation(m.face))) flags.push('face turn during inspection (WCA: +2)');
    if (!endSolved) flags.push('review: the tracked cube is not solved at the stop');
    const rel = (m) => ({ m: writeMove(m), t: Math.round(m.t0 - tm.startT), t1: Math.round(m.t1 - tm.startT) });
    const mr = tr.misread();
    const camera = {
      v: 1, live: solve.map(rel), inspection: insp.map(rel), startIdx: tr.dec.best().start, stm: turns, tps: ms ? +(turns / (ms / 1000)).toFixed(2) : null,
      endSolved, flags, tracked: +(tr.tracked / Math.max(1, tr.frames)).toFixed(3), misread: mr.eps === null ? null : +mr.eps.toFixed(3),
      ...(lv.cam && lv.cam.n > 1 ? { fps: +((lv.cam.n - 1) / ((lv.cam.last - lv.cam.t0) / 1000)).toFixed(1), maxGapMs: Math.round(lv.cam.gap) } : {}),
    };
    const saved = addCameraSolve({ ms, scr: a.scramble, camera });
    lv.lastSolve = { ms, scramble: a.scramble, camera, obs: tr.log, start: a.start, scale: mr.scale, startT: tm.startT, stopT: tm.stopT, id: saved && saved.id };
    tr.log = [];
    saveClip(lv.lastSolve);
    refineLast(lv.lastSolve);
    lv.attempt = null; lv.guide = null; lv.g = null; lv.vouched = false;
    $('#scrMoves').textContent = '—'; $('#scrFix').textContent = '';
    $('#timerHint').textContent = 'New scramble for the next solve';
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
    const cal = loadCalibration();
    const json = { kind: 'camera-cube-live-debug', v: 1, when: d.when, phase: lv.phase, fps: st.cap.fps(), size: [st.cap.aw, st.cap.ah],
      src: st.cap.settings(), flip: st.flip, model: st.fe && st.fe.o.modelUrl, view: lv.view3d ? { stats: lv.view3d.stats, view: lv.view3d.view } : null,
      calibration: cal && { placement: cal.placement, Rwc: cal.Rwc, z0: cal.z0, fovY: cal.fovY, width: cal.width, height: cal.height, srcWidth: cal.srcWidth, srcHeight: cal.srcHeight },
      colour: cal && cal.colour ? colourModelToJSON(cal.colour) : null, misread: lv.tracker.misread().eps,
      // which lost-cube search was on: 'all' = all at once (default), a number = the spread search's runs per frame
      acquireRuns: lv.tracker.acquireRuns === Infinity ? 'all' : lv.tracker.acquireRuns,
      // where the time goes on this computer and browser: camera frames vs analysed ones, tracker stages
      perf: { ua: navigator.userAgent, ep: st.ep || null, camFrames: st.cap.camFrames - d.cam0, analysed: st.cap.delivered - d.del0, dropped: st.cap.dropped - d.drop0,
        tracker: { ...lv.tracker.prof }, frontEnd: st.fe && st.fe.prof ? { ...st.fe.prof } : null },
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
      const r = await refineInWorker({ obs: ls.obs, start: ls.start, scale: ls.scale }, (p) => status(`decoding the recording again… ${p}`));
      const rec = await buildReconstruction({ path: r.path, startIdx: r.startIdx, start: ls.start, scramble: ls.scramble, startT: ls.startT, stopT: ls.stopT, evidence: r.evidence });
      const differs = movesDiffer(ls.camera.live.map((x) => x.m).join(' '), rec.solution);
      const endSolved = r.endSolved && rec.stateSolved;
      ls.recon = { ...rec, endSolved, differsFromLive: differs, refineMs: r.ms };
      showRecon(ls);
      $('#liveReport').classList.remove('hidden');
      renderReport($('#liveReport'), reportStats(rec, ls.stopT - ls.startT), { note: 'decoded again after the solve' + (endSolved ? '' : ' — does not end solved, see review') });
      if (ls.id) {
        const flags = ls.camera.flags.filter((f) => !f.startsWith('review'));
        if (!endSolved) flags.push('review: the camera’s best reading does not end solved');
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
      ` · decoded again in ${(rec.refineMs / 1000).toFixed(1)} s` + (rec.differsFromLive ? ` · ${rec.differsFromLive} move${rec.differsFromLive === 1 ? '' : 's'} differ from the live track` : ' · same as the live track');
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
  $('#btnLiveStart').onclick = start;
  $('#btnLiveDebug').onclick = toggleDebug;
  $('#btnSolvedReset').onclick = () => { if (lv.tracker) reset(); };
  $('#btnScramble').onclick = scramble;
  setPhase('off');
  return lv;
}
