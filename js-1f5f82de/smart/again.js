// "Do that pair again": the position from before one F2L pair of a solve goes back on your cube, you do only that pair, and
// both go under each other. It follows the cube by itself: the first turn starts it, the pair in its slot stops it.
// Every go is kept in this browser (cubelab.again.v1): { ts, id, pair, was: [ms, stops], got: [ms, stops] }.

import * as C from '../camera/cube/cube.js';
import * as hub from './hub.js';
import { Guide, followHtml, fixHtml } from './guide.js';
import { scrambleTo } from './solve.js';
import { scrambledState, stateAfterTurns, turnsOf } from './recon.js';
import { toLLFrame } from '../camera/recon/cases.js';
import { crossSolved, solvedPairSet } from '../camera/recon/steps.js';
import { ORI } from './quat.js';
import { loadSet } from '../algs/data.js';
import { isoSvg } from '../algs/draw.js';
import { onRound } from './round.js';
import { tapeSvg, sec, words, pairName, STOP } from '../tape.js';

const KEY = 'cubelab.again.v1';
export const goes = () => { try { const l = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(l) ? l : []; } catch { return []; } };
const keep = (g) => { try { localStorage.setItem(KEY, JSON.stringify([...goes(), g].slice(-400))); } catch { /* storage full or off: it still showed */ } };
const cap = (s) => s.replace(/^./, (c) => c.toUpperCase()), stopsText = (n) => `${words(n)} ${n === 1 ? 'stop' : 'stops'}`;
const pairsIn = (state, cross) => { const z = toLLFrame(state, cross); return crossSolved(z) ? solvedPairSet(z) : null; };

/** the position before a pair, and what counts as doing it: { state, done(state) } */
export function positionOf(solve, st, pair) {
  const turns = turnsOf(solve), s = st.steps[pair.i], start = scrambledState(solve.scr), state = stateAfterTurns(start, turns.slice(0, s.from)), after = stateAfterTurns(state, turns.slice(s.from, s.to));
  const had = pairsIn(state, st.cross) || new Set(), now = pairsIn(after, st.cross) || new Set(), want = [...new Set([...had, ...now])];
  return { state, after, turns: turns.slice(s.from, s.to), done: (q) => { const have = pairsIn(q, st.cross); return !!have && want.every((k) => have.has(k)); }, had };
}
/** The shortest way in from the F2L list, from whichever side: { alg, n, o } (o: how you hold it, an ORI index), or null */
export async function shortWay(pos, st, pair) {
  const id = st.steps[pair.i].case; if (!id) return null; const cs = (await loadSet('f2l')).byId.get(id); if (!cs) return null; let best = null;
  const holds = ORI.map((o, i) => i).filter((i) => ORI[i].u2p[3] === st.cross);
  for (const o of holds) {
    const held = C.applyAlg(pos.state, ORI[o].alg);
    for (const a of cs.algs) for (const u of ['', 'U ', 'U2 ', "U' "]) {
      const alg = tidy(u + a.alg.replace(/[()]/g, '')), n = alg.split(' ').filter((m) => m && !/^[xyz]/.test(m)).length + (/(^| )[xyz]/.test(alg) ? 1.5 : 0); if (best && n >= best.n) continue; // a rotation is worth a turn and a half
      let end; try { end = C.normalizeOrientation(C.applyAlg(held, alg)); } catch { continue; } if (pos.done(end)) best = { alg, n, o };
    }
  }
  return best && { ...best, n: Math.floor(best.n) };
}
const Q = { '': 1, 2: 2, "'": 3 };
function tidy(alg) { // U then U' U2 … in a row become one turn
  const out = []; for (const m of alg.trim().split(/\s+/)) { const f = m[0], l = out.at(-1); if (l && l[0] === f && /[URFDLB]/.test(f) && Q[m.slice(1)] && Q[l.slice(1)]) { const n = (Q[l.slice(1)] + Q[m.slice(1)]) % 4; out.pop(); if (n) out.push(f + ['', '', '2', "'"][n]); } else out.push(m); } return out.join(' ');
}

