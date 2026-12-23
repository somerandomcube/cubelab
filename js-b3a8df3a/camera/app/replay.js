// Camera Cube replays (camera.html → Replays): the recorded clip is the master clock; the 3D cube
// and the move list follow it frame by frame. Clips live in IndexedDB (clipstore.js), never uploaded.

import * as C from '../cube/cube.js';
import { createPlayer } from '../../vendor.js';
import { fmtClock } from '../../state.js';
import { ClipStore, storageInfo, KEEP } from './clipstore.js';
import { cameraSolves, updateCameraSolve } from './sessions.js';
import { level } from '../decode/confidence.js';
import { checkEdit, applyEdit } from './editor.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** The moves to replay with their times (ms from the solve start; inspection < 0) and step labels. */
export function replayTimeline(solve) {
  const cam = solve.camera || {};
  const r = cam.recon;
  if (r && r.timeline) return { moves: r.timeline, startIdx: r.startIdx ?? 0, refined: true };
  const live = [...(cam.inspection || []).map((x) => ({ ...x, step: 'inspection' })), ...(cam.live || []).map((x) => ({ ...x, step: null }))]
    .map((x) => ({ m: x.m, t0: x.t, t1: x.t1 ?? x.t, step: x.step, c: null }));
  return { moves: live, startIdx: cam.startIdx ?? 0, refined: false };
}

/** Index of the last move finished by time tRel (ms from the solve start), or -1. */
export function moveAt(moves, tRel) {
  let i = -1;
  for (let k = 0; k < moves.length; k++) if (moves[k].t1 <= tRel) i = k; else break;
  return i;
}

