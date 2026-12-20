// What a day of 3×3 practice looks like: five blocks, sized by how long you want to go on and by the one
// thing that would help you most right now (worked out from your own solves in app.js).

export const FOCUS = {
  look: { name: 'Looking ahead', what: 'Less waiting between steps.', say: 'Go a little slower and don’t stop. Look for the next pair while your hands do this one.' },
  moves: { name: 'Fewer turns', what: 'Shorter crosses and pairs.', say: 'Plan the whole cross, and take the pair that needs the fewest turns, not the first one you see.' },
  speed: { name: 'Turning speed', what: 'Faster hands while you turn.', say: 'Turn as fast as you can keep it clean, in F2L too.' },
  cases: { name: 'OLL and PLL cases', what: 'Your slow cases as quick as the others.', say: 'See the case while the last pair goes in, and start the alg without a pause.' },
};
export const lower = (f) => FOCUS[f].name.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase()); // in a sentence: OLL stays OLL
export const LENGTHS = { short: 'Short', normal: 'Normal', long: 'Long' };

// how many of each: short, normal, long
const SIZES = {
  look: { cold: [5, 5, 5], cross: [0, 6, 10], flow: [6, 10, 15], algs: [0, 20, 40], focus: [5, 12, 25] },
  moves: { cold: [5, 5, 5], cross: [8, 12, 20], flow: [0, 5, 8], algs: [0, 20, 40], focus: [5, 12, 25] },
  speed: { cold: [5, 5, 5], cross: [0, 5, 8], flow: [0, 4, 6], algs: [25, 40, 60], focus: [5, 12, 25] },
  cases: { cold: [5, 5, 5], cross: [0, 5, 8], flow: [0, 4, 6], algs: [30, 50, 80], focus: [5, 12, 25] },
  none: { cold: [5, 5, 5], cross: [0, 6, 10], flow: [0, 5, 8], algs: [0, 20, 40], focus: [7, 12, 25] },
};
const EACH = { cold: 0.8, cross: 0.5, flow: 0.7, algs: 0.12, focus: 0.75 }; // minutes for one, scrambling included (a guess)
const UNIT = { cold: 'solves', cross: 'crosses', flow: 'times', algs: 'algs', focus: 'solves' };

/** today's blocks: [{ id, kind, n, min, unit, title, what }] */
export function blocks(focus, len) {
  const z = SIZES[focus] || SIZES.none, i = Math.max(0, Object.keys(LENGTHS).indexOf(len)), f = FOCUS[focus];
  const text = {
    cold: ['solves', 'Cold average', 'Five solves with inspection before anything else, like a round at a comp. This is the number to compare from day to day.'],
    cross: ['cross', 'Cross', 'Look until you have the whole cross, then do it in one go. After each one you see the shortest way.'],
    flow: ['flow', 'F2L without stopping', 'Cross and F2L, as slowly as it takes to never stop. The cube counts every stop. These don’t go into your times.'],
    algs: ['algs', 'Algs', 'The cases that cost you the most in your solves, and the ones that are due again.'],
    focus: ['solves', f ? 'Focus solves' : 'Solves', f ? f.say : 'Normal solves, so this page can see where your time goes.'],
  };
  return ['cold', 'cross', 'flow', 'algs', 'focus'].filter((id) => z[id][i]).map((id) => ({ id, n: z[id][i], min: Math.max(1, Math.round(z[id][i] * EACH[id])), unit: UNIT[id], kind: text[id][0], title: text[id][1], what: text[id][2] }));
}
