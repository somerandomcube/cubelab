// Timer page: the "csTimer account" part of the Sessions dialog, and the import dialog.

import { store, parseImportData, mergeImport, eventById, toast } from './state.js';
import { account, unlink, rememberId, noteImport, validId, uploads, download, bookmarklet, receiveLink } from './cstimer-sync.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const when = (t) => (t ? new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
// localStorage holds about 5 million characters per site; leave room for everything else
const ROOM = 4_600_000;

let onImported = () => {};

function pageUrl() {
  return new URL('index.html', location.href).href;
}

function renderAccount() {
  const box = $('#csAccountBody');
  if (!box) return;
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
      <p class="sd-note">This pulls csTimer's latest server copy, which is only as new as your last upload. In csTimer, Export → <i>Export to WCA account</i> first, or set Options → <i>Auto Export</i> to WCA account.</p>
      <details class="cs-more"><summary>Import by csTimer user ID instead</summary>${idRow}</details>`;
  } else {
    box.innerHTML = `
      <p class="sd-note">Bring your csTimer times over from your WCA account. Link once from cstimer.net, then it's one click.</p>
      <ol class="cs-steps">
        <li>Drag this button to your bookmarks bar: <a class="btn sm cs-bm" id="csBookmark" href="${esc(bookmarklet(pageUrl()))}" title="Drag me to the bookmarks bar">⇄ csTimer → CubeLab</a></li>
        <li>Open <a href="https://cstimer.net" target="_blank" rel="noopener">cstimer.net</a>. Under Export, click <i>Login using WCA account</i> if you haven't, and <i>Export to WCA account</i> so the server has your latest times.</li>
        <li>Still on cstimer.net, click the bookmark. CubeLab opens, links your account and offers the import.</li>
      </ol>
      <p class="sd-note">On a phone: <button type="button" class="linkish" id="csCopyBm">copy the bookmark code</button> and save it as a bookmark's address by hand.</p>
      <details class="cs-more"><summary>Or import by csTimer user ID</summary>${idRow}</details>
      ${last}`;
  }
}

async function runImport(id, label) {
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
        <p class="sd-note">In csTimer, open Export and click <i>Export to WCA account</i> (or <i>Export to server</i> for an ID), then try again.</p>
        <div class="btn-row"><div class="spacer"></div><button class="btn" value="close">OK</button></div>`;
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
    <p class="cs-room" id="csRoom"></p>
    <div class="btn-row"><button type="button" class="btn ghost" value="close">Cancel</button><div class="spacer"></div><button type="button" class="btn primary" id="csGo">Import</button></div>`;
  const picked = () => [...body.querySelectorAll('.cs-sess input')].filter((c) => c.checked).map((c) => sessions[+c.dataset.i]);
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
  $('#csGo').addEventListener('click', () => {
    const list = picked();
    const { added, created, saved } = mergeImport(list);
    if (!saved) { alert('The browser refused to store that much. Nothing was imported; try fewer sessions.'); location.reload(); return; }
    noteImport({ added, via: label });
    dlg.close();
    onImported();
    toast(`Imported ${added.toLocaleString()} new solve${added === 1 ? '' : 's'}${created ? ` · ${created} new session${created > 1 ? 's' : ''}` : ''}`);
  });
}

export function importFromWca() {
  const a = account();
  if (!a.token) return false;
  runImport(a.token, a.wcaId ? `WCA ${a.wcaId}` : 'your WCA account');
  return true;
}

export function initCstimer({ imported = () => {} } = {}) {
  onImported = imported;
  renderAccount();
  document.addEventListener('cstimer-account', renderAccount);
  $('#sessionDialog').addEventListener('click', (e) => {
    const t = e.target.closest('button, a');
    if (!t) return;
    if (t.id === 'csImportWca') { e.preventDefault(); importFromWca(); }
    else if (t.id === 'csUnlink') { e.preventDefault(); if (confirm('Unlink your csTimer WCA account from CubeLab? Your imported times stay.')) unlink(); }
    else if (t.id === 'csBookmark') { e.preventDefault(); toast('Drag this button to your bookmarks bar, then click it on cstimer.net'); }
    else if (t.id === 'csCopyBm') { e.preventDefault(); navigator.clipboard.writeText(bookmarklet(pageUrl())).then(() => toast('Bookmark code copied')); }
    else if (t.id === 'csImportId') {
      e.preventDefault();
      const id = $('#csId').value.trim();
      if (!validId(id)) { toast('csTimer IDs are letters and digits only'); return; }
      rememberId(id);
      runImport(id, `ID ${id}`);
    }
  });
  $('#csImportDialog').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
  receiveLink().then((a) => {
    if (!a) return;
    if (a.token) { toast('csTimer WCA account linked'); importFromWca(); } else if (a.id) runImport(a.id, `ID ${a.id}`);
  });
}
