// "Try it" in the case window: the case sits on the 3D cube as if it's on the cube in your hands, and
// moves with it. Turn the alg on your own cube, whatever state that one is in, and it starts over by
// itself. Nothing here counts as a drill: it's for learning an alg and for finding your fastest one.

import * as C from '../camera/cube/cube.js';
import * as hub from '../smart/hub.js';
import { openConnect } from '../smart/connect.js';
import { autoText, onAuto } from '../smart/auto.js';
import { ORI, REL } from '../smart/quat.js';
import { humanMoves, joinHalves, writeHuman } from '../smart/human.js';
import { deal, showState, pathOf, canon, canonOf, trim } from './data.js';
import { A, algsOf } from './store.js';
import { picture, fronts } from './draw.js';
import { toPhysical, turnIn, turnsIn, pickHold, whereOff } from './hold.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])), sec = (ms) => (ms / 1000).toFixed(2);

/** → { load(alg), tries, destroy } ; onTry(alg): you finished one, tries: Map(alg → [ms, …]) */
export function mountTry(el, { set, c, alg, onTry = () => {} }) {
  const tries = new Map(); let view = null, st = null, hold = 0, slip = -1, raf = 0, alive = true, tNext = 0, tWrong = 0, seq = 0;
  const $ = (s) => el.querySelector(s), slotOf = () => (algsOf(c).find((a) => a.alg === alg) || {}).slot;
  const say = (t, cls = '') => { const s = $('.ad-say'); if (s) { s.innerHTML = t; s.className = `ad-say ${cls}`; } };

  function stage() {
    const me = ++seq; clearTimeout(tNext); clearTimeout(tWrong); cancelAnimationFrame(raf); if (view) { view.destroy(); view = null; } st = null;
    if (!hub.connected()) {
      el.innerHTML = `<div class="al-big">${picture(set, showState(set.id, alg), { ori: fronts(A.cross)[0] })}</div><div class="al-do"><div class="ad-tokens">${alg.split(' ').map((t) => `<span>${esc(t)}</span>`).join(' ')}</div><p class="hint">Connect your cube and you can do this alg right here, whatever state the cube is in.</p><p class="hint" data-auto>${autoText()}</p><div class="btn-row"><button type="button" class="btn sm" data-cube>Connect a cube</button></div></div>`; return;
    }
    el.innerHTML = '<canvas class="al-view" aria-label="The case, held like your cube"></canvas><div class="al-do"><div class="ad-tokens"></div><div class="ad-time"></div><div class="ad-say"></div><div class="btn-row"><button type="button" class="btn ghost sm" data-restart>Start again</button></div></div>';
    import('../smart/view3d.js').then(({ CubeView }) => {
      if (!alive || me !== seq) return; try { view = new CubeView($('.al-view')); } catch { view = null; $('.al-view').outerHTML = `<div class="al-big">${picture(set, showState(set.id, alg), { ori: fronts(A.cross)[0] })}</div>`; }
      start();
    });
  }
  function start() {
    if (!alive || !hub.connected()) return; clearTimeout(tNext); clearTimeout(tWrong);
    const d = deal(set, c, alg, { angle: false }), tokens = d.alg.split(' '); hold = pickHold(hold, A.cross);
    st = { ...d, tokens, states: ORI.map(() => d.state), path: pathOf(d.state, tokens), at: 0, off: false, since: 0, turns: [], over: false, total: 0 };
    if (view) { view.set(toPhysical(d.state, hold)); view.orient(hub.cube.q || ORI[hold].q, true); } paint(); say('Do it on your cube, held like the one here.'); clock();
  }
  function paint() { const b = $('.ad-tokens'); if (b && st) b.innerHTML = st.tokens.map((t, i) => `<span class="${i < st.at ? 'done' : i === st.at ? 'now' : ''}${i === st.at && st.off ? ' off' : ''}">${esc(t)}</span>`).join(' '); }
  function clock() { cancelAnimationFrame(raf); const tick = () => { const b = $('.ad-time'); if (!alive || !st || !b) return; b.textContent = sec(st.over ? st.total : st.turns.length ? performance.now() - st.turns[0].t : 0); b.className = `ad-time${st.over ? ' over' : st.turns.length ? ' run' : ''}`; if (!st.over) raf = requestAnimationFrame(tick); }; tick(); }

  function onMove(e) {
    if (view) view.turn(e.m); if (!st || st.over) return;
    st.turns.push({ m: e.m, t: e.t, q: e.q }); const n = st.turns.length; for (let o = 0; o < 24; o++) st.states[o] = C.apply(st.states[o], turnIn(o, e.p), e.dir);
    if (n >= 4 && st.turns.slice(-4).every((x) => x.m === e.m)) { start(); return; } // one layer all the way round: from the start again
    const o = [hold, ...fronts(A.cross)].find((k) => set.done(st.states[k], true));
    if (o !== undefined) { if (!hub.straight()) { hub.recentre(o); finish(o); } else if (o === hold || !hub.cube.q) finish(o); else turned(o); return; }
    let at = -1; for (const k of fronts(A.cross)) for (let i = st.path.length - 1; i > at; i--) if (C.equal(st.path[i], st.states[k])) at = i;
    if (at >= 0) { st.at = at; st.since = n; st.off = false; } else st.off = n - st.since > 2; paint();
    clearTimeout(tWrong); tWrong = setTimeout(() => { if (st && !st.over && st.turns.length === n && st.off) say(`Not solved. ${whereOff(st.turns, [{ alg }, ...algsOf(c)], A.cross)} Turn any layer all the way round to start again.`, 'bad'); }, 1200);
  }
  // right alg, seen from another side than the picture. The same difference twice running means the picture is turned, not you.
  function turned(o) {
    const d = REL[hold][o]; if (slip === d) { slip = -1; hub.nudge(hold, o); finish(o); return; }
    slip = d; st.over = true; st.total = st.turns[st.turns.length - 1].t - st.turns[0].t; clearTimeout(tWrong); say('Right alg, but you held the cube a different way round than the picture. Once more.', 'bad'); tNext = setTimeout(start, 2000);
  }
  function finish(o) {
    if (o === hold) slip = -1; clearTimeout(tWrong); st.over = true; st.at = st.tokens.length; const t = st.turns; st.total = t[t.length - 1].t - t[0].t;
    const mine = trim(canon(turnsIn(o, t))).join(), hit = [alg, ...algsOf(c).map((a) => a.alg)].find((a) => canonOf(a).join() === mine), as = hit || null, list = tries.get(as) || [], best = list.length ? Math.min(...list) : null;
    if (as) { list.push(st.total); tries.set(as, list); }
    const read = as ? '' : writeHuman(joinHalves(humanMoves(t, { start: o, gyroWeight: o === hold ? 2.5 : 0 }).moves));
    paint(); say(as === alg ? (best === null ? 'Done.' : st.total < best ? 'Done. Your best here.' : `Done. Your best here is ${sec(best)}.`) : `Solved with ${as ? `another one: <b>${esc(as)}</b>` : `<b>${esc(read)}</b>`}`, 'good'); if (as) onTry(as); tNext = setTimeout(start, as === alg ? 1100 : 2200);
  }

  const click = (e) => { const b = e.target.closest('button'); if (!b) return; if ('restart' in b.dataset) { b.blur(); start(); } else if ('cube' in b.dataset) openConnect(); };
  el.addEventListener('click', click);
  const offs = [hub.on('move', onMove), hub.on('gyro', (q) => view && view.orient(q)), hub.on('status', () => { if (hub.connected() !== !!st) stage(); }), onAuto(() => { const p = $('[data-auto]'); if (p) p.textContent = autoText(); })];
  stage();
  return {
    tries, get alg() { return alg; }, get state() { return st; }, slotOf,
    load(a) { if (a === alg) return; alg = a; slip = -1; if (hub.connected() && view) start(); else stage(); },
    destroy() { alive = false; cancelAnimationFrame(raf); clearTimeout(tNext); clearTimeout(tWrong); offs.forEach((f) => f()); el.removeEventListener('click', click); if (view) view.destroy(); view = null; el.innerHTML = ''; },
  };
}
