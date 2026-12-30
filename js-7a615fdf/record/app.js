// Record solves: films you while a Bluetooth cube writes down every turn, so each video comes with its true moves.
// That is what Camera Cube learns from. Scramble, solve, hold the solved cube still: a beep says it is saved, and the
// next one is already running. Nothing is uploaded; the files go into a folder on this computer.
//
// The files are the ones Train → Smart cube session writes (tools/camera/import_smart.py reads both), but this page needs
// no Setup: what Setup finds out is found from the solves themselves (look.js), and the picture is kept at full size.

import * as C from '../camera/cube/cube.js';
import * as hub from '../smart/hub.js';
import { autoConnect, autoText, onAuto } from '../smart/auto.js';
import { openConnect } from '../smart/connect.js';
import { Guide, followHtml, fixHtml } from '../smart/guide.js';
import { Capture } from '../camera/app/capture.js';
import { ClipRecorder, recordingSupported } from '../camera/app/recorder.js';
import { SmartSession } from '../camera/smart/session.js';
import { modelUrl } from '../camera/app/model.js';
import { USB_PREFIX } from '../camera/app/phonecam.js';
import { makeRoom, drawnBy, noCard, cardAdvice } from '../camera/app/cores.js';
import { newScramble, preload } from '../scramble.js';
import { fmtClock, toast } from '../state.js';
import * as folder from './folder.js';
import { Look } from './look.js';
import { ROUND1, ROUND2, ALL, drawing } from './spots.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

// ---------------------------------------------------------------- what is remembered
const KEY = 'cubelab.record.v1', LABELS = 'cubelab.camera.labels';
const read = (k) => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } };
const mem = { clips: [], spot: 'B', width: 1920, camera: false, ...read(KEY) };
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch { /* only for this visit then */ } };
const count = (id) => mem.clips.filter((c) => c.spot === id).length;
// the test of the three places is done: on to the front, once, whichever block was chosen before (30 Dec 2026)
if (!mem.front && ROUND1.every((s) => count(s.id) >= s.n)) { mem.front = 1; mem.spot = 'front'; keep(); }
const spot = () => ALL.find((s) => s.id === mem.spot) || ROUND1[0];
const nextSpot = () => { const i = ALL.indexOf(spot()); return ALL.slice(i + 1).concat(ALL.slice(0, i)).find((s) => count(s.id) < s.n) || null; };

// ---------------------------------------------------------------- state
const cap = new Capture($('#video'));
const film = { on: false, phase: 'idle', rec: null, packets: [], cutting: false, base: null, note: '', next: null }; // next: a scramble to give (tests); phase: idle | pause | wait | scramble | solve | lost
const sess = new SmartSession();
let known = false;         // the turns since the cube was last solved are all known, so a clip may start here
const turns = [];          // { t, state } of the last turns, to know the cube's state in any picture
// a turn is reported at its end and up to a tenth of a second late, and a camera's own delay adds to that: every state it may show then
const statesAt = (t) => { if (!known) return []; const out = []; let before = null; for (const x of turns) { if (x.t <= t - 120) before = x.state; else if (x.t < t + 220) out.push(x.state); } return before ? [before, ...out] : out; };
/** the cube as it is now (hub.cube.state is one turn behind while a turn is being handed round) */
const stateNow = () => (turns.length ? turns[turns.length - 1].state : hub.cube.state);
const look = new Look({ statesAt, scrambling: () => film.phase === 'scramble' && sess.clip && sess.clip.moves.length > 0, onChange: () => paintChecks() });
window.__rec = { cap, film, sess, look, mem }; // for tests

let actx = null;
const beep = (...hz) => { try { actx ||= new AudioContext(); actx.resume(); hz.forEach((f, i) => { const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + i * 0.17; o.frequency.value = f; g.gain.setValueAtTime(0.16, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.16); o.connect(g).connect(actx.destination); o.start(t); o.stop(t + 0.17); }); } catch { /* no sound here */ } };
const alarm = () => beep(440, 330, 440, 330);
const say = (t, bad = false) => { film.note = t; $('#say').textContent = t; $('#say').classList.toggle('bad', bad); };

