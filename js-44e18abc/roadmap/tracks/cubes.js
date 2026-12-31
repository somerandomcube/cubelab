import { L, D, C, SSW, SCDB, CS } from './h.js';
import tFMC from './fmc.js';

const t333 = {
  id: '333',
  name: '3x3',
  icon: '🟦',
  parent: 'base',
  method: 'CFOP',
  main: ['333', 'average'],
  bench: [['333', 'average'], ['333', 'single']],
  gap: 0.03,
  blurb: 'The deepest field in cubing and the base for OH, FMC, big cubes, Megaminx and BLD. Your average has sat around 11.5 for two years: plateaus at this level almost always come from pauses in F2L, not from missing algs, so the early stages are about lookahead.',
  stages: [
    {
      title: 'CFOP complete',
      why: 'Every later stage assumes you never fall back to a 2-look last layer or a guessed cross.',
      gate: 'Full OLL and PLL known cold, and every cross planned fully in inspection. Home ao100 sub-12.',
      plan: 'Daily: 10 min cross-only from scrambles, 10 min alg drilling, rest averages.',
      items: [
        L('33-pll', 'Full PLL (21) with the fastest fingertricks you can find.', [['J Perm PLL', 'https://jperm.net/algs/pll'], ['CubeSkills PLL', CS('pll-algorithms')]]),
        D('33-pllrec', 'Two-sided PLL recognition: recognise every PLL from any angle before turning. Drill until no PLL needs an AUF to recognise.'),
        L('33-oll', 'Full OLL (57).', [['J Perm OLL', 'https://jperm.net/algs/oll'], ['SpeedCubeDB OLL', SCDB('3x3/OLL')]]),
        D('33-cross', 'Cross-only drill: plan in 15 s, solve blindfolded or eyes-closed, check. 20 a day until 95% are right.'),
        C('33-cross8', 'Every cross you plan is 8 moves or fewer.'),
        L('33-cn', 'Be at least dual colour neutral (white and yellow).'),
      ],
      stuck: ['Recognition slower than execution? Drill recognition alone with a random-AUF alg trainer.', 'Still rotating before OLL/PLL? Learn the two most common angles of each alg.'],
    },
    {
      title: 'Efficient F2L',
      why: 'F2L is over half of every solve. Fewer moves and no rotations make lookahead possible.',
      rank: 'africa:50',
      plan: 'Daily: 15 min slow-solve drill, 10 min one F2L case group, averages.',
      items: [
        L('33-f2l', 'Learn optimal solutions for every F2L case in every slot (not just front-right).', [['J Perm F2L', 'https://jperm.net/algs/f2l'], ['CubeSkills: F2L in other slots', CS('f2l-algorithms-different-slot-positions')]]),
        L('33-advf2l', 'Advanced F2L: pieces stuck in slots, edge-flipped cases, using empty slots.', [['CubeSkills advanced F2L', CS('advanced-f2l')], ['SpeedCubeDB advanced F2L', SCDB('3x3/AdvancedF2L')]]),
        D('33-slow', 'Slow-turning drill: ao12 at half speed with zero pauses between pairs. You may only turn while you already know the next pair.'),
        D('33-insp', 'Plan cross + first pair in inspection on every solve.'),
        D('33-pauses', 'Reconstruct 10 solves and count pauses; repeat monthly and watch the count fall.', [], { site: ['🎬 Reconstruct', 'index.html'] }),
      ],
      stuck: ['If F2L is over 30 moves in recons, solve 20 scrambles slowly looking for the shortest pair each time.', 'If you rotate more than once per F2L, learn back-slot inserts.'],
    },
    {
      title: 'Lookahead and turning',
      why: 'Sub-8 comes from never stopping: track the next pair while solving this one, at a turning speed you can see through.',
      rank: 'africa:10',
      plan: 'Daily: 10 min metronome solves, 10 min alg TPS, 10 min x-cross practice, averages.',
      items: [
        D('33-metro', 'Metronome drill: solve at a fixed beat with no pause; raise the tempo only when an ao12 has no stops.'),
        D('33-tps', 'Alg TPS: time 5 reps of each PLL; any alg over 1.2 s gets a new fingertrick or a new alg.'),
        D('33-xcross', 'X-cross in inspection whenever the scramble allows it (start with 10 easy-scramble attempts a day).'),
        L('33-coll', 'COLL for when the last pair leaves edges oriented.', [['J Perm COLL', 'https://jperm.net/algs/coll'], ['SpeedCubeDB COLL', SCDB('3x3/COLL')]]),
        L('33-ex', 'Watch commented example solves at your target level and copy the move choices.', [['CubeSkills advanced example solves', CS('advanced-example-solves')]]),
        D('33-fullcn', 'Full colour neutrality (optional but common at the top).', [], { opt: true }),
      ],
      stuck: ['Turning faster but not getting faster? Turn slower: lookahead fails first.', 'Look at where your eyes are in recordings: they should leave the pair before it is inserted.'],
    },
    {
      title: 'Last-slot and last-layer arsenal',
      why: 'At this level a 2-look LL or a bad last slot is a visible loss in every solve.',
      rank: 'africa:3',
      plan: 'Learn 5–10 new algs a week max; drill old ones before new ones.',
      items: [
        L('33-zbll', 'ZBLL subsets, most common first (T, U, L, then H/Pi/S/AS). Sources disagree on how much full ZBLL is worth; subsets for common cases are not in dispute.', [['J Perm ZBLL', 'https://jperm.net/algs/zbll'], ['SpeedCubeDB ZBLL', SCDB('3x3/ZBLL')]]),
        L('33-wv', 'Last-slot sets for easy cases: Winter Variation and VLS basics.', [['SpeedCubeDB WV', SCDB('3x3/WV')], ['CubeSkills easy VLS', CS('easy-vls-algorithms')]], { opt: true }),
        L('33-beyond', 'Beyond standard CFOP: edge control, multislotting, pseudo-slotting.', [['CubeSkills', CS('beyond-standard-cfop')]]),
      ],
      stuck: ['If new algs slow down your old ones, stop learning for two weeks and drill.'],
    },
    {
      title: 'African record',
      rank: 'africa:1',
      items: [
        D('33-volume', 'Daily volume: 100+ solves, every one with a purpose from your mistake list.'),
        D('33-recon-wr', 'Reconstruct a world-class solve every week and redo it on your cube until you match its move choices.', [['Example', 'https://cubeskills.com/blog/553-reconstructions-and-commentary']]),
      ],
    },
    {
      title: 'World top 100',
      rank: 'world:100',
      items: [
        L('33-recons', 'Study WR-level reconstructions and copy their move choices.', [['Example', 'https://cubeskills.com/blog/553-reconstructions-and-commentary']]),
        L('33-fullzbll', 'Full ZBLL (optional; most top solvers know large parts of it).', [['J Perm ZBLL', 'https://jperm.net/algs/zbll']], { opt: true }),
      ],
    },
  ],
};