export function initReplay(st) {
  const store = new ClipStore();
  const rp = { store, cur: null, url: null, player: null };
  st.replay = rp;
  const video = $('#rpVideo');

  async function refreshList() {
    const [solves, clips, info] = [cameraSolves().slice().reverse(), await store.list().catch(() => []), await storageInfo()];
    const byId = new Map(clips.map((c) => [c.id, c]));
    const mb = (b) => (b / 1e6).toFixed(1) + ' MB';
    $('#rpStorage').textContent = `${clips.length} clip${clips.length === 1 ? '' : 's'} (${mb(clips.reduce((s, c) => s + (c.bytes || 0), 0))})` +
      (info.usage !== null ? ` · this site uses ${mb(info.usage)} of ${mb(info.quota)}` : '') +
      (info.persisted ? ' · kept by the browser' : '') + ` · the newest ${KEEP} unpinned clips are kept`;
    $('#rpList').innerHTML = solves.map((s) => {
      const c = byId.get(s.id), cam = s.camera;
      return `<button class="rp-item${rp.cur && rp.cur.solve.id === s.id ? ' active' : ''}" data-id="${s.id}">
        <b>${fmtClock(s.ms)}</b>${cam.endSolved === false ? ' ⚠' : ''}
        <span class="hint-inline">${new Date(s.ts).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })} · ${cam.stm ?? '?'} turns${cam.recon ? '' : ' · live only'}</span>
        <span class="hint-inline">${c ? (c.pinned ? '📌 ' : '') + mb(c.bytes || 0) : 'no clip'}</span></button>`;
    }).join('') || '<div class="hint-inline">No camera solves yet.</div>';
    document.querySelectorAll('#rpList .rp-item').forEach((b) => { b.onclick = () => open(b.dataset.id); });
  }

  async function open(id) {
    const solve = cameraSolves().find((s) => s.id === id);
    if (!solve) return;
    const clip = await store.get(id).catch(() => null);
    const tl = replayTimeline(solve);
    rp.cur = { solve, clip, ...tl, shown: -2 };
    $('#rpDetail').classList.remove('hidden');
    $('#rpTitle').textContent = `${fmtClock(solve.ms)} · ${solve.scr || '(no scramble)'}`;
    const rc = solve.camera.recon;
    $('#rpNote').textContent = (rc && rc.edited ? `corrected by you (${rc.editedMoves} move${rc.editedMoves === 1 ? '' : 's'})` : tl.refined ? 'decoded again after the solve' : 'live track only') +
      (clip ? ` · ${clip.frames} frames · ${(clip.bytes / 1e6).toFixed(1)} MB` : ' · no clip stored for this solve');
    $('#rpPin').textContent = clip && clip.pinned ? 'Unpin' : 'Pin';
    for (const b of ['#rpPin', '#rpDownload', '#rpDelete', '#rpPlay', '#rpPrev', '#rpNext']) $(b).disabled = !clip;
    // move list grouped by step
    let lastStep = null;
    $('#rpMoves').innerHTML = rp.cur.moves.map((m, i) => {
      const head = m.step !== lastStep && m.step ? `<div class="rp-step">${esc(m.step)}</div>` : '';
      lastStep = m.step;
      const lv = m.edited ? 'edited' : level(m.c);
      return `${head}<span class="rp-mv${lv && lv !== 'high' ? ' c-' + lv : ''}" data-i="${i}" title="${m.edited ? 'your edit' : m.c === null || m.c === undefined ? '' : 'evidence ' + m.c + ' nats'}">${esc(m.m)}</span>`;
    }).join(' ');
    document.querySelectorAll('#rpMoves .rp-mv').forEach((el) => { el.onclick = () => seekMove(+el.dataset.i); });
    // moves to check: the ones the camera saw weakly or not at all
    const check = rp.cur.moves.map((m, i) => ({ m, i, lv: m.edited ? null : level(m.c) })).filter((x) => x.lv === 'weak' || x.lv === 'inferred');
    $('#rpCheck').innerHTML = !rp.cur.moves.some((m) => m.c !== null && m.c !== undefined) ? ''
      : check.length ? `<span>Moves to check (${check.length}):</span> ` + check.map((x) =>
        `<button data-i="${x.i}" class="${x.lv === 'inferred' ? 'c-inferred' : 'c-weak'}">${esc(x.m.m)} · ${esc(x.m.step || '')}</button>`).join('')
      : '<span>The camera saw every move clearly.</span>';
    document.querySelectorAll('#rpCheck button').forEach((b) => { b.onclick = () => seekMove(+b.dataset.i); });
    closeEditor();
    $('#rpEdit').disabled = !rp.cur.moves.length;
    if (!rp.player) rp.player = createPlayer($('#rpCube'), { background: 'none', 'control-panel': 'none' });
    if (rp.url) URL.revokeObjectURL(rp.url);
    rp.url = clip ? URL.createObjectURL(clip.blob) : null;
    rp.at = null; video.src = rp.url || '';
    $('#stage').classList.toggle('replaying', !!clip);
    update(clip ? 0 : Infinity);
    refreshList();
  }

  const relMs = (tau) => tau * 1000 - (rp.cur.clip ? rp.cur.clip.startOffsetMs : 0);
  function update(tau) {
    const cur = rp.cur;
    if (!cur) return;
    // after a jump to a move, the picture on screen began up to a frame before that moment: the move stays the one asked for
    if (rp.at != null && tau < rp.at && rp.at - tau < 0.25) tau = rp.at;
    const tRel = Number.isFinite(tau) ? relMs(tau) : Infinity;
    // +2 ms: move times are stored rounded to 1 ms, frame times are exact (a frame is 16.7 ms)
    const i = moveAt(cur.moves, tRel + 2);
    $('#rpTime').textContent = !Number.isFinite(tRel) ? '' : tRel < 0 ? `inspection ${(-tRel / 1000).toFixed(1)} s before the start` : fmtClock(Math.min(tRel, cur.solve.ms));
    if (i !== cur.shown) {
      cur.shown = i;
      document.querySelectorAll('#rpMoves .rp-mv').forEach((el) => {
        const k = +el.dataset.i;
        el.classList.toggle('done', k <= i); el.classList.toggle('now', k === i);
      });
      const done = cur.moves.slice(0, i + 1).map((m) => m.m).join(' ');
      const setup = [cur.solve.scr, C.ROTATIONS[cur.startIdx] ? C.ROTATIONS[cur.startIdx].alg : '', done].filter(Boolean).join(' ');
      rp.player.setAttribute('experimental-setup-alg', setup);
      rp.player.setAttribute('alg', '');
      if (Number.isFinite(tau)) $('#rpScrub').value = String(Math.round((1000 * tau) / Math.max(0.001, video.duration || 1)));
    }
  }
  const loop = () => {
    if (!rp.cur || !rp.url) return;
    video.requestVideoFrameCallback((now, md) => { update(md.mediaTime); loop(); });
  };
  video.addEventListener('play', () => { rp.at = null; $('#rpPlay').textContent = '❚❚'; });
  video.addEventListener('pause', () => { $('#rpPlay').textContent = '▶'; });
  video.addEventListener('seeked', () => update(video.currentTime));
  video.addEventListener('loadeddata', () => { update(video.currentTime); loop(); });

  function seekMove(i) {
    const cur = rp.cur;
    if (!cur || !cur.clip || !cur.moves.length) return;
    i = Math.max(-1, Math.min(cur.moves.length - 1, i));
    const tRel = i < 0 ? cur.moves[0].t0 - 300 : cur.moves[i].t1 + 1;   // just after move i (or before the first)
    video.pause();
    rp.at = Math.max(0, (tRel + cur.clip.startOffsetMs) / 1000); video.currentTime = rp.at;
  }
  $('#rpPlay').onclick = () => (video.paused ? video.play() : video.pause());
  $('#rpPrev').onclick = () => seekMove((rp.cur ? rp.cur.shown : 0) - 1);
  $('#rpNext').onclick = () => seekMove((rp.cur ? rp.cur.shown : -1) + 1);
  $('#rpSpeed').onchange = (e) => { video.playbackRate = +e.target.value; };
  $('#rpScrub').oninput = (e) => { video.pause(); rp.at = null; video.currentTime = (+e.target.value / 1000) * (video.duration || 0); };
  $('#rpPin').onclick = async () => {
    const c = rp.cur && rp.cur.clip; if (!c) return;
    c.pinned = !c.pinned; await store.setPinned(c.id, c.pinned);
    $('#rpPin').textContent = c.pinned ? 'Unpin' : 'Pin'; refreshList();
  };
  $('#rpDelete').onclick = async () => {
    const c = rp.cur && rp.cur.clip; if (!c) return;
    if (!confirm('Delete this clip from this browser? The solve and its reconstruction stay; the video cannot be recovered.')) return;
    await store.delete(c.id);
    open(c.id);
  };
  $('#rpDownload').onclick = () => {
    const c = rp.cur && rp.cur.clip; if (!c || !rp.url) return;
    const a = document.createElement('a');
    a.href = rp.url; a.download = `camera-cube-${new Date(rp.cur.solve.ts).toISOString().slice(0, 19).replace(/[:T]/g, '-')}.webm`;
    a.click();
  };
  // ---------------- correction editor ----------------
  function baseAlg(solve) {
    const r = solve.camera.recon;
    if (r && r.alg) return r.alg;
    const cam = solve.camera, grip = C.ROTATIONS[cam.startIdx || 0].alg;
    const insp = [grip, ...(cam.inspection || []).map((x) => x.m)].filter(Boolean).join(' ');
    return [insp ? `${insp} // inspection` : '', (cam.live || []).map((x) => x.m).join(' ')].filter(Boolean).join('\n');
  }
  function closeEditor() { $('#rpEditor').classList.add('hidden'); $('#rpEdit').classList.remove('hidden'); }
  function validate() {
    const cur = rp.cur;
    const text = $('#rpEditText').value;
    const chk = checkEdit(cur.solve.scr, text);
    $('#rpEditStatus').innerHTML = chk.error ? `✗ ${esc(chk.error)}`
      : chk.ok ? `✓ solves your scramble · ${chk.stm} turns` : `✗ does not solve your scramble — ${chk.off} sticker${chk.off === 1 ? '' : 's'} off`;
    $('#rpEditSave').disabled = !chk.ok || text.trim() === cur.editBase.trim();
    return chk;
  }
  $('#rpEdit').onclick = () => {
    const cur = rp.cur; if (!cur) return;
    if (!cur.solve.camera.recon) {   // live only: give the editor the live track as its "camera version"
      cur.solve.camera.recon = { timeline: cur.moves, startIdx: cur.startIdx, alg: baseAlg(cur.solve) };
    }
    cur.editBase = baseAlg(cur.solve);
    $('#rpEditText').value = cur.editBase;
    $('#rpEditor').classList.remove('hidden'); $('#rpEdit').classList.add('hidden');
    $('#rpRevert').classList.toggle('hidden', !cur.solve.camera.reconCamera);
    validate();
  };
  $('#rpEditText').oninput = validate;
  $('#rpEditCancel').onclick = closeEditor;
  $('#rpEditSave').onclick = async () => {
    const cur = rp.cur; if (!cur || !validate().ok) return;
    const r = await applyEdit(cur.solve, $('#rpEditText').value);
    if (!r.ok) return;
    const original = cur.solve.camera.reconCamera || cur.solve.camera.recon;
    updateCameraSolve(cur.solve.id, { recon: r.recon, reconCamera: original, corrected: true });
    open(cur.solve.id);
  };
  $('#rpRevert').onclick = () => {
    const cur = rp.cur; if (!cur || !cur.solve.camera.reconCamera) return;
    updateCameraSolve(cur.solve.id, { recon: cur.solve.camera.reconCamera, reconCamera: null, corrected: false });
    open(cur.solve.id);
  };

  rp.refreshList = refreshList; rp.open = open; rp.update = update; rp.seekMove = seekMove;
  return rp;
}