// ---------------------------------------------------------------- 1. camera
async function listCameras() {
  try {
    const devs = await cap.devices(), i = Capture.preferred(devs);
    $('#camPick').innerHTML = devs.map((d, k) => `<option value="${esc(d.deviceId)}"${k === i ? ' selected' : ''}>${esc(d.label)}</option>`).join('') || '<option value="">Default camera</option>';
  } catch { $('#camPick').innerHTML = '<option value="">Default camera</option>'; }
}
const camOn = () => !!cap.stream;
const why = (e) => (e.name === 'PhoneError' ? e.message
  : e.name === 'NotAllowedError' ? 'The browser didn’t allow the camera. Click the camera icon in the address bar, choose Allow, then press Start camera again.'
  : e.name === 'NotReadableError' ? 'Another app or tab is using the camera. Close it there, then press Start camera again.'
  : e.name === 'NotFoundError' ? 'No camera found. Plug one in, or connect your phone with a USB cable.' : `The camera didn’t start: ${e.message}`);
let going = 0;   // cameras that are starting (another one can be picked meanwhile)
async function startCamera(byHand = true) {
  if (film.on) return;
  const id = $('#camPick').value, usb = id.startsWith(USB_PREFIX), b = $('#btnCam');
  b.disabled = true; going++; empty(usb ? 'Starting the phone’s camera…' : 'Starting the camera…');
  try {
    const s = await cap.open(id || undefined);
    await listCameras(); $('#stage').style.aspectRatio = `${s.width} / ${s.height}`;
    run(); empty(''); look.reset(); mem.camera = true; keep();
    if (!$('#nameCam').value) $('#nameCam').value = usb ? 'Phone' : s.label.replace(/\s*\(.*\)$/, '');
    saveNames(); modelUrl().then((u) => look.load(u)).catch(() => { look.failed = 'did not load'; paintChecks(); });
  } catch (e) { if (e.name === 'AbortError') return; empty(byHand ? why(e) : 'Camera off'); } finally { going--; b.disabled = going > 0; paint(); }   // AbortError: another one is starting
}
/** pictures from now on, at the size that this computer keeps up with */
function run() {
  const fast = cap.settings().frameRate > 60;
  cap.start(() => {}, { maxWidth: fast ? Math.min(1280, mem.width) : mem.width, flip: cap.flip || false });
  cap.recordOnly = true; cap.onCanvas = picture;
}
function empty(t) { $('#camEmpty').textContent = t; $('#camEmpty').hidden = !t; }
function picture(canvas, t) {
  if (film.rec) film.rec.add(canvas, t);
  if (film.phase !== 'solve' && !document.hidden && look.due(t)) look.push(canvas, t);   // never while you solve
}
cap.onLink = (up, message, retrying) => { empty(up ? '' : message + (retrying ? ' Trying again…' : '')); };
$('#btnCam').addEventListener('click', () => (camOn() ? (cap.close(), $('#video').srcObject = null, empty('Camera off'), paint()) : startCamera()));
$('#camPick').addEventListener('change', () => { if (camOn() || going) startCamera(); });
$('#turned').addEventListener('change', (e) => { cap.setTurned(e.target.checked); look.reset(); });

// ---------------------------------------------------------------- 2. cube
hub.on('status', (c) => {
  if (c.status === 'on') {
    turns.length = 0; turns.push({ t: performance.now(), state: c.state }); known = C.isSolved(c.state); sess.since = [];
    if (!$('#nameCube').value) { $('#nameCube').value = c.kind === 'gan' ? cubeName(c.name) : c.name; saveNames(); }
    if (film.on && film.phase === 'lost') { say(''); arm(); }
  } else if (film.on && film.phase !== 'lost' && film.phase !== 'pause') { lost(); }
  paint();
});
hub.on('state', (s) => { if (!C.equal(s, stateNow())) turns.push({ t: performance.now(), state: s }); if (!known && C.isSolved(s)) { known = true; sess.since = []; } if (film.on && film.phase === 'wait') arm(); paint(); });
hub.on('battery', () => paint());
onAuto(() => paint());
/** "GANi4_37A2" is what the cube calls itself; "GAN i4" is what everybody calls it */
const cubeName = (n) => (/^GANi4/i.test(n) ? 'GAN i4' : n.replace(/_[0-9A-F]{4}$/i, ''));
$('#btnCube').addEventListener('click', openConnect);

