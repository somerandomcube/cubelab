import { L, D, C, SSW, SCDB, WCA_COMPS_ZA } from './h.js';
import tMinx from './minx.js';
import tSq1 from './sq1.js';

const tClock = {
  id: 'clock',
  name: 'Clock',
  icon: '🕐',
  parent: 'base',
  method: '7-simul (+ flip)',
  main: ['clock', 'average'],
  bench: [['clock', 'average'], ['clock', 'single']],
  gap: 0.08,
  deadline: '2027-07-25',
  blurb: 'Your strongest event, with a hard deadline: the WCA removes Clock after Worlds 2027 (Uppsala, July 2027). Comps can hold it until 18 July 2027, so every Clock round from now counts.',
  stages: [
    {
      title: 'Method locked in',
      gate: 'Home ao100 under 6.0.',
      plan: 'Daily 20 min: 5 min memo-only, 15 min solves. Restart the habit before anything else.',
      items: [
        D('ck-restart', 'Restart regular Clock practice.', [], { note: 'Your csTimer export shows Clock practice nearly stopped after Aug 2026.' }),
        L('ck-7simul', '7-simul fully memorised: one pin order, one set of memo letters, no hesitation.', [['7-Simul (wiki)', SSW('7-Simul')]]),
        D('ck-memodrill', 'Inspection drill: memo the whole solve from scrambles without solving, until it fits easily in 15 s.'),
        L('ck-flip', 'Know 7-simul flip and when it pays.', [['7-Simul Flip (wiki)', SSW('7-Simul_Flip')], ['Paper: flip faster on ~25% of scrambles', 'https://wp0.vanderbilt.edu/youngscientistjournal/article/a-comparison-of-two-algorithms-for-the-rubiks-clock']]),
      ],
    },
    {
      title: 'One-look',
      rank: 'africa:3',
      items: [
        L('ck-onelook', 'One-look the whole solve in inspection.', [['Volodymyr: one-looking with 7-simul', 'https://youtu.be/X84OW0Znqg4']]),
        D('ck-dials', 'Turning drills: each dial move in one motion, no regrips between moves.'),
        D('ck-target', 'Hit the home target shown in this stage\'s gate (it allows for your ~8% comp gap).', [], { note: 'At African Champs your short events were 17–26% slower than home: comp-sim before champs.' }),
        C('ck-hw', 'Main and backup clocks with pins that never stick; check pins before every round.'),
      ],
    },
    {
      title: 'African record before it\'s gone',
      rank: 'africa:1',
      items: [
        L('ck-plan', 'Map every comp that holds Clock until 18 July 2027 and plan peaks for them.', [WCA_COMPS_ZA]),
        D('ck-sims', 'Two comp-sim sessions a week: cold ao5s with a stackmat.'),
        D('ck-recon', 'Film and time each phase (memo, execution) to see which one costs more.'),
      ],
    },
    {
      title: 'World level',
      rank: 'world:100',
      items: [
        L('ck-bld', 'Optional, for fun: Clock BLD.', [['Daniel Sheppard', 'https://youtu.be/rm0zanczTPQ']], { opt: true }),
        C('ck-worlds', 'Compete at Worlds 2027, the last official Clock solves.', [['WCA announcements', 'https://www.worldcubeassociation.org/posts']]),
      ],
    },
  ],
};

const tPyra = {
  id: 'pyram',
  name: 'Pyraminx',
  icon: '🔻',
  parent: 'base',
  method: 'V-first + L4E, then top-first',
  main: ['pyram', 'average'],
  bench: [['pyram', 'average'], ['pyram', 'single']],
  gap: 0.14,
  blurb: 'Pyraminx is planned in inspection: top solvers know most of the solve before starting. Your comps run 14% slower than home here.',
  stages: [
    {
      title: 'V-first + L3E',
      rank: 'africa:50',
      items: [
        L('py-v', 'V-first: tips, centres, then the 2 bottom edges (the V).', [['V First (wiki)', SSW('V_First')]]),
        L('py-l3e', 'L3E algs for the last three edges.', [['SpeedCubeDB L3E', SCDB('Pyraminx/L3E')]]),
        D('py-insp', 'Plan the full V in inspection every solve.'),
      ],
    },
    {
      title: 'L4E',
      rank: 'africa:10',
      items: [
        L('py-l4e', 'L4E: solve the last 4 edges in one alg after a 1-edge V.', [['SpeedCubeDB L4E', SCDB('Pyraminx/L4E')]]),
        D('py-l4e-insp', 'Plan the first edge + centres in inspection and recognise the L4E case before starting.'),
      ],
    },
    {
      title: 'Top-first',
      rank: 'africa:3',
      items: [
        L('py-top', 'Top-first methods (keyhole, 1-flip, Oka, Bell): learn when each beats V-first.', [['Top First (wiki)', SSW('Top_First')], ['Pyraminx methods (wiki)', SSW('Pyraminx_methods')]]),
        D('py-choose', 'For 20 scrambles a day, plan both V-first and top-first and solve the shorter.'),
      ],
    },
    { title: 'African record', rank: 'africa:1', items: [D('py-1look', 'One-look: whole solve planned in inspection.'), D('py-compsim', 'Comp-sim ao5s daily before comps (your +14% gap).')] },
    { title: 'World top 100', rank: 'world:100', items: [D('py-tps', 'Fingertrick every L4E alg under 1 s.')] },
  ],
};

