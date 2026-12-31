// A GAN cube through the cube helper (tools/cube-helper), for browsers that block Bluetooth, like Opera.
// The helper runs on the same PC and passes the raw packets along. What comes back here looks like a
// Web Bluetooth device, as far as ble.js uses one, plus `mac`: the helper knows the cube's address.
// The Android app (js/app.js) does the same on a phone.

import { CHR_COMMAND, CHR_STATE } from './gan4.js';
import { app } from '../../app.js';

const URL_ = 'ws://localhost:47632/';

/** The helper isn't running on this PC (or it isn't Windows). */
export class NoHelper extends Error { constructor() { super('the cube helper isn’t running'); this.name = 'NoHelper'; } }

export const helperCan = () => !!app || /Windows/.test(globalThis.navigator ? navigator.userAgent : '');

const open = (signal) => new Promise((resolve, reject) => {
  if (app) { const l = app.cubeLine(); if (signal) signal.addEventListener('abort', () => l.close()); resolve(l); return; } // the Android app has its own Bluetooth and speaks the same words
  let ws; try { ws = new WebSocket(URL_); } catch { reject(new NoHelper()); return; }
  if (signal) signal.addEventListener('abort', () => ws.close()); // the line this search had is closed with it
  ws.onopen = () => resolve(ws); ws.onerror = () => reject(new NoHelper());
});
const toHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const fromHex = (h) => Uint8Array.from(h.match(/../g) || [], (x) => parseInt(x, 16));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Asks a CubeLab tab in the background to let go of the cube (js/smart/auto.js listens there). */
const askTabs = () => { try { const c = new BroadcastChannel('cubelab.cube'); c.postMessage('want'); c.close(); } catch { /* then you close it yourself */ } };

/** Finds the cube (up to half a minute: it only answers while it's awake). With a signal it goes on until that stops it;
 *  looking() runs once the helper is there. */
export async function pickWithHelper(signal = null, looking = () => {}) {
  const ws = await open(signal); looking();
  const device = new EventTarget(), state = new EventTarget(), writes = new Map();
  let n = 0, step = null; // step: the answer being waited for
  const ask = (op) => new Promise((resolve, reject) => { if (ws.readyState !== 1) { reject(new Error('the cube helper stopped')); return; } step = { resolve, reject }; ws.send(JSON.stringify({ op })); });
  const gone = () => { for (const w of writes.values()) w.reject(new Error('the cube disconnected')); writes.clear(); if (step) step.reject(new Error('the cube helper stopped')); step = null; device.dispatchEvent(new Event('gattserverdisconnected')); };
  ws.onclose = gone;
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data), w = writes.get(m.id);
    if (m.ev === 'data') { const b = fromHex(m.hex); state.value = new DataView(b.buffer); state.dispatchEvent(new Event('characteristicvaluechanged')); }
    else if (w) { writes.delete(m.id); if (m.ev === 'wrote') w.resolve(); else w.reject(new Error(m.msg)); }
    else if (m.ev === 'closed') ws.close();
    else if (step) {
      const s = step; step = null;
      if (m.ev === 'error') s.reject(new Error(m.msg));
      else if (m.ev === 'busy') s.reject(Object.assign(new Error('another tab has the cube, or it is playing a game (cube helper, bottom right). Stop that first'), { name: 'Busy' }));
      else if (m.ev === 'none') s.reject(new DOMException('no cube heard', 'NotFoundError'));
      else s.resolve(m);
    }
  };
  let hit = null;
  for (let busy = 0; !hit;) {
    try { hit = await ask('find'); } catch (e) {
      if (e.name === 'Busy' && busy++ < 5) { askTabs(); await sleep(700); } else if (!(signal && e.name === 'NotFoundError')) { ws.close(); throw e; }
    }
  }
  const command = { writeValueWithResponse: (b) => new Promise((resolve, reject) => {
    if (ws.readyState !== 1) { reject(new Error('the cube disconnected')); return; }
    writes.set(++n, { resolve, reject }); ws.send(JSON.stringify({ op: 'write', id: n, hex: toHex(new Uint8Array(b.buffer || b, b.byteOffset || 0, b.byteLength)) }));
  }) };
  state.startNotifications = async () => state; // the helper starts them when it connects
  const service = { getCharacteristic: async (id) => ({ [CHR_COMMAND]: command, [CHR_STATE]: state })[id] };
  const gatt = { connect: async () => { try { await ask('connect'); } catch (e) { ws.close(); throw e; } return gatt; }, disconnect: () => ws.close(), getPrimaryService: async () => service };
  return Object.assign(device, { name: hit.name, mac: hit.mac, gatt, stale: () => ws.readyState !== 1 }); // stale: pick again to reconnect
}
