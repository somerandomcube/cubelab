// Where to put the camera, and what to change between blocks, so the recordings teach the tracker as much as possible.
// Round 1 is the test: a cube it has never seen, from three places. The front won it by far (30 Dec 2026, scoreboard log 22: 4 of 4
// solves read without a mistake, 0 of 4 from each other place, where a hand hides the cube), so round 2 is filmed from there: first
// twenty as usual, then variety, one thing per block.

export const ROUND1 = [
  { id: 'B', n: 4, title: 'Over your right shoulder', how: '30–35 cm from the cube, looking down at it.', at: [67, 78], up: 1, placement: 'shoulder' },
  { id: 'C', n: 4, title: 'In front of you', how: '25–30 cm away and a little higher than the cube. It sees the top and the front.', at: [50, 13], up: 0, placement: 'front' },
  { id: 'D', n: 4, title: 'Front right, higher', how: 'About 35 cm away, looking down at 45°. It sees top, front and right.', at: [79, 20], up: 1, placement: 'other' },
];
export const ROUND2 = [
  { id: 'front', n: 20, title: 'In front of you, as usual', how: '25–30 cm away and a little higher than the cube. After 10, move the camera a little.' },
  { id: 'daylight', n: 10, title: 'Daylight', how: 'By a window with the lamps off.' },
  { id: 'lamp', n: 10, title: 'One lamp', how: 'Curtains closed, one lamp from the side.' },
  { id: 'background', n: 10, title: 'Another background', how: 'Something busy or colourful behind the cube, or turn your chair.' },
  { id: 'sleeves', n: 10, title: 'Other clothes', how: 'Long sleeves, or a shirt in a strong colour.' },
  { id: 'far', n: 10, title: 'Further away', how: 'About 50 cm from the cube.' },
  { id: 'close', n: 10, title: 'Closer', how: '20–25 cm, the whole cube still in the picture.' },
  { id: 'fast', n: 10, title: 'As fast as you can', how: 'Full speed. Mistakes don’t matter.' },
  { id: 'hands', n: 10, title: 'Somebody else’s hands', how: 'A friend or family member, any speed. Even 5 solves help.' },
].map((s) => ({ ...s, placement: 'front' }));
export const ALL = [...ROUND1, ...ROUND2];

/** the spot seen from above: you at the bottom, the cube in your hands, the camera */
export function drawing(s) {
  if (!s.at) return '';
  const [x, y] = s.at, cx = 50, cy = 47, a = Math.atan2(cy - y, cx - x), d = (Math.PI / 180) * 17, L = Math.hypot(cx - x, cy - y) + 6;
  const p = (t) => `${(x + L * Math.cos(t)).toFixed(1)},${(y + L * Math.sin(t)).toFixed(1)}`;
  return `<svg viewBox="0 0 100 100" aria-hidden="true">
    <path class="r-me" d="M24 97c0-14 11-20 26-20s26 6 26 20z"/><circle class="r-me" cx="50" cy="76" r="9"/>
    <polygon class="r-see" points="${x},${y} ${p(a - d)} ${p(a + d)}"/>
    <g class="r-cube"><rect x="43" y="40" width="14" height="14" rx="2"/><path d="M47.7 40v14M52.3 40v14M43 44.7h14M43 49.3h14"/></g>
    <g transform="translate(${x} ${y}) rotate(${((a * 180) / Math.PI).toFixed(0)})"><rect class="r-cam" x="-3" y="-8" width="6" height="16" rx="1.6"/><circle class="r-lens" cx="1" cy="0" r="1.7"/></g></svg>`;
}
