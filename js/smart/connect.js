// The "Bluetooth cube" window: connect a GAN cube (or the virtual one), type its address the first
// time, put the gyro straight, and say the cube is solved. Same window on every page.

import * as main from './hub.js';
import { VIRTUAL_KEYS } from './hub.js';
import { autoOn, autoText, onAuto, stayOff } from './auto.js';
import { touch, app } from '../phone.js';

// the "It is solved" button next to a scramble (guide.js), on every page
document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-cube-solved]'); if (b) { b.blur(); main.markSolved(); } });

/** The window for one cube module (hub.js, or a second copy of it for a second cube) → a function that opens it. */
export function connectWindow(hub, { virtual = true, title = 'Bluetooth cube' } = {}) {
let dlg = null, going = false;
const auto = () => hub === main && autoOn(); // only the page's own cube is looked for by itself
const $ = (s) => dlg.querySelector(s);
const browser = () => (/Edg\//.test(navigator.userAgent) ? 'edge' : /OPR\//.test(navigator.userAgent) ? 'opera' : 'chrome');

function build() {
  dlg = document.createElement('dialog'); dlg.className = 'card-dialog bt-dialog';
  dlg.innerHTML = `<div class="sd-head"><h2>${title}</h2><button type="button" class="icon-btn" data-x aria-label="Close">✕</button></div>
    <p class="bt-say" role="status"></p>
    <form class="bt-mac" hidden><input class="text-input" placeholder="AB:12:34:56:78:9A" aria-label="Cube address" autocomplete="off" spellcheck="false" /><button class="btn primary" type="submit">Connect</button></form>
    <div class="bt-row"><button type="button" class="btn primary" data-go>Connect a GAN cube</button><a class="btn" data-edge hidden>Open in Edge</a><button type="button" class="btn" data-virt>Use the virtual cube</button></div>
    <div class="bt-row bt-live" hidden><button type="button" class="btn" data-straight title="Hold it white on top, green facing you">Straighten gyro</button><button type="button" class="btn" data-solved>My cube is solved</button><button type="button" class="btn danger" data-off>Disconnect</button></div>
    <p class="sd-note bt-app" hidden><button type="button" class="linkish" data-app>In the CubeLab app</button> your cube connects by itself, on every page.</p>
    <details class="bt-keys"><summary>Virtual cube keys</summary><div></div></details>`;
  document.body.append(dlg);
  const by = {}; for (const [k, m] of Object.entries(VIRTUAL_KEYS)) (by[m] ||= []).push(k.toUpperCase());
  $('.bt-keys div').innerHTML = Object.entries(by).map(([m, k]) => `<span><kbd>${k.join('/')}</kbd> ${m}</span>`).join('');
  const go = async (mac) => {
    going = true;
    say(state === 'blocked' ? 'Looking for the cube. Keep turning a layer…' : 'Connecting…'); dlg.classList.add('busy');
    try {
      await (mac ? hub.retryWithMac(mac) : hub.connectReal());
      say(HOLD); $('.bt-mac').hidden = true;
    } catch (e) {
      if (!(e instanceof hub.NeedMac)) $('.bt-mac').hidden = true;
      if (e instanceof hub.NoHelper) say('The cube helper isn’t running on this PC. Start “Cube helper”, then press Connect again. Or use Edge, which needs no helper.');
      else if ((await hub.bluetoothState()) === 'off') say(hub.bluetoothText('off'));
      else if (e instanceof hub.NeedMac) {
        $('.bt-mac').hidden = false; $('.bt-mac input').focus();
        say(`CubeLab couldn’t work out this cube’s address by itself, and its data can’t be read without it. Open ${browser()}://bluetooth-internals in a new tab, go to Devices, press Start scan, find “${e.device}” and type its address here (the first four pairs are enough). You only do this once.`);
      } else if (e.name === 'NotFoundError') say(`${app ? 'No cube heard.' : 'No cube chosen.'} Turn a layer to wake the cube, then try again.`);
      else say(`That didn’t work: ${e.message}`);
    }
    going = false; dlg.classList.remove('busy'); paint();
  };
  dlg.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (e.target === dlg || (b && 'x' in b.dataset)) { dlg.close(); return; }
    if (!b || b.type === 'submit') return;
    const d = b.dataset;
    if ('go' in d) go();
    else if ('app' in d) { dlg.close(); (await import('../nav.js')).openApp(); }
    else if ('virt' in d) { await hub.connectVirtual(); dlg.close(); if (touch) (await import('../state.js')).toast('Swipe a layer to turn it. Drag beside the cube to look around.', null, 6000); }
    else if ('straight' in d) say(hub.recentre() ? 'Gyro straightened.' : 'No gyro data yet. Move the cube a little and try again.');
    else if ('solved' in d) say((await hub.markSolved()) ? 'Set to solved.' : 'The cube didn’t take it. Turn a layer and try again.');
    else if ('off' in d) { if (hub === main) { stayOff(); say('Disconnected. It stays off until you press Connect.'); } else { hub.disconnect(); say(''); } }
    paint();
  });
  $('.bt-mac').addEventListener('submit', (e) => { e.preventDefault(); go($('.bt-mac input').value.trim()); });
  hub.on('status', (c) => { if (!dlg.open) return; if (c.status === 'on' && !going) { say(c.kind === 'gan' ? HOLD : ''); $('.bt-mac').hidden = true; } paint(); }); if (hub === main) onAuto(() => { if (dlg.open && !going && !hub.connected() && autoText()) say(autoText()); });
  hub.on('battery', () => dlg.open && paint());
}
const say = (t) => { $('.bt-say').textContent = t; };
const HOLD = 'Connected. Hold the cube white on top, green facing you, and press Straighten gyro.';
let state = 'ok';
// Says so when this browser can't reach a cube by itself. Windows opens microsoft-edge: links in Edge.
async function check() {
  state = await hub.bluetoothState();
  if (auto() && autoText()) say(autoText()); else if (state !== 'ok') say(hub.bluetoothText(state));
  $('[data-edge]').href = 'microsoft-edge:' + location.href.split('#')[0];
  paint();
}
function paint() {
  const on = hub.connected();
  $('.bt-live').hidden = !on; $('[data-go]').hidden = on && hub.cube.kind === 'gan'; $('[data-edge]').hidden = on || state !== 'blocked' || !!app || !hub.helperCan(); $('[data-virt]').hidden = !virtual || (on && hub.cube.kind === 'virtual');
  $('.bt-app').hidden = !!app || !/Android/.test(navigator.userAgent);
  $('.bt-keys').hidden = touch || hub.cube.kind !== 'virtual';
  $('[data-go]').disabled = !hub.supported();
  $('h2').textContent = on ? `${hub.cube.name}${hub.cube.battery != null ? ` · ${hub.cube.battery}%` : ''}` : title;
}
return function openConnect() {
  if (!dlg) build();
  say(hub.connected() ? '' : auto() && autoText() ? autoText() : hub.supported() ? 'Turn a layer to wake the cube, then press Connect.' : '');
  $('.bt-mac').hidden = true; paint(); dlg.showModal();
  if (!hub.connected()) check();
}
}
export const openConnect = connectWindow(main);
