// Timer page: the "csTimer account" part of the Export and import window, the import dialog, and the
// automatic import that follows it.

import { touch } from './phone.js';
import { store, parseImportData, mergeImport, eventById, csStart, toast, copyText } from './state.js';
import {
  account, unlink, rememberId, noteImport, validId, uploads, download, bookmarklet, receiveLink,
  setAuto, autoId, seenStarts, markSeen, uploadsItself, askAutoUpload,
} from './cstimer-sync.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const when = (t) => (t ? new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
// localStorage holds about 5 million characters per site; leave room for everything else
const ROOM = 4_600_000;

let onImported = () => {};
let isBusy = () => false;
let linkedNow = false; // this page was opened by the bookmark, so csTimer's tab is listening

const nameKey = (s) => `${s.name}|${s.event}`;
const stampOf = (f) => (f?.modifiedTime ? JSON.stringify([f.modifiedTime, f.size, f.nsolv]) : '');
const starts = (sessions) => sessions.flatMap((s) => s.solves.map(csStart));
const UPLOAD_HOWTO = 'In csTimer, open Options and set <i>Auto export</i> to <i>With WCA Account</i> and <i>Auto Export Interval</i> to 50.';

function autoRow(a) {
  if (!a.auto) return '';
  const { on, at, error } = a.auto;
  const state = !on ? 'Off. New times only come in when you press Import.'
    : error ? `<span class="bad">${esc(error)}</span>`
      : `Checks when you open CubeLab or come back to it.${at ? ` Last check: ${esc(when(at))}.` : ''}`;
  return `<label class="cs-auto"><input type="checkbox" id="csAuto" ${on ? 'checked' : ''} /> Bring in new csTimer times by itself</label>
    <p class="sd-note">${state}</p>
    ${on && a.auto.src === 'wca' && !uploadsItself(a) ? `<p class="sd-note"><b>${a.csAuto === undefined ? 'csTimer also has to upload by itself.' : 'csTimer wasn’t uploading by itself when you linked it.'}</b> ${UPLOAD_HOWTO}</p>` : ''}`;
}

function pageUrl() {
  return new URL('index.html', location.href).href;
}

