// Smart-cube (GAN gen4) driver against packets captured from real cubes, and the session cutter.
import { test, assert, eq, near } from './harness.js';
import * as C from '../cube/cube.js';
import { aesKey, aesEncryptBlock, aesDecryptBlock, GanCrypt, MoveLog, bridge, parsePacket, cleanMac, crc16, findMac, macFitsName, COMMANDS } from '../smart/gan4.js';
import { missedTurns, oneAway } from '../../smart/missed.js';
import { SmartSession } from '../smart/session.js';

const hex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));
const toHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const load = async (n) => (await fetch(`/dev/fixtures/${n}.json`)).json();

test('smart: AES-128 matches the FIPS-197 example both ways', () => {
  const w = aesKey(hex('000102030405060708090a0b0c0d0e0f')), p = hex('00112233445566778899aabbccddeeff');
  const c = aesEncryptBlock(w, p);
  eq(toHex(c), '69c4e0d86a7b0430d8cdb78070b4c55a');
  eq(toHex(aesDecryptBlock(w, c)), toHex(p));
});

test('smart: packet encryption round-trips at 16 and 20 bytes', () => {
  const g = new GanCrypt('0C:3D:5E:BD:A2:6E');
  for (const m of [COMMANDS.facelets(), COMMANDS.history(8, 3), COMMANDS.reset().slice(0, 16)]) eq(toHex(g.decrypt(g.encrypt(m))), toHex(m));
});

test('smart: addresses', () => {
  eq(cleanMac('0c-3d-5e-bd-a2-6e'), '0C:3D:5E:BD:A2:6E'); eq(cleanMac('0c3d5ebda26e'), '0C:3D:5E:BD:A2:6E');
  eq(cleanMac('0c:3d:5e'), null); eq(cleanMac('zz:3d:5e:bd:a2:6e'), null);
  eq(macFitsName('0C:3D:5E:BD:A2:6E', 'GANi4_A26E'), true); eq(macFitsName('0C:3D:5E:BD:A2:6F', 'GANi4_A26E'), false); eq(macFitsName('0C:3D:5E:BD:A2:6E', 'GAN'), null);
});

for (const name of ['gan-i4', 'gan-16ui']) {
  test(`smart: ${name} capture decodes to the reference moves, times, states and gyro`, async () => {
    const fx = await load(name), g = new GanCrypt(fx.mac), log = new MoveLog();
    const moves = [], states = [], gyro = []; let battery = null, unknown = 0;
    for (const [t, data] of fx.notify) {
      const p = parsePacket(g.decrypt(hex(data)));
      if (!p) { unknown++; continue; }
      if (p.type === 'state') states.push(C.toFaceletString(p.state));
      if (p.type === 'gyro') gyro.push(p.q);
      if (p.type === 'battery') battery = p.level;
      moves.push(...log.push(p, t).moves);
    }
    eq(moves.map((m) => [m.m, m.tc]), fx.moves);
    // the reference list starts once its page was subscribed: we also see the state packet(s) before that
    const early = states.length - fx.facelets.length;
    assert(early >= 0 && early <= 2, `${states.length} states, reference ${fx.facelets.length}`);
    eq(states.slice(early), fx.facelets); assert(states.slice(0, early).every((x) => x === fx.facelets[0]));
    eq(battery, fx.battery[fx.battery.length - 1] ?? null);
    const g0 = gyro.findIndex((q) => q.every((v, k) => Math.abs(v - fx.gyro[0][k]) < 2e-5));
    assert(g0 >= 0 && g0 <= 2, 'first gyro reading not found');
    fx.gyro.forEach((q, i) => q.forEach((v, k) => near(gyro[g0 + i][k], v, 2e-5)));
    eq([unknown, log.mismatches], [0, 0]); assert(log.checks >= 1, 'no state packet checked the move log');
    assert(C.isSolved(log.state));
  });
}

test('smart: the address is worked out from the first packets and the name, for both captures', async () => {
  for (const name of ['gan-i4', 'gan-16ui']) {
    const fx = await load(name), raw = fx.notify.map(([, d]) => hex(d)), g = new GanCrypt(fx.mac);
    for (const r of raw) { const b = g.decrypt(r); eq(crc16(b), b[18] | (b[19] << 8)); } // every packet ends in this checksum
    for (let i = 0; i + 3 <= raw.length; i += 40) eq(findMac(fx.name, raw.slice(i, i + 3)), fx.mac);
    const hurt = raw.slice(0, 6); hurt[2] = raw[2].map((x) => x ^ 5); eq(findMac(fx.name, hurt), fx.mac); // one damaged on the way
    eq(findMac('GANi4_0000', raw.slice(0, 5)), null); eq(findMac('GAN', raw.slice(0, 5)), null); eq(findMac(fx.name, raw.slice(0, 1)), null);
  }
});

