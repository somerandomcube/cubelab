import { L, D, C } from './h.js';

export const BLD_DOC = 'https://docs.google.com/document/d/1a82Pt0JEkcgDbq2EqCzPja8NcgPL7MmyqTILTs8KUHA/edit';
const yt = (id) => `https://youtu.be/${id}`;
const pl = (id) => `https://youtube.com/playlist?list=${id}`;
const sheet = (id) => `https://docs.google.com/spreadsheets/d/${id}/edit`;
const doc = (id) => `https://docs.google.com/document/d/${id}/edit`;

const t3bld = {
  id: '333bf',
  name: '3BLD',
  icon: '🙈',
  parent: '333',
  bld: true,
  method: 'Old Pochmann → Orozco → 3-style',
  main: ['333bf', 'single'],
  bench: [['333bf', 'single'], ['333bf', 'average']],
  blurb: 'Follows the community Blindfolded Resources doc from beginner to world class, in its order, with a drill and a success-rate gate on every stage. A fast DNF is not a result: never move on while your success rate is below the gate. You have 7 official attempts and no success yet, so stage 2\'s gate is an official success, which would already put you in Africa\'s top 10.',
  stages: [
    {
      title: 'First success',
      why: 'Learn the idea of tracing pieces and executing one target at a time, slowly and correctly.',
      gate: 'One clean home success, then 3 of 5 successes at any time.',
      plan: 'Daily 30 min: 10 min Speffz trainer, then 2–3 slow attempts. Check every DNF: write down which piece was wrong and why.',
      items: [
        L('bf-scheme', 'Learn the Speffz letter scheme until reading any sticker needs no thought.', [], { site: ['🙈 Speffz trainer', 'speffz.html'] }),
        C('bf-scheme-check', 'Speffz trainer on Hard: 95%+ correct, under 1.5 s per sticker.', [], { site: ['🙈 Speffz trainer', 'speffz.html'] }),
        L('bf-charlie', 'Charlie\'s beginner tutorial (Old Pochmann corners and edges).', [['Playlist', pl('PL92Bb7G20a0wRS9sgOyLGimj8d_AvgcdN')]]),
        L('bf-jacktips', 'Jack\'s beginner tips.', [['Playlist', pl('PLLAEdfb_jLDLSFpSJMPWJQqgDV9MSAjo1')]]),
        D('bf-sighted', 'Sighted drill: solve 10 scrambles with your eyes open using only BLD algs, saying each letter aloud.'),
        D('bf-memocheck', 'Memo check: after memorising, write the letters down and check them against BLD Memo before executing.', [], { site: ['🙈 BLD Memo', 'bld.html'] }),
        L('bf-trainer', 'Optional: Viktor\'s BLD trainer to see how pieces move between targets.', [['Trainer', 'https://bldtrainer.netlify.app/']], { opt: true }),
        L('bf-beg-more', 'Optional extra beginner tutorials (J Perm tips, SpeedCubeReview, Jack).', [['J Perm tips', 'https://www.youtube.com/watch?v=VDBJOwf8siE'], ['SpeedCubeReview', yt('G4ZWHMWn7lE')], ['Jack', pl('PLS4J9jrBYtzIJRBl7fcJp3a0xMg5hxHI2')]], { opt: true }),
      ],
      stuck: ['Most early DNFs are memo errors, not execution: check memo against BLD Memo before every attempt.', 'If you lose your place in execution, count targets on your fingers.'],
    },
    {
      title: 'Letter pairs + Orozco',
      why: 'Letter-pair images make memo fast and reliable; Orozco replaces long OP setups with short commutators-style algs and leads straight into 3-style.',
      rank: 'africa:10',
      gate: 'At home: sub-1:30 mean of 5 with at least 3 of 5 successes before going for the official result.',
      plan: 'Daily 45 min: 10 min letter-pair images, 10 min memo-only drill, 25 min full attempts. One weekly ao5 timed.',
      items: [
        L('bf-pairs', 'Make your own image for every letter pair. Borrow ideas only where nothing comes.', [
          ['CoLPI', 'https://pineapple-not-on-pizza.github.io/COLPI/'], ['Tom Nelson\'s sheet', sheet('1Fi4xgUz5b23UXMlHq7Tt5C8Ak8-U3XdbeQ9Anw68BQc')]], { site: ['🔤 Letter pairs', 'pairs.html'] }),
        D('bf-pairs-drill', 'Letter-pair recall: every pair to image in under 1 s. Anki works well for this.', [['Jack: letter pairs in Anki', yt('IIuoH0o6vlM')], ['Jack: Anki for BLD', 'https://www.youtube.com/watch?v=zglsyVYClKg']]),
        D('bf-memotrain', 'Memo-only drill: memo, recall onto paper, check. Until memo is faster than execution and 100% correct.', [['Memo Test', 'https://bestsiteever.ru/memotest/']], { site: ['🧠 Memo Trainer', 'memo.html'] }),
        L('bf-orozco-c', 'J Perm\'s Orozco corners.', [['Video', yt('LTRYeFsao9Q')]], { site: ['🙈 BLD Memo', 'bld.html'] }),
        L('bf-orozco-e', 'Louis de Mendonça\'s written Orozco tutorial (corners and edges).', [['Doc', doc('1sPvzowlU1M6PV_CQhQnf6RthclGAMJEvf5wXNSZJQAg')]]),
        L('bf-java', 'Java\'s guide for getting sub-1 minute.', [['Video', yt('yD_sTkKhUOA')]]),
        L('bf-paritybasic', 'Parity and single twisted or flipped pieces.', [['J Perm', 'https://www.youtube.com/watch?v=ncqJcN9giQA']]),
        D('bf-scramld', 'Check memo against a generator after every DNF to find the exact mistake.', [['ScramBLD', 'https://scrambld.cubing.net/'], ['BLD Memo Tools', 'https://csclub.uwaterloo.ca/~krmatthe/BLD-Memo-Tools.cgi']], { site: ['🙈 BLD Memo', 'bld.html'] }),
        L('bf-m2', 'Optional detour: M2 edges. Fine up to ~sub-1, but the doc says switch away rather than go advanced M2.', [
          ['J Perm M2', yt('JTkSQxWk_u8')], ['Jack M2', yt('Qlh40lctUZ0')], ['Better special cases', doc('1mQC-yZCNpRkgcrJiwd_DuZMtnxI8MD6UWjms2yrkmL4')], ['M2 fingertricks (Max)', yt('OTENzPruIBs')]], { opt: true }),
        C('bf-official1', 'An official success.'),
      ],
      stuck: ['Success rate under 50%: slow down execution by a third for two weeks.', 'Memo forgotten mid-solve: review memo once before putting the blindfold on (a short "review pass").', 'Mistakes mid-solve: learn to recover instead of giving up.', 'Accuracy: read Ben Stokes\' guide.'],
    },
    {
      title: '3-style',
      why: '3-style solves two targets per commutator, so it roughly halves the algs per solve compared with Orozco.',
      rank: 'world:1000',
      gate: 'At home: sub-45 mean with 60%+ success.',
      plan: 'Learn comms in Ethan Pan\'s order, about 10–20 new comms a week; daily: 15 min comm flashcards, 30 min full solves.',
      items: [
        L('bf-comm', 'Understand commutators (insert, interchange, setup) so every comm can be rebuilt if forgotten.', [['J Perm commutators', yt('rZiDvDGHfe8')], ['Zixing\'s commutator tool', 'https://zixingwang.com/commutator/cube.html']]),
        L('bf-3s-goh', 'Timothy Goh\'s 3-style tutorials.', [['Playlist', pl('PLLAEdfb_jLDIs48wJhSUYRf3rDBqosscH')]]),
        L('bf-3s-order', 'Learn comms in Ethan Pan\'s recommended order.', [['Doc', doc('10-9vkqjsufa8oCO8pdmFVYY4jOe02ty-afKKXPxlyQc')]]),
        L('bf-3s-sheet', 'Pick one comm sheet and stick to it (Elliott / Max / Anto\'s are the doc\'s picks).', [['BLDDB', 'https://v2.blddb.net/'], ['Sheets', 'https://v2.blddb.net/sheets']]),
        D('bf-3s-drill', 'Comm flashcards until recall is instant.', [['Blind Trainer', 'https://blindtrainer.com'], ['Cube Tools', 'https://cubetools.netlify.app/']]),
        L('bf-3s-jack', 'Jack\'s tips for learning 3-style quickly.', [['Video', yt('ZIpdlRtLPyw')], ['Jack\'s 3-style tutorials', pl('PLS4J9jrBYtzJE5PyHXP1_4tIlXEDQ-eg6')]]),
        L('bf-slice', 'Slice-move fingertricks.', [['Jack', yt('H2s2FcKHKo0')]]),
        L('bf-noah', 'Noah\'s guide to getting fast at 3BLD.', [['Video', yt('BhC4hBw9a3M')]]),
        L('bf-accuracy', 'Accuracy before speed: Ben Stokes on accuracy, Noah Arthurs on fixing mistakes mid-solve.', [['Ben Stokes', yt('RANQs0XHRSk')], ['Noah Arthurs', yt('rkjAMhEK00E')]]),
        D('bf-subset', 'Subset drill: scrambles that only use the comms you are learning.', [['BLD subset trainer', 'https://jgouly.github.io/bld-subset-scrambler/']]),
        C('bf-3s-all', 'All corner and edge comms known from your sheet (no Orozco fallback).'),
      ],
      stuck: ['If a comm is slow, find a different one on BLDDB rather than drilling a bad one.', 'If success rate drops on switching, use 3-style for edges first and keep Orozco corners for a while.'],
    },
    {
      title: 'Advanced 3-style',
      rank: 'africa:3',
      gate: 'At home: sub-30 mean with 60%+ success.',
      plan: 'One advanced topic a week; keep 30 min/day of full solves.',
      items: [
        L('bf-flips', 'Breaking into flipped edges.', [['Timothy Goh', yt('uFPLd4ptUiY')], ['Josh Weimer: edge flip situations', yt('PZ4dXUwbHwE')]]),
        L('bf-twists', '2- and 3-twist algs; breaking into twists.', [['James\' twist algs', sheet('1Unrl1amD9aV7_EVpBjqbRIWhGQ5KHO2Tdz4K5pKYOEs')], ['Noah: breaking into twists', yt('F8ddficCug8')], ['J Perm: 3-twists', 'https://youtu.be/_7P0ScE4Poo?t=123']]),
        L('bf-float', 'Floating buffers.', [['Jake\'s intro', yt('ggaQE2bW2r8')]]),
        D('bf-float-drill', 'Drill floating with generated scrambles for your secondary buffers.', [['Buffer trainer', 'https://elliottkobelansky.github.io/buffer-trainer/']]),
        L('bf-cyclebreak', 'Where to cycle break (Stanley) and cycle rearrangement (Elliott).', [['Stanley', yt('fTZFJTCjKFI')], ['Elliott', yt('t3Zapmy3Ffo')]]),
        L('bf-memo-adv', 'Elliott\'s in-depth advanced memo video.', [['Video', yt('cUhdunvvRJc')]]),
        D('bf-2color', 'Train 2-colour corner recognition.', [['Nam\'s trainer', 'https://namisama269.github.io/corner-2color-trainer/'], ['Coracle drill', 'http://cube.rider.biz/coracle.html']]),
        L('bf-sub20', 'Will\'s example solves and tips for sub-20.', [['Video', yt('lXGAy76lSf4')]]),
      ],
    },
    {
      title: 'African record',
      rank: 'africa:1',
      items: [
        L('bf-seminar', 'Elliott / Tommy / Noah\'s advanced 3BLD seminar.', [['Video', yt('NKNAE-0FTBA')]]),
        L('bf-ltct', 'LTCT (last target + corner twist).', [['James\' LTCT sheet', sheet('18NmmhCIrhpxoqBB_fg-OBkaDRwYqHIDWvH0-1Gw9Kbo')], ['Phillip\'s sheet', sheet('1400SA2bapIsmbgMlkHFEMnFZ9YHYNJJxAygx6BH9Eys')], ['Nicole\'s tricks', doc('1AGYbfLFiW37gYbnmhYFpbKoZteajE1IzwssENnBHUMM')]]),
        L('bf-t2c', 'T2C (two corners + twist).', [['Zeph / Elliott sheet', sheet('1HF4iCgsh_8Hmq3Py2ZZ-b2bcw_3fzsAAZMWH6bje4IM')]]),
        L('bf-paritytricks', 'Parity tricks: alternate swaps, parity shift, slice into parity.', [['Alternate swaps', yt('Lr1dLpSa3Hs')], ['Parity shift', yt('grtv_zLqYsM')], ['More', yt('GoOuYgR10H8')], ['Full UF/UFR parity sheet', sheet('1-87_Wkxg7WTCXvXS52hfhQeXZj17HC-lWnYJf272RYA')]]),
        L('bf-bpaul', 'Floating to force better comms (BPaul).', [['Video', yt('7tfyF6s1h_0')]], { opt: true }),
      ],
    },
    {
      title: 'World top 100',
      rank: 'world:100',
      items: [
        L('bf-fullfloat', 'Full floating and DLin tracing (fewest comms every solve).', [['Stanley\'s example solves', yt('7kf1M7dMePY')]]),
        L('bf-block', 'Block comms for UF/UFR.', [['Zeph\'s sheet', sheet('1rkUsjrC4iwEhQZU1kuXF_ZDV-l84-CXryRj5TdwTdiI')]]),
        L('bf-study', 'Forsthover / Hiesl 3BLD study: where top solvers actually lose time.', [['PDF', 'https://drive.google.com/file/d/1Ky-iDjVnqAlbk5isgwzEwnebMVCBcmK9/view']], { opt: true }),
        L('bf-ufl', 'UFL vs UBR as a secondary corner buffer (analysis).', [['Zeph', sheet('1X4b_AB5ubq-rsLHhP9_1xKEA6-BIUuLPfDqX7Jp4YoQ')]], { opt: true }),
      ],
    },
  ],
};