function renderAccount() {
  const box = $('#csAccountBody');
  if (!box || document.activeElement?.id === 'csId') return; // don't wipe an ID being typed
  const a = account();
  const last = a.last ? `<p class="sd-note">Last import ${esc(when(a.last.at))}: ${a.last.added} new solve${a.last.added === 1 ? '' : 's'}.</p>` : '';
  const idRow = `
    <div class="cs-id-row">
      <input id="csId" class="text-input" placeholder="csTimer user ID" value="${esc(a.id || '')}" autocomplete="off" spellcheck="false" />
      <button type="button" class="btn" id="csImportId">Import by ID</button>
    </div>
    <p class="sd-note">The ID you typed in csTimer under Export → Export to server.</p>`;
  if (a.token) {
    box.innerHTML = `
      <div class="cs-linked"><span class="cs-dot"></span><div><b>WCA account linked</b>
        <div class="muted">${esc([a.wcaId, a.name].filter(Boolean).join(' · ') || 'csTimer account')}</div></div></div>
      <div class="btn-row">
        <button type="button" class="btn primary" id="csImportWca">Import from WCA account</button>
        <div class="spacer"></div>
        <button type="button" class="btn ghost" id="csUnlink">Unlink</button>
      </div>
      ${last}
      ${autoRow(a) || '<p class="sd-note">Import once, and new times can come in by themselves after that.</p>'}
      <p class="sd-note">CubeLab sees a solve once csTimer has uploaded it: every 50 solves in one sitting with Auto export on, or right away with Export → <i>Export to WCA account</i>.</p>
      <details class="cs-more"><summary>Import by csTimer user ID instead</summary>${idRow}</details>`;
  } else {
    box.innerHTML = `
      <p class="sd-note">Bring your csTimer times over from your WCA account. Link once from cstimer.net, then new times come in by themselves.</p>
      ${touch ? `<p class="sd-note">Already linked on your PC? Switch on “Your other devices” below on both, and the times come here too.</p><ol class="cs-steps">
        <li><button type="button" class="btn sm" id="csCopyBm">Copy the link code</button></li>
        <li>Bookmark any page in this browser, then edit the bookmark: call it <b>CubeLab</b> and paste the code as its address.</li>
        <li>Open <a href="https://cstimer.net" target="_blank" rel="noopener">cstimer.net</a>. Under Export, tap <i>Login using WCA account</i> if you haven't, and <i>Export to WCA account</i>.</li>
        <li>Still there, type <b>CubeLab</b> in the address bar and tap the bookmark. CubeLab opens and offers the import.</li>
      </ol>` : `<ol class="cs-steps">
        <li>Drag this button to your bookmarks bar: <a class="btn sm cs-bm" id="csBookmark" href="${esc(bookmarklet(pageUrl()))}" title="Drag me to the bookmarks bar">⇄ csTimer → CubeLab</a></li>
        <li>Open <a href="https://cstimer.net" target="_blank" rel="noopener">cstimer.net</a>. Under Export, click <i>Login using WCA account</i> if you haven't, and <i>Export to WCA account</i> so the server has your latest times.</li>
        <li>Still on cstimer.net, click the bookmark. CubeLab opens, links your account and offers the import.</li>
      </ol>
      <p class="sd-note">On a phone: <button type="button" class="linkish" id="csCopyBm">copy the bookmark code</button> and save it as a bookmark's address by hand.</p>`}
      <details class="cs-more"><summary>Or import by csTimer user ID</summary>${idRow}${a.auto?.src === 'id' ? autoRow(a) : ''}</details>
      ${last}`;
  }
}

// The two boxes under an import: keep going by itself, and (right after linking) csTimer's own upload.
function keepBoxes(src) {
  const a = account();
  const up = linkedNow && src === 'wca' && a.csAuto !== undefined && !uploadsItself(a);
  return `<label class="cs-auto"><input type="checkbox" id="csKeep" ${a.auto && !a.auto.on && a.auto.src === src ? '' : 'checked'} /> Bring in new csTimer times by itself from now on</label>
    ${up ? '<label class="cs-auto"><input type="checkbox" id="csUp" checked /> Switch on csTimer’s own upload, every 50 solves</label>' : ''}`;
}
// Reads the boxes; resolves to a warning for the toast, or ''.
async function applyKeep(src, extra) {
  const on = !!$('#csKeep')?.checked;
  const up = !!$('#csUp')?.checked;
  setAuto({ src, on, error: '', at: Date.now(), ...extra });
  return up && !(await askAutoUpload()) ? ' · csTimer’s Auto export could not be switched on, set it in csTimer' : '';
}

async function runImport(id, label, src = 'wca') {
  const dlg = $('#csImportDialog');
  const body = $('#csImportBody');
  $('#sessionDialog').open && $('#sessionDialog').close();
  body.innerHTML = '<p class="cs-status">Asking csTimer…</p>';
  if (!dlg.open) dlg.showModal();
  const status = (t) => { const s = body.querySelector('.cs-status'); if (s) s.textContent = t; };
  let sessions;
  let file;
  try {
    const files = await uploads(id);
    if (!files.length) {
      body.innerHTML = `<p><b>Nothing on the csTimer server for ${esc(label)} yet.</b></p>
        <p class="sd-note">${src === 'wca' ? 'CubeLab can wait for csTimer’s first upload. To have your times here right away, open Export in csTimer, click <i>Export to WCA account</i>, then come back to this page.' : 'CubeLab can wait for the first upload. To have your times here right away, open Export in csTimer, click <i>Export to server</i> with this same ID, then come back to this page.'}</p>
        ${keepBoxes(src)}
        <div class="btn-row"><button class="btn ghost" value="close">Close</button><div class="spacer"></div><button type="button" class="btn primary" id="csGo">Wait for the first upload</button></div>`;
      $('#csGo').addEventListener('click', async () => {
        const on = $('#csKeep').checked;
        const warn = await applyKeep(src, { stamp: '', skip: [], to: {} });
        dlg.close();
        toast(on ? `New csTimer times will come in by themselves${warn}` : `Automatic import is off${warn}`);
      });
      return;
    }
    file = files[0];
    const data = await download(id, 0, status);
    sessions = parseImportData(data).filter((s) => s.solves.length);
  } catch (e) {
    body.innerHTML = `<p><b>Import failed.</b> ${esc(e.message || e)}</p>
      <p class="sd-note">Check your connection. If it keeps failing, export to a file in csTimer and use Import file… instead.</p>
      <div class="btn-row"><div class="spacer"></div><button class="btn" value="close">OK</button></div>`;
    return;
  }
  if (!sessions.length) {
    body.innerHTML = '<p>That upload has no solves in it.</p><div class="btn-row"><div class="spacer"></div><button class="btn" value="close">OK</button></div>';
    return;
  }
  const total = sessions.reduce((a, s) => a + s.solves.length, 0);
  body.innerHTML = `
    <p class="cs-src"><b>${esc(label)}</b> · uploaded ${esc(when(file.modifiedTime)) || 'recently'} · ${total.toLocaleString()} solves in ${sessions.length} session${sessions.length > 1 ? 's' : ''}</p>
    <div class="cs-pick">${sessions.map((s, i) => `
      <label class="cs-sess"><input type="checkbox" data-i="${i}" checked />
        <span class="nm">${esc(s.name)}</span><span class="ev">${esc(eventById(s.event).name)}</span><span class="n">${s.solves.length.toLocaleString()}</span></label>`).join('')}</div>
    <p class="sd-note">Solves go into sessions with the same name and event; ones you already have are skipped, so importing again later only adds new solves.</p>
    ${keepBoxes(src)}
    <p class="cs-room" id="csRoom"></p>
    <div class="btn-row"><button type="button" class="btn ghost" value="close">Cancel</button><div class="spacer"></div><button type="button" class="btn primary" id="csGo">Import</button></div>`;
  const picked = () => [...body.querySelectorAll('.cs-sess input')].filter((c) => c.checked).map((c) => sessions[+c.dataset.i]);
  const linked = account().auto?.to || {};
  const room = () => {
    const size = JSON.stringify(store).length + picked().reduce((a, s) => a + JSON.stringify(s.solves).length, 0);
    const el = $('#csRoom');
    const full = size > ROOM;
    el.textContent = full ? 'That is more than this browser can store for the site. Untick some old sessions.' : '';
    el.classList.toggle('bad', full);
    $('#csGo').disabled = full || !picked().length;
  };
  body.querySelector('.cs-pick').addEventListener('change', room);
  room();
  body.querySelector('[value="close"]').addEventListener('click', () => dlg.close());
  $('#csGo').addEventListener('click', async () => {
    const list = picked().map((s) => ({ ...s, to: linked[nameKey(s)] }));
    const { added, created, saved, into } = mergeImport(list);
    if (!saved) { alert('The browser refused to store that much. Nothing was imported; try fewer sessions.'); return; }
    noteImport({ added, via: label });
    markSeen(starts(sessions));
    const to = { ...linked };
    list.forEach((s, i) => { to[nameKey(s)] = into[i]; });
    const chosen = new Set(list.map(nameKey));
    const warn = await applyKeep(src, { stamp: stampOf(file), to, skip: sessions.map(nameKey).filter((k) => !chosen.has(k)) });
    dlg.close();
    onImported();
    toast(`Imported ${added.toLocaleString()} new solve${added === 1 ? '' : 's'}${created ? ` · ${created} new session${created > 1 ? 's' : ''}` : ''}${warn}`);
  });
}

// ------------------------------------------------------------------ by itself

const GAP = 60_000; // at most one look a minute
let checking = null;
let lastLook = 0;

async function look(id) {
  const [file] = await uploads(id);
  const stamp = stampOf(file);
  if (!file || (stamp && stamp === account().auto.stamp)) { setAuto({ at: Date.now(), error: '' }); return 0; }
  const all = parseImportData(await download(id));
  // never in the middle of a solve or an import by hand
  while (isBusy() || $('#csImportDialog').open) await new Promise((r) => setTimeout(r, 1000));
  if (autoId() !== id) return 0; // switched off or unlinked meanwhile
  const { skip = [], to = {} } = account().auto;
  const seen = seenStarts();
  const fresh = all.filter((s) => !skip.includes(nameKey(s)))
    .map((s) => ({ ...s, to: to[nameKey(s)], solves: s.solves.filter((x) => csStart(x) > 0 && !seen.has(csStart(x))) }))
    .filter((s) => s.solves.length);
  if (fresh.length) {
    if (JSON.stringify(store).length + JSON.stringify(fresh).length > ROOM) throw new Error('No room left in this browser for the new csTimer times. Delete some old sessions first.');
    const { added, saved, into } = mergeImport(fresh);
    if (!saved) throw new Error('This browser refused to store the new csTimer times.');
    fresh.forEach((s, i) => { to[nameKey(s)] = into[i]; });
    if (added) {
      noteImport({ added, via: 'by itself' });
      onImported();
      const names = [...new Set(into)].map((x) => store.sessions[x].name);
      toast(`${added.toLocaleString()} new solve${added === 1 ? '' : 's'} from csTimer · ${names.length > 2 ? `${names.length} sessions` : names.join(', ')}`);
    }
  }
  markSeen(starts(all));
  setAuto({ stamp, to, at: Date.now(), error: '' });
  return fresh.length;
}

// Looks for a newer csTimer upload and brings in what this page hasn't seen yet.
export function autoCheck() {
  const id = autoId();
  if (!id || checking || document.hidden || Date.now() - lastLook < GAP) return checking;
  lastLook = Date.now();
  checking = look(id)
    .catch((e) => {
      console.warn('csTimer check:', e);
      if (!(e instanceof TypeError)) lastLook = Date.now() + 10 * GAP; // e.g. full: don't download it all every minute
      setAuto({ error: e instanceof TypeError ? `Couldn't reach csTimer at ${when(Date.now())}. It will try again.` : String(e.message || e) });
    })
    .finally(() => { checking = null; });
  return checking;
}