test('smart: a wrong address is noticed, not decoded into moves', async () => {
  const fx = await load('gan-i4'), g = new GanCrypt('0C:3D:5E:BD:A2:6F'), log = new MoveLog();
  let n = 0;
  for (const [t, data] of fx.notify) { const p = parsePacket(g.decrypt(hex(data))); if (p) n += log.push(p, t).moves.length; }
  eq(n, 0);
});

// a simulated cube that answers history requests (packet layout as the driver reads it; no capture has one)
function historyPacket(all, req) {
  const start = req[2], count = req[4], b = new Uint8Array(20);
  b[0] = 0xd1; b[1] = 1 + count / 2; b[2] = start;
  for (let i = 0; i < count; i++) {
    const mv = all.find((m) => (m.serial & 0xff) === ((start - i) & 0xff)) || { m: 'D' };
    const v = ([1, 5, 3, 0, 4, 2]['URFDLB'.indexOf(mv.m[0])] << 1) | (mv.m[1] ? 1 : 0);
    b[3 + (i >> 1)] |= i % 2 ? v : v << 4;
  }
  return b;
}
test('smart: dropped move packets are recovered from the cube\'s history, in order, at every position', () => {
  const alg = "R U R' U' R' F R R U' R' U' R U R' F'".split(' ');
  for (const first of [0, 100, 250]) for (let gap = 1; gap <= 5; gap++) for (let at = 0; at + gap <= alg.length; at++) {
    const all = alg.map((m, i) => ({ m, tc: 1000 + i * 100, serial: (first + 1 + i) & 0xff }));
    const end = C.applyAlg(C.solved(), alg.join(' '));
    const log = new MoveLog(), got = [];
    log.push({ type: 'state', serial: first, state: C.solved() }, 0);
    const feed = (p, t) => {
      let r = log.push(p, t); got.push(...r.moves);
      for (let k = 0; r.want && k < 4; k++) { r = log.push(parsePacket(historyPacket(all, COMMANDS.history(r.want.serial, r.want.count))), t); got.push(...r.moves); }
    };
    all.forEach((m, i) => { if (i < at || i >= at + gap) feed({ type: 'moves', moves: [m] }, i * 100); });
    feed({ type: 'state', serial: all[all.length - 1].serial, state: end }, 5000);
    feed({ type: 'state', serial: all[all.length - 1].serial, state: end }, 6000);
    eq(got.map((m) => m.m), alg, `first ${first} gap ${gap} at ${at}`);
    eq([log.recovered, log.mismatches], [gap, 0], `first ${first} gap ${gap} at ${at}`);
    assert(C.equal(log.state, end));
  }
});

test('smart: a log that disagrees with the cube\'s own state is reported', () => {
  const log = new MoveLog();
  log.push({ type: 'state', serial: 5, state: C.solved() }, 0);
  log.push({ type: 'moves', moves: [{ m: 'R', tc: 1, serial: 6 }] }, 10);
  log.push({ type: 'state', serial: 6, state: C.applyAlg(C.solved(), 'U') }, 20);
  eq(log.mismatches, 1); assert(C.equal(log.state, C.applyAlg(C.solved(), 'U')));
});

test('smart session: one clip per scramble + solve, cut only when solved and still', () => {
  const s = new SmartSession(); let st = C.solved(), t = 0; const cuts = [];
  s.begin(0, st);
  const turn = (m) => { st = C.applyAlg(st, m); t += 100; s.move({ m, tc: t, tl: t, serial: 0, state: st }, t); const d = s.due(t + 50); if (d) cuts.push([d, t]); };
  const scr = "R U F' L D B R' U' F L' D' B' R U".split(' '), back = C.invertAlg(C.parseAlg(scr.join(' '))).map((m) => C.formatMove(m.face, m.amount));
  const all = [...scr, ...back]; all.forEach(turn);
  eq(cuts, []);
  eq(s.due(t + 600), null); eq(s.due(t + 1300), 'solved');
  eq(s.clip.moves.length, all.length); eq(s.clip.startMoves, []);
  s.begin(t + 1300, st); eq(s.due(t + 60000), null, 'an idle solved cube is not a clip');
  // a clip that runs too long is cut at a pause, and the next one knows how the cube got where it is
  turn('R'); turn('U');
  eq(s.due(t + 500), null);
  eq(s.due(1300 + 2800 + 180000 + 5000), 'long');
  eq(s.begin(t + 200000, st).startMoves, ['R', 'U']);
});