const t222 = {
  id: '222',
  name: '2x2',
  icon: '🟨',
  parent: 'base',
  method: 'Ortega → CLL → EG',
  main: ['222', 'average'],
  bench: [['222', 'average'], ['222', 'single']],
  gap: 0.24,
  blurb: 'Your single is already Africa #2; the average is where the work is. 2x2 is decided in inspection: the faster you get, the more of the solve you must see before the timer starts. Your comps run 24% slower than home here, the biggest gap of any event, so comp-sim matters as much as algs.',
  stages: [
    {
      title: 'Ortega clean',
      rank: 'africa:50',
      plan: 'Daily: 50 inspection-only scrambles (plan face + OLL), then averages.',
      items: [
        L('22-ortoll', 'Ortega OLL (7 cases) and PBL (5 cases).', [['OLL', SCDB('2x2/OrtegaOLL')], ['PBL', SCDB('2x2/OrtegaPBL')]]),
        D('22-face', 'Plan the full first face in inspection, every solve, on any colour of one pair of opposite colours.'),
        L('22-faster', 'Read J Perm\'s 2x2 improvement guide.', [['J Perm: 2x2 faster', 'https://jperm.net/2x2/faster']]),
      ],
    },
    {
      title: 'CLL',
      why: 'CLL solves the last layer in one look when the first layer is solved; it is the base for every EG set.',
      rank: 'africa:10',
      plan: 'Learn one CLL group (6 cases) a week; drill all known groups daily.',
      items: [
        L('22-cll', 'All 42 CLL cases.', [['J Perm CLL', 'https://jperm.net/algs/2x2/cll'], ['SpeedCubeDB CLL', SCDB('2x2/CLL')]]),
        D('22-cllrec', 'CLL recognition from two sides, any AUF.'),
        D('22-onelook', 'One-looking: plan the first layer AND recognise the CLL in inspection. Start with 1 solve in 5, build to every solve.'),
        D('22-cn', 'Full colour neutrality for the first layer.'),
      ],
      stuck: ['If one-looking fails, track only one LL piece at first, then two.'],
    },
    {
      title: 'EG-1',
      rank: 'africa:3',
      items: [
        L('22-eg1', 'EG-1 (42 cases): first layer with an adjacent swap.', [['J Perm EG-1', 'https://jperm.net/algs/2x2/eg1'], ['SpeedCubeDB EG-1', SCDB('2x2/EG1')]]),
        D('22-egchoice', 'In inspection, choose the side that gives the shortest face (CLL / EG-1) — not always the first one you see.'),
        D('22-compsim', 'Comp-sim ao5s every day: your 2x2 comp gap (+24%) is the biggest win available.'),
      ],
    },
    {
      title: 'EG-2 and beyond',
      rank: 'africa:1',
      items: [
        L('22-eg2', 'EG-2 (diagonal swap) or Anti-CLL; community advice is to add EG-2 once around sub-2.5.', [['SpeedCubeDB EG-2', SCDB('2x2/EG2')], ['EG method (wiki)', SSW('EG_Method')]]),
        L('22-tcll', 'TCLL / LEG subsets for twisted-corner first layers.', [['2x2 methods (wiki)', SSW('Category:2x2x2_speedsolving_methods')]], { opt: true }),
      ],
    },
    {
      title: 'World top 100',
      rank: 'world:100',
      items: [D('22-full1look', 'One-look every solve: no pause between first layer and last layer.')],
    },
  ],
};