const tSkewb = {
  id: 'skewb',
  name: 'Skewb',
  icon: '🔷',
  parent: 'base',
  method: 'Sarah\'s intermediate → advanced',
  main: ['skewb', 'average'],
  bench: [['skewb', 'average'], ['skewb', 'single']],
  gap: 0.03,
  blurb: 'Skewb is decided in inspection: the goal at the top is to solve the first layer while already knowing the last case.',
  stages: [
    {
      title: 'Sarah\'s intermediate',
      rank: 'africa:50',
      items: [
        L('sk-sarah', 'Sarah\'s method: first layer, then intermediate last-layer cases.', [['sarah.cubing.net', 'https://sarah.cubing.net/skewb/my-method']]),
        D('sk-layer', 'Plan the full first layer in inspection, every solve, on any colour.'),
      ],
    },
    {
      title: 'Sarah\'s advanced',
      rank: 'africa:10',
      items: [
        L('sk-adv', 'Sarah\'s advanced cases.', [['SpeedCubeDB', SCDB('Skewb/SarahsAdvanced')], ['Sarah\'s guide (PDF)', 'https://sarah.cubing.net/skewb/skewb-guide.pdf']]),
        D('sk-rec', 'Recognition drill for every advanced case from any angle.'),
      ],
    },
    {
      title: 'One-look',
      rank: 'africa:3',
      items: [
        D('sk-predict', 'Predict the last-layer case while planning the first layer in inspection.'),
        L('sk-methods', 'Other approaches top solvers use.', [['Skewb methods (wiki)', SSW('List_of_Skewb_methods')]], { opt: true }),
      ],
    },
    { title: 'African record', rank: 'africa:1', items: [D('sk-tps', 'Every alg drilled to no-pause execution.')] },
    { title: 'World top 100', rank: 'world:100', items: [D('sk-ex', 'Copy inspection plans from top solvers\' reconstructions.')] },
  ],
};

const tFTO = {
  id: 'fto',
  name: 'FTO',
  icon: '🔺',
  parent: 'base',
  method: 'Bencisco',
  blurb: 'Official from 2 January 2027 (average of 5). There are no WCA rankings yet, so the first African results will set the first African records.',
  stages: [
    {
      title: 'Bencisco base',
      gate: 'Every step of a solve done from memory, no lookups.',
      items: [
        L('ft-guide', 'Work through the creator\'s interactive Bencisco guide.', [['speedy.cubing.net', 'https://speedy.cubing.net/fto/bencisco-method/introduction'], ['FTO methods (wiki)', SSW('Face_Turning_Octahedron')]], {
          note: 'As of Dec 2026 the speedy.cubing.net guide asks for a Google sign-in; the wiki page lists the other Bencisco tutorials.' }),
        D('ft-split', 'Time split by split so you know which step costs most.', [], { site: ['🎯 FTO Practice', 'fto-practice.html'] }),
        D('ft-lab', 'Paste your slow solves into the viewer and replay them.', [], { site: ['🔺 FTO Lab', 'fto.html'] }),
      ],
    },
    {
      title: 'Algorithmic last steps',
      gate: 'All LBT cases recognised and executed without a pause.',
      items: [
        L('ft-lbt', 'Algorithmic LBT in your priority order.', [['Zach Wegner\'s LBT algs', 'https://zwegner.github.io/cubing/fto/lbt-algs.html']], { site: ['📚 FTO Algs', 'lbt.html'] }),
        L('ft-l3t', 'L3T algs, drilled in a trainer.', [['mihlefeld\'s L3T trainer', 'https://mihlefeld.github.io/Alg-Trainers/FTO-L3T-Trainer/']], { site: ['📚 FTO Algs', 'lbt.html'] }),
      ],
    },
    {
      title: 'Full 1L3T',
      gate: 'All 179 1L3T cases known.',
      items: [L('ft-1l3t', '1L3T in the order of Canyon Pettitt\'s playlist (T/TCP, X&Y, O, V, Q, W, B, J, L, Z, S).', [], { site: ['📚 FTO Algs → 1L3T', 'lbt.html'] })],
    },
    {
      title: 'Inspection and first official average',
      gate: 'Your first official FTO average.',
      items: [
        D('ft-insp', 'Plan the first centre fully in inspection; check your plan against the optimal one.', [], { site: ['🧩 FTO Solver', 'fto-solver.html'] }),
        D('ft-rot', 'Cut rotations: reconstruct 10 solves and count them.'),
        C('ft-comp', 'Find the first South African comps that hold FTO in 2027 and register.', [WCA_COMPS_ZA, ['Unofficial results so far', 'https://cubingcontests.com']]),
      ],
    },
  ],
};

export default [tClock, tMinx, tPyra, tSkewb, tSq1, tFTO];