test('smart session: the solve is timed from its first turn once the scramble on screen is done', () => {
  const quarter = (a) => C.parseAlg(a).flatMap((m) => (Math.abs(m.amount) === 2 ? [m.face, m.face] : [C.formatMove(m.face, m.amount)]));
  const scr = "R2 U F' L2 D B R' U2", back = C.invertAlg(C.parseAlg(scr)).map((m) => C.formatMove(m.face, m.amount)).join(' ');
  const run = (alg, done, { lost = false } = {}) => { const s = new SmartSession(); let st = C.solved(), t = 0; s.begin(0, st); s.aim(alg);
    const turn = (m, dt) => { t += dt; st = C.applyAlg(st, m); s.move({ m, tc: lost ? null : t + 7000, tl: t + 30, state: st }, t); };
    quarter(done).forEach((m) => turn(m, 300)); t += 8000; quarter(back).forEach((m) => turn(m, 100)); return s; };
  const n = quarter(scr).length;
  let s = run(scr, scr); eq(s.clip.scrambledAt, n); eq(s.time(), (n - 1) * 100);
  s = run(scr, scr + " R R'"); eq(s.clip.scrambledAt, n + 2, 'a turn too many, taken back, is still scrambling');
  s = run("F R U", scr); eq(s.clip.scrambledAt, null); eq(s.time(), null, 'another scramble: no time');
  s = run(null, scr); eq(s.time(), null);
  s = run(scr, scr, { lost: true }); eq(s.time(), (n - 1) * 100, 'without the cube’s clock, the arrival times');
});

// ---------------------------------------------------------------- a bad connection, minute by minute
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const randomAlg = (n, r) => { const out = []; let f0 = ''; while (out.length < n) { const f = 'URFDLB'[Math.floor(r() * 6)]; if (f === f0) continue; f0 = f; out.push(f + (r() < 0.5 ? "'" : '')); } return out; };
const movePacket = (ms, solvedAt = -1) => { const b = new Uint8Array(20); let o = 0; ms.forEach((m) => { b.set([1, 7, m.tc & 255, (m.tc >> 8) & 255, (m.tc >> 16) & 255, (m.tc >> 24) & 255, m.serial & 255, (m.serial >> 8) & 255, [2, 32, 8, 1, 16, 4]['URFDLB'.indexOf(m.m[0])] | (m.m[1] ? 64 : 0)], o); o += 9; if (m.serial === solvedAt && o + 6 <= 18) { b.set([2, 4, m.tc & 255, (m.tc >> 8) & 255, 0, 0], o); o += 6; } }); return b; };

/** A cube behind a connection that drops `loss` of everything, both ways. history: does it answer history requests? */
function lossy({ seed, loss, history = true, first = 0, turns = 60, stateLoss = loss, reply = 70 }) {
  const r = rng(seed), alg = randomAlg(turns, r), all = []; let t = 500, state = C.solved();
  const log = new MoveLog(), got = [], later = []; let lastAt = 0, jumped = 0, asked = 0, agree = null;
  alg.forEach((m, i) => { t += 60 + r() * 140 + (r() < 0.06 ? 900 : 0); all.push({ m, at: Math.round(t), tc: Math.round(t) + 4000, serial: (first + 1 + i) & 0xff }); });
  const end = C.applyAlg(C.solved(), alg.join(' ')), T = all[all.length - 1].at, at = (time) => all.filter((m) => m.at <= time);
  const stateNow = (time) => ({ type: 'state', serial: (first + at(time).length) & 0xff, state: C.applyAlg(C.solved(), at(time).map((m) => m.m).join(' ')) });
  const take = (x, time) => { if (!x) return; got.push(...x.moves.map((m) => ({ ...m, seen: time }))); if (x.jumped) jumped += x.jumped; };
  log.push({ type: 'state', serial: first, state: C.solved() }, 0);
  let k = 0;
  for (let now = 0; now < T + 8000; now += 20) {
    const chase = () => { const g = log.giveUp(now); if (g) { take(g, now); return; } const a = log.due(now); if (!a) return; asked++; if (r() < loss) return; later.push([now + reply, a]); };
    while (k < all.length && all[k].at <= now) { const two = k + 1 < all.length && all[k + 1].at <= now + 25 && r() < 0.5 ? 2 : 1, pk = all.slice(k, k + two); k += two; if (r() >= loss) { take(log.push(parsePacket(movePacket(pk)), now), now); chase(); } }
    while (later.length && later[0][0] <= now) { const a = later.shift()[1]; if (a.state) { if (r() >= loss) { take(log.push(stateNow(now), now), now); chase(); } } else if (history && r() >= loss) { take(log.push(parsePacket(historyPacket(all, COMMANDS.history(a.history.serial, a.history.count))), now), now); chase(); } }
    if (now % 1000 === 0 && now && r() >= stateLoss) { take(log.push(stateNow(now), now), now); chase(); }
    if (now % 100 === 0) chase();
    if (agree === null && now >= T && C.equal(log.state, end)) agree = now - T;
  }
  return { alg, all, got, log, end, jumped, asked, agree };
}