const t4bld = {
  id: '444bf',
  name: '4BLD',
  icon: '🕶',
  parent: '333bf',
  bld: true,
  method: '3-style corners + wings + centres',
  main: ['444bf', 'single'],
  bench: [['444bf', 'single']],
  blurb: 'Needs 3BLD at the 3-style stage. The new skill is Roman Rooms (a memory palace): the memo no longer fits in short-term memory. Africa has few ranked 4BLD solvers, so a first success already ranks high.',
  stages: [
    {
      title: 'First success',
      rank: 'africa:10',
      gate: 'At home: 2 of 5 successes before the official attempt.',
      plan: 'Two attempts a day; check every DNF piece by piece.',
      items: [
        L('bb-jperm', 'J Perm\'s beginner 4BLD tutorial.', [['Video', yt('dG4J_ro_dDQ')]], { site: ['🙈 4×4 memo', 'bld4.html'] }),
        L('bb-rooms', 'Roman Rooms: build one journey with enough rooms for a full memo.', [['Timothy Goh', yt('qdU9AdXQxG8')], ['Tom\'s 5BLD memo example', yt('bCvKAQgHQI8')]]),
        L('bb-u2', 'U2 centres (Stanley\'s tricks).', [['Video', yt('EYZtwft50pA')]]),
        L('bb-wingpar', 'Wing parity.', [['Stanley\'s guide', yt('PH4zBZ-aN7E')]]),
        D('bb-memocheck', 'After memo, check it against the 4×4 memo helper before executing.', [], { site: ['🙈 4×4 memo', 'bld4.html'] }),
      ],
    },
    {
      title: 'Comms for everything',
      rank: 'africa:3',
      gate: 'At home: sub-5:00 with 50%+ success.',
      items: [
        L('bb-centres', 'Intuitive centre comms.', [['Daniel Sheppard', pl('PLLAEdfb_jLDKg_uA4WZlnK-FjeovG-qba')], ['Goh: 4BLD centre tricks', 'https://www.youtube.com/watch?v=7pUVZHVdh2k']]),
        L('bb-wings', 'Pick a wing comm sheet and learn it.', [['Ryan Eckersley', sheet('1Cyte0-4R60uNWLTbhS3njEyHSfqCbAMkhN5PCJvFEg8')], ['Simon Praschl', sheet('17fPTs1_gvjiurCoHH-laJkGpV397soPadSy4w5L05E8')], ['Tadeo\'s comm site', 'https://comms.tadeo.ca/']]),
        L('bb-slices', 'Slice fingertricks for big cubes.', [['Timothy Goh', 'https://www.youtube.com/watch?v=dL9k00CPQLw']]),
        D('bb-ctrdrill', 'Centres-only attempts: memo and solve only centres, 5 a day.'),
      ],
    },
    {
      title: 'African record',
      rank: 'africa:1',
      items: [
        L('bb-worstwings', 'Algs for the worst wing comms.', [['Stanley', yt('WIpve5WMg5c')]]),
        L('bb-more', 'Compare comms from other sheets for your slowest cases.', [['Michael Tripodi', sheet('1H4fCZXonv2RRH3shOG7WoZJUm_vgz7_HY4aYxlmYIgk')], ['Daniel Wallin', sheet('1Z2BbXaj3qHnWSbVZ2ERKADybjz6MJpMkQKzTmh8vtC8')], ['Stanley\'s bigBLD algs', sheet('1kT9Pua3nlvTayguES2HYFi1Fgb-AQrLF1k9hZNjEU_8')]]),
        L('bb-walk', 'Watch 4BLD walkthrough solves and copy what fits.', [['Stanley', yt('lFGvKhMZNpY')]]),
        L('bb-rotate', 'Rotating to solve centres (analysis).', [['Chris Hardwick', 'https://www.speedsolving.com/threads/big-cube-bld-solved-centers-analysis.80133/']], { opt: true }),
      ],
    },
    { title: 'World top 100', rank: 'world:100', items: [D('bb-volume', 'One timed attempt a day; review every DNF.')] },
  ],
};