const tOH = {
  id: '333oh',
  name: 'OH',
  icon: '✋',
  parent: '333',
  method: 'CFOP one-handed',
  main: ['333oh', 'average'],
  bench: [['333oh', 'average'], ['333oh', 'single']],
  gap: 0.03,
  blurb: 'OH is 3x3 with different move choices: R, U and F-heavy, few rotations, and algs chosen for one hand. Nearly all top OH solvers use CFOP. Needs the 3x3 track\'s CFOP stage done first.',
  stages: [
    {
      title: 'OH basics',
      rank: 'africa:50',
      items: [
        L('oh-jperm', 'J Perm\'s OH guide: grip, table abuse or not, basic fingertricks.', [['J Perm OH', 'https://jperm.net/oh'], ['CubeSkills intro to OH', CS('introduction-to-one-handed-speedcubing')]]),
        L('oh-pll', 'OH PLL set (replace 2H algs that use L, D or wide moves).', [['CubeSkills OH PLL', CS('onehanded-pll-algorithms')]]),
        L('oh-oll', 'OH OLL set.', [['CubeSkills OH OLL', CS('onehanded-oll-algorithms')]]),
        D('oh-amnesia', 'Drill every OH alg until you never fall back to the 2H version.'),
      ],
    },
    {
      title: '2-gen F2L',
      why: 'Rotations and regrips are what make OH slow; most of the gain is in F2L.',
      rank: 'africa:10',
      items: [
        L('oh-int', 'Intermediate OH tips: F2L without rotations, cross choices that leave RU pairs.', [['CubeSkills', CS('intermediate-one-handed-tips')]]),
        D('oh-2gen', 'Solve pairs that are already 2-gen first; drill 20 scrambles a day choosing pair order for fewest rotations.'),
        D('oh-ex', 'Watch intermediate OH example solves.', [['CubeSkills', CS('intermediate-3x3-oh-example-solves')]]),
      ],
    },
    {
      title: 'OH last layer',
      rank: 'africa:3',
      items: [
        L('oh-coll', 'OH COLL.', [['CubeSkills OH COLL', CS('onehanded-coll-algorithms')]]),
        L('oh-adv', 'Advanced OH tips.', [['CubeSkills', CS('advanced-one-handed-tips')]]),
        D('oh-tps', 'Alg TPS one-handed: every PLL under 2 s or replaced.'),
      ],
    },
    {
      title: 'Top level',
      rank: 'africa:1',
      items: [D('oh-advex', 'Copy move choices from advanced OH solves.', [['CubeSkills', CS('advanced-3x3-oh-example-solves')]])],
    },
  ],
};

