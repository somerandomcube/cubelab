// FMC track. Resources from the FMC Discord's recommended lists (pasted by the user, Dec 2026),
// plus Tronto's tutorial. Order follows the standard path: blocks/EO/NISS/insertions → DR → HTR →
// finishes and slice.
import { L, D, C } from './h.js';

const yt = (id) => `https://youtu.be/${id}`;
const gdoc = (id) => `https://docs.google.com/document/d/${id}/edit`;
const gsheet = (id) => `https://docs.google.com/spreadsheets/d/${id}/edit`;
const TRONTO = ['Tronto\'s tutorial (PDF)', 'https://fmcsolves.cubing.net/fmc_tutorial_ENG.pdf'];
const HITCH = ['Hitchhiker\'s Guide to FMC', 'https://docs.google.com/document/d/16nu10y1JkUmVDC11c1h_ULzAl4Vze7zR/edit'];

export default {
  id: '333fm',
  name: 'FMC',
  icon: '✏️',
  parent: '333',
  method: 'Blocks + insertions → DR → HTR',
  main: ['333fm', 'average'],
  bench: [['333fm', 'average'], ['333fm', 'single']],
  credit: ['FMC Discord recommended resources', null],
  blurb: 'One hour, pen and paper, fewest moves. The path below is the one the FMC community recommends: blockbuilding, EO, NISS and insertions first, then Domino Reduction (DR), then Half Turn Reduction (HTR) and finishes. Your current PRs: 34 single, 40.33 mean.',
  stages: [
    {
      title: 'Always a valid solution',
      why: 'A DNF wrecks the mean. Before chasing short solutions, never fail to hand one in.',
      gate: '10 mock attempts in a row (60 min, paper) each with a valid solution under 45 moves.',
      plan: 'One full 60-minute mock a week; on other days, 20-minute partial attempts on one technique.',
      items: [
        L('fm-regs', 'Read the FMC rules in the WCA Regulations (Article E): what counts as a move, what you may write.', [['WCA Regulations', 'https://www.worldcubeassociation.org/regulations/']]),
        L('fm-scr', 'SpeedCubeReview\'s FMC tutorial for beginners.', [['Video', yt('YCuDT4Bfg4s')]]),
        L('fm-tronto1', 'Tronto\'s Fewest Moves Tutorial: opening chapters (thinking about FMC, block building).', [TRONTO]),
        L('fm-hitch', 'Skim the Hitchhiker\'s Guide to FMC: the big community compilation you\'ll come back to.', [HITCH]),
        D('fm-backup', 'Write down a backup solution in the first 20 minutes of every mock.'),
        D('fm-check', 'Check the final solution on a real cube from the written scramble before handing in.'),
      ],
    },
    {
      title: 'Blocks, EO, NISS, insertions',
      why: 'Every advanced FMC technique is built from these four skills.',
      rank: 'africa:10',
      plan: 'Weekly: one mock, one evening of Insertion Finder review, and a weekly online comp.',
      items: [
        L('fm-bb', 'Block building.', [['J Perm', yt('EVxOn0QVVoE')]]),
        L('fm-eo', 'Edge orientation (EO) for FMC.', [['Video 1', yt('iNSUBnWaRxo')], ['Video 2', yt('5__AC7N66z4')], ['Video 3', yt('fxwVmTI5nGM')]]),
        L('fm-niss', 'NISS: switching to the inverse scramble.', [['Video 1', yt('LmMUnODrezs')], ['Video 2', yt('b230h49TVkk')], ['Video 3', yt('4DchlVmclwo')]]),
        L('fm-ins', 'Insertions and corner commutators.', [['J Perm commutators', yt('rZiDvDGHfe8')], ['Insertions', yt('zq8JMI5lTtY')], TRONTO]),
        D('fm-instrain', 'Insertion trainer until you spot 3-cycle insertions quickly.', [['Trainer', 'https://dgtheartist.com/pages/extras/fmc/']]),
        L('fm-rniss', 'A quicker way to do reverse NISS for insertions and rewrites.', [['Thread', 'https://www.speedsolving.com/threads/a-quicker-way-to-reverse-niss-a-solved-cube.77876/']]),
        D('fm-if', 'After every mock, run your skeleton through Insertion Finder to see what you missed.', [['Insertion Finder', 'https://fewestmov.es/if'], ['333.fm IF', 'https://333.fm/if']]),
        D('fm-weekly', 'Enter the weekly online FMC competition.', [['333.fm', 'https://333.fm/']]),
      ],
      stuck: ['If skeletons are good but insertions cost 10+ moves, drill the insertion trainer daily for two weeks.', 'If you run out of time, set checkpoints: skeleton by 40 min, insertions by 55 min.'],
    },
    {
      title: 'Domino Reduction',
      why: 'DR reduces the cube to a subgroup that is far easier to finish; most top results now use it.',
      rank: 'africa:3',
      plan: 'One DR technique a week; mocks done DR-only even when slower at first.',
      items: [
        L('fm-dr', 'Alexandros & Tommaso\'s Domino Reduction guide (the main written source).', [['Guide (Drive)', 'https://drive.google.com/drive/folders/1mppifILqu9Bu2phr8zhXGcXasBsSkv_S'], ['Forum thread', 'https://www.speedsolving.com/threads/a-domino-reduction-guide-for-fmc.74828/']]),
        L('fm-drdoc', 'DR document and videos.', [['DR doc', gdoc('1E_5wSKvQFXXZY4f3xLM76qMUrVGp9Pe7vgotS0X-T4U')], ['Video 1', yt('VfM561dL4Do')], ['Video 2', yt('Axr0xZSklWE')]]),
        L('fm-eodr', 'EO choices that lead to good DRs.', [['EO for DR sheet', gsheet('1K38k5BQUV5PQh4ZmeJGNfrRZbnuhVePp4CLqyCIelm4')]]),
        D('fm-eotrain', 'EO trainer until EOs come fast on all three axes.', [['EO trainer', 'https://ibbs620.github.io/eo-trainer/']]),
        L('fm-finddr', 'Jack Love\'s guide for finding DRs, and his general tips post.', [['Finding DRs', 'https://www.speedsolving.com/threads/fmc-a-guide-for-finding-drs-domino-reduction-guide.87402/#post-1487681'], ['General tips', 'https://www.speedsolving.com/threads/the-fmc-thread.13599/page-261#post-1442832']]),
        D('fm-rzp', 'RZP → DR training.', [['DRM doc / trainer', 'https://evanbrown96.github.io/drm_doc/']]),
        L('fm-drtrig', 'Sub-6 DR triggers and DR-xcxe.', [['Sub-6 triggers', gsheet('18WzVYhWRs7YfhMAx05lgkmMdPJROpGYVL8zmvmOo_qs')], ['DR-xs doc', 'https://docs.google.com/document/u/0/d/1_uLVLB5xqDm40NugXE5rjc8LgEtuHQCLz0odKY6mboE/mobilebasic'], ['DR-XCXE stats (Cale)', gsheet('11bTZ4Y7_6qKlIWo4a4TLW45M2ZkctQZAVxgQqEtlUs0')]]),
        L('fm-drcorner', 'DR corner case solutions, and 100 computer-generated DR example solves.', [['Corner cases', 'https://drive.google.com/file/d/1lYQnaF1VuiR7EDfi1DUcIJM0FYC2B3mo/view'], ['100 examples (Jack Love)', 'https://drive.google.com/file/d/1uJrk7hT3krJiYubOytAnnP8I1AQe0S6N/view']]),
        L('fm-drstats', 'DRM / ARM statistics, to know which cases are worth chasing.', [['DRM stats', gsheet('1_2PmFv1KyBX335SjSb4oweS0sx804fIhbuP50D-gBj4')], ['ARM stats', gsheet('13fSwUROzP0hZQV1Cn96GndWbPy4UrsHiYTaWFSeWtJs')], ['ARM + pairs', 'https://rodneykinney.github.io/DRM-ARM-stats/drm_trees/']], { opt: true }),
        D('fm-nissy', 'Analyse every mock scramble afterwards with Nissy: best EO, DR and HTR you could have found.', [['Nissy', 'https://nissy.tronto.net/']]),
      ],
      stuck: ['If DRs take too long to find, cap DR search at 25 min and take the best one.', 'Compare your DR move count with the DRM stats for that case.'],
    },
    {
      title: 'Half Turn Reduction',
      rank: 'africa:1',
      items: [
        L('fm-htr', 'Yura\'s HTR guide (subsets) and Rodney Kinney\'s HTR theory (triggers).', [['Yura\'s HTR guide', gdoc('1_NMlyPh2Ifd1E0ivos-15Sp-by-KPxoOsj9JD4pJuHI')], ['HTR theory', gdoc('1HjS92UBCeCasbW44ezE0fjt5vmWQvlfkaC4rA113nmw')]]),
        L('fm-htrvid', 'HTR videos: Jay\'s subset tutorial, Tom Nelson\'s HTR guide, hyper parity.', [['Jay', 'https://www.youtube.com/watch?v=ijBT4xHOF1w'], ['Tom Nelson', yt('ZGqC0rzm628')], ['Hyper parity', yt('Smb38w_rw1w')]]),
        L('fm-findhtr', 'Jack Love\'s guide for finding HTRs and finishes.', [['Thread', 'https://www.speedsolving.com/threads/fmc-a-guide-for-finding-htrs-once-youve-found-a-dr.87220/#post-1484664']]),
        D('fm-htrsub', 'Drill DR subsets with generated cases.', [['HTR subset generator', 'https://jtuu.be/subsets.html'], ['Wen\'s DR subset naming', gsheet('1ZhulzHeNgv2Hiy4x9R1MzsMRlPlI-E8DRiHFJlPlboM')]]),
        L('fm-htrstats', 'HTR subset stats and optimal path distributions.', [['Subset stats', gsheet('17iChOoeB205t3wHTXMLrjM9si2vtxRgFeYR2z3pn1i0')], ['Optimal paths', gsheet('1Vo6XzCFtJ-HEAuaBmk_pac-sJ3TbxEBb7BKsRJ_2wpA')]], { opt: true }),
      ],
    },
    {
      title: 'Finishes and slice',
      rank: 'world:100',
      items: [
        L('fm-fr', 'Floppy reduction and practical FR.', [['Floppy reduction (doc in description)', yt('ajVWe1h5Ic4')], ['Practical FR', gdoc('1aC9gSsc5FFrdOhu53ntHk8aw49Fn86xCVnI7fb_3L9k')]]),
        L('fm-pensuke', 'Pensuke method, and insertions after HTR.', [['Pensuke (PDF)', 'https://drive.google.com/file/d/1UUkcw2FuWK2NZjgeQ99VRua1CwAUtJmd/view'], ['Insertions for HTR', 'https://www.youtube.com/watch?v=Er_qskmjljE']]),
        L('fm-slice', 'Slice: theory, leave slice, VR and slicing with rNISS.', [['Slice theory (Tronto)', 'https://sebastiano.tronto.net/speedcubing/slice-theory/'], ['Leave slice', yt('coJpRoFaoCs')], ['Practical VR', gdoc('1zMUmAQR0pMxKWbdTmOIYrbU1bvDbPo7p5H9EabJfkrI')], ['VR', gdoc('18HQP4z5vbbk1dbvazjd5GGdaVwiiT2GXTcSAMYSUP2g')], ['VR videos', 'https://www.youtube.com/playlist?list=PL0DmWpJUeHN-o0OKYhDe7w8O6GahIvOtx'], ['Slicing with rNISS', gdoc('1V4aa3O40bb9TCMmCSoAcSozO7FdJBihT96jVOBYQiDs')]]),
        L('fm-mallard', 'Mallard solver for checking DR/HTR paths.', [['Mallard', 'https://joba.me/mallard/'], ['Mallard CLI', 'https://github.com/Jobarion/cubelib/releases/latest']], { opt: true }),
        C('fm-review', 'Every mock reviewed with Nissy and Insertion Finder; the step that lost the most moves goes on your mistake list.'),
      ],
    },
  ],
};