test('smart: over a bad connection every turn still arrives, in order, with a sensible time', () => {
  const late = []; let guessed = 0, gone = 0, off = [];
  for (let seed = 1; seed <= 120; seed++) {
    const loss = [0, 0.05, 0.15, 0.3][seed % 4], first = [0, 240, 120][seed % 3], x = lossy({ seed, loss, first });
    assert(C.equal(x.log.state, x.end), `seed ${seed} loss ${loss}: wrong state`); eq(x.log.mismatches, 0); late.push(x.agree);
    if (loss === 0.3 && x.jumped) { gone++; continue; }   // hardly a connection at all: there the state is what counts
    if (x.log.worked) { assert(loss > 0.1 && C.equal(C.applyAlg(C.solved(), x.got.map((m) => m.m).join(' ')), x.end), `seed ${seed}: worked out wrong`); continue; }   // the same state another way
    eq(x.got.map((m) => m.m), x.alg, `seed ${seed} loss ${loss}`); eq(x.jumped, 0, `seed ${seed}`);
    x.got.forEach((m, i) => { if (m.tc === null) { if (m.te !== undefined) { guessed++; off.push(Math.abs(m.te - x.all[i].tc)); } } else eq(m.tc, x.all[i].tc); });
    if (!loss) assert(x.asked <= 12, `asked ${x.asked} times on a clean connection`);
  }
  late.sort((a, b) => a - b); off.sort((a, b) => a - b);
  window.__smart = { late: [late[60], late[108], late[119]], guessed, off: [off[off.length >> 1], off[Math.floor(off.length * 0.9)]] };
  window.__smart.gone = gone; assert(gone <= 4, `${gone} of 30 lost turns`); assert(guessed > 100); assert(late[119] < 4000, `slowest ${late[119]} ms`); assert(late[60] < 400, `median ${late[60]} ms`);
});

test('smart: a cube that never answers about its history: turns are worked out from its state, never stuck', () => {
  let worked = 0, jumps = 0; const late = [];
  for (let seed = 1; seed <= 60; seed++) {
    const x = lossy({ seed, loss: 0.08, history: false, stateLoss: 0.08 });
    assert(C.equal(x.log.state, x.end), `seed ${seed} ended wrong`); eq(x.log.mismatches, 0); worked += x.log.worked; jumps += x.log.jumps; late.push(x.agree);
    eq(C.equal(C.applyAlg(C.solved(), x.got.map((m) => m.m).join(' ')), x.end) || x.jumped > 0, true, `seed ${seed}`);
  }
  late.sort((a, b) => a - b); window.__smart2 = { worked, jumps, late: [late[30], late[54], late[59]] };
  assert(worked > 20);
});

test('smart: the cube starts counting again (after a reset): turns keep coming', () => {
  const log = new MoveLog(); log.push({ type: 'state', serial: 90, state: C.applyAlg(C.solved(), 'R U') }, 0);
  for (const t of [1000, 2000]) log.push({ type: 'state', serial: 0, state: C.solved() }, t);
  const r = log.push({ type: 'moves', moves: [{ m: 'F', tc: 5, serial: 1 }] }, 2500);
  eq(r.moves.map((m) => m.m), ['F']); assert(C.equal(log.state, C.applyAlg(C.solved(), 'F')));
});

