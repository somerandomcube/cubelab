// What CubeLab reads out of a recorded solve: the method, the case of every step, where time went; plus
// the daily scramble, match rules and the sync merge. The solves are built from known algs (dev/sim-solves.js).
import { test, assert, eq } from './harness.js';
import { makeSolve, rng } from '/dev/sim-solves.js';
import { studyOf, summary, goalSplits, caseStats, worthDrilling, tips, waiting, ownTurn } from '../../smart/study.js';
import { loadSet } from '../../algs/data.js';

async function tally(method, n, opts = {}) {
  const t = { method: 0, cases: 0, right: 0, named: 0, algs: 0, list: [] };
  for (let i = 1; i <= n; i++) {
    const { solve, truth } = await makeSolve(i, { method, ...opts }), s = await studyOf(solve); if (!s) continue; t.list.push(s); if (s.method === method) t.method++;
    const got = s.steps.map((x) => x.case); for (const x of truth) if (x.id) { t.cases++; if (got.includes(x.id)) t.right++; } for (const x of s.steps) if (x.case) { t.algs++; if (x.alg) t.named++; }
    const time = s.steps.reduce((a, x) => a + x.recog + x.exec, 0); assert(Math.abs(time - s.total) < 30, `solve ${i}: steps add up to ${time}, the solve took ${s.total}`);
  }
  return t;
}
test('study: CFOP solves are read as CFOP with every case and alg', async () => { const t = await tally('cfop', 40); eq(t.method, 40); eq(t.right, t.cases); eq(t.named, t.algs); });
test('study: PLLs are named whatever colour the cross was', async () => { for (const holdAlg of ['', 'z2', 'x', "x'", 'z', "z'"]) { const t = await tally('cfop', 8, { holdAlg }); eq(t.right, t.cases, `hold ${holdAlg}`); } });
test('study: ZZ and Roux solves are told apart from CFOP', async () => {
  const z = await tally('zz', 40), r = await tally('roux', 40); assert(z.method >= 39, `ZZ ${z.method} of 40`); eq(r.method, 40); eq(r.right, r.cases);
});
test('study: a turn at the end of a pause still takes its own time', () => {
  // 10 turns, one every 100 ms, with a pause of half a second in front of the 6th: 1.4 s, of which 0.4 s is waiting and not 0.5
  let t = 0; const turns = Array.from({ length: 10 }, (_, i) => ({ m: 'R', t: (t += i === 0 ? 0 : i === 5 ? 500 : 100) }));
  eq(ownTurn(turns), 100); eq(waiting(turns, 0, t), { wait: 400, turn: 900 });
});
test('study: a case done as ZBLL is named', async () => { const t = await tally('cfop', 12, { zbll: true }); assert(t.right >= t.cases - 1, `${t.right} of ${t.cases}`); });
test('study: goal splits add up to the goal, and a slow case rises to the top', async () => {
  const slow = { 'pll/V perm': 2.2 }, list = []; for (let i = 1; i <= 150; i++) { const s = await studyOf((await makeSolve(i, { tps: 6 + rng(i + 9)() * 1.5, slow })).solve); if (s && s.method === 'cfop') list.push(s); }
  const u = summary(list); eq(u.rows.length, 7); assert(Math.abs(u.rows.reduce((a, r) => a + r.time, 0) - u.total) < u.total * 0.03, 'rows add up');
  for (const g of [u.total - 800, u.total - 2500, 6000]) { const q = goalSplits(list, g); assert(Math.abs(q.parts.reduce((a, p) => a + p.want, 0) - g) < 5, `goal ${g}`); assert(q.parts.every((p) => p.want >= 0), 'no negative targets'); }
  const w = worthDrilling(caseStats(list), await loadSet('pll'), list.length); eq(w.list[0].c.id, 'pll/V perm');
  for (const s of list.slice(0, 30)) for (const t of tips(s, u, null)) assert(t.save > 0 && Number.isFinite(t.save) && t.text, JSON.stringify(t));
});
test('daily: one scramble a day, the same for everyone', async () => {
  const D = await import('../../daily.js'), C = await import('../cube/cube.js'), st = async (d) => C.applyAlg(C.solved(), await D.dailyScramble('333', d));
  assert(C.equal(await st('2026-12-19'), await st('2026-12-19')), 'same day'); assert(!C.equal(await st('2026-12-19'), await st('2026-12-20')), 'next day');
  eq(await D.dailyScramble('clock', '2026-12-19'), 'UR4- DR3- DL0+ UL5+ U3- R4- D1+ L0+ ALL4+ y2 U5+ R1+ D5- L1- ALL5+');
  const t = Date.UTC(2026, 11, 19, 23, 59, 59); eq(D.nextDay(t), Date.UTC(2026, 11, 20)); assert(D.doneToday([{ ts: t - 3600e3 }], t) && !D.doneToday([{ ts: t - 3600e3 }], t + 2000), 'a new day at midnight UTC');
});
test('match: points, penalties and messages from the other side', async () => {
  const G = await import('../../match/game.js'), R = (a, b) => ({ scr: 'R', res: [a, b] }), t = (ms, pen = 0) => ({ ms, pen });
  eq([R(t(1000), t(1100)), R(t(1000, 2), t(1100)), R(t(900, 'dnf'), t(5000)), R(t(1, 'dnf'), t(1, 'dnf')), R(t(1001), t(1009)), R(t(1), null)].map(G.winner).join(), '0,1,1,-1,-1,');
  eq(G.champion({ target: 2, rounds: [R(t(1), t(50)), R(t(50), t(1)), R(t(50), t(1))] }), 1); eq(G.champion({ target: 0, rounds: [R(t(1), t(50))] }), null);
  for (const bad of ['{', '[]', 'null', '{"t":"constructor"}', '{"t":"m","m":"<b>"}', '{"t":"res","i":0,"r":{"ms":-5,"pen":0}}', '{"t":"round","i":0,"scr":"<img src=x>"}', '{"t":"cube","on":true,"state":[1]}', '{"t":"g","q":[0,0,0,0]}', '{"t":"sync","event":"333","target":5,"rounds":[{"scr":"R","res":[null]}]}']) eq(G.read(bad), null, bad);
  eq(G.cleanCode(' abc-234 '), 'ABC234'); eq(G.cleanCode('ABC10O'), null); assert(G.cleanCode(G.newCode()), 'own codes are valid');
});
test('sync: random histories on 2 or 3 devices lose nothing and end up the same', async () => { const { run } = await import('/dev/sync-test.js'); for (const r of [run(400), run(400, { calm: true })]) assert(r.ok, r.text); });