// what the cube itself says goes into the recording, untouched
hub.on('raw', (x) => {
  if (x.move) onTurn(x.move, x.t);
  else if (x.gyro) sess.gyro(x.gyro, x.t);
  else if (sess.clip && (x.packet[0] === 0x01 || x.packet[0] === 0xd1 || x.packet[0] === 0xed)) film.packets.push([Math.round(x.t * 10) / 10, hex(x.packet)]);
});
// the virtual cube has no raw data: only for trying the page out
hub.on('move', (m) => { if (hub.cube.kind === 'virtual') onTurn({ m: m.m, tc: Math.round(m.t), tl: m.t, state: m.state }, m.t); });

function onTurn(mv, t) {
  turns.push({ t, state: mv.state }); if (turns.length > 400) turns.splice(0, 200);
  sess.move(mv, t);
  if (C.isSolved(mv.state)) known = true;
  if (!film.on) { paint(); return; }
  if (film.phase === 'wait') { if (C.isSolved(mv.state)) arm(); return; }
  if (!sess.clip) return;
  const at = sess.clip.scrambledAt;
  if (film.phase === 'scramble' && at !== null && sess.clip.moves.length > at) { film.phase = 'solve'; film.t0 = t; paintRun(); }
  if (film.phase === 'solve' && C.isSolved(mv.state)) film.t1 = t; else if (film.phase === 'solve') film.t1 = null;
  if (film.phase === 'scramble') guide.move(mv.m, mv.state);
}

// ---------------------------------------------------------------- 3. folder
async function pickFolder(another) {
  try { const n = await folder.choose(another); if (n) say(`Recordings go into “${n}”.`); } catch (e) { say(`That folder can’t be used: ${e.message}`, true); }
  paint();
}
$('#btnDir').addEventListener('click', () => pickFolder(!!(folder.current() && folder.current().ready)));

// ---------------------------------------------------------------- names
const saveNames = () => { try { localStorage.setItem(LABELS, JSON.stringify({ cube: $('#nameCube').value.trim(), camera: $('#nameCam').value.trim() })); } catch { /* ignore */ } };
{ const v = read(LABELS); $('#nameCube').value = v.cube || ''; $('#nameCam').value = v.camera || ''; }
for (const id of ['#nameCube', '#nameCam']) $(id).addEventListener('change', () => { saveNames(); paint(); });

// ---------------------------------------------------------------- filming
const guide = new Guide((g) => {
  $('#scr').innerHTML = followHtml(g, sess.scramble || ''); $('#scrFix').innerHTML = g.ready ? '' : fixHtml(g);
  if (g.ready) $('#scr').classList.add('ready'); else $('#scr').classList.remove('ready');
  paintRun();
});
let upcoming = null;
const fetchScramble = () => (film.next ? Promise.resolve(film.next) : upcoming ||= newScramble('333').then((x) => x.alg, () => null));
async function giveScramble() {
  const clip = sess.clip, alg = await fetchScramble(); upcoming = null; fetchScramble();
  if (!film.on || sess.clip !== clip || !clip) return;
  sess.aim(alg); $('#scr').textContent = alg || 'Any scramble'; if (alg) guide.load(alg, clip.state);
}
/** pictures that never got to the recorder: this page was busy, or (a phone's) too busy even to take them */
const lostNow = () => cap.dropped + (cap.usb ? cap.usb.skipped : 0);
const newRecorder = () => { const px = cap.aw * cap.ah; return new ClipRecorder({ width: cap.aw, height: cap.ah, ...cap.clipRate(px > 1.5e6 ? 14e6 : px > 7e5 ? 8e6 : 5e6) }).start(); };
const logNow = () => { const l = hub.cubeLog() || {}; return { mismatches: l.mismatches || 0, recovered: l.recovered || 0, worked: l.worked || 0, jumps: l.jumps || 0 }; };
let lock = null;
const awake = async (on) => { try { if (on) lock = await navigator.wakeLock.request('screen'); else if (lock) { await lock.release(); lock = null; } } catch { /* the screen may switch off then */ } };
document.addEventListener('visibilitychange', () => { if (film.on && !document.hidden) awake(true); });

