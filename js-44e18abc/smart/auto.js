// The cube this browser had before connects by itself: when the page opens, when you come back to the tab, and after
// it dropped out. Nothing to press and nothing to choose. Only the tab you're looking at searches, and a tab in the
// background hands the cube over when another one asks (helper.js). Disconnect switches this off, Connect on again.

import * as hub from './hub.js';
import { knownCubes } from '../camera/smart/ble.js';

const OFF = 'cubelab.smart.auto';
let opt = null, ctl = null, next = 0, state = '', was = false; // state: '' | look | nohelper | busy | off | click (this browser needs a click for it)
const fns = new Set();
/** runs whenever autoText() changes → unsubscribe */
export const onAuto = (fn) => { fns.add(fn); return () => fns.delete(fn); };
const set = (s) => { if (s === state) return; state = s; for (const f of [...fns]) { try { f(s); } catch (e) { console.error(e); } } };
const TEXT = {
  look: 'Looking for your cube. Turn a layer and it connects by itself.',
  nohelper: 'The cube helper isn’t running on this PC. Start “Cube helper” and your cube connects by itself.',
  busy: 'Another tab or app has your cube. Close it there and it connects here by itself.',
  off: 'Bluetooth is off. Switch it on and your cube connects by itself.',
};
/** what it's doing, for the page to show ('' when there's nothing to say) */
export const autoText = () => TEXT[state] || '';
/** is it on, and is there a cube to look for? */
export const autoOn = () => { try { return !!opt && localStorage.getItem(OFF) !== 'off' && knownCubes().length > 0; } catch { return false; } };
/** The Disconnect button: let go, and stay off until you connect by hand. */
export function stayOff() { try { localStorage.setItem(OFF, 'off'); } catch { /* then it's only for now */ } hub.disconnect(); tick(); }

const may = () => hub.free() && !document.hidden && autoOn() && opt.when();
function stop() { if (ctl) { const c = ctl; ctl = null; c.abort(new DOMException('stopped', 'AbortError')); } }
function tick() {
  if (!may()) { stop(); if (!document.hidden) set(''); return; }
  if (!ctl && performance.now() >= next) look();
}
async function look() {
  const me = ctl = new AbortController(); let pause = 1000, then = '';
  try { if (!(await hub.connectKnown(me.signal, () => ctl === me && set('look')))) { then = 'click'; pause = Infinity; } } catch (e) {
    if (e instanceof hub.NoHelper) { then = 'nohelper'; pause = 5000; } else if (e.name === 'Busy') { then = 'busy'; pause = 8000; } else if (/Bluetooth is off/.test(e.message)) { then = 'off'; pause = 4000; } else if (e instanceof hub.NeedMac) { then = 'click'; pause = Infinity; } else then = 'look';
  }
  if (ctl !== me) return; // stopped meanwhile
  ctl = null; next = performance.now() + pause; set(hub.connected() ? '' : then);
}
const again = (ms = 0) => { next = performance.now() + ms; tick(); };

const always = () => true, never = () => false, whens = new Set(), busies = new Set();
/** Switch it on for this page. when: is a cube any use right now? busy: is a solve running that mustn't lose the cube to another tab?
 *  Several parts of a page can ask; one that wants the cube is enough. */
export function autoConnect({ when = always, busy = never } = {}) {
  const first = !opt; whens.add(when); busies.add(busy); opt = { when: () => [...whens].some((f) => f()), busy: () => [...busies].some((f) => f()) }; if (!first) { again(); return; }
  hub.on('status', (c) => {
    // quiet for minutes and then gone: it fell asleep, so don't call it right back
    if (c.status === 'off') again(was && performance.now() - Math.max(c.lastMove, c.since) > 60000 ? 15000 : 300); else { if (c.status === 'on') ctl = null; tick(); } // found: from here nothing may call this search off
    was = c.status === 'on';
  });
  hub.on('hand', (what) => { if (!what) { again(500); return; } if (what === 'cube') { try { localStorage.removeItem(OFF); } catch { /* fine */ } } stop(); });
  document.addEventListener('visibilitychange', () => again()); addEventListener('pageshow', () => again());
  if (globalThis.BroadcastChannel) new BroadcastChannel('cubelab.cube').onmessage = () => { if (document.hidden && hub.cube.kind === 'gan' && hub.connected() && !opt.busy() && performance.now() - hub.cube.lastMove > 3000) hub.disconnect(); };
  setInterval(tick, 1000); again();
}
