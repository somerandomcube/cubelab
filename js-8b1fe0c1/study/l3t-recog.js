// Recognition view of a 1L3T case diagram: the same picture with only the stickers that tell you
// which case it is. A case name is three facts (Canyon Pettitt's tutorial, part 0), each read off
// its own stickers:
//   letter   which triangles and corners are flipped      → the top face's corners and triangles
//   s c a …  how the triangles cycle vs the centres       → two triangles, each with the centre below
//   0 + −    how the corners cycle vs the bars            → one corner that isn't flipped, next to its bar
// All of them can be seen from one hold, with that bar facing you. The last triangle and the other
// corners follow from these, and how the bars sit vs the centres only changes the final AUF.
// The hold depends on the flips alone, so every case with the same letter lights up the same places
// (Vs- is the one picture drawn turned, and its lit places turn with it).
// Checked by brute force 2026-12-15: in all 179 pictures the lit stickers match no other case, from
// any side and with any final AUF.

// Sticker numbers = polygon order in the trainer's SVGs (identical in all 179 pictures).
// The three corner spots: bottom, top left, top right of the picture.
const SPOTS = [
  { corner: 0, triangle: 24, sideTriangle: 21, centre: 30 },
  { corner: 7, triangle: 26, sideTriangle: 22, centre: 31 },
  { corner: 14, triangle: 28, sideTriangle: 23, centre: 32 },
];
// A bar, and at each end the spot it touches and that corner's sticker on the bar's side.
const BARS = [
  { bar: [4, 5, 6], ends: [[0, 3], [1, 8]] },
  { bar: [11, 12, 13], ends: [[1, 10], [2, 15]] },
  { bar: [18, 19, 20], ends: [[2, 17], [0, 1]] },
];
const TOP_EDGE = 25; // always shows the top colour
const COUNT = 33;

const POLYGON = /<polygon fill='([^']+)' points='([^']+)'\s*\/>/g;

export const fillsOf = (svg) => [...svg.matchAll(POLYGON)].map((m) => m[1]);

// The sticker numbers to look at, as a Set.
export function recogStickers(fills) {
  const top = fills[TOP_EDGE];
  const unflipped = (s) => fills[SPOTS[s].corner] === top;
  const onSide = (s) => fills[SPOTS[s].triangle] === top;
  // Hold: a bar that touches an unflipped corner, with as many triangles as possible on the sides
  // in view (those sit right next to their centre, and can't be seen from anywhere else).
  const hold = BARS.filter((b) => b.ends.some(([s]) => unflipped(s)))
    .map((b) => ({ ...b, score: b.ends.filter(([s]) => onSide(s)).length }))
    .sort((a, b) => b.score - a.score)[0];
  const show = new Set(SPOTS.flatMap((s) => [s.corner, s.triangle]));
  for (const [s] of hold.ends) {
    if (onSide(s)) show.add(SPOTS[s].sideTriangle);
    show.add(SPOTS[s].centre);
  }
  show.add(hold.ends.find(([s]) => unflipped(s))[1]);
  for (const n of hold.bar) show.add(n);
  return show;
}

// The diagram with every other sticker blanked out, or null if it isn't the picture we know.
export function recogSvg(svg) {
  const fills = svg ? fillsOf(svg) : [];
  if (fills.length !== COUNT) return null;
  const show = recogStickers(fills);
  const blank = [], lit = [];
  [...svg.matchAll(POLYGON)].forEach(([tag, , points], n) => {
    if (show.has(n)) lit.push(tag);
    else blank.push(`<polygon style='fill:none;stroke:#c2c9d8' points='${points}'/>`);
  });
  // blanks first, so their pale outlines never cover a lit sticker's edge
  return svg.slice(0, svg.indexOf('<polygon ')) + blank.join('') + lit.join('') + '</svg>';
}