test('smart: the cube counts its turns to 255 and then from 0: none is taken for an old one', () => {
  // what a real i4 sent on 2026-12-20, 12:17:20, around the restart
  const hex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16)), log = new MoveLog(), got = [];
  log.push({ type: 'state', serial: 254, state: C.solved() }, 0);
  ['0107c17c1700ff00410000000000000000007538', '0107607d1700000060000000000000000000721b', '0107b87d1700010004000000000000000000f348', '0107527e17000200420000000000000000004d3c'].forEach((p, i) => { const r = log.push(parsePacket(hex(p)), 100 * i); got.push(...r.moves.map((m) => m.m)); eq(r.want, null); });
  eq(got.length, 4); eq(log.last, 2); assert(C.equal(log.state, C.applyAlg(C.solved(), got.join(' '))));
  for (let i = 0; i < 600; i++) eq(log.push({ type: 'moves', moves: [{ m: 'R', tc: i, serial: (3 + i) % 256 }] }, 1000 + i).moves.length, 1, `turn ${i}`);
});

test('smart: one late old state does not undo anything', () => {
  const log = new MoveLog(); log.push({ type: 'state', serial: 4, state: C.solved() }, 0);
  log.push({ type: 'moves', moves: [{ m: 'F', tc: 5, serial: 5 }] }, 100); log.push({ type: 'state', serial: 4, state: C.solved() }, 110); log.push({ type: 'state', serial: 4, state: C.solved() }, 130);
  eq(log.last, 5); assert(C.equal(log.state, C.applyAlg(C.solved(), 'F')));
});

test('smart: packets with two events: two turns, a turn and "solved now", "solved now" and a turn', () => {
  const a = { m: 'R', tc: 70000, serial: 255 }, b = { m: "L'", tc: 70020, serial: 0 };
  let p = parsePacket(movePacket([a, b])); eq(p.moves.map((m) => [m.m, m.serial, m.tc]), [['R', 255, 70000], ["L'", 0, 70020]]); eq(p.solved, null);
  p = parsePacket(movePacket([a], 255)); eq([p.moves.length, p.solved], [1, 255]);
  const x = new Uint8Array(20); x.set([2, 4, 1, 2, 3, 4]); x.set(movePacket([b]).slice(0, 9), 6); p = parsePacket(x); eq([p.moves.map((m) => m.m), p.solved], [["L'"], 255]);
  eq(parsePacket(new Uint8Array(20)), null);
});

test('smart: the cube says "solved" and we disagree: its state is asked for at once', () => {
  const log = new MoveLog(); log.push({ type: 'state', serial: 199, state: C.applyAlg(C.solved(), 'U') }, 0);
  log.push(parsePacket(movePacket([{ m: 'R', tc: 70000, serial: 200 }], 200)), 1000); eq(log.due(1000), { state: true });
});

test('smart: turns between two states', () => {
  for (const alg of ['R', "R U'", "R U F'", "R U F' D", "R U F' D B", "R U F' D B L'"]) { const to = C.applyAlg(C.solved(), alg), n = alg.split(' ').length, b = bridge(C.solved(), to, n); eq(b.length, n); assert(C.equal(C.applyAlg(C.solved(), b.join(' ')), to)); }
  eq(bridge(C.solved(), C.applyAlg(C.solved(), 'R U F'), 2), null);
});

test('smart: one or two turns the cube missed are found, an unsolved cube is not excused', () => {
  const r = rng(7); let one = 0, two = 0, slow = 0;
  for (let i = 0; i < 40; i++) {
    const solve = randomAlg(70, r), start = C.applyAlg(C.solved(), C.invertAlg(C.parseAlg(solve.join(' '))));
    const drop = new Set([Math.floor(r() * 60), ...(i % 2 ? [Math.floor(r() * 60)] : [])]), seen = solve.filter((_, k) => !drop.has(k)), end = C.applyAlg(start, seen.join(' '));
    if (C.isSolved(end) || oneAway(end)) continue;
    const t0 = performance.now(), hit = missedTurns(end, seen); slow = Math.max(slow, performance.now() - t0);
    assert(hit, `solve ${i}`); const fixed = seen.slice(); for (const g of hit.slice().reverse()) fixed.splice(g.at, 0, g.m);
    assert(C.isSolved(C.applyAlg(start, fixed.join(' ')))); if (hit.length > 1) two++; else one++;
    // really unsolved: three turns short of the end, or something else altogether
    eq(missedTurns(C.applyAlg(start, randomAlg(70, r).join(' ')), randomAlg(70, r)), null); const short = solve.slice(0, -3); if (!oneAway(C.applyAlg(start, short.join(' ')))) eq(missedTurns(C.applyAlg(start, short.join(' ')), short), null, `short ${i}`);
  }
  window.__missed = { one, two, slow: Math.round(slow) }; assert(one >= 15 && two >= 10, `${one} ${two}`);
});
