// Megaminx track, built from srm's Megaminx Resources Doc (from the Megaminx Discord), including
// its advice on when to learn each last-layer set.
import { L, D, C } from './h.js';

const yt = (id) => `https://youtu.be/${id}`;
const gsheet = (id) => `https://docs.google.com/spreadsheets/d/${id}/edit`;
const DOC = 'https://docs.google.com/document/d/1KYgi33fLbL8hkof02iIylgs0_lrrm-O80fMDhiSiAiI/edit';
const SRM = ['srm\'s alg sheet', gsheet('1hFL2pB0Eo8-CqOx3e4u4MbvsRBbp2AkhDB9ebT9KzlQ')];

export default {
  id: 'minx',
  name: 'Megaminx',
  icon: '⬟',
  parent: '333',
  method: 'Westlund (or YDH) + pseudo, 4LLL → PLL → OLL → dots',
  main: ['minx', 'average'],
  bench: [['minx', 'average'], ['minx', 'single']],
  gap: 0.03,
  credit: ['srm\'s Megaminx Resources Doc', DOC],
  blurb: 'Follows srm\'s Megaminx Resources Doc. F2L and S2L are most of the solve: clean, pause-free solves matter more than fast turning, and the last layer comes in a fixed order — 4LLL now, PLL around 40 s, OLL around 35 s, dots past ~30 s.',
  stages: [
    {
      title: 'Starter',
      gate: 'Full solve from memory with 4-look last layer; home ao100 sub-1:20.',
      items: [
        L('mx-jperm', 'J Perm\'s Megaminx tutorial, and how to scramble.', [['Tutorial', 'https://www.youtube.com/watch?v=oVRooYDvRqg'], ['Scrambling', 'https://www.youtube.com/watch?v=EMlpy4sJRDs']]),
        L('mx-4lll', '4-look last layer from Orekehstrah\'s sheet (the only one that shows EP recognition without pre-AUF). Check James\' CP algs for H1+, H1- and E2.', [['Orekehstrah 4LLL', gsheet('1z2gCiQoWPsFBRZxPxJrYhzVidc3TcCbioAAwtvZjpNo')]]),
        L('mx-grip', 'Grip and fingertricks.', [['Good grip', 'https://www.youtube.com/watch?v=BReJT9D8gYQ'], ['Nicolas Naing', 'https://www.youtube.com/watch?v=YbRBYEO6dXk'], ['Arisandra', 'https://www.youtube.com/watch?v=gcoiRYf5_uk']]),
      ],
    },
    {
      title: 'S2L order and pseudo',
      why: 'A fixed, ergonomic face order makes lookahead and example solves easier to follow.',
      gate: 'Same S2L order every solve; pseudo pairs used whenever they save moves. Home ao100 sub-1:10.',
      items: [
        L('mx-order', 'Westlund (most resources) or Yu Da-Hyun. Right-handed Westlund: rotate with y\', order yellow → purple → green → red.', [['Westlund', 'https://www.youtube.com/watch?v=v6amPNYg-HA'], ['YDH', 'https://www.youtube.com/watch?v=TM80uSjDkrw']]),
        L('mx-pseudo', 'Pseudo pairs: solve blocks with different pairs.', [['Aidan Grainger', 'https://www.youtube.com/watch?v=nsNOO8Ff7Qo'], ['Isaac Lai', 'https://www.youtube.com/watch?v=TFvO3ECdIFo']]),
        L('mx-fullpseudo', 'Full pseudo: try it before deciding (many fast solvers rate it equal to normal Westlund).', [['Explanation (asm)', yt('H3SqXZITCkY')]], { opt: true }),
      ],
    },
    {
      title: 'Efficiency and lookahead',
      why: 'The doc\'s core advice: do slow solves and untimed solves, and focus on clean solves rather than fast ones.',
      rank: 'africa:10',
      plan: 'Daily: 10 min untimed solves (find better solutions), 10 min slow solves (accuracy, fluency), then averages.',
      items: [
        D('mx-slow', 'Slow solves for turning accuracy and fluency; untimed solves to discover solutions.'),
        D('mx-right', 'Hold the star on the right side of the puzzle to stop doing lefty F2L inserts (see LML\'s example solves).'),
        L('mx-f2l', 'F2L/S2L technique: Isaac Lai (tip 3), back inserts, Seanm\'s F2L video.', [['Isaac Lai', 'https://www.youtube.com/watch?v=TFvO3ECdIFo'], ['Back inserts', 'https://www.youtube.com/shorts/9TCU8MpniAw'], ['Seanm F2L', 'https://www.youtube.com/watch?v=53CFBYVuPvQ&t=440s']]),
        L('mx-look', 'Lookahead: Seanm, Nicolas Naing\'s sub-X series (some is dated), Lazermonkey on clean solves.', [['Seanm', 'https://www.youtube.com/watch?v=fDj4RNVCK88'], ['Nicolas Naing', 'https://www.youtube.com/playlist?list=PLeVz4XC3s4ZInefQKzOpOSe2RpzztSk9S'], ['Lazermonkey', 'https://www.youtube.com/watch?v=agHA3TjFiTo']]),
        D('mx-ex', 'Example solves (LML\'s are the doc\'s pick for avoiding bad habits); copy ideas, not everything.', [['Playlist', 'https://www.youtube.com/playlist?list=PLAUAIMLn9TwFPN7uXZOhXQyDuiCHrJ_na']]),
      ],
    },
    {
      title: '3-look LL: PLL (around 40 s)',
      rank: 'africa:3',
      items: [
        L('mx-pll', 'Megaminx PLL from srm\'s sheet, with Orekehstrah\'s recognition sheet.', [SRM, ['PLL recognition', gsheet('19SOo6UeNIpzOG0NAkuKCRP6Umnhn7N9pybD_SDfnTws')]]),
        D('mx-trainer', 'Drill with an alg trainer ("Recap" for all once, "Train" random, weighted choice).', [['mihlefeld / Malte alg trainers', 'https://mihlefeld.github.io/Alg-Trainers/index.html']]),
      ],
    },
    {
      title: '"2-look" LL: OLL (around 35 s)',
      rank: 'africa:1',
      items: [L('mx-oll', 'Megaminx OLL from srm\'s sheet.', [SRM]), D('mx-olltrain', 'All OLLs drilled in the alg trainer.', [['Alg trainers', 'https://mihlefeld.github.io/Alg-Trainers/index.html']])],
    },
    {
      title: 'Real 2LLL: dots (past ~30 s)',
      rank: 'world:100',
      items: [
        L('mx-dots', 'Dots from Orekehstrah\'s sheet; check the alternate/commented algs.', [['Orekehstrah dots', gsheet('17Ym3zUyYXX9NzFcPw5iCs-3fXAjfqCezK-Dsofv8A2Y')]]),
        L('mx-extra', 'Beyond 2LLL (the doc: "not recommended for general improvement"): RU ZBLL, winter variation, misc algs.', [['RU ZBLL', 'https://drive.google.com/drive/folders/1hEBk0eddKN8DJwHAtET93VJ35QaBqTgf'], ['LML\'s WV', 'https://www.youtube.com/watch?v=nmdnSCk8lgk'], ['Ore misc', gsheet('1JwfKAhYgBYkNTfOWznMUkIEH4QR7m4YteuQ_BUYfSCk')]], { opt: true }),
      ],
    },
  ],
};
