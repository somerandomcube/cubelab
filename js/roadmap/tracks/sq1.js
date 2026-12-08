// Square-1 track, built from SquanGo's resource tree (squan-go.web.app/resources), which the
// Square-1 community maintains: featured picks first, "outdated / do not watch" ones left out.
import { L, D, C } from './h.js';

const yt = (id) => `https://youtu.be/${id}`;
const gsheet = (id) => `https://docs.google.com/spreadsheets/d/${id}/edit`;
const SQG = 'https://squan-go.web.app/resources/';
const MATT5 = ['Matt\'s 5-look sheet', gsheet('1q-CmTEhda9E6bkPqADygln7BdymHLXUmaHtidtyywfY')];

export default {
  id: 'sq1',
  name: 'Square-1',
  icon: '🔶',
  parent: 'base',
  method: 'Vandenbergh: 5-look → CSP → OBL/PBL → OBLP',
  main: ['sq1', 'average'],
  bench: [['sq1', 'average'], ['sq1', 'single']],
  gap: 0.03,
  credit: ['SquanGo resources', SQG],
  blurb: 'Follows the Square-1 community\'s SquanGo resource tree. Vandenbergh has the highest ceiling and the most resources: 5-look first, then CSP (never get parity), then 3-look (CSP → OBL → PBL), then 2-look with OBL prediction. Fingertricks come first because bad turning habits take a long time to fix.',
  stages: [
    {
      title: 'Solve it with good fingertricks',
      why: 'SquanGo calls fingertricks "absolutely essential": most people spend a long time unlearning bad turning habits.',
      gate: 'A full solve from memory, using the fingertricks from Matt\'s tutorial every solve.',
      items: [
        L('sq-beg', 'Cube Master\'s beginner tutorial (SquanGo\'s pick; skip other beginner videos).', [['Video', yt('IkmlMEHYyzI')]]),
        L('sq-adj', 'Memorise the Adj/- parity alg properly.', [['zzRouxfop', yt('PfL4BzxJhCs')]]),
        L('sq-ft', 'Matt\'s fingertrick tutorial.', [['Video', yt('jIkM_LuWc5M')]]),
        L('sq-karn', 'Karnotation: makes learning every later alg much easier.', [['Matt\'s karn sheet', gsheet('11WRdlUpMJMd2vMloNvz2pp_AYKO1XFeCErpmx5wUKvQ')]]),
      ],
    },
    {
      title: '5-look Vandenbergh',
      why: 'CS → CO → EO → CP → EP: the base every faster approach builds on.',
      rank: 'africa:50',
      plan: 'One step per week: learn its cases, then 10 min/day drilling that step from scrambles.',
      items: [
        L('sq-cs', 'Cubeshape: the thinking behind CS, then all cases.', [['Scallop/kite', yt('-fYJTvNSCdo')], ['Full CS', yt('GwlHUS7e-go')]]),
        D('sq-cstrain', 'CS trainer: csTimer, scramble type Square-1 → CSP, choose cases with the gear icon.', [['csTimer', 'https://cstimer.net']]),
        L('sq-co', 'CO (very like 2x2).', [MATT5]),
        L('sq-eo', 'EO (all M2 combos or setups to M2).', [MATT5]),
        L('sq-cp', 'CP; later predict CP before EO (EOCP) to kill the pause.', [MATT5, ['EOCP trainer', 'https://squan-go.web.app/squanx']]),
        L('sq-ep', 'EP, paying attention to HOW each alg works.', [MATT5]),
      ],
    },
    {
      title: 'CSP: never get parity',
      why: 'By tracing parity in inspection and choosing the cubeshape alg to match, you never get parity at the end.',
      rank: 'africa:10',
      plan: 'Shapes in order of frequency; 15 min/day tracing + CSP trainer.',
      items: [
        L('sq-csp', 'Matt\'s CSP tutorials (shapes by frequency, full tutorial).', [['Playlist', 'https://www.youtube.com/watch?v=RoFBTBTj69E']]),
        D('sq-csptool', 'SquanGo CSP algs and tools: trainer, progress tracker, parity tracer.', [['SquanGo CSP', 'https://squan-go.web.app/csp/']]),
        L('sq-cspsheet', 'A CSP sheet to look up shapes.', [['BlueAcidBall', gsheet('1F627bYHNPyVpD-zqvEXeq7W1_Xod27wnQ6fPMaGVXmg')], ['Lorenzo\'s doc', 'https://docs.google.com/document/d/1_PWDmEZKot5MV7bJ1qWDxhTQyLBQGKqgsBeh3FgW6tU/edit']]),
        C('sq-cspall', 'CSP on every solve, no parity at the end for 20 solves in a row.'),
        L('sq-maglev', 'Hardware: maglev (SquanGo: "absolutely essential" for high-level solving), slice mod, polishing.', [['Maglev', yt('_Ew54m8614M')], ['Slice mod', yt('focj2OUFCF8')], ['Polishing', yt('N8A_WZMMEMk')]]),
      ],
    },
    {
      title: '3-look: OBL and PBL',
      why: 'CSP → OBL (orient both layers) → PBL (permute both layers).',
      rank: 'africa:3',
      plan: 'OBL from 1-slicers up to 6-slicers; PBL is "a journey" — learn the cases you meet most first.',
      items: [
        L('sq-obl', 'OBL: Oxzowachi\'s tutorial; switch to Matt\'s solutions for the cases his sheet lists.', [['Oxzowachi', yt('pv2RgznaHgY')], ['Matt\'s OBL sheet', gsheet('172Vy9q4WNEvmI2FHkH96XzfXJHdTqeSWBMiANhWbXYA')]]),
        L('sq-maka', 'Makanaming: how PBL cases are named (needed before PBL).', [['Tutorial', gsheet('19Pr0r425ygxU2JjAw0YCjBBZVrOcDM8gmtv6kZi2Ya8')]]),
        L('sq-pbl', 'PBL: Dalton\'s 2-alg PBL tutorial and Matt\'s PBL doc.', [['Dalton', yt('r8l3U9K9R_I')], ['Matt\'s PBL doc', 'https://docs.google.com/document/d/1bLCZGcQn4Or9uZZWK8Z4cdg8AkP2l7Ljm5xwEGH97BI/edit']]),
        D('sq-obltrain', 'SquanGo OBL / PBL trainer.', [['Trainer', 'https://squan-go.web.app/oblpbl/']]),
        D('sq-pblorg', 'Track PBL progress with the PBL organizer\'s heatmap (what to learn next).', [['Organizer', gsheet('1knBnskgfCIkdd6E67q6uFqCYcHFeOEAVju0uHp4QkZA')]]),
      ],
    },
    {
      title: '2-look: OBL prediction',
      why: 'OBLP predicts OBL in inspection so every scramble is 2-look. Needs strong CSP and fast tracing.',
      rank: 'africa:1',
      items: [
        L('sq-oblp', 'Matt\'s OBLP tutorial and organizer.', [['Tutorial', yt('Y5i1ZeHtrCY')], ['Organizer', gsheet('1xvVfpSOhPmbBlxMmQDn9CIr3XFOiThlHFZvKn8BtOSM')]]),
        D('sq-oblptrain', 'OBLP visualisation trainer.', [['cubegym', 'https://oblp.cubegym.net/#/']]),
      ],
    },
    {
      title: 'World top 100',
      rank: 'world:100',
      items: [
        L('sq-jlminx', 'Speed-optimal PBLs for cases you dislike (JL Minx).', [['JL Minx PBL', gsheet('10yJdudCtT-zIt7YVjhgPv4VfOuqXHa3u1fxYhaBPP8s')]]),
        L('sq-croissant', 'Generate your own algs with Croissant.', [['Croissant', 'https://squan-go.web.app/croissant/download']], { opt: true }),
        L('sq-lin', 'Optional other branch: Lin (CSP → blocks → PLL+1), Roux-like.', [['Ricci FB', yt('6rLfvkKNG4U')], ['Ricci SB', yt('JJPezT2rUMg')], ['Lin algs', gsheet('1ur-PKtSKZgyADCqAoSYEopCjRjMNliRStA6y2GJhlcY')]], { opt: true }),
      ],
    },
  ],
};