const ready = () => camOn() && hub.connected() && !!folderOk() && $('#nameCube').value.trim() && $('#nameCam').value.trim();
const folderOk = () => !folder.canPick() || (folder.current() && folder.current().ready);

async function start() {
  if (film.on || !ready()) return;
  film.on = true; film.seen = { n: -1, t: performance.now(), off: false }; awake(true); beep(660);
  document.body.classList.add('filming'); scrollTo(0, 0); clearInterval(film.timer); film.timer = setInterval(tick, 80);
  if (spotDone()) moveOn(); else arm();
}
const spotDone = () => count(mem.spot) >= spot().n;

/** begin the next clip, as soon as the cube is solved */
async function arm() {
  if (!film.on || film.arming) return;
  if (!hub.connected()) { film.phase = 'lost'; paintRun(); return; }
  if (!known || !C.isSolved(stateNow())) { film.phase = 'wait'; drop(); paintRun(); return; }
  film.arming = true;
  try {
    if (look.mirrored()) { cap.setFlip(!cap.flip); look.reset(); say('Your camera app mirrors the picture. That is corrected now.'); }
    const rec = await newRecorder();
    if (!film.on || !hub.connected()) { rec.cancel(); return; }
    begin(rec);
  } catch (e) { stop(`This browser can’t record here: ${e.message}`); } finally { film.arming = false; }
}
function begin(rec) {
  film.rec = rec; film.packets = []; film.base = logNow(); film.capped = lostNow(); film.phase = 'scramble'; film.t0 = film.t1 = null;
  film.seen = { n: 0, t: performance.now(), off: false };
  sess.aim(null); sess.begin(performance.now(), stateNow()); $('#scr').textContent = '…'; $('#scrFix').textContent = ''; giveScramble(); paintRun();
}
function drop() { if (film.rec) { film.rec.cancel(); film.rec = null; } sess.clip = null; }

function tick() {
  const now = performance.now();
  if (film.phase === 'solve') $('#time').textContent = fmtClock((film.t1 || now) - film.t0);
  if (film.rec) {
    const n = film.rec.frames, seen = film.seen;
    if (n > seen.n) { if (seen.off) say('The picture is back.'); film.seen = { n, t: now, off: false }; } else if (!seen.off && now - seen.t > 2500) { seen.off = true; alarm(); say('No picture is coming in, so this isn’t being filmed. Check the camera and its cable.', true); }
  }
  const end = sess.clip && sess.due(now);
  if (end && !film.cutting) cut(end).catch((e) => { alarm(); say(e.message, true); });
}

/** this clip is over: save it, and go straight on filming the next one */
async function cut(ended) {
  film.cutting = true;
  try {
    const last = count(mem.spot) + 1 >= spot().n, old = film.rec, was = [cap.aw, cap.ah];
    if (film.resize && !last) { film.rec = null; film.resize = false; run(); }
    const next = last ? null : await newRecorder();
    const clip = sess.clip, ms = ended === 'solved' ? sess.time() : null, rec = old, extra = { packets: film.packets, base: film.base, end: logNow(), capped: Math.max(0, lostNow() - film.capped), spot: spot(), setup: look.setup(), size: was };
    sess.clip = null; film.rec = null;
    if (ms) $('#time').textContent = fmtClock(ms);
    if (next && film.on) begin(next); else if (film.on) { film.phase = 'pause'; paintRun(); }
    const ok = await save(clip, rec, ended, ms, extra);
    if (film.on && !next) { if (ok) moveOn(); else arm(); }
  } finally { film.cutting = false; }
}

