// One smart cube per page: the real one over Bluetooth, or the virtual one (keyboard and mouse).
// Everything that uses a cube listens here, so it never matters which one is connected.
//   on('status' | 'move' | 'gyro' | 'state' | 'battery', fn) → unsubscribe ('hand': you start connecting by hand, 'cube' or 'virtual', or that ended, '')
//   move: { m: "R" | "R'", p, dir, t (ms, performance clock, smoothed by the cube's own clock), q, state }
//   'raw' (what the cube itself said, for recordings): { move: {m, tc, tl, state…} } | { gyro: [w x y z] } | { packet: bytes }, each with t

import * as C from '../camera/cube/cube.js';
import { SmartCube, NeedMac, pickCube, findKnown, smartSupported, bluetoothState, bluetoothText, helperCan, NoHelper } from '../camera/smart/ble.js';
import { qmul, qconj, qnorm, ORI, nearestOri } from './quat.js';
import { touch } from '../phone.js';

const listeners = {};
export function on(type, fn) { (listeners[type] ||= new Set()).add(fn); return () => listeners[type].delete(fn); }
const emit = (type, x) => { for (const fn of [...(listeners[type] || [])]) { try { fn(x); } catch (e) { console.error(e); } } };

export const cube = {
  kind: null,        // null | 'gan' | 'virtual'
  status: 'off',     // off | connecting | on
  name: '', battery: null, state: C.solved(),
  q: null,           // where the cube points now (world: x right, y up, z towards you), null without a gyro
  hasGyro: false, since: 0, lastMove: 0,
};
let dev = null, basis = null, raw = null, clock = null, sure = false, hands = 0; // sure: somebody has said how the cube is held; until then the gyro's zero is a guess

// ---------------------------------------------------------------- gyro
// The sensor's axes → the cube's: x stays, sensor z is the cube's up, sensor y points away from you.
// What it said lately is kept, so a finished solve can look up how the cube was held (gyroBetween).
let past = [];
function point(q, t = performance.now()) { cube.q = q; past.push({ t, q }); if (past.length > 12000) past = past.slice(-8000); emit('gyro', q); }
/** how the cube was held from t0 to t1 (performance clock): [{ t: ms since t0, q }], starting with where it was at t0 */
export function gyroBetween(t0, t1) {
  let i = past.length; while (i > 0 && past[i - 1].t > t0) i--;
  const out = [];
  for (const x of past.slice(Math.max(0, i - 1))) {
    if (x.t > t1) break;
    const t = Math.max(0, x.t - t0), b = out[out.length - 1];
    if (b && t - b.t > 300) out.push({ t: t - 120, q: b.q }); // nothing heard for a while: it lay still, it didn't drift slowly
    out.push({ t, q: x.q });
  }
  return cube.hasGyro ? out : [];
}
const toBody = ([w, x, y, z]) => [w, x, z, -y];
/** You say the cube points white up, green towards you right now (or another known way). guess: only likely */
export function recentre(ori = 0, guess = false) {
  if (!raw) return false;
  if (!guess) sure = true;
  basis = qmul(raw, qconj(ORI[ori].q)); point(ORI[ori].q);
  return true;
}
/** do we know how the cube is held? */
export const straight = () => cube.kind !== 'gan' || !raw || sure;
/** The scramble is done, so you hold it white up, green towards you. A zero we know is only nudged: onto the nearest of the 24 ways. */
export function settle(maxDeg = 35) { if (!cube.q) return false; if (!straight()) return recentre(); const n = nearestOri(cube.q); return n.deg < maxDeg && recentre(n.i); }
/** The cube was really in hold `real` when the gyro said hold `seen`: turn the zero by the difference. */
export function nudge(seen, real) {
  if (!basis || !raw || seen === real) return false;
  basis = qnorm(qmul(basis, qconj(qmul(ORI[real].q, qconj(ORI[seen].q))))); point(qnorm(qmul(qconj(basis), raw))); return true;
}
function onGyro(q, t) {
  raw = qnorm(toBody(q));
  if (!basis) { basis = raw; }
  cube.hasGyro = true; point(qnorm(qmul(qconj(basis), raw)), t);
}

