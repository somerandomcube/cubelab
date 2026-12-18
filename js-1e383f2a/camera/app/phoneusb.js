// The phone's back camera over WebUSB, without any program on the PC: copies scrcpy's server program to
// the phone (adb.js), starts it and hands out the bytes of its video socket. Runs in phoneworker.js.
// The Python twin of this file is tools/phonecam/phonecam.py (used when CubeLab runs from its folder).

import { Adb, PhoneError, adbInterface } from './adb.js';

const SCRCPY = { version: '5.1', url: new URL('../../../vendor/scrcpy/scrcpy-server-v5.1', import.meta.url), sha256: '7adb82c9634e015df3b34d7eef44a2a0fde4cd2a5d302a886e438e47f15c1739' };
const REMOTE = '/data/local/tmp/cubelab-scrcpy-server.jar';
// 120 fps exists only in the camera's high-speed mode
const MODES = { 60: 'camera_fps=60 video_bit_rate=24000000', 120: 'camera_fps=120 video_bit_rate=40000000 camera_high_speed=true' };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const sha256 = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** One download can stall without an error (2 of 10 did on one PC), so a second and third start after 3 and 8 s. */
async function download() {
  let done = false;
  const get = async (after) => {
    await wait(after);
    if (done) return null;
    const r = await fetch(SCRCPY.url, { signal: AbortSignal.timeout(40000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.arrayBuffer();
  };
  try { return await Promise.any([get(0), get(3000), get(8000)]); } catch {
    throw new PhoneError('tools', 'The camera program for the phone didn’t load. Check the internet connection and try again.');
  } finally { done = true; }
}

let program = null;
/** The program for the phone, kept by the browser after the first time. Checked: exactly the published file is run, or nothing. */
async function loadProgram() {
  if (program) return program;
  const store = await caches.open('cubelab-phone').catch(() => null);
  const kept = store && await store.match(SCRCPY.url).then((r) => r && r.arrayBuffer()).catch(() => null);
  if (kept && await sha256(kept) === SCRCPY.sha256) return (program = new Uint8Array(kept));
  const bytes = new Uint8Array(await download());
  if (await sha256(bytes) !== SCRCPY.sha256) throw new PhoneError('tools', 'The camera program for the phone arrived damaged. Reload the page and try again.');
  if (store) await store.put(SCRCPY.url, new Response(bytes)).catch(() => { /* full: load it again next time */ });
  return (program = bytes);
}

/** The phone program's own log → what to do about it. */
function explain(log) {
  const text = log.join('\n');
  if (/CAMERA_IN_USE|MAX_CAMERAS|in use/.test(text)) return new PhoneError('busy', 'Another app on the phone is using the camera. Close it, then try again.');
  if (/CAMERA_DISABLED|disabled/.test(text)) return new PhoneError('blocked', 'The phone is blocking the camera. Unlock it, and check “Camera access” in its quick settings.');
  const err = log.find((l) => /ERROR|Exception/.test(l));
  return new PhoneError('camera', 'The phone’s camera didn’t start' + (err ? `: ${err.trim().slice(0, 200)}` : '. Unlock the phone and try again.'));
}
/** Why a running picture stopped ('' if the phone didn't say). */
export const whyEnded = (log) => (log.some((l) => l.includes('Camera disconnected'))
  ? 'Another app on the phone took the camera. On a Samsung phone that is usually “Keep screen on while viewing”: lock the phone, it goes on filming with its screen off.' : '');

/** Start the camera. Returns { read() → bytes or null at the end, close(), log }. `stopped()`: nobody wants it any more. */
export async function openPhoneCamera(usb, { stopped = () => false, ...options }) {
  const bytes = await loadProgram();
  // When a page vanished in the middle of the video (a reload), the phone restarts its side of the cable as soon
  // as the next one says hello: it is gone for about a second, and the old page may hold it a moment longer.
  let dropped = false;
  for (const t0 = performance.now(); ; await wait(250)) {
    try { return await start(usb, options, bytes); } catch (e) {
      dropped ||= e.code === 'unplugged';
      const passing = e.code === 'unplugged' || e.code === 'in-use' || (dropped && e.code === 'no-phone');
      if (!passing || stopped() || performance.now() - t0 > (dropped ? 8000 : 2500)) throw e;
    }
  }
}

async function start(usb, { fps, serial, onAsk }, bytes) {
  const devices = (await usb.getDevices()).filter((d) => !serial || d.serialNumber === serial);
  const device = devices.find(adbInterface) || devices[0];
  if (!device) throw new PhoneError('no-phone', 'No phone found on USB. Check the cable (an angled plug may only work one way up) and that USB debugging is on.');
  const adb = await new Adb(device, { onAsk }).connect();
  const log = [];
  try {
    await adb.push(REMOTE, bytes);
    const scid = (crypto.getRandomValues(new Uint32Array(1))[0] >>> 1).toString(16).padStart(8, '0');
    const run = await adb.shell(`CLASSPATH=${REMOTE} app_process / com.genymobile.scrcpy.Server ${SCRCPY.version} scid=${scid} log_level=info tunnel_forward=true `
      + `send_device_meta=false send_dummy_byte=false audio=false control=false video_source=camera camera_facing=back camera_size=1920x1080 ${MODES[fps]}`,
      (line) => { log.push(line); if (log.length > 60) log.shift(); });
    let video = null;
    for (const end = performance.now() + 12000; !video;) {   // the program needs about a second until it listens
      try { video = await adb.open(`localabstract:scrcpy_${scid}`); } catch (e) {
        if (adb.closed) throw adb.error ? new PhoneError('unplugged', 'The phone was disconnected. Check the cable.') : e;
        if (run.closed || performance.now() > end) throw explain(log);
        await wait(50);
      }
    }
    // (the phone repeats the last picture if nothing new comes: five seconds of silence = gone)
    const read = async (ms = 5000) => {
      let t; const late = new Promise((r) => { t = setTimeout(() => r(null), ms); });
      const b = await Promise.race([video.read(), late]); clearTimeout(t);
      return b;
    };
    const first = [];
    for (let n = 0; n < 28;) {   // codec, size and the first video header: from here on the camera is really running
      const b = await read(12000);
      if (!b) { await wait(300); throw explain(log); }
      first.push(b); n += b.length;
    }
    return { log, read: () => (first.length ? Promise.resolve(first.shift()) : read()), close: async () => { video.close(); await adb.close(); } };
  } catch (e) { await adb.close(); throw e; }
}