export function importFromWca() {
  const a = account();
  if (!a.token) return false;
  runImport(a.token, a.wcaId ? `WCA ${a.wcaId}` : 'your WCA account');
  return true;
}

export function initCstimer({ imported = () => {}, busy = () => false } = {}) {
  onImported = imported;
  isBusy = busy;
  renderAccount();
  document.addEventListener('cstimer-account', renderAccount);
  $('#sessionDialog').addEventListener('click', (e) => {
    const t = e.target.closest('button, a');
    if (!t) return;
    if (t.id === 'csImportWca') { e.preventDefault(); importFromWca(); }
    else if (t.id === 'csUnlink') { e.preventDefault(); if (confirm('Unlink your csTimer WCA account from CubeLab? Your imported times stay.')) unlink(); }
    else if (t.id === 'csBookmark') { e.preventDefault(); toast('Drag this button to your bookmarks bar, then click it on cstimer.net'); }
    else if (t.id === 'csCopyBm') { e.preventDefault(); copyText(bookmarklet(pageUrl()), 'Bookmark code copied'); }
    else if (t.id === 'csImportId') {
      e.preventDefault();
      const id = $('#csId').value.trim();
      if (!validId(id)) { toast('csTimer IDs are letters and digits only'); return; }
      rememberId(id);
      runImport(id, `ID ${id}`, 'id');
    }
  });
  $('#sessionDialog').addEventListener('change', (e) => {
    if (e.target.id !== 'csAuto') return;
    setAuto({ on: e.target.checked, error: '' });
    lastLook = 0;
    autoCheck();
  });
  $('#csImportDialog').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
  receiveLink().then((a) => {
    if (!a) { setTimeout(autoCheck, 1500); return; } // after the first scramble
    linkedNow = true;
    if (a.token) { toast('csTimer WCA account linked'); importFromWca(); } else if (a.id) runImport(a.id, `ID ${a.id}`, 'id');
  });
  document.addEventListener('visibilitychange', autoCheck);
  window.addEventListener('focus', autoCheck);
}