// ---------------------------------------------------------------- moves
// Bluetooth delivers packets late and in clumps; the cube's own clock says when a turn really happened.
// The offset between the two clocks is the smallest delay seen lately.
function realTime(tc, t, guess) {
  if (tc === null || tc === undefined) return Math.max(cube.lastMove, guess != null && clock && clock.length ? Math.min(t, guess + Math.min(...clock.map((c) => c.off))) : t);
  const off = t - tc;
  clock = (clock || []).filter((c) => t - c.t < 60000); clock.push({ t, off });
  if (clock.length > 400) clock.shift();
  return Math.max(cube.lastMove, Math.min(t, tc + Math.min(...clock.map((c) => c.off))));
}
function onMove(m, tc, t, state, guess = null) {   // guess: the cube's clock, estimated, for a turn that had to be asked for again
  const at = realTime(tc, t, guess);
  cube.state = state || C.apply(cube.state, m[0], m.length > 1 ? -1 : 1); cube.lastMove = at;
  emit('move', { m, p: 'URFDLB'.indexOf(m[0]), dir: m.length > 1 ? -1 : 1, t: at, q: cube.q, state: cube.state });
}

function setStatus(status, extra = {}) { Object.assign(cube, { status }, extra); emit('status', cube); }
export const supported = () => smartSupported() || helperCan();
export { NeedMac, NoHelper, bluetoothState, bluetoothText, helperCan };
export const connected = () => cube.status === 'on';

/** the real cube's own log: { mismatches, recovered, worked, jumps, state } or null */
export const cubeLog = () => (dev && dev.sc && dev.sc.log) || null;

/** nothing connected, and nobody is connecting by hand */
export const free = () => cube.status === 'off' && !hands;
/** What you do by hand comes first: 'hand' stops the search that runs by itself (auto.js) and says when it may go on. */
async function byHand(what, f) { hands++; emit('hand', what); try { return await f(); } finally { hands--; if (!hands) emit('hand', ''); } }

/** Opens the browser's Bluetooth chooser (must come from a click). Throws NeedMac when the address has to be typed.
 *  mac: a typed address, or '' to reach the last cube again without the chooser. */
export const connectReal = (mac = null) => byHand('cube', async () => {
  // '' = the same cube again without the list; a line to the cube helper can't be used twice
  if (!dev || dev.virtual || mac === null || (dev.device.stale && dev.device.stale())) { const picked = await pickCube(); disconnect(); dev = { device: picked }; }
  setStatus('connecting', { kind: 'gan', name: dev.device.name || 'GAN cube' });
  try { await open(mac); } catch (e) { setStatus('off', { kind: null }); throw e; }
});
/** The cube this browser had before, without a click. Nothing shows until it's there. false: this browser needs a click for it.
 *  looking() runs when the search is really on. */
export async function connectKnown(signal, looking) {
  const old = dev && dev.device, device = await findKnown(old, signal, looking);
  if (!device) return false;
  if (device !== old) dev = { device };
  const me = dev, stop = () => me.sc && me.sc.close(); signal.addEventListener('abort', stop);
  try { if (signal.aborted) { device.gatt.disconnect(); throw signal.reason; } cube.name = device.name || 'GAN cube'; await open(null, signal); } finally { signal.removeEventListener('abort', stop); }
  return true;
}
async function open(mac, signal = null) {
  const me = dev, mine = () => dev === me && me.sc === sc; // an earlier connection to the same cube has nothing to say any more
  const sc = new SmartCube(dev.device, {
    move: (mv, t) => { if (!mine()) return; emit('raw', { move: mv, t }); onMove(mv.m, mv.tc, t, mv.state, mv.te); },
    gyro: (q, t) => { if (!mine()) return; emit('raw', { gyro: q, t }); onGyro(q, t); },
    packet: (b, t) => { if (mine()) emit('raw', { packet: b, t }); },
    state: (log) => { if (mine() && log.state) { const same = C.equal(cube.state, log.state); cube.state = log.state; if (!same) emit('state', cube.state); } },
    info: (c) => { if (!mine()) return; cube.battery = c.battery ?? cube.battery; if (c.model) cube.name = c.model; emit('battery', cube); },
    closed: () => { if (mine() && cube.status === 'on') { setStatus('off', { kind: null, q: null, hasGyro: false }); } },
  });
  me.sc = sc; basis = null; raw = null; clock = null; sure = false;
  await sc.connect(mac); if (signal && signal.aborted) { sc.close(); throw signal.reason; }
  setStatus('on', { kind: 'gan', since: performance.now(), state: sc.log.state || cube.state });
  emit('state', cube.state);
}
/** Try again on the same cube with the address typed in, without the chooser. */
export const retryWithMac = (mac) => connectReal(mac);