async function save(clip, rec, ended, ms, x) {
  const secs = (performance.now() - clip.t0) / 1000;
  if (!rec || rec.frames < 10) { if (rec) rec.cancel(); alarm(); say('That solve wasn’t filmed (no picture came in), so nothing was saved for it.', true); return false; }
  const v = await rec.stop(), when = new Date().toISOString(), stamp = when.slice(0, 19).replace(/[:T]/g, '-'), name = `camera-smart-${stamp}`, c = hub.cube, s = x.setup;
  const lost = { mismatches: x.end.mismatches - x.base.mismatches, recovered: x.end.recovered - x.base.recovered, worked: x.end.worked - x.base.worked, jumps: x.end.jumps - x.base.jumps };
  const json = {
    kind: 'camera-cube-smart', v: 2, page: 'record', when, ended, cube: $('#nameCube').value.trim(), camera: $('#nameCam').value.trim(), smartCube: c.name, note: x.spot.id,
    // moves: m = turn by centre colour (white U, green F), tc = the cube's clock, tl = arrival on the page's clock (ms); tc null = recovered from the cube's history
    // scrambledAt: the solve starts with this move (null: another scramble was done); ms: its time
    scramble: clip.scramble, scrambledAt: clip.scrambledAt, ms, startMoves: clip.startMoves, moves: clip.moves, gyro: clip.gyro, endState: C.toFaceletString(clip.state), endSolved: C.isSolved(clip.state),
    mismatches: lost.mismatches + lost.jumps, recovered: lost.recovered, worked: lost.worked, jumps: lost.jumps, packets: x.packets,
    frames: v.frames, dropped: v.dropped + x.capped, clipT0: v.t0, fps: cap.fps(), load: cap.load(), ua: navigator.userAgent, gpu: drawnBy(), size: [v.width, v.height], codec: v.codec, src: cap.settings(), flip: !!cap.flip, turned: cap.turned,
    // found from the looks at this spot, not in Setup; null: not sure yet, then it is worked out from the video
    placement: x.spot.placement, pose: s.pose, fovY: s.fovY, colour: s.colour, looks: s.looks, setup: 'auto',
  };
  try {
    await folder.write(v.blob, name + '.webm');      // the log comes last: where it is, the video is whole
    if (!folder.canPick()) await new Promise((r) => setTimeout(r, 300));
    await folder.write(new Blob([JSON.stringify(json)], { type: 'application/json' }), name + '.json');
  } catch (e) { alarm(); say(e.message, true); }
  const fps = v.frames / secs, all = v.frames + json.dropped, share = json.dropped / Math.max(1, all);
  // a computer that can't keep up at this size gets a smaller picture for the next clip
  if (share > 0.04 && mem.width > 960) { mem.width = mem.width > 1280 ? 1280 : 960; film.resize = true; }
  mem.clips.push({ file: name, spot: x.spot.id, ms, turns: clip.moves.length, fps: +fps.toFixed(1), size: v.width, mb: +(v.bytes / 1e6).toFixed(1), at: Date.now(), bad: problem({ fps, share, lost, ended, looks: s.looks }) });
  keep(); beep(880); window.__rec.last = { json, blob: v.blob }; say(ms ? `Saved: ${fmtClock(ms)}` : 'Saved.');
  paintClips(); paintSpots(); paint(); paintRun();
  return true;
}
/** what is wrong with a clip, in a few words, or '' */
function problem({ fps, share, lost, ended, looks }) {
  if (lost.mismatches || lost.jumps) return 'some turns were lost, so it can’t be used';
  if (fps < 25) return `only ${fps.toFixed(0)} pictures a second`;
  if (share > 0.08) return `${(100 * share).toFixed(0)}% of the pictures were lost`;
  if (looks && looks.n >= 5 && looks.found < 0.4) return 'the cube was hard to find in the picture';
  return ended === 'solved' ? '' : 'cut off in the middle';
}

function moveOn() {
  const done = spot(), next = nextSpot();
  drop(); film.phase = 'pause'; beep(660, 880, 1100);
  if (next) { mem.spot = next.id; keep(); look.reset(); }
  film.after = done.id === 'D' && ROUND1.every((s) => count(s.id) >= s.n) ? 'round1' : next ? 'next' : 'all';
  if (film.resize) { film.resize = false; run(); }
  paintSpots(); paintRun();
}
/** the camera stands where it should: go on */
function resume() { if (film.phase !== 'pause') return; look.reset(); say(''); arm(); }