const t5bld = {
  id: '555bf',
  name: '5BLD',
  icon: '🕶',
  parent: '444bf',
  bld: true,
  method: '3-style on all piece types',
  main: ['555bf', 'single'],
  bench: [['555bf', 'single']],
  blurb: 'Only a handful of Africans have a 5BLD success, so any official success ranks in Africa\'s top 10. Needs 4BLD comms first; adds midges, X-centres and +-centres.',
  stages: [
    {
      title: 'First success',
      gate: 'An official success (Africa top 10).',
      items: [
        L('b5-goh', 'Timothy Goh\'s beginner 5BLD tutorial.', [['Video', yt('cFV4ASyTTSY')]]),
        L('b5-memo', 'Tom\'s 5BLD memo example.', [['Video', yt('bCvKAQgHQI8')]]),
        L('bb-midge', 'Midge flips.', [['Charlie Harrison', sheet('1eBnOh7X7tMF_86hmiYT6Y6zJt4RUTnqhrS_-xaskxsY')]]),
        D('b5-rooms', 'Enough journeys for a full 5BLD memo, walked a few times before use.'),
      ],
    },
    { title: 'Top of Africa', rank: 'africa:3', items: [L('bb-walk5', 'Stanley\'s 5BLD walkthrough solves.', [['Video', yt('bXPPmcZcJUY')]]), D('b5-volume', 'Three attempts a week, every DNF reviewed.')] },
    { title: 'African record', rank: 'africa:1', items: [L('b5-comms', 'Bigger comm sheets for +-centres and X-centres.', [['Tadeo\'s comm site', 'https://comms.tadeo.ca/']])] },
    { title: 'World top 100', rank: 'world:100', items: [D('b5-tps', 'Execution speed: slice fingertricks drilled on 5x5.')] },
  ],
};

