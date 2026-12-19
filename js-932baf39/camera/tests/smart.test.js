// Smart-cube (GAN gen4) driver against packets captured from real cubes, and the session cutter.
import { test, assert, eq, near } from './harness.js';
import * as C from '../cube/cube.js';
import { aesKey, aesEncryptBlock, aesDecryptBlock, GanCrypt, MoveLog, parsePacket, cleanMac, macFitsName, COMMANDS } from '../smart/gan4.js';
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
  for (const first of [0, 250, 65530]) for (let gap = 1; gap <= 5; gap++) for (let at = 0; at + gap <= alg.length; at++) {
    const all = alg.map((m, i) => ({ m, tc: 1000 + i * 100, serial: (first + 1 + i) & 0xffff }));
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
