// ZBLL trainer. Step 1: your smart cube, live on screen.

import { cube, on, connected, connectReal, disconnect, markSolved, bluetoothState, bluetoothText, NeedMac, NoHelper, helperCan } from '../smart/hub.js';
import * as C from '../camera/cube/cube.js';
import { warmUp } from '../smart/solve.js';
import { LiveCube, held } from './live.js';

const $ = (id) => document.getElementById(id), root = $('zb');
const SIDES = ['U', 'R', 'F', 'D', 'L', 'B'], COLOUR = { U: 'yellow', D: 'white', F: 'green', B: 'blue', R: 'orange', L: 'red' }; // as held
let turns = [], seen = new Set(), known = false; // known: this visit already had a cube, so it can come back without the list

const live = new LiveCube($('cube')); warmUp();

// ---------------------------------------------------------------- what's on screen
const view = (v) => { root.dataset.view = v; };
const say = (t, bad = false) => { $('say').textContent = t; $('say').classList.toggle('bad', bad); };
function paint() {
  const on_ = connected();
  $('name').textContent = on_ ? cube.name : ''; $('batt').textContent = on_ && cube.battery != null ? `${cube.battery}%` : '';
  $('state').textContent = C.isSolved(cube.state) ? 'Solved' : 'Scrambled'; $('state').classList.toggle('ok', C.isSolved(cube.state));
  $('turns').innerHTML = turns.slice(-14).map((m) => `<span>${m}</span>`).join('') || '<em>Your turns show up here</em>';
  $('sides').innerHTML = SIDES.map((s) => `<li class="${seen.has(s) ? 'on' : ''}" title="${COLOUR[s]}"><i class="c-${COLOUR[s]}"></i>${s}</li>`).join('');
  $('checked').textContent = seen.size === 6 ? 'All six sides work.' : 'Turn each side once. It should light up here and turn the same way on screen.';
}

// ---------------------------------------------------------------- the cube
on('move', (e) => {
  const m = held(e.m); turns.push(m); if (turns.length > 400) turns = turns.slice(-200);
  seen.add(m[0]); live.turn(e.m, e.state); paint();
});
on('state', (s) => { live.show(s); paint(); });
on('battery', paint);
on('status', () => {
  if (connected()) { known = cube.kind === 'gan'; turns = []; seen = new Set(); say(''); view('on'); awake(); }
  else if (root.dataset.view === 'on') { view('off'); rest(); $('go').textContent = known ? 'Reconnect' : 'Connect your cube'; say(known ? 'The cube disconnected. Turn a layer to wake it, then reconnect.' : ''); }
  paint();
});

const browser = () => (/Edg\//.test(navigator.userAgent) ? 'edge' : /OPR\//.test(navigator.userAgent) ? 'opera' : 'chrome');
let busy = false;
async function connect(mac = null) {
  if (busy) return;
  busy = true; root.classList.add('busy'); say(known ? 'Reconnecting… keep turning a layer.' : 'Connecting…');
  try { await connectReal(mac ?? (known ? '' : null)); $('mac').hidden = true; } // '' = the same cube again, without the browser's list
  catch (e) {
    const state = await bluetoothState();
    if (e instanceof NoHelper) say(bluetoothText('blocked'), true);
    else if (state === 'off') say(bluetoothText('off'), true);
    else if (e instanceof NeedMac) {
      $('mac').hidden = false; $('macIn').focus(); known = false;
      say(mac ? 'That address didn’t work. Check it and try again.' : 'This browser hides the cube’s address, and its turns can’t be read without it. Type it once and this device remembers it.', !!mac);
      $('macHow').innerHTML = `To find it: open <code>${browser()}://bluetooth-internals</code> in a new tab, go to Devices, start a scan and look for the GAN cube.`;
    } else if (e.name === 'NotFoundError') say('No cube chosen. Turn a layer to wake the cube, then try again.', true);
    else if (known) { known = false; $('go').textContent = 'Connect your cube'; say('Couldn’t reach it. Turn a layer, then pick the cube from the list.', true); }
    else say(`That didn’t work: ${e.message}`, true);
  }
  busy = false; root.classList.remove('busy');
}
$('go').addEventListener('click', () => connect());
$('mac').addEventListener('submit', (e) => { e.preventDefault(); const v = $('macIn').value.trim(); if (v) connect(v); });
$('solved').addEventListener('click', async () => { const ok = await markSolved(); $('fixSay').textContent = ok ? 'Done. The picture is solved now.' : 'The cube didn’t answer. Turn a layer and try again.'; });
$('off').addEventListener('click', () => { known = false; disconnect(); });

// ---------------------------------------------------------------- nobody touches the phone while turning, so keep its screen on
let lock = null;
async function awake() { try { if (connected() && !document.hidden && navigator.wakeLock) lock = await navigator.wakeLock.request('screen'); } catch { /* battery saver says no */ } }
function rest() { if (lock) lock.release().catch(() => {}); lock = null; }
document.addEventListener('visibilitychange', () => { if (!document.hidden) awake(); });

// ---------------------------------------------------------------- start
paint();
bluetoothState().then((s) => { if (s !== 'ok' && !connected()) say(bluetoothText(s), !(s === 'blocked' && helperCan())); });

// Testing on this PC only: ?sim = a cube you turn with the keyboard (csTimer's keys), held yellow on top.
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
  const q = new URLSearchParams(location.search), hub = await import('../smart/hub.js');
  window.zbll = { hub, live, C, turns: () => turns };
  if (q.has('sim')) { const { holdFor } = await import('../smart/sets.js'); await hub.connectVirtual(); hub.virtualHold(holdFor('W')); }
}
