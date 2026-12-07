// (await import('/js/speffz/selftest.js')).check() → [] when the lettering and drawings are sound.
import { makeLettering, slotOf, SPEFFZ, piecesOf } from '../bld/pieces.js';
import { FACES } from '../bld/cube.js';
import { HOME_VIEW, CORNER_VIEWS, dirOf, camera, faceNormal, facing, netCell, NET_POS, cubeSVG } from './views.js';

export function check() {
  const errors = [];
  const L = makeLettering({ c: SPEFFZ, e: SPEFFZ });
  const want = {
    UBL: 'A', UBR: 'B', UFR: 'C', UFL: 'D', LUB: 'E', LDF: 'G', FUL: 'I', FDR: 'K', RUF: 'M', RDF: 'P',
    BUR: 'Q', BDR: 'T', DFL: 'U', DFR: 'V', DBR: 'W', DBL: 'X',
    UB: 'A', UR: 'B', UF: 'C', UL: 'D', LU: 'E', LF: 'F', FU: 'I', FR: 'J', RF: 'P', RB: 'N',
    BU: 'Q', BL: 'R', BR: 'T', DF: 'U', DR: 'V', DB: 'W', DL: 'X',
  };
  for (const [name, ch] of Object.entries(want)) if (L[slotOf(name)] !== ch) errors.push(`${name} is ${L[slotOf(name)]}, want ${ch}`);

  // home view: U above, F left, R right
  const cam = camera(dirOf(HOME_VIEW));
  const at = (f) => cam.P(faceNormal(f).map((v) => v * 1.5));
  if (!(at('F')[0] < 0 && at('R')[0] > 0 && at('U')[1] < 0)) errors.push('home view is not U-top, F-left, R-right');
  for (const f of FACES) if ((facing(FACES.indexOf(f) * 9 + 4, HOME_VIEW) > 0) !== 'UFR'.includes(f)) errors.push(`home view: ${f} visibility wrong`);

  // every sticker can be shown; a corner piece fully from exactly one corner view, an edge from two
  for (let i = 0; i < 54; i++) if (!CORNER_VIEWS.some((v) => facing(i, v) > 0.1)) errors.push(`slot ${i}: no view shows it`);
  for (const [t, n] of [['c', 1], ['e', 2]]) {
    for (const pc of piecesOf(t)) {
      const k = CORNER_VIEWS.filter((v) => pc.every((s) => facing(s, v) > 0.1)).length;
      if (k !== n) errors.push(`piece ${pc}: fully seen from ${k} views, want ${n}`);
    }
  }

  // with floating faces every sticker is drawn exactly once, and clickable
  const svg = cubeSVG({ view: HOME_VIEW, ghosts: true, fill: () => '#ffffff', brackets: [], crosses: [] });
  const slots = [...svg.matchAll(/data-slot="(\d*)"/g)].map((m) => m[1]).filter(Boolean);
  if (slots.length !== 48 || new Set(slots).size !== 48) errors.push(`floating view draws ${slots.length} pickable stickers, want 48`);

  // net: A/B/C/D sit top-left, top-right, bottom-right, bottom-left on every face
  const corner = { A: [0, 0], B: [2, 0], C: [2, 2], D: [0, 2] };
  FACES.forEach((f, fi) => {
    const [x0, y0] = NET_POS[f];
    const tl = netCell(fi * 9);
    if (tl[0] !== x0 || tl[1] !== y0) errors.push(`net: ${f} top-left misplaced`);
  });
  const faceStart = { U: 'A', L: 'E', F: 'I', R: 'M', B: 'Q', D: 'U' };
  for (const [f, first] of Object.entries(faceStart)) {
    const [x0, y0] = NET_POS[f];
    for (const [k, [dx, dy]] of Object.entries(corner)) {
      const ch = String.fromCharCode(first.charCodeAt(0) + 'ABCD'.indexOf(k));
      const ok = L.some((c, i) => c === ch && netCell(i)[0] === x0 + dx && netCell(i)[1] === y0 + dy);
      if (!ok) errors.push(`net: corner ${ch} is not at corner ${k} of ${f}`);
    }
  }
  return errors;
}