// Big cubes share a shape; each track keeps its own ids.
const big = (n, opts) => ({
  id: `${n}${n}${n}`,
  name: `${n}x${n}`,
  icon: '🧊',
  gap: 0,
  main: [`${n}${n}${n}`, 'average'],
  bench: [[`${n}${n}${n}`, 'average'], [`${n}${n}${n}`, 'single']],
  ...opts,
});

const t444 = big(4, {
  parent: '333',
  method: 'Yau',
  blurb: 'Your next-closest event to Africa\'s top 10. Big cubes held up best between home and comps in your data, so home gains carry over.',
  stages: [
    {
      title: 'Clean Yau',
      gate: 'No lookups, no hesitation on parity. Home ao100 sub-38.',
      items: [
        L('44-yau', 'Yau with 3-2-3 edge pairing.', [['Yau method (wiki)', SSW('Yau_method')], ['CubeSkills: intermediate tips and Yau', CS('intermediate-tips-and-yau-method')]]),
        L('44-par', 'Fast OLL and PLL parity algs.', [['OLL parity', SCDB('4x4/OLLParity')], ['PLL parity', SCDB('4x4/PLLParity')]]),
        D('44-insp', 'Plan the first centre (and ideally first cross edge) in inspection.'),
      ],
    },
    {
      title: 'Centres and edges',
      rank: 'africa:10',
      plan: 'Daily: 10 centres-only solves, 10 edges-only from a scramble with centres solved, then averages.',
      items: [
        L('44-faster', 'J Perm\'s 4x4 improvement guide.', [['J Perm: 4x4 faster', 'https://jperm.net/4x4/faster']]),
        D('44-half', 'Last centres: make 3 half-centres before finishing them.'),
        D('44-bars', 'Centre lookahead: find the next bar while placing the current one.'),
        D('44-323', '3-2-3 edges with no pause between pairs.'),
      ],
    },
    {
      title: 'Top of Africa',
      rank: 'africa:3',
      items: [
        L('44-adv', 'Advanced 4x4 tips: parity prediction, last-edges tricks.', [['CubeSkills advanced 4x4', CS('advanced-4x4-tips-and-techniques')]]),
        D('44-ex', 'Copy move choices from advanced example solves.', [['CubeSkills', CS('advanced-4x4-example-solves')]]),
        D('44-3x3', 'The 3x3 stage at your 3x3 speed: progress on the 3x3 track counts here too.'),
      ],
    },
    { title: 'World top 100', rank: 'world:100', items: [D('44-recon', 'Reconstruct a full solve monthly; compare moves per step to a top solver.', [], { site: ['🎬 Reconstruct', 'index.html'] })] },
    { title: 'African record', rank: 'africa:1', items: [L('44-bigll', 'Big-cube-friendly LL algs.', [['CubeSkills big-cube OLL', CS('big-cube-oll-algorithms')], ['PLL', CS('big-cube-pll-algorithms')]])] },
  ],
});

