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