export function disconnect() {
  const d = dev; dev = null;
  if (d && d.sc) d.sc.close();
  if (d && d.virtual) d.virtual.stop();
  basis = null; raw = null; clock = null;
  if (cube.status !== 'off') setStatus('off', { kind: null, q: null, hasGyro: false, battery: null });
}

/** The cube in your hands is solved: start its state over. */
export async function markSolved() {
  cube.state = C.solved(); emit('state', cube.state);
  return dev && dev.sc ? dev.sc.resetSolved() : true;
}

// ---------------------------------------------------------------- virtual cube
// csTimer's keys: J/F = U U', I/K = R R', D/E = L L', H/G = F F', S/L = D D', W/O = B B',
// 5/6 = M M', U/M = r r', V/R = l l', ; / A = y y', T/Y = x, B/N = x', P/Q = z z'.
const KEYS = { j: 'U', f: "U'", i: 'R', k: "R'", d: 'L', e: "L'", h: 'F', g: "F'", s: 'D', l: "D'", w: 'B', o: "B'", 5: 'M', 6: "M'", u: 'r', m: "r'", v: 'l', r: "l'", ';': 'y', a: "y'", t: 'x', y: 'x', b: "x'", n: "x'", p: 'z', q: "z'", '[': 'S', ']': "S'" };
export const VIRTUAL_KEYS = KEYS;
class Virtual {
  constructor() {
    this.ori = 0; this.key = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.target.closest('input, textarea, select, dialog:not([data-cube-keys]), [contenteditable]')) return;
      const mv = KEYS[e.key.toLowerCase()];
      if (mv) { e.preventDefault(); e.stopImmediatePropagation(); this.play(mv, e.timeStamp || performance.now()); }
    };
    document.addEventListener('keydown', this.key, true);
  }
  play(alg, t = performance.now(), reported) {
    const r = reported(alg, this.ori);
    for (const x of r.turns) onMove(x.m, null, t, null);
    this.ori = r.end; point(ORI[this.ori].q, t);
  }
  stop() { document.removeEventListener('keydown', this.key, true); }
}
export const connectVirtual = () => byHand('virtual', async () => {
  const { reported } = await import('./human.js'); if (touch) await import('./swipe.js'); // fingers turn it, there are no keys
  disconnect();
  const v = new Virtual(), play = v.play.bind(v); v.play = (alg, t) => play(alg, t, reported);
  dev = { virtual: v }; cube.state = C.solved(); cube.lastMove = 0; cube.q = ORI[0].q;
  setStatus('on', { kind: 'virtual', name: 'Virtual cube', battery: null, hasGyro: true, since: performance.now() });
  emit('state', cube.state);
});
/** Turn the virtual cube by an alg in your own frame (tests, and the on-screen buttons). */
export const virtualTurn = (alg, t) => { if (dev && dev.virtual) dev.virtual.play(alg, t); };
export const virtualHold = (ori) => { if (dev && dev.virtual) { dev.virtual.ori = ori; point(ORI[ori].q); } };