const t555 = big(5, {
  parent: '444',
  method: 'Reduction',
  blurb: 'Centres are most of the solve. Last-two-centres and last-two-edges algs remove the slowest parts.',
  stages: [
    {
      title: 'Clean reduction',
      gate: 'Home ao100 sub-1:10 with no lookups.',
      items: [
        L('55-faster', 'J Perm\'s 5x5 improvement guide.', [['J Perm: 5x5 faster', 'https://jperm.net/5x5/faster']]),
        L('55-l2e', 'Last two edges algs.', [['CubeSkills L2E', CS('last-2-edges-algorithms-5x5')], ['SpeedCubeDB L2E', SCDB('5x5/L2E')]]),
        L('55-l2c', 'Last two centres algs.', [['CubeSkills L2C', CS('last-2-centers-algorithms-5x5')], ['SpeedCubeDB L2C', SCDB('5x5/L2C')]]),
      ],
    },
    {
      title: 'Efficient centres and edges',
      rank: 'africa:10',
      items: [
        L('55-int', 'Intermediate 5x5 tips.', [['CubeSkills', CS('intermediate-5x5-tips-and-techniques')]]),
        D('55-ctr', 'Centres-only drill: 10 a day, count moves, aim for fewer each week.'),
        D('55-edges', 'Edges-only drill with free-slice pairing.'),
      ],
    },
    {
      title: 'Top of Africa',
      rank: 'africa:3',
      items: [
        L('55-adv', 'Advanced 5x5 tips.', [['CubeSkills', CS('advanced-5x5-tips-and-techniques')]]),
        D('55-ex', 'Copy advanced example solves.', [['CubeSkills', CS('advanced-5x5-example-solves')]]),
      ],
    },
    { title: 'African record', rank: 'africa:1', items: [D('55-volume', 'Two full ao12s a day in your focus block.')] },
  ],
});

const bigTips = (p) => [
  L(`${p}-tut`, 'Big cube tutorials: centres, edges and parity for 6x6/7x7.', [['CubeSkills big cubes', CS('big-cube-tutorials')]]),
  L(`${p}-int`, 'Intermediate big cube tips.', [['CubeSkills', CS('intermediate-big-cube-tips')]]),
];

const t666 = big(6, {
  parent: '555',
  method: 'Reduction',
  blurb: '6x6 has no fixed centres (watch the colour scheme) and both OLL and PLL parity.',
  stages: [
    { title: 'Clean reduction', gate: 'Home ao100 sub-2:20 with no lookups and no centre-scheme mistakes.', items: [...bigTips('66'), D('66-scheme', 'Check the colour scheme after the first two centres, every solve.')] },
    { title: 'Centres', rank: 'africa:10', items: [D('66-bars', 'Build centres from 1x4 bars; find the next bar while placing one.'), D('66-ctr', 'Centres-only drill, 5 a day.')] },
    { title: 'Edges', rank: 'africa:3', items: [L('66-adv', 'Advanced big cube tips.', [['CubeSkills', CS('advanced-big-cube-tips')]]), D('66-edges', 'Edges-only drill: pair groups of 4 without pauses.')] },
    { title: 'Top level', rank: 'africa:1', items: [D('66-ex', 'Copy advanced big cube example solves.', [['CubeSkills', CS('advanced-big-cube-example-solves')]])] },
  ],
});

const t777 = big(7, {
  parent: '666',
  method: 'Reduction',
  blurb: '7x7 has fixed centres and no OLL parity, but the longest solves: stamina and turning that stays clean for 3+ minutes.',
  stages: [
    { title: 'Clean reduction', gate: 'Home ao100 sub-3:50 with no lookups.', items: [...bigTips('77'), D('77-stam', 'Long-solve stamina: a full ao5 with no slowdown in the last solve.')] },
    { title: 'Centres', rank: 'africa:10', items: [D('77-bars', 'Build centres from 1x5 bars with lookahead.'), D('77-ctr', 'Centres-only drill, 3 a day.')] },
    { title: 'Edges', rank: 'africa:3', items: [L('77-adv', 'Advanced big cube tips.', [['CubeSkills', CS('advanced-big-cube-tips')]]), D('77-edges', 'Edges-only drill: groups of 5 without pauses.')] },
    { title: 'Top level', rank: 'africa:1', items: [D('77-ex', 'Copy advanced big cube example solves.', [['CubeSkills', CS('advanced-big-cube-example-solves')]])] },
  ],
});

export default [t333, t222, tOH, tFMC, t444, t555, t666, t777];