function lost() {
  alarm(); const c = sess.clip, rec = film.rec; sess.clip = null; film.rec = null; film.phase = 'lost'; known = false;
  if (rec) rec.cancel();
  say(c && c.moves.length ? 'The cube disconnected, so this solve wasn’t saved.' : '', true); paintRun();
}
/** this attempt doesn't count: start over */
function throwAway() { if (!film.on || film.cutting || film.phase === 'pause') return; drop(); known = known && !!hub.connected(); say('Not saved.'); film.phase = 'wait'; arm(); }
function stop(message = '') {
  if (!film.on) return;
  film.on = false; clearInterval(film.timer); drop(); film.phase = 'idle'; awake(false); guide.seq++;
  document.body.classList.remove('filming'); say(message, !!message); if (film.resize) { film.resize = false; run(); }
  paint(); paintRun(); paintSpots();
}

// ---------------------------------------------------------------- what you see
let gpuName = null;

const step = (id, state, text) => { const e = $(id); e.dataset.state = state; e.querySelector('.rs-say').textContent = text; };
function paint() {
  const cam = camOn(), on = hub.connected(), c = hub.cube, solved = on && C.isSolved(stateNow()), dir = folder.current(), s = cam ? cap.settings() : null;
  step('#stCam', cam ? 'ok' : 'todo', cam ? `${s.label || 'Camera'} · ${s.width}×${s.height}` : 'A phone on a USB cable, or a webcam.');
  $('#btnCam').textContent = cam ? 'Stop camera' : 'Start camera'; $('#btnCam').classList.toggle('primary', !cam);
  step('#stCube', on ? (known || solved ? 'ok' : 'half') : 'todo', on ? `${c.name}${c.battery != null ? ` · battery ${c.battery}%` : ''}${solved ? '' : known ? ' · not solved' : ' · solve it, or press “It is solved” if it already is'}` : autoText() || 'Your GAN cube. Turn a layer to wake it.');
  $('#btnCube').textContent = on ? 'Cube settings' : 'Connect cube'; $('#btnCube').classList.toggle('primary', !on); $('#btnSolved').hidden = !on || known || solved;
  const pick = folder.canPick();
  step('#stDir', folderOk() ? 'ok' : 'todo', !pick ? 'This browser saves them as downloads.' : dir && dir.ready ? `“${dir.name}”` : dir ? `“${dir.name}”, as last time. The browser only needs your OK again.` : 'Where the videos go. Pick a disk with room: about 80 MB per solve.');
  $('#btnDir').hidden = !pick; $('#btnDir').textContent = dir && dir.ready ? 'Another folder' : dir ? 'Use it again' : 'Choose folder'; $('#btnDir').classList.toggle('primary', !(dir && dir.ready));
  const names = $('#nameCube').value.trim() && $('#nameCam').value.trim();
  $('#btnStart').disabled = !ready();
  $('#startWhy').textContent = !recordingSupported() ? 'This browser can’t record video. Use Edge, Chrome or Opera.' : !cam ? 'Start the camera first.' : !on ? 'Connect the cube first.' : !folderOk() ? 'Choose a folder first.' : !names ? 'Fill in the names of the cube and the camera.' : '';
  $('#gpuNote').hidden = !noCard();
  paintChecks();
}
const chip = (id, state, text, title = '') => { const e = $(id); e.dataset.state = state; e.querySelector('b').textContent = text; e.title = title; };
function paintChecks() {
  if (!camOn()) { for (const id of ['#ckFps', '#ckLight', '#ckCube', '#ckRead']) chip(id, '', '–'); $('#advice').textContent = ''; return; }
  const fps = cap.fps(), s = look.summary(), tips = [];
  chip('#ckFps', fps === null ? 'bad' : fps >= 45 ? 'ok' : fps >= 25 ? 'half' : 'bad', fps === null ? 'no picture' : `${fps.toFixed(0)} per second`);
  if (fps !== null && fps < 45) tips.push('Under 45 pictures a second blurs fast turns. A phone on USB gives 60.');
  if (cap.frozen()) tips.push('The picture doesn’t change at all. Is the camera app running?');
  if (!s) { const t = look.failed ? 'not checked' : look.ep ? 'looking…' : 'loading…'; for (const id of ['#ckLight', '#ckCube', '#ckRead']) chip(id, '', t); } else {
    const l = s.luma; chip('#ckLight', l === null ? '' : l < 60 ? 'bad' : l < 85 ? 'half' : l > 215 ? 'half' : 'ok', l === null ? '–' : l < 60 ? 'too dark' : l < 85 ? 'a bit dark' : l > 215 ? 'too bright' : 'good');
    if (l !== null && l < 85) tips.push('More light: dark pictures blur when you turn fast.');
    const seen = s.found >= 0.5, text = !seen ? 'not found' : { ok: `${s.faces} side${s.faces === 1 ? '' : 's'}`, edge: 'cut off', close: 'too close', far: 'far away' }[s.framing];
    chip('#ckCube', !seen ? 'bad' : s.framing !== 'ok' ? 'half' : s.faces >= 2 ? 'ok' : 'half', text);
    if (!seen) tips.push('Hold the cube where you will solve and point the camera at it.'); else if (s.framing === 'edge') tips.push('Part of the cube is outside the picture.'); else if (s.framing === 'close') tips.push('Move the camera back a little.'); else if (s.framing === 'far') tips.push('Move the camera closer.'); else if (s.faces < 2) tips.push('The camera sees one side only. Two or three at once are much better.');
    chip('#ckRead', s.agree === null ? '' : 'ok', s.agree === null ? '–' : `${Math.round(100 * s.agree)}% right`, 'How many stickers Camera Cube reads right today. A low number is no problem: that is what these recordings are for.');
  }
  $('#advice').textContent = tips[0] || (s && s.found >= 0.5 ? 'This spot looks good.' : '');
}

