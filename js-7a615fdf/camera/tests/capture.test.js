// Which mode of a webcam is asked for, and the short exposure (js/camera/app/capture.js), with a stand-in camera.
import { test, assert } from './harness.js';
import { Capture } from '../app/capture.js';

/** a camera with these modes [w, h, fps], as a browser chooses among them; bright(exposure in 0.1 ms) → 0–255 */
function camera(modes, bright = null) {
  const seen = { asked: 0, mode: null, exp: 'continuous' };
  const track = { label: 'test', stop() {}, getSettings: () => ({ width: seen.mode[0], height: seen.mode[1], frameRate: seen.mode[2] }),
    getCapabilities: () => (bright ? { exposureMode: ['continuous', 'manual'], exposureTime: { min: 3, max: 2047 } } : {}),
    applyConstraints: async ({ advanced: [x] }) => { seen.exp = x.exposureMode === 'manual' ? x.exposureTime : 'continuous'; } };
  const get = async ({ video: v }) => {
    seen.asked++; const ok = modes.filter(([w, h, f]) => w >= (v.width.min || 0) && h >= (v.height.min || 0) && f >= (v.frameRate.min || 0));
    if (!ok.length) throw Object.assign(new Error('no such mode'), { name: 'OverconstrainedError' });
    const far = (a, b) => Math.abs(a - b) / Math.max(a, b); // the distance the standard has browsers use
    seen.mode = ok.map((m) => [m, far(m[0], v.width.ideal) + far(m[1], v.height.ideal) + far(m[2], v.frameRate.ideal)]).sort((a, b) => a[1] - b[1])[0][0];
    return { getVideoTracks: () => [track] };
  };
  return { seen, get };
}
async function open(cam, opts, bright = null) {
  const video = { play: async () => {}, requestVideoFrameCallback() {}, set srcObject(v) { /* a stand-in stream */ }, videoWidth: 1280, videoHeight: 720 };
  const cap = new Capture(video), old = navigator.mediaDevices.getUserMedia; navigator.mediaDevices.getUserMedia = cam.get;
  if (bright) cap.brightness = () => bright(cam.seen.exp);
  try { await cap.open(undefined, opts); } finally { navigator.mediaDevices.getUserMedia = old; }
  return cap;
}

test('camera: closed or changed while it starts, no camera stays on by itself', async () => {
  const on = new Set(), waits = [], old = navigator.mediaDevices.getUserMedia; let n = 0;
  const track = (name) => { on.add(name); return { label: name, stop() { on.delete(name); }, getSettings: () => ({ width: 1280, height: 720, frameRate: 60 }), getCapabilities: () => ({ exposureMode: ['continuous', 'manual'], exposureTime: { min: 3, max: 2047 } }), applyConstraints: async () => {} }; };
  navigator.mediaDevices.getUserMedia = () => new Promise((r) => { const name = `cam${++n}`; waits.push(() => { const t = track(name); r({ getVideoTracks: () => [t] }); }); });
  const go = () => { const v = { play: async () => {}, requestVideoFrameCallback() {}, set srcObject(x) { /* */ }, videoWidth: 1280, videoHeight: 720 }, c = new Capture(v); c.brightness = () => 200; return c; }, end = (p) => p.then(() => 'open', (e) => e.name), soon = () => new Promise((r) => { setTimeout(r, 20); });
  try {
    let c = go(), a = end(c.open('1')); c.close(); waits.shift()(); assert(await a === 'AbortError' && !on.size && !c.stream, `closed before the camera came: ${await a}, on: ${[...on]}`);
    c = go(); a = end(c.open('1')); let b = end(c.open('2')); waits.shift()(); waits.shift()(); assert(await a === 'AbortError' && await b === 'open' && [...on].join() === 'cam3' && c.track.label === 'cam3', `changed: ${await a}, ${await b}, on: ${[...on]}`);
    c.close(); assert(!on.size, 'closed');
    c = go(); a = end(c.open('1')); b = end(c.open('2')); waits.pop()(); assert(await b === 'open', 'the second first'); waits.shift()(); assert(await a === 'AbortError' && [...on].join() === 'cam5' && c.track.label === 'cam5', `the late one goes: on ${[...on]}`); c.close();
    c = go(); a = end(c.open('1')); waits.shift()(); await soon(); c.close(); assert(await a === 'AbortError' && !on.size && !c.running, `closed while the light was measured: ${await a}`);
  } finally { navigator.mediaDevices.getUserMedia = old; }
});
test('camera: 60 pictures a second before more pixels, and the size of a saved setup', async () => {
  const web = camera([[1920, 1080, 30], [1280, 720, 60], [640, 480, 60]]); await open(web); assert(web.seen.mode[2] === 60 && web.seen.mode[0] === 1280, `took ${web.seen.mode}`);
  const good = camera([[1920, 1080, 60], [1280, 720, 60]]); await open(good); assert(good.seen.mode[0] === 1920, `took ${good.seen.mode}`);
  const slow = camera([[1920, 1080, 30], [640, 480, 60]]); await open(slow); assert(slow.seen.mode[0] === 1920, `took ${slow.seen.mode}`);
  const same = camera([[1920, 1080, 30], [1280, 720, 60]]); await open(same, { like: { srcWidth: 1920, srcHeight: 1080 } }); assert(same.seen.mode[0] === 1920, `took ${same.seen.mode}`);
});
test('camera: the shortest exposure that is bright enough, its own choice in the dark', async () => {
  const at = (perMs) => (e) => (e === 'continuous' ? 110 : Math.min(255, (e / 10) * perMs));
  for (const [perMs, want] of [[60, 20], [20, 40], [9, 80], [2, 'continuous']]) { const c = camera([[1280, 720, 60]], true); await open(c, {}, at(perMs)); assert(c.seen.exp === want, `${perMs} per ms: ${c.seen.exp} instead of ${want}`); }
});
