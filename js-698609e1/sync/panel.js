// "Your other devices" in the timer's Export and import window: switch sync on or off, see how it's
// going, and get back the copies kept from before a sync changed something.

import * as sync from './times.js';
import { store, toast } from '../state.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return !t ? 'not yet' : m < 1 ? 'just now' : m < 60 ? `${m} min ago` : new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
let stop = null;
/** restore(text) → true when the copy was read back in; download(name, text) */
export function mount(box, { restore, download }) {
  sync.start(); if (stop) stop(); let was = null;
  const draw = async (st) => {
    if (box.contains(document.activeElement) && document.activeElement.matches('input') && was === (st.state === 'off')) return; was = st.state === 'off';
    if (st.state === 'off') {
      const who = sync.pairsLogin(), can = sync.pairsToken();
      box.innerHTML = `<p class="sd-note">Keeps your times and alg progress the same on every device where you switch this on. They go into a secret gist on your own GitHub account. It isn’t listed anywhere, but anyone who has its link could open it.</p>
        ${can ? `<button type="button" class="btn" data-pairs>Switch on${who ? ` with ${esc(who)}’s GitHub account` : ''}</button><p class="sd-note">Uses the token your letter pairs already sync with.</p>` : `<p class="sd-note">First <a href="${sync.TOKEN_URL}" target="_blank" rel="noopener">make a token on GitHub</a> with only “gist” ticked, then paste it here. It stays in this browser.</p><div class="cs-id-row"><input class="text-input" type="password" autocomplete="off" spellcheck="false" placeholder="GitHub token" aria-label="GitHub token" /><button type="button" class="btn" data-on>Switch on</button></div>`}<p class="sd-note bad" role="alert"></p>`; return;
    }
    const n = Object.values(store.sessions).reduce((a, s) => a + s.solves.length, 0), line = { syncing: 'Syncing…', waiting: 'Changes waiting to go up.', ok: `In sync: ${n} times.`, offline: st.msg, error: st.msg }[st.state] || '', list = await sync.backups();
    box.innerHTML = `<p class="sd-note${st.state === 'error' ? ' bad' : ''}">${esc(line)} Last sync: ${esc(ago(st.at))}${sync.login() ? `, GitHub account ${esc(sync.login())}` : ''}.</p><div class="btn-row"><button type="button" class="btn" data-now>Sync now</button><button type="button" class="btn ghost" data-off>Switch off here</button></div>
      ${list.length ? `<details><summary class="sd-note">Copies from before a sync changed your times</summary>${list.map((b, i) => `<div class="btn-row"><span class="sd-note">${esc(ago(b.at))}</span><div class="spacer"></div><button type="button" class="btn ghost sm" data-back="${i}" title="Adds back every time in this copy that’s missing now">Put back missing times</button><button type="button" class="btn ghost sm" data-save="${i}">Download</button></div>`).join('')}</details>` : ''}`;
  };
  stop = sync.onStatus(draw);
  box.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if ('now' in d) sync.syncNow(); else if ('off' in d) { sync.disconnect(); toast('Sync is off on this device. Your times stay here.'); } else if (d.back || d.save) { const c = (await sync.backups())[Number(d.back ?? d.save)]; if (!c) return; if (d.back) restore(c.text); else download(`cubelab_${new Date(c.at).toISOString().slice(0, 10)}.json`, c.text); } else if ('on' in d || 'pairs' in d) {
      const err = box.querySelector('.bad'); b.disabled = true; err.textContent = ''; try { await sync.connect('pairs' in d ? sync.pairsToken() : box.querySelector('input').value); toast('Sync is on'); } catch (x) { if (err.isConnected) { err.textContent = x.message; b.disabled = false; } else toast(x.message); }
    }
  };
}
