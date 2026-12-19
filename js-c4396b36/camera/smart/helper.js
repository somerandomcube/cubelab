// A GAN cube through the cube helper (tools/cube-helper), for browsers that block Bluetooth, like Opera.
// The helper runs on the same PC and passes the raw packets along. What comes back here looks like a
// Web Bluetooth device, as far as ble.js uses one, plus `mac`: the helper knows the cube's address.

import { CHR_COMMAND, CHR_STATE } from './gan4.js';

const URL_ = 'ws://localhost:47632/';

/** The helper isn't running on this PC (or it isn't Windows). */
export class NoHelper extends Error { constructor() { super('the cube helper isn’t running'); this.name = 'NoHelper'; } }

export const helperCan = () => /Windows/.test(globalThis.navigator ? navigator.userAgent : '');

const open = () => new Promise((resolve, reject) => {
  let ws; try { ws = new WebSocket(URL_); } catch { reject(new NoHelper()); return; }
  ws.onopen = () => resolve(ws); ws.onerror = () => reject(new NoHelper());
});
const toHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const fromHex = (h) => Uint8Array.from(h.match(/../g) || [], (x) => parseInt(x, 16));

/** Finds the cube (up to half a minute: it only answers while it's awake). */
export async function pickWithHelper() {
  const ws = await open();
  const device = new EventTarget(), state = new EventTarget(), writes = new Map();
  let n = 0, step = null; // step: the answer being waited for
  const ask = (op) => new Promise((resolve, reject) => { step = { resolve, reject }; ws.send(JSON.stringify({ op })); });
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
      else if (m.ev === 'busy') s.reject(new Error('another tab has the cube. Disconnect it there first'));
      else if (m.ev === 'none') s.reject(new DOMException('no cube heard', 'NotFoundError'));
      else s.resolve(m);
    }
  };
  let hit; try { hit = await ask('find'); } catch (e) { ws.close(); throw e; }
  const command = { writeValueWithResponse: (b) => new Promise((resolve, reject) => {
    if (ws.readyState !== 1) { reject(new Error('the cube disconnected')); return; }
    writes.set(++n, { resolve, reject }); ws.send(JSON.stringify({ op: 'write', id: n, hex: toHex(new Uint8Array(b.buffer || b, b.byteOffset || 0, b.byteLength)) }));
  }) };
  state.startNotifications = async () => state; // the helper starts them when it connects
  const service = { getCharacteristic: async (id) => ({ [CHR_COMMAND]: command, [CHR_STATE]: state })[id] };
  const gatt = { connect: async () => { try { await ask('connect'); } catch (e) { ws.close(); throw e; } return gatt; }, disconnect: () => ws.close(), getPrimaryService: async () => service };
  return Object.assign(device, { name: hit.name, mac: hit.mac, gatt, stale: () => ws.readyState !== 1 }); // stale: pick again to reconnect
}
