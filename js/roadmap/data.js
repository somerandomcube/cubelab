// Roadmap content: one track per event group, each a ladder of stages. Each stage has a gate
// (the result that says you are done with it) and a checklist. Item ids are stored as progress,
// so never rename an id once it has shipped: add a new one instead.
//
// Sources: the BLD tracks follow the community "Blindfolded Resources" doc (link below) in its
// own beginner → advanced order. Everything else is from the linked pages, the WCA's June 2026
// announcement (FTO in, Clock out), and the user's own measured csTimer/WCA numbers (Nov 2026).
// Gate times are real ranking cut-offs from bench.js, not guesses.

export const BLD_DOC = 'https://docs.google.com/document/d/1a82Pt0JEkcgDbq2EqCzPja8NcgPL7MmyqTILTs8KUHA/edit';

// i(id, text, links?, opts?) — links: [[label, url], ...]; opts.site = [label, href] on CubeLab,
// opts.note = small grey line, opts.opt = optional (doesn't block the stage).
const i = (id, text, links = [], opts = {}) => ({ id, text, links, ...opts });

export const TRACKS = [
  {
    id: 'base',
    name: 'Foundations',
    icon: '🧱',
    blurb: 'How every other track gets done. Top solvers are not just people who practise more: they practise one weakness at a time and measure it.',
    stages: [
      {
        title: 'Set up how you practise',
        gate: 'You can say, for each main event, what your ao100 was a month ago and what it is today.',
        items: [
          i('base-focus', 'Pick 1–2 focus events per 6-week block; every other event gets maintenance only.', [], {
            note: 'Calendar facts: FTO becomes official on 2 Jan 2027 and Clock is held for the last time at Worlds 2027 (Uppsala). Plan blocks around both.' }),
          i('base-log', 'Log every solve in one timer, one session per event, and note what you were drilling.', [], { site: ['⏱ Timer', 'index.html'] }),
          i('base-shape', 'Give every session the same shape: warm-up → one deliberate drill → averages.', [
            ['One skill per session beats volume', 'https://www.thecubicle.com/blogs/thecubicle-blogs/how-to-improve-at-speedcubing']]),
          i('base-trend', 'Write down your ao100 per event every week. Flat for 4 weeks = change the drill, not the hours.'),
        ],
      },
      {
        title: 'Find your weaknesses',
        gate: 'You have a written list of your 3 biggest time losses per focus event, each backed by reconstructions.',
        items: [
          i('base-film', 'Film 10 solves of each focus event a month and reconstruct the 3 slowest.', [], { site: ['🎬 Reconstruct', 'index.html'] }),
          i('base-compare', 'Put your splits next to a top solver\'s reconstructed solve of a similar scramble.', [
            ['Example: commented WR-level recons', 'https://cubeskills.com/blog/553-reconstructions-and-commentary']]),
          i('base-mistakes', 'Keep a mistake list (lockups, pauses, misrecognitions, DNF causes) and pick each week\'s drill from it.'),
        ],
      },
      {
        title: 'Compete like you practise',
        gate: 'Your official averages land within 3% of your home ao100 in every event, championships included.',
        items: [
          i('base-gap', 'Know your home-to-comp gap and set home targets from it.', [], {
            note: 'Measured from your csTimer export and 105 comp averages (Nov 2026): comps ~3% slower overall, short events 8–24% slower (2x2 +24%, Pyraminx +14%, Clock +8%), African Champs 17–26% slower in short events. Big cubes hold up.' }),
          i('base-compsim', 'Weekly comp-sim: cold ao5s with 15 s inspection, a stackmat and someone watching.'),
          i('base-routine', 'Build a fixed pre-solve routine (same grip, same breath, same inspection order) and use it at home too.'),
          i('base-review', 'After every comp, write down one thing to change. Start the next block with it.'),
          i('base-cal', 'Keep a list of upcoming South African comps and which events each holds.', [
            ['WCA comps in South Africa', 'https://www.worldcubeassociation.org/competitions?region=South+Africa']]),
        ],
      },
      {
        title: 'Hardware and body',
        gate: 'No solve in your last comp was lost to a puzzle problem.',
        items: [
          i('base-main', 'A main and a set-up backup for each focus event, tensioned and lubed the same.'),
          i('base-service', 'Service mains on a schedule (monthly is a start), not when they start catching.'),
          i('base-warm', 'A 5-minute warm-up you do before every comp round.'),
        ],
      },
    ],
  },

  {
    id: '333bf',
    name: '3BLD',
    icon: '🙈',
    blurb: 'Follows the Blindfolded Resources doc from beginner to world-class, in its order. Success rate is a gate on every stage: a fast DNF is not a result.',
    bench: [['333bf', 'single'], ['333bf', 'average']],
    stages: [
      {
        title: 'First success',
        gate: 'A clean success, then 3 of 5 successes at any time.',
        items: [
          i('bf-scheme', 'Learn the Speffz letter scheme until reading stickers needs no thought.', [], { site: ['🙈 Speffz trainer', 'speffz.html'] }),
          i('bf-charlie', 'Charlie\'s beginner tutorial (Old Pochmann).', [['Playlist', 'https://youtube.com/playlist?list=PL92Bb7G20a0wRS9sgOyLGimj8d_AvgcdN']]),
          i('bf-jacktips', 'Jack\'s beginner tips.', [['Playlist', 'https://youtube.com/playlist?list=PLLAEdfb_jLDLSFpSJMPWJQqgDV9MSAjo1']]),
          i('bf-trainer', 'Optional: Viktor\'s BLD trainer to see how pieces move between targets.', [['Trainer', 'https://bldtrainer.netlify.app/']], { opt: true }),
        ],
      },
      {
        title: 'Letter pairs + Orozco',
        gate: 'Sub-1:00 mean of 5 at home with at least 3 of 5 successes.',
        items: [
          i('bf-pairs', 'Make your own image for every letter pair; borrow ideas only where nothing comes.', [
            ['CoLPI', 'https://pineapple-not-on-pizza.github.io/COLPI/'], ['Tom Nelson\'s sheet', 'https://docs.google.com/spreadsheets/d/1Fi4xgUz5b23UXMlHq7Tt5C8Ak8-U3XdbeQ9Anw68BQc/edit']],
            { site: ['🔤 Letter pairs', 'pairs.html'] }),
          i('bf-memotrain', 'Train memo on its own until it is faster than execution.', [['Memo Test', 'https://bestsiteever.ru/memotest/']], { site: ['🧠 Memo Trainer', 'memo.html'] }),
          i('bf-orozco-c', 'J Perm\'s Orozco corners.', [['Video', 'https://youtu.be/LTRYeFsao9Q']], { site: ['🙈 BLD Memo', 'bld.html'] }),
          i('bf-orozco-e', 'Louis de Mendonça\'s written Orozco tutorial (corners and edges).', [['Doc', 'https://docs.google.com/document/d/1sPvzowlU1M6PV_CQhQnf6RthclGAMJEvf5wXNSZJQAg/edit']]),
          i('bf-java', 'Java\'s guide for getting sub-1 minute.', [['Video', 'https://youtu.be/yD_sTkKhUOA']]),
          i('bf-anki', 'Optional: Anki for letter pairs.', [['Jack: Anki for BLD', 'https://www.youtube.com/watch?v=zglsyVYClKg'], ['Jack: letter pairs in Anki', 'https://youtu.be/IIuoH0o6vlM']], { opt: true }),
          i('bf-m2', 'Optional detour: M2 edges. Fine up to ~sub-1, but the doc says switch away rather than go advanced M2.', [
            ['J Perm M2', 'https://youtu.be/JTkSQxWk_u8'], ['Better special cases', 'https://docs.google.com/document/d/1mQC-yZCNpRkgcrJiwd_DuZMtnxI8MD6UWjms2yrkmL4/edit']], { opt: true }),
        ],
      },
      {
        title: '3-style',
        gate: 'Sub-40 mean at home, 60%+ success, and an official success.',
        items: [
          i('bf-3s-goh', 'Timothy Goh\'s 3-style tutorials.', [['Playlist', 'https://youtube.com/playlist?list=PLLAEdfb_jLDIs48wJhSUYRf3rDBqosscH']]),
          i('bf-3s-order', 'Learn comms in Ethan Pan\'s recommended order.', [['Doc', 'https://docs.google.com/document/d/10-9vkqjsufa8oCO8pdmFVYY4jOe02ty-afKKXPxlyQc/edit']]),
          i('bf-3s-sheet', 'Pick one comm sheet and stick to it (Elliott / Max / Anto\'s are the doc\'s picks).', [['BLDDB', 'https://v2.blddb.net/'], ['Sheets', 'https://v2.blddb.net/sheets']]),
          i('bf-3s-drill', 'Drill comms as flashcards until recall is instant.', [['Blind Trainer', 'https://blindtrainer.com']]),
          i('bf-parity', 'Parity and single twisted / flipped pieces.', [['J Perm', 'https://www.youtube.com/watch?v=ncqJcN9giQA']]),
          i('bf-noah', 'Noah\'s guide to getting fast at 3BLD.', [['Video', 'https://youtu.be/BhC4hBw9a3M']]),
          i('bf-accuracy', 'Fix accuracy before speed: Ben Stokes on accuracy, Noah Arthurs on fixing mistakes mid-solve.', [
            ['Ben Stokes', 'https://youtu.be/RANQs0XHRSk'], ['Noah Arthurs', 'https://youtu.be/rkjAMhEK00E']]),
        ],
      },
      {
        title: 'Advanced 3-style',
        gate: 'Sub-25 mean at home with 60%+ success.',
        items: [
          i('bf-flips', 'Breaking into flipped edges (Timothy Goh).', [['Video', 'https://youtu.be/uFPLd4ptUiY']]),
          i('bf-twists', '2- and 3-twist algs; breaking into twists.', [
            ['James\' twist algs', 'https://docs.google.com/spreadsheets/d/1Unrl1amD9aV7_EVpBjqbRIWhGQ5KHO2Tdz4K5pKYOEs/edit'], ['Noah: breaking into twists', 'https://youtu.be/F8ddficCug8']]),
          i('bf-float', 'Floating buffers, then drill them with generated scrambles.', [
            ['Jake\'s intro', 'https://youtu.be/ggaQE2bW2r8'], ['Buffer trainer', 'https://elliottkobelansky.github.io/buffer-trainer/']]),
          i('bf-cyclebreak', 'Where to cycle break (Stanley) and cycle rearrangement (Elliott).', [
            ['Stanley', 'https://youtu.be/fTZFJTCjKFI'], ['Elliott', 'https://youtu.be/t3Zapmy3Ffo']]),
          i('bf-memo-adv', 'Elliott\'s in-depth advanced memo video.', [['Video', 'https://youtu.be/cUhdunvvRJc']]),
          i('bf-2color', 'Train 2-colour corner recognition.', [
            ['Nam\'s trainer', 'https://namisama269.github.io/corner-2color-trainer/'], ['Coracle drill', 'http://cube.rider.biz/coracle.html']]),
          i('bf-slice', 'Slice-move fingertricks.', [['Jack', 'https://youtu.be/H2s2FcKHKo0']]),
          i('bf-sub20', 'Will\'s example solves and tips for sub-20.', [['Video', 'https://youtu.be/lXGAy76lSf4']]),
        ],
      },
      {
        title: 'World class',
        gate: 'Sub-17.61 single = world top 100 (sub-22.31 mean for the average list).',
        items: [
          i('bf-seminar', 'Elliott / Tommy / Noah\'s advanced 3BLD seminar.', [['Video', 'https://youtu.be/NKNAE-0FTBA']]),
          i('bf-ltct', 'LTCT (last target + corner twist).', [
            ['James\' LTCT sheet', 'https://docs.google.com/spreadsheets/d/18NmmhCIrhpxoqBB_fg-OBkaDRwYqHIDWvH0-1Gw9Kbo/edit'], ['Nicole\'s tricks', 'https://docs.google.com/document/d/1AGYbfLFiW37gYbnmhYFpbKoZteajE1IzwssENnBHUMM/edit']]),
          i('bf-t2c', 'T2C (two corners + twist).', [['Zeph / Elliott sheet', 'https://docs.google.com/spreadsheets/d/1HF4iCgsh_8Hmq3Py2ZZ-b2bcw_3fzsAAZMWH6bje4IM/edit']]),
          i('bf-paritytricks', 'Parity tricks: alternate swaps, parity shift, slice into parity.', [
            ['Alternate swaps', 'https://youtu.be/Lr1dLpSa3Hs'], ['Parity shift', 'https://youtu.be/grtv_zLqYsM'], ['More', 'https://youtu.be/GoOuYgR10H8'], ['Full UF/UFR parity sheet', 'https://docs.google.com/spreadsheets/d/1-87_Wkxg7WTCXvXS52hfhQeXZj17HC-lWnYJf272RYA/edit']]),
          i('bf-fullfloat', 'Full floating and DLin tracing (fewest comms every solve).', [['Stanley\'s example solves', 'https://youtu.be/7kf1M7dMePY']]),
          i('bf-block', 'Block comms for UF/UFR.', [['Zeph\'s sheet', 'https://docs.google.com/spreadsheets/d/1rkUsjrC4iwEhQZU1kuXF_ZDV-l84-CXryRj5TdwTdiI/edit']]),
          i('bf-study', 'Read the Forsthover / Hiesl 3BLD study for where top solvers actually lose time.', [['PDF', 'https://drive.google.com/file/d/1Ky-iDjVnqAlbk5isgwzEwnebMVCBcmK9/view']], { opt: true }),
        ],
      },
    ],
  },

  {
    id: 'bigbld',
    name: '4BLD / 5BLD',
    icon: '🕶',
    blurb: 'Needs 3-style corners and edges first. Roman Rooms (a memory palace) is the new skill: the memo no longer fits in short-term memory.',
    bench: [['444bf', 'single'], ['555bf', 'single']],
    stages: [
      {
        title: 'First 4BLD success',
        gate: 'One clean 4BLD success.',
        items: [
          i('bb-jperm', 'J Perm\'s beginner 4BLD tutorial.', [['Video', 'https://youtu.be/dG4J_ro_dDQ']], { site: ['🙈 4×4 memo', 'bld4.html'] }),
          i('bb-rooms', 'Roman Rooms: build one journey with enough rooms for a full memo.', [['Timothy Goh', 'https://youtu.be/qdU9AdXQxG8'], ['Tom\'s 5BLD memo example', 'https://youtu.be/bCvKAQgHQI8']]),
          i('bb-u2', 'Stanley\'s U2 tricks.', [['Video', 'https://youtu.be/EYZtwft50pA']]),
          i('bb-wingpar', 'Wing parity.', [['Stanley\'s guide', 'https://youtu.be/PH4zBZ-aN7E']]),
        ],
      },
      {
        title: 'Comms for everything',
        gate: '4BLD sub-5:00 at home with 50%+ success; first 5BLD success.',
        items: [
          i('bb-centres', 'Intuitive centre comms.', [['Daniel Sheppard', 'https://youtube.com/playlist?list=PLLAEdfb_jLDKg_uA4WZlnK-FjeovG-qba'], ['Goh: 4BLD centre tricks', 'https://www.youtube.com/watch?v=7pUVZHVdh2k']]),
          i('bb-wings', 'Pick a wing comm sheet and learn it.', [
            ['Ryan Eckersley', 'https://docs.google.com/spreadsheets/d/1Cyte0-4R60uNWLTbhS3njEyHSfqCbAMkhN5PCJvFEg8/edit'], ['Simon Praschl', 'https://docs.google.com/spreadsheets/d/17fPTs1_gvjiurCoHH-laJkGpV397soPadSy4w5L05E8/edit'],
            ['Tadeo\'s comm site', 'https://comms.tadeo.ca/']]),
          i('bb-5bld', 'Timothy Goh\'s beginner 5BLD tutorial.', [['Video', 'https://youtu.be/cFV4ASyTTSY']]),
          i('bb-slices', 'Slice fingertricks for big cubes.', [['Timothy Goh', 'https://www.youtube.com/watch?v=dL9k00CPQLw']]),
        ],
      },
      {
        title: 'Fast and accurate',
        gate: '4BLD sub-3:41.53 single = Africa #1 all-time; sub-2:20.96 = world top 100.',
        items: [
          i('bb-worstwings', 'Algs for the worst wing comms.', [['Stanley', 'https://youtu.be/WIpve5WMg5c']]),
          i('bb-more', 'Compare comms from other sheets for your slowest cases.', [
            ['Michael Tripodi', 'https://docs.google.com/spreadsheets/d/1H4fCZXonv2RRH3shOG7WoZJUm_vgz7_HY4aYxlmYIgk/edit'], ['Daniel Wallin', 'https://docs.google.com/spreadsheets/d/1Z2BbXaj3qHnWSbVZ2ERKADybjz6MJpMkQKzTmh8vtC8/edit'],
            ['Stanley\'s bigBLD algs', 'https://docs.google.com/spreadsheets/d/1kT9Pua3nlvTayguES2HYFi1Fgb-AQrLF1k9hZNjEU_8/edit']]),
          i('bb-midge', 'Midge flips (5BLD).', [['Charlie Harrison', 'https://docs.google.com/spreadsheets/d/1eBnOh7X7tMF_86hmiYT6Y6zJt4RUTnqhrS_-xaskxsY/edit']]),
          i('bb-walk', 'Watch walkthrough solves and copy what fits.', [['4BLD', 'https://youtu.be/lFGvKhMZNpY'], ['5BLD', 'https://youtu.be/bXPPmcZcJUY']]),
          i('bb-rotate', 'Optional: rotating to solve centres (analysis).', [['Chris Hardwick', 'https://www.speedsolving.com/threads/big-cube-bld-solved-centers-analysis.80133/']], { opt: true }),
        ],
      },
    ],
  },

  {
    id: 'mbld',
    name: 'Multi-BLD',
    icon: '🧳',
    blurb: 'A memory event more than a cubing event. Needs Roman Rooms (see 4BLD / 5BLD) and a review system you trust.',
    bench: [['333mbf', 'single']],
    stages: [
      {
        title: 'First points',
        gate: '2/2 at home, then 3/4.',
        items: [
          i('mb-anthony', 'Anthony\'s MBLD tutorial.', [['Video', 'https://youtu.be/FQosxW6lLhY']]),
          i('mb-rooms', 'Enough journeys for 10 cubes, each walked a few times before use.', [['Roman Rooms (Goh)', 'https://youtu.be/qdU9AdXQxG8']]),
          i('mb-jack', 'Jack\'s MBLD tips.', [['Video', 'https://youtu.be/qxrTZ4jinJg']]),
        ],
      },
      {
        title: 'Scale up',
        gate: '10 points in an official attempt.',
        items: [
          i('mb-seminar', 'Graham / Mark\'s MBLD seminar.', [['Video', 'https://www.youtube.com/watch?v=QeSCG5WTifo']]),
          i('mb-review', 'Build a review system for memo.', [['James\' guide', 'https://docs.google.com/document/d/1ujVAAIBaKgJishEfu9pU4OeYFmmeVPyrRO3qfGenJUM/edit']]),
          i('mb-weak', 'Weak swap.', [['James', 'https://youtu.be/OdJy-l4dqk0']]),
          i('mb-parity', 'Handling parity in MBLD.', [['Graham', 'https://youtube.com/playlist?list=PLLAEdfb_jLDKsCmygsPGbD2SR4g53dIUD']]),
          i('mb-analyse', 'Analyse every attempt: memo time per cube, what was forgotten, why.', [['Elliott', 'https://youtu.be/a9YWnRFF7HY']]),
          i('mb-mark', 'Optional: Mark\'s memo videos (aphantasia, but useful to anyone).', [['Playlist', 'https://youtube.com/playlist?list=PL2OAnJAV2nvZDHEHKAyWxvxTtpmtQ_wEo']], { opt: true }),
        ],
      },
      {
        title: 'Top level',
        gate: '23 points = Africa #1 all-time; 26 points = world top 100.',
        items: [
          i('mb-2c', 'Floating with weak swap: UF-UR + 2C and + 2E algs.', [
            ['Zeph: UF-UR + 2C', 'https://docs.google.com/spreadsheets/d/19uJwva4fVzHQ-bdJraF26KUTUQyt7fG82Xo6NPXr1I4/edit'], ['James: UF-UR + 2E', 'https://docs.google.com/spreadsheets/d/1DMociPFUvL-ZovKJbRLEzYef_NKsrCeP98B0a3VZvEw/edit']]),
          i('mb-f2e', 'Optional: F2E algs for some scrambles.', [['James', 'https://docs.google.com/spreadsheets/d/19o-Vx9j0n2glMGata1ZrCKqoYX94RSBgv6eIhHZtCsg/edit']], { opt: true }),
          i('mb-fullpairs', 'Optional: full floating letter pairs.', [['Graham', 'https://docs.google.com/spreadsheets/d/1SPiM7QmqXG8HN7iymG8V4O734JP76XOSn7dfijru_Yk/edit']], { opt: true }),
        ],
      },
    ],
  },

  {
    id: 'clock',
    name: 'Clock',
    icon: '🕐',
    blurb: 'Your strongest event, with a hard deadline: the WCA removes Clock after Worlds 2027 (Uppsala, July 2027). Comps can hold it until 18 July 2027, so every Clock round from now counts.',
    bench: [['clock', 'average']],
    deadline: '2027-07-25',
    stages: [
      {
        title: 'Method locked in',
        gate: 'Home ao100 under 6.0 (comp-gap adjusted target for a 6.5 comp average).',
        items: [
          i('ck-restart', 'Restart regular Clock practice.', [], { note: 'Your csTimer export shows Clock practice nearly stopped after Aug 2026.' }),
          i('ck-7simul', '7-simul fully memorised: one pin order, one set of memo letters, no hesitation.', [['7-Simul (wiki)', 'https://www.speedsolving.com/wiki/index.php/7-Simul']]),
          i('ck-memodrill', 'Inspection drill: memo the whole solve from scrambles without solving, until it fits easily in 15 s.'),
          i('ck-flip', 'Know 7-simul flip and when it pays.', [
            ['7-Simul Flip (wiki)', 'https://www.speedsolving.com/wiki/index.php/7-Simul_Flip'],
            ['Paper: flip faster on ~25% of scrambles', 'https://wp0.vanderbilt.edu/youngscientistjournal/article/a-comparison-of-two-algorithms-for-the-rubiks-clock']]),
        ],
      },
      {
        title: 'One-look',
        gate: 'Sub-5.58 official average = Africa top 3 all-time.',
        items: [
          i('ck-onelook', 'One-look the whole solve in inspection.', [['Volodymyr: one-looking with 7-simul', 'https://youtu.be/X84OW0Znqg4']]),
          i('ck-dials', 'Turning drills: each dial move in one motion, no regrips between moves.'),
          i('ck-target', 'Home target from your comp gap: about 5.15 ao100 for a 5.58 comp average.', [], {
            note: 'Your Clock comps run ~8% slower than home; at African Champs short events were 17–26% slower.' }),
          i('ck-hw', 'Main and backup clocks with pins that never stick; check pins before every round.'),
        ],
      },
      {
        title: 'African record before it\'s gone',
        gate: 'Sub-4.44 official average = African record.',
        items: [
          i('ck-plan', 'Map every comp that holds Clock between now and 18 July 2027 and plan peaks for them.', [
            ['WCA comps in South Africa', 'https://www.worldcubeassociation.org/competitions?region=South+Africa']]),
          i('ck-sims', 'Two comp-sim sessions a week: cold ao5s with a stackmat.'),
          i('ck-recon', 'Film and time each phase (memo, execution) to see which one costs more.'),
        ],
      },
      {
        title: 'World level',
        gate: 'Sub-3.29 average = world top 100.',
        items: [
          i('ck-bld', 'Optional, for fun: Clock BLD.', [['Daniel Sheppard', 'https://youtu.be/rm0zanczTPQ']], { opt: true }),
          i('ck-worlds', 'Qualify for and compete at Worlds 2027, the last official Clock solves.', [['Announcements', 'https://www.worldcubeassociation.org/posts']]),
        ],
      },
    ],
  },

  {
    id: 'fto',
    name: 'FTO',
    icon: '🔺',
    blurb: 'Official from 2 January 2027 (average of 5). There are no WCA rankings yet, so the first African results will set the first African records.',
    stages: [
      {
        title: 'Bencisco base',
        gate: 'Every step of a solve done from memory, no lookups.',
        items: [
          i('ft-guide', 'Work through the creator\'s interactive Bencisco guide.', [['speedy.cubing.net', 'https://speedy.cubing.net/fto/bencisco-method/introduction']]),
          i('ft-split', 'Time split by split so you know which step costs most.', [], { site: ['🎯 FTO Practice', 'fto-practice.html'] }),
          i('ft-lab', 'Paste your slow solves into the viewer and replay them.', [], { site: ['🔺 FTO Lab', 'fto.html'] }),
        ],
      },
      {
        title: 'Algorithmic last steps',
        gate: 'All LBT cases recognised and executed without a pause.',
        items: [
          i('ft-lbt', 'Algorithmic LBT in your priority order.', [['Zach Wegner\'s LBT algs', 'https://zwegner.github.io/cubing/fto/lbt-algs.html']], { site: ['📚 FTO Algs', 'lbt.html'] }),
          i('ft-l3t', 'L3T algs, drilled in a trainer.', [['mihlefeld\'s L3T trainer', 'https://mihlefeld.github.io/Alg-Trainers/FTO-L3T-Trainer/']], { site: ['📚 FTO Algs', 'lbt.html'] }),
        ],
      },
      {
        title: 'Full 1L3T',
        gate: 'All 179 1L3T cases known.',
        items: [
          i('ft-1l3t', '1L3T in the order of Canyon Pettitt\'s playlist (T/TCP, X&Y, O, V, Q, W, B, J, L, Z, S).', [], { site: ['📚 FTO Algs → 1L3T', 'lbt.html'] }),
        ],
      },
      {
        title: 'Inspection and efficiency',
        gate: 'Your first official FTO average.',
        items: [
          i('ft-insp', 'Plan the first centre fully in inspection; check your plan against the optimal one.', [], { site: ['🧩 FTO Solver', 'fto-solver.html'] }),
          i('ft-rot', 'Cut rotations: reconstruct 10 solves and count them.'),
          i('ft-comp', 'Find the first South African comps that hold FTO in 2027 and register.', [
            ['WCA comps in South Africa', 'https://www.worldcubeassociation.org/competitions?region=South+Africa'], ['Unofficial results so far', 'https://cubingcontests.com']]),
        ],
      },
    ],
  },

  {
    id: '333',
    name: '3x3',
    icon: '🟦',
    blurb: 'The deepest field in cubing. Your average has been around 11.5 for two years, so the plan targets what usually causes a plateau: lookahead, not more algs.',
    bench: [['333', 'average'], ['333', 'single']],
    stages: [
      {
        title: 'Clean CFOP',
        gate: 'Home ao100 under 10.5.',
        items: [
          i('33-pll', 'Full PLL with recognition from two sides.', [['J Perm PLL', 'https://jperm.net/algs/pll']]),
          i('33-oll', 'Full OLL.', [['J Perm OLL', 'https://jperm.net/algs/oll']]),
          i('33-cross', 'Plan the full cross in inspection every solve; drill cross-only from scrambles.'),
          i('33-cn', 'Be at least dual colour neutral (opposite colours).'),
        ],
      },
      {
        title: 'Lookahead',
        gate: 'Sub-9.58 official average = Africa top 50 all-time.',
        items: [
          i('33-slow', 'Slow-turning drill: ao12 at half speed with zero pauses between pairs.'),
          i('33-f2l', 'Rotationless F2L: back slots and edge-flipped cases.', [['J Perm F2L', 'https://jperm.net/algs/f2l']]),
          i('33-insp', 'Plan cross + first pair in inspection.'),
          i('33-pauses', 'Reconstruct 10 solves and count pauses; repeat monthly.', [], { site: ['🎬 Reconstruct', 'index.html'] }),
        ],
      },
      {
        title: 'Advanced',
        gate: 'Sub-7.90 official average = Africa top 10 all-time.',
        items: [
          i('33-xcross', 'X-cross in inspection whenever the scramble allows it.'),
          i('33-coll', 'COLL, then ZBLL subsets (sources disagree on how much full ZBLL helps; start with the most common sets).', [
            ['J Perm COLL', 'https://jperm.net/algs/coll'], ['ZBLL (SpeedCubeDB)', 'https://speedcubedb.com/a/3x3/ZBLL']]),
          i('33-tps', 'TPS drills: algs at max speed, then F2L at max speed with lookahead.'),
        ],
      },
      {
        title: 'World class',
        gate: 'Sub-7.32 average = world top 1000; sub-5.84 = world top 100.',
        items: [
          i('33-recons', 'Study WR-level reconstructions and copy their move choices.', [['Example', 'https://cubeskills.com/blog/553-reconstructions-and-commentary']]),
          i('33-zbll', 'Full ZBLL.', [['ZBLL (SpeedCubeDB)', 'https://speedcubedb.com/a/3x3/ZBLL']], { opt: true }),
        ],
      },
    ],
  },

  {
    id: 'big',
    name: 'Big cubes',
    icon: '🧊',
    blurb: 'Your next-closest events to Africa\'s top 10. Big cubes held up best between home and comps in your data.',
    bench: [['444', 'average'], ['555', 'average'], ['666', 'average'], ['777', 'average']],
    stages: [
      {
        title: '4x4 technique',
        gate: '4x4 sub-32.54 official average = Africa top 10 all-time.',
        items: [
          i('bg-yau', 'Yau with 3-2-3 edge pairing.', [['Yau method (wiki)', 'https://www.speedsolving.com/wiki/index.php/Yau_method'], ['J Perm: 4x4 faster', 'https://jperm.net/4x4/faster']]),
          i('bg-half', 'Last centres: solve 3 half-centres before finishing them.'),
          i('bg-parity', 'Fast parity algs and OLL parity prediction.', [['CubeSkills advanced 4x4', 'https://www.cubeskills.com/tutorials/advanced-4x4-tips-and-techniques']]),
          i('bg-lookahead', 'Lookahead in centres: look for the next bar while placing the current one.'),
        ],
      },
      {
        title: '5x5 to 7x7',
        gate: 'Africa top 10 all-time in all of 5x5 (1:02.76), 6x6 (2:02.75) and 7x7 (3:10.17).',
        items: [
          i('bg-l2c', 'Efficient last two centres on 5x5 and up.'),
          i('bg-l2e', 'Last two edges and slice-flip-slice pairing without pauses.'),
          i('bg-tps', 'Long-solve stamina: ao5s of 6x6 and 7x7 with no drop in TPS at the end.'),
        ],
      },
      {
        title: 'Top of Africa',
        gate: '4x4 sub-30.97 = Africa top 3 all-time.',
        items: [
          i('bg-recon', 'Reconstruct a full 4x4 solve; compare moves per step against a top solver.', [], { site: ['🎬 Reconstruct', 'index.html'] }),
        ],
      },
    ],
  },
];