function paintSpots() {
  const card = (s) => { const n = count(s.id), done = n >= s.n, on = s.id === mem.spot;
    return `<button type="button" class="r-spot${on ? ' on' : ''}${done ? ' done' : ''}" data-spot="${s.id}" aria-pressed="${on}">${drawing(s)}<span><b>${esc(s.title)}</b><small>${esc(s.how)}</small><i>${done ? '✓ ' : ''}${n} of ${s.n}</i></span></button>`; };
  const n1 = ROUND1.reduce((a, s) => a + Math.min(s.n, count(s.id)), 0), n2 = ROUND2.reduce((a, s) => a + count(s.id), 0);
  $('#round1').innerHTML = ROUND1.map(card).join(''); $('#round2').innerHTML = ROUND2.map(card).join('');
  $('#n1').textContent = `${n1} of 12`; $('#n2').textContent = n2 ? `${n2} so far` : '';
  if (n1 >= 12 && !$('#more').dataset.seen) { $('#more').open = true; $('#more').dataset.seen = 1; }
}
function paintRun() {
  const p = film.phase, s = spot(), n = count(s.id);
  $('#run').dataset.phase = p; $('#btnStart').hidden = film.on; $('#btnStop').hidden = !film.on; $('#btnToss').hidden = !film.on || !['scramble', 'solve'].includes(p); $('#btnGo').hidden = p !== 'pause';
  $('#runSpot').textContent = film.on ? `${s.title} · ${n + (p === 'pause' ? 0 : 1)} of ${s.n}` : '';
  const g = p === 'scramble' && sess.clip && sess.clip.scrambledAt !== null;
  $('#runTitle').textContent = { idle: '', wait: 'Solve the cube to begin', scramble: g ? 'Scrambled. Solve it whenever you like' : 'Scramble it: white on top, green in front', solve: 'Solving', lost: 'Turn a layer: your cube connects by itself', pause: film.after === 'round1' ? 'That’s the most important part done!' : film.after === 'all' ? 'Everything is recorded!' : `Now move the camera: ${s.title.toLowerCase()}` }[p];
  $('#runMore').textContent = p === 'pause' ? (film.after === 'round1' ? 'Stop here if you like: these 12 are the test. More teaches it more, one change at a time. Next: ' + s.title.toLowerCase() + '. ' + s.how : film.after === 'all' ? 'Thank you. There is nothing left to do.' : s.how + ' Press the button when it stands still.') : p === 'solve' ? 'Hold the solved cube still until you hear the beep.' : '';
  $('#btnGo').textContent = film.after === 'all' ? 'Record more' : 'The camera is ready';
  if (p !== 'solve' && p !== 'scramble') { $('#scr').textContent = ''; $('#scrFix').textContent = ''; $('#time').textContent = ''; } else if (p === 'scramble' && !g) $('#time').textContent = '';
  else if (g) $('#time').textContent = fmtClock(0);
}
function paintClips() {
  const list = mem.clips.slice(-60).reverse(), T = mem.clips.reduce((a, c) => a + c.turns, 0);
  $('#clips').hidden = !list.length; $('#clipSum').textContent = `${mem.clips.length} solve${mem.clips.length === 1 ? '' : 's'}, ${T.toLocaleString('en-GB')} turns`;
  $('#clipRows').innerHTML = list.map((c) => `<tr${c.bad ? ' class="bad"' : ''}><td>${c.bad ? '⚠' : '✓'}</td><td>${esc((ALL.find((s) => s.id === c.spot) || { title: c.spot }).title)}</td><td class="num">${c.ms ? fmtClock(c.ms) : '–'}</td><td class="num">${c.turns}</td><td class="num">${c.fps}</td><td class="num">${c.mb} MB</td><td>${esc(c.bad || '')}</td><td><button type="button" class="btn ghost sm" data-del="${esc(c.file)}">Delete</button></td></tr>`).join('');
}