const tMBLD = {
  id: '333mbf',
  name: 'Multi-BLD',
  icon: '🧳',
  parent: '333bf',
  bld: true,
  method: '3-style + journeys + review system',
  main: ['333mbf', 'single'],
  bench: [['333mbf', 'single']],
  blurb: 'A memory event more than a cubing event. Needs Roman Rooms (see 4BLD) and a review system you trust. Score = solved − unsolved; the time limit is 10 minutes per cube up to one hour.',
  stages: [
    {
      title: 'First points',
      gate: '2/2 at home, then 3/4.',
      items: [
        L('mb-anthony', 'Anthony\'s MBLD tutorial.', [['Video', yt('FQosxW6lLhY')]]),
        L('mb-rooms', 'Enough journeys for 10 cubes, each walked a few times before use.', [['Roman Rooms (Goh)', yt('qdU9AdXQxG8')]]),
        L('mb-jack', 'Jack\'s MBLD tips.', [['Video', yt('qxrTZ4jinJg')]]),
      ],
    },
    {
      title: 'Scale up',
      rank: 'africa:10',
      items: [
        L('mb-seminar', 'Graham / Mark\'s MBLD seminar.', [['Video', 'https://www.youtube.com/watch?v=QeSCG5WTifo']]),
        L('mb-review', 'Build a review system for memo.', [['James\' guide', doc('1ujVAAIBaKgJishEfu9pU4OeYFmmeVPyrRO3qfGenJUM')]]),
        L('mb-weak', 'Weak swap.', [['James', yt('OdJy-l4dqk0')]]),
        L('mb-parity', 'Handling parity in MBLD.', [['Graham', pl('PLLAEdfb_jLDKsCmygsPGbD2SR4g53dIUD')]]),
        D('mb-analyse', 'Analyse every attempt: memo time per cube, what was forgotten, why.', [['Elliott', yt('a9YWnRFF7HY')]]),
        L('mb-mark', 'Mark\'s memo videos (aphantasia, but useful to anyone).', [['Playlist', pl('PL2OAnJAV2nvZDHEHKAyWxvxTtpmtQ_wEo')]], { opt: true }),
      ],
    },
    {
      title: 'Top of Africa',
      rank: 'africa:3',
      items: [
        L('mb-2c', 'Floating with weak swap: UF-UR + 2C and + 2E algs.', [['Zeph: UF-UR + 2C', sheet('19uJwva4fVzHQ-bdJraF26KUTUQyt7fG82Xo6NPXr1I4')], ['James: UF-UR + 2E', 'https://docs.google.com/spreadsheets/d/1DMociPFUvL-ZovKJbRLEzYef_NKsrCeP98B0a3VZvEw/edit']]),
        L('mb-fullpairs', 'Full floating letter pairs.', [['Graham', sheet('1SPiM7QmqXG8HN7iymG8V4O734JP76XOSn7dfijru_Yk')], ['Brant (with PAO)', sheet('1FJu-4PwRVSJIn1k2sYJWRSwBZmQJTSc6oVXpzsvprA4')]], { opt: true }),
      ],
    },
    { title: 'African record', rank: 'africa:1', items: [L('mb-f2e', 'F2E algs for some scrambles.', [['James', sheet('19o-Vx9j0n2glMGata1ZrCKqoYX94RSBgv6eIhHZtCsg')]], { opt: true }), D('mb-mock', 'A full-length mock attempt every two weeks.')] },
    { title: 'World top 100', rank: 'world:100', items: [D('mb-scale', 'Add cubes only when the last 3 mocks scored at least 90% of attempted.')] },
  ],
};

export default [t3bld, t4bld, t5bld, tMBLD];
