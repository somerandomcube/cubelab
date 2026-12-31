// Train → Smart cube session: films your solves while a Bluetooth smart cube writes down every turn, so
// the clips come with their true moves. Keep scrambling and solving; each time the cube is solved again
// the clip is saved (two files: the video and the cube's log) and the next one starts. They go straight into
// a folder you pick once; a sound says it was saved, so you never have to look up. The smart cube is
// only the answer sheet — tracking itself never needs one. Nothing is uploaded.

import * as C from '../cube/cube.js';
import { colourModelToJSON } from '../track/colour.js';
import { Capture } from './capture.js';
import { ClipRecorder, recordingSupported } from './recorder.js';
import { loadCalibration } from './store.js';
import { SmartCube, NeedMac, pickCube, smartSupported, bluetoothState, bluetoothText, helperCan, NoHelper } from '../smart/ble.js';
import { SmartSession } from '../smart/session.js';
import { newScramble } from '../../scramble.js';
import { fmtClock, avgMs } from '../../state.js';

const $ = (s) => document.querySelector(s);
const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const LABELS = 'cubelab.camera.labels';

/** Which cube and camera a recording shows: typed once, remembered, saved with every Train recording. */
export function readLabels() { return { cube: $('#trCube').value.trim(), camera: $('#trCamera').value.trim() }; }
export function initLabels() {
  let v = {};
  try { v = JSON.parse(localStorage.getItem(LABELS)) || {}; } catch { /* ignore */ }
  $('#trCube').value = v.cube || ''; $('#trCamera').value = v.camera || '';
  for (const id of ['#trCube', '#trCamera']) $(id).addEventListener('change', () => { try { localStorage.setItem(LABELS, JSON.stringify(readLabels())); } catch { /* ignore */ } });
}

const download = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000); };

let actx = null;
const beep = (...hz) => { try { actx ||= new AudioContext(); hz.forEach((f, i) => { const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + i * 0.2; o.frequency.value = f; g.gain.setValueAtTime(0.15, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18); o.connect(g).connect(actx.destination); o.start(t); o.stop(t + 0.19); }); } catch { /* no sound here */ } };
const alarm = () => beep(440, 330, 440, 330);

