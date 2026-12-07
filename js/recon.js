// Reconstruction tab: pick a previous solve, watch the scramble on a 3D player,
// type in your solution and play it back CubeDB / alg.cubing.net-style.

import { EVENTS, eventById, store, session, fmtSolve, updateSolve, toast } from './state.js';
import { switchTab } from './main.js';
import { createPlayer } from './vendor.js';

const $ = (sel) => document.querySelector(sel);

let els = {};
let selEvent = null;
let selSolveId = null;

function solveList() {
  return session(selEvent).solves;
}

function renderList() {
  els.list.innerHTML = '';
  const solves = solveList().slice().reverse();
  solves.forEach((s, idx) => {
    const n = solveList().length - idx;
    const btn = document.createElement('button');
    btn.className = 'recon-item' + (s.id === selSolveId ? ' active' : '');
    const d = new Date(s.ts);
    btn.innerHTML = `<b>#${n}</b> <span class="rt">${fmtSolve(s)}</span>
      <span class="rd">${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
      ${s.recon ? '<span class="rr" title="has reconstruction">✎</span>' : ''}${s.camera ? '<span class="rr" title="Camera Cube solve">📷</span>' : ''}`;
    btn.addEventListener('click', () => selectSolve(s.id));
    els.list.appendChild(btn);
  });
  if (!solves.length) els.list.innerHTML = '<div class="empty">No solves in this session yet.</div>';
}

function selectSolve(id) {
  selSolveId = id;
  const s = solveList().find((x) => x.id === id);
  renderList();
  if (!s) {
    els.detail.classList.add('hidden');
    els.placeholder.classList.remove('hidden');
    return;
  }
  els.detail.classList.remove('hidden');
  els.placeholder.classList.add('hidden');
  els.title.textContent = `${eventById(selEvent).name} — ${fmtSolve(s)}`;
  els.scramble.textContent = s.scr || '(no scramble recorded)';
  els.moves.value = s.recon || '';
  els.player.setAttribute('puzzle', eventById(selEvent).puzzle);
  els.player.setAttribute('experimental-setup-alg', s.scr || '');
  els.player.setAttribute('alg', s.recon || '');
  updateCount();
  updateLink(s);
  showCamera(s);
}

// Camera Cube solves: the camera's reconstruction, kept apart from yours (copying it is your call)
function showCamera(s) {
  const box = $('#reconCamera');
  if (!s.camera) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  const r = s.camera.recon;
  if (r) {
    $('#reconCameraNote').textContent = r.edited ? '— corrected by you' : r.endSolved ? '— decoded again after the solve' : '— does not end solved: review';
    $('#reconCameraText').textContent = r.text;
  } else {
    $('#reconCameraNote').textContent = '— live track only (the after-solve pass did not finish)';
    $('#reconCameraText').textContent = (s.camera.live || []).map((x) => x.m).join(' ');
  }
  $('#reconCameraReplay').href = `camera.html#replay=${encodeURIComponent(s.id)}`;
  $('#btnUseCamera').onclick = () => {
    els.moves.value = r ? r.alg : (s.camera.live || []).map((x) => x.m).join(' ');
    els.moves.dispatchEvent(new Event('input'));
    toast('Camera moves copied in — press Save to keep them');
  };
}

function updateCount() {
  const tokens = els.moves.value.trim().split(/\s+/).filter((t) => t && !/^[()[\]]+$/.test(t));
  els.count.textContent = tokens.length ? `${tokens.length} moves` : '';
}

function updateLink(s) {
  const q = new URLSearchParams();
  if (s.scr) q.set('setup', s.scr);
  if (els.moves.value.trim()) q.set('alg', els.moves.value.trim());
  const puzzle = eventById(selEvent).puzzle;
  if (puzzle !== '3x3x3') q.set('puzzle', puzzle);
  els.link.href = 'https://alg.cubing.net/?' + q.toString().replaceAll('+', '%20');
}

export function openSolve(eventId, solveId) {
  selEvent = eventId;
  els.session.value = eventId;
  renderList();
  selectSolve(solveId);
  switchTab('recon');
}

export function initRecon() {
  els = {
    session: $('#reconSession'),
    list: $('#reconList'),
    detail: $('#reconDetail'),
    placeholder: $('#reconPlaceholder'),
    title: $('#reconTitle'),
    scramble: $('#reconScramble'),
    player: createPlayer($('#reconPlayer'), { background: 'none' }),
    moves: $('#reconMoves'),
    count: $('#reconCount'),
    link: $('#reconAlgLink'),
  };

  for (const ev of EVENTS) {
    const opt = document.createElement('option');
    opt.value = ev.id;
    opt.textContent = ev.name;
    els.session.appendChild(opt);
  }
  selEvent = store.current;
  els.session.value = selEvent;

  els.session.addEventListener('change', () => {
    selEvent = els.session.value;
    selSolveId = null;
    renderList();
    selectSolve(null);
  });

  els.moves.addEventListener('input', () => {
    els.player.setAttribute('alg', els.moves.value.trim());
    updateCount();
    const s = solveList().find((x) => x.id === selSolveId);
    if (s) updateLink(s);
  });

  $('#btnReconSave').addEventListener('click', () => {
    if (!selSolveId) return;
    updateSolve(selEvent, selSolveId, { recon: els.moves.value.trim() });
    toast('Reconstruction saved');
  });
  $('#btnReconCopy').addEventListener('click', () => {
    const s = solveList().find((x) => x.id === selSolveId);
    if (!s) return;
    navigator.clipboard.writeText(`${s.scr}\n\n${els.moves.value.trim()}`);
    toast('Scramble + solution copied');
  });

  document.addEventListener('tab-changed', (e) => {
    if (e.detail === 'recon') renderList();
  });
  document.addEventListener('solves-changed', () => renderList());

  renderList();
  selectSolve(null);
}