export function runAgain(el, { solve, st, pair, connect, onClose }) {
  const pos = positionOf(solve, st, pair), off = [], first = { ms: pos.turns.at(-1).t - pos.turns[0].t, stops: pair.stops.length }; let phase = 'wait', setup = null, way = null, turns = [], t0 = 0, raf = 0, got = null, dead = false, holdO = null;
  const guide = new Guide((g) => { if (phase === 'setup') { if (g.ready) hub.settle(); line(g); } });
  const $ = (s) => el.querySelector(s), held = () => C.applyAlg(pos.state, ORI[holdO].alg), pic = () => `<div class="ta-pic">${isoSvg(held(), { ori: 0, full: true })}</div>`;
  function close() { if (dead) return; dead = true; cancelAnimationFrame(raf); guide.seq++; off.forEach((f) => f()); onClose(); }
  function line(g) {
    const box = $('.scramble'), say = $('[data-say]'); if (!box) return; box.classList.toggle('ready', g.ready); box.innerHTML = followHtml(g, setup); $('.scr-fix').innerHTML = fixHtml(g).replace('so this is another way to the same scramble', 'so this is the way there from how it is now');
    say.textContent = g.ready ? 'Look at it as long as you like. Your first turn starts the clock.' : 'Turn this and your cube is back in that position:';
    $('h2').textContent = g.ready ? `Now ${pairName(pair).toLowerCase()}, in one go` : `The position before ${pairName(pair).toLowerCase()}`;
  }
  async function prepare() {
    phase = 'wait'; turns = []; got = null; cancelAnimationFrame(raf);
    el.innerHTML = `<div class="ta">${pic()}<div><h2>The position before ${pairName(pair).toLowerCase()}</h2><p data-say>Turn this and your cube is back in that position:</p><div class="scramble">${setup ? setup : '…'}</div><div class="scr-fix"></div><div class="tp-go"><button type="button" class="tp-big" data-a="connect" hidden>Connect cube</button><button type="button" class="cs-link" data-a="back">Back to the timer</button></div></div></div>`;
    if (!setup) { const r = await scrambleTo(pos.state).catch((e) => { console.error(e); return null; }); if (dead) return; if (!r) { $('.scramble').textContent = 'This position couldn’t be worked out.'; return; } setup = r.join(' '); }
    if (!hub.connected()) { $('.scramble').textContent = setup; $('[data-say]').textContent = 'Connect your cube to do it again with the clock. From a solved cube, these turns bring the position back:'; $('[data-a="connect"]').hidden = false; return; }
    phase = 'setup'; guide.load(setup, hub.cube.state);
  }
  function tick() { const b = $('.ta-time'); if (phase !== 'run' || !b) return; b.textContent = ((performance.now() - t0) / 1000).toFixed(1); raf = requestAnimationFrame(tick); }
  function begin(e) {
    phase = 'run'; t0 = e.t; turns = [{ m: e.m, t: 0 }];
    el.innerHTML = `<div class="ta">${pic()}<div><div class="ta-time" role="timer">0.0</div><p>It stops by itself when the pair is in.</p></div></div>`; tick(); if (pos.done(e.state)) finish();
  }
  async function finish() {
    phase = 'done'; cancelAnimationFrame(raf); const ms = Math.round(turns.at(-1).t), stops = turns.filter((x, i) => i && x.t - turns[i - 1].t > STOP).length; got = { ms, stops };
    keep({ ts: Date.now(), id: solve.id, pair: pair.name, was: [Math.round(first.ms), first.stops], got: [ms, stops] }); way ??= (await shortWay(pos, st, pair).catch((e) => { console.error(e); return null; })) || false; if (dead) return;
    const title = stops < first.stops ? `${cap(stopsText(first.stops))}, then ${stops ? words(stops) : 'none'}` : `${cap(stopsText(stops))} again`, span = Math.max(first.ms, ms, 1) + 60, off0 = pos.turns[0].t;
    el.innerHTML = `<div class="ta">${pic()}<div><h2>${title}</h2><div class="ta-cmp"><b>${sec(first.ms)}<small>in the solve</small></b><i data-t="a"></i><b>${sec(ms)}<small>just now</small></b><i data-t="b"></i></div><p>Both from the first turn of the pair.</p>${way ? `<p style="margin-top:18px">A short way in, held as in the picture (${way.n} turns):</p><p class="ta-alg" style="color:var(--text)">${way.alg}</p>` : ''}<div class="tp-go"><button type="button" class="tp-big" data-a="back">Next scramble</button><button type="button" class="cs-link" data-a="once">Once more</button><span>Turning any layer four times goes on, too.</span></div></div></div>`;
    const draw = () => { for (const [k, t, len] of [['a', pos.turns.map((x) => ({ m: x.m, t: x.t - off0 })), first.ms], ['b', turns, ms]]) { const b = $(`[data-t="${k}"]`); if (b) b.innerHTML = tapeSvg(t, { w: b.clientWidth, h: b.clientHeight, ms: len + 60, span, stripe: 5, label: `${sec(len)} seconds, ${t.length} turns` }); } }; draw();
  }
  off.push(
    hub.on('move', (e) => {
      if (phase === 'setup') { if (guide.ready) begin(e); else guide.move(e.m, e.state); } else if (phase === 'run') { turns.push({ m: e.m, t: Math.max(turns.at(-1).t, e.t - t0) }); if (pos.done(e.state)) finish(); }
    }),
    hub.on('state', () => { if (phase === 'setup' || phase === 'run') prepare(); }), // turns got lost: set it up from how the cube is now
    hub.on('status', () => { if (phase === 'wait' || phase === 'setup' || phase === 'run') prepare(); }),
    onRound(close, { when: () => phase === 'done' }),
  );
  const click = (e) => { const b = e.target.closest('[data-a]'); if (!b) return; b.blur(); if (b.dataset.a === 'back') close(); else if (b.dataset.a === 'connect') connect(); else if (b.dataset.a === 'once') prepare(); }; el.addEventListener('click', click); off.push(() => el.removeEventListener('click', click));
  // held so that the slot is in front of you, or as the short way in wants it
  const slotFront = () => { const h = ORI.map((o, i) => i).filter((i) => ORI[i].u2p[3] === st.cross), goal = pairsIn(pos.after, st.cross) || new Set(), key = [...goal].find((k) => !pos.had.has(k)); return h.find((i) => key && [ORI[i].u2p[1], ORI[i].u2p[2]].sort().join('-') === key) ?? h[0]; };
  holdO = slotFront(); el.innerHTML = `<div class="ta">${pic()}<div><h2>The position before ${pairName(pair).toLowerCase()}</h2></div></div>`;
  shortWay(pos, st, pair).then((w) => { way = w || false; if (w) holdO = w.o; }).catch(() => { way = false; }).then(() => { if (!dead) prepare(); });
  return { close, get phase() { return phase; }, get setup() { return setup; } };
}