export function initSmart(st) {
  const sm = { cube: null, device: null, session: null, rec: null, saved: 0, turns: 0, busy: false, packets: [], checks: [], dir: null, times: [] };
  st.smart = sm;
  const say = (t) => { $('#smMsg').textContent = t; };
  if (!smartSupported() && !helperCan()) { say('This browser can’t connect to a Bluetooth cube here. Use Edge or Chrome (then run Setup there too: it is saved per browser).'); $('#btnSmConnect').disabled = true; }
  else bluetoothState().then((s) => { if (s !== 'ok') say(bluetoothText(s)); });

  function show() {
    const c = sm.cube, on = !!(c && c.open), state = on && c.log.state, solved = !!state && C.isSolved(state);
    $('#smState').textContent = !on ? 'Not connected'
      : [c.name, c.battery != null ? `battery ${c.battery}%` : '', solved ? 'solved' : 'not solved', c.log.mismatches ? `⚠ ${c.log.mismatches} log errors` : ''].filter(Boolean).join(' · ');
    $('#btnSmConnect').textContent = on ? 'Disconnect' : 'Connect cube';
    $('#btnSmReset').classList.toggle('hidden', !on || !!sm.session);
    $('#btnSmGo').disabled = sm.busy || (!sm.session && !(on && solved));
    $('#btnSmGo').textContent = sm.session ? 'Stop session' : 'Start session';
    $('#smCount').textContent = sm.saved ? `${sm.saved} clip${sm.saved === 1 ? '' : 's'} saved, ${sm.turns} turns with true moves` + (sm.lastFps ? ` · last one ${sm.lastFps.toFixed(0)} fps` : '') : '';
    const T = sm.times, ao = (n) => (T.length >= n ? `ao${n} ${fmtClock(avgMs(T, n))}` : '');
    $('#smTimes').textContent = T.length ? [`${T.length} timed`, `last ${fmtClock(T[T.length - 1])}`, ao(5), ao(12), ao(100)].filter(Boolean).join(' · ') : '';
    $('#smScramble').textContent = (sm.session && sm.session.scramble) || '';
  }

  const handlers = {
    move: (mv, t) => {
      if (sm.session) sm.session.move(mv, t);
      $('#smMoves').textContent = ($('#smMoves').textContent + ' ' + mv.m).trim().split(' ').slice(-24).join(' ');
    },
    gyro: (q, t) => { if (sm.session) sm.session.gyro(q, t); },
    // decoded packets are kept too (turns, history, states), so a mistake in the log can still be repaired later
    packet: (b, t) => { if (sm.session && (b[0] === 0x01 || b[0] === 0xd1 || b[0] === 0xed)) sm.packets.push([Math.round(t * 10) / 10, hex(b)]); },
    state: show, info: show,
    closed: () => { show(); if (sm.session) { alarm(); stop('The cube disconnected, so the session was stopped. Turn a face, press Connect cube, then Start session.'); } else say('The cube disconnected. Turn a face to wake it, then connect again.'); },
  };

  async function connect() {
    if (sm.cube && sm.cube.open) { if (sm.session) await stop(); sm.cube.close(); show(); return; }
    $('#btnSmConnect').disabled = true;
    try {
      const typed = $('#smMac').value.trim();
      if (!sm.device || !typed) sm.device = await pickCube();
      say('Connecting…');
      sm.cube = new SmartCube(sm.device, handlers);
      await sm.cube.connect(typed);
      $('#smMacRow').classList.add('hidden'); $('#smMac').value = ''; $('#smMoves').textContent = '';
      say('Connected. Turn a face: the same turn should appear below. If it says “not solved” with a solved cube in your hands, press “It is solved”.');
    } catch (e) {
      if (e instanceof NoHelper) say('The cube helper isn’t running on this PC. Start “Cube helper”, then press Connect again.');
      else if ((await bluetoothState()) === 'off') say(bluetoothText('off'));
      else if (e instanceof NeedMac) {
        $('#smMacRow').classList.remove('hidden');
        say(`CubeLab couldn’t work out this cube’s Bluetooth address by itself, and the cube’s data can’t be read without it. Open a new tab at ${/Edg\//.test(navigator.userAgent) ? 'edge' : 'chrome'}://bluetooth-internals → Devices → Start scan, find “${e.device}”, type its address here and press Connect again. Only needed once.`);
      } else if (e.name === 'NotFoundError') say('No cube chosen. If it isn’t in the list, turn a face to wake it and close any other app that is connected to it.');
      else say('Couldn’t connect: ' + e.message);
    } finally { $('#btnSmConnect').disabled = false; show(); }
  }

  /** The folder the clips go into, asked for once per visit. null: save them as downloads. Throws AbortError when you cancel. */
  async function pickFolder() {
    if (typeof showDirectoryPicker !== 'function') return null;
    if (sm.dir && (await sm.dir.queryPermission({ mode: 'readwrite' })) === 'granted') return sm.dir;
    try { return await showDirectoryPicker({ id: 'cubelab-clips', mode: 'readwrite' }); } catch (e) { if (e.name === 'AbortError') throw e; return null; }
  }
  async function keep(blob, name) {
    if (!sm.dir) { download(blob, name); return; }
    try {
      const w = await (await sm.dir.getFileHandle(name, { create: true })).createWritable();
      await w.write(blob); await w.close();
    } catch (e) { alarm(); say(`Couldn’t write to the folder “${sm.dir.name}” (${e.message}). Is that disk full? This clip was offered as a download instead.`); download(blob, name); }
  }
  async function nextScramble() {
    const s = sm.session; s.aim(null); show();
    const alg = await newScramble('333').then((x) => x.alg, () => null);
    if (sm.session === s && !s.scramble) { s.aim(alg); show(); }
  }
  async function awake(on) { try { if (on) sm.lock = await navigator.wakeLock.request('screen'); else if (sm.lock) { await sm.lock.release(); sm.lock = null; } } catch { /* then the screen may switch off */ } }

  const newRecorder = () => new ClipRecorder({ width: st.cap.aw, height: st.cap.ah, ...st.cap.clipRate(5_000_000) }).start();

  /** what went wrong in the cube's log so far: a clip gets only what happened while it was filmed */
  const counts = () => { const l = sm.cube.log; return { mismatches: l.mismatches || 0, recovered: l.recovered || 0, worked: l.worked || 0, jumps: l.jumps || 0 }; };
  const since = (now, base) => Object.fromEntries(Object.keys(now).map((k) => [k, now[k] - base[k]]));

  async function start() {
    const cal = loadCalibration();
    if (!cal) { say('Press Start on the Live tab once, in this browser and with this cube: the recordings use its colours and the camera’s place.'); return; }
    if (!recordingSupported()) { say('This browser can’t record clips.'); return; }
    if (!readLabels().cube || !readLabels().camera) { say('Fill in Cube and Camera above first: the tests for “any cube, any camera” sort the clips by them.'); return; }
    if (st.drills && st.drills.rec) { say('Stop the drill recording first.'); return; }
    sm.busy = true; show();
    try {
      try { sm.dir = await pickFolder(); } catch { say('Pick a folder for the clips (make one on a disk with room: about 30 MB per solve), then they save themselves.'); return; }
      if (!st.cap.stream) {
        const devs = await st.cap.devices();
        const d = devs.find((x) => x.label === cal.device) || devs[Capture.preferred(devs)];
        await st.cap.open(d && d.deviceId, { like: cal });
        $('#camEmpty').classList.add('hidden');
      }
      st.flip = !!cal.flip;
      st.cap.start(st.onFrame, { maxWidth: cal.width, flip: st.flip, turned: !!cal.turned });
      st.cap.recordOnly = true;   // every camera frame, no live tracking (as in the drills)
      sm.cal = cal; sm.rec = await newRecorder(); sm.packets = [];
      sm.session = new SmartSession(); sm.base = counts();
      sm.session.begin(performance.now(), sm.cube.log.state);
      st.cap.onCanvas = (canvas, t) => { if (sm.rec) sm.rec.add(canvas, t); };
      sm.timer = setInterval(tick, 100); sm.seen = { frames: 0, t: performance.now() }; awake(true); nextScramble();
      say('Recording. Scramble and solve as you normally do, as many as you like; hold each solved cube still until you hear the beep: that clip is saved. Several low beeps mean something is wrong, look here then.' + (sm.dir ? '' : ' Allow the browser to download several files.'));
    } finally { sm.busy = false; show(); }
  }

  function tick() {
    const c = sm.session && sm.session.clip;
    if (!c) return;
    $('#smTime').textContent = `${((performance.now() - c.t0) / 1000).toFixed(0)} s · ${c.moves.length} turns · ${sm.rec ? sm.rec.frames : 0} frames`;
    const now = performance.now(), n = sm.rec ? sm.rec.frames : 0, seen = sm.seen;
    if (n < seen.frames) seen.frames = n;   // the next clip has begun
    if (n > seen.frames) { if (seen.off) say('The picture is back. Recording.'); sm.seen = { frames: n, t: now }; } else if (!seen.off && now - seen.t > 2500) { seen.off = true; alarm(); say('No picture is coming in: check the phone and its cable. Solves are not being filmed right now.'); }
    const why = sm.session.due(now);
    if (why && !sm.cutting) cut(why).catch((e) => say('Couldn’t save a clip: ' + e.message));
  }

  /** End the current clip and go on recording into the next one without losing frames. */
  async function cut(why) {
    sm.cutting = true;
    try {
      const next = await newRecorder();
      const done = sm.session.clip, ms = why === 'solved' ? sm.session.time() : null, rec = sm.rec, packets = sm.packets, now = counts(), base = sm.base;
      sm.rec = next; sm.packets = []; sm.base = now;
      sm.session.begin(performance.now(), sm.cube.log.state);
      if (why === 'solved') nextScramble();
      await save(done, rec, packets, why, ms, since(now, base));
    } finally { sm.cutting = false; }
  }

  async function save(c, rec, packets, why, ms, log) {
    if (rec.frames < 10) { rec.cancel(); alarm(); say('That solve wasn’t filmed (no picture came in), so nothing was saved for it.'); return; }
    const secs = (performance.now() - c.t0) / 1000, clip = await rec.stop();
    const cal = sm.cal, when = new Date().toISOString(), stamp = when.slice(0, 19).replace(/[:T]/g, '-');
    const json = {
      kind: 'camera-cube-smart', v: 1, when, ended: why, ...readLabels(), smartCube: sm.cube.model || sm.cube.name, note: $('#drillNote').value.trim(),
      // moves: m = turn by centre colour (white U, green F), tc = the cube's clock, tl = arrival on the page's clock (ms); tc null = recovered from the cube's history
      // scramble: the one on screen; scrambledAt: the solve starts with this move (null: another scramble was done); ms: its time
      scramble: c.scramble, scrambledAt: c.scrambledAt, ms, startMoves: c.startMoves, moves: c.moves, gyro: c.gyro, endState: C.toFaceletString(c.state), endSolved: C.isSolved(c.state),
      // worked: turns worked out from the cube's state; jumps: turns lost for good (then the moves here are not complete)
      mismatches: log.mismatches + log.jumps, recovered: log.recovered, worked: log.worked, jumps: log.jumps, packets,
      frames: clip.frames, dropped: clip.dropped, clipT0: clip.t0, fps: st.cap.fps(), load: st.cap.load(), ua: navigator.userAgent, size: [clip.width, clip.height], src: st.cap.settings(), flip: st.flip,
      placement: cal.placement, pose: { Rwc: cal.Rwc, z0: cal.z0 }, fovY: cal.fovY, colour: colourModelToJSON(cal.colour),
    };
    await keep(clip.blob, `camera-smart-${stamp}.webm`);   // the log comes last: where it is, the video is whole
    if (!sm.dir) await new Promise((r) => setTimeout(r, 300));
    await keep(new Blob([JSON.stringify(json)], { type: 'application/json' }), `camera-smart-${stamp}.json`);
    beep(880); if (ms) sm.times.push(ms); sm.lastFps = clip.frames / secs;
    sm.saved++; sm.turns += c.moves.length; sm.lastSaved = json; sm.lastBlob = clip.blob;
    show();
  }

  async function stop(message) {
    const s = sm.session;
    if (!s) return;
    sm.busy = true; show();
    while (sm.cutting) await new Promise((r) => setTimeout(r, 50));
    clearInterval(sm.timer); awake(false);
    st.cap.onCanvas = null; st.cap.recordOnly = false; st.mode = null;
    const c = s.clip, rec = sm.rec;
    sm.session = null; sm.rec = null;
    try {
      if (c.moves.length) await save(c, rec, sm.packets, 'stopped', null, since(counts(), sm.base)); else rec.cancel();
      say(message || 'Session stopped.');
    } catch (e) { say('Couldn’t save the last clip: ' + e.message); } finally { sm.busy = false; $('#smTime').textContent = ''; show(); }
  }

  $('#btnSmConnect').onclick = connect;
  $('#btnSmReset').onclick = () => sm.cube.resetSolved().then(show, (e) => say('The cube didn’t answer: ' + e.message));
  $('#btnSmGo').onclick = () => (sm.session ? stop() : start().catch((e) => say('Couldn’t start: ' + e.message)));
  show();
  return sm;
}
