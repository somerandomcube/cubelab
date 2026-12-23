// The live check of the recording page, off the page's own thread: find the cube in one picture and read its
// stickers. The recording never waits for this, however slow the computer is.

import { FrontEndB } from '../camera/track/frontB.js';
import { CameraModel } from '../camera/track/camera.js';
import { ColourModel, priorSamples } from '../camera/track/colour.js';
import { acquire, newAcquireState } from '../camera/app/acquire.js';
import { frameClass } from '../camera/app/framing.js';
import { defaultFovY, expectedPose } from '../camera/app/calib.js';

let fe = null, acq = newAcquireState(), cam = null, size = '';

async function look({ w, h, buf, t }) {
  if (size !== `${w}x${h}`) {
    size = `${w}x${h}`; const e = expectedPose('other');
    cam = CameraModel.fromFov(w, h, defaultFovY(w, h), e.Rwc, [0, 0, e.z0]); fe.cam = cam; fe.box = null; acq = newAcquireState();
  }
  const img = { width: w, height: h, data: new Uint8ClampedArray(buf) }, t0 = performance.now();
  // pictures come a third of a second apart: the cube may have moved, so look around where it was before giving up
  const run = async () => { fe.prevPose = null; fe.moving = null; if (!fe.box) await acquire(fe, img, cam, acq, t); return fe.box ? fe.process(img, t) : { ok: false }; };
  let o = await run();
  if (!o.ok) { fe.box = null; o = await run(); }
  if (!o.ok) { fe.box = null; return { t, found: false, ms: performance.now() - t0 }; }
  acq.gotOk = true; acq.lastBox = { ...fe.box }; acq.lastOkT = t;
  // brightness of the picture where the cube is
  const b = fe.box; let s = 0, n = 0;
  for (let y = Math.max(0, b.cy - b.size / 3 | 0); y < Math.min(h, b.cy + b.size / 3); y += 3) for (let x = Math.max(0, b.cx - b.size / 3 | 0); x < Math.min(w, b.cx + b.size / 3); x += 3) { const i = (y * w + x) * 4; s += 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2]; n++; }
  return {
    t, found: true, ms: performance.now() - t0, luma: n ? s / n : null, box: { ...b }, framing: frameClass({ R: o.R, t: o.tc }, cam, w, h),
    reads: o.reads.map((r) => (r ? { p: Array.from(r.p), ...(r.pNet ? { pNet: Array.from(r.pNet) } : {}) } : null)), labs: fe.lastLabs, R: o.R, tc: o.tc,
  };
}

onmessage = async ({ data }) => {
  if (data.type === 'load') {
    try { fe = new FrontEndB(null, new ColourModel(priorSamples()), data.modelUrl ? { modelUrl: data.modelUrl } : {}); postMessage({ type: 'ready', ep: await fe.init() }); } catch (e) { postMessage({ type: 'failed', message: String(e && e.message || e) }); }
    return;
  }
  try { postMessage({ type: 'look', ...(await look(data)) }); } catch (e) { postMessage({ type: 'look', t: data.t, found: false, error: String(e && e.message || e) }); }
};