// ---------------------------------------------------------------- buttons
$('#btnStart').addEventListener('click', () => { say(''); start(); });
$('#btnStop').addEventListener('click', () => stop());
$('#btnToss').addEventListener('click', throwAway);
$('#btnGo').addEventListener('click', () => { film.after = ''; resume(); });
$('#btnSolved').addEventListener('click', () => hub.markSolved());
document.addEventListener('keydown', (e) => {
  if (!film.on || e.repeat || e.target.closest('input, select, textarea, dialog')) return;
  if (e.code === 'Space') { e.preventDefault(); if (film.phase === 'pause') $('#btnGo').click(); }
  if (e.code === 'Escape' && ['scramble', 'solve'].includes(film.phase)) { e.preventDefault(); throwAway(); }
});
document.addEventListener('click', async (e) => {
  const s = e.target.closest('[data-spot]'), d = e.target.closest('[data-del]');
  if (s) { if (film.on && film.phase !== 'pause') { toast('Stop filming first, then choose another spot.'); return; } mem.spot = s.dataset.spot; keep(); look.reset(); paintSpots(); paintRun(); }
  if (d) {
    if (!d.dataset.sure) { d.dataset.sure = 1; d.textContent = 'Really delete?'; d.classList.add('danger'); setTimeout(() => { if (d.isConnected) { delete d.dataset.sure; d.textContent = 'Delete'; d.classList.remove('danger'); } }, 4000); return; }
    const f = d.dataset.del;
    try { const gone = await folder.remove([f + '.webm', f + '.json']); const was = mem.clips.find((c) => c.file === f); mem.clips = mem.clips.filter((c) => c.file !== f); if (was && !film.on && ROUND1.some((s) => s.id === was.spot)) mem.spot = was.spot; keep(); paintClips(); paintSpots(); paintRun(); toast(gone ? 'Deleted.' : 'Taken off the list. The files are in your downloads.'); } catch (err) { toast(`Couldn’t delete it: ${err.message}`); }
  }
});
addEventListener('beforeunload', (e) => { if (film.on && sess.clip && sess.clip.moves.length > 5) e.preventDefault(); });
setInterval(() => { if (camOn()) paintChecks(); }, 1000);

// ---------------------------------------------------------------- start
paint(); paintSpots(); paintRun(); paintClips();
listCameras().then(() => { if (mem.camera) startCamera(false); });
folder.remember().then(paint);
preload(); fetchScramble();
autoConnect({ busy: () => film.on });
if (noCard()) $('#gpuNote').textContent = cardAdvice();
makeRoom(() => camOn() || film.on);
window.__ready = true;
