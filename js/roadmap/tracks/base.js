import { L, D, C, WCA_COMPS_ZA, CS } from './h.js';

export default {
  id: 'base',
  name: 'Foundations',
  icon: '🧱',
  parent: null,
  blurb: 'The habits every other track runs on. Top solvers do not just practise more: they practise one weakness at a time, measure it, and compete the way they train. Do stage 1 before anything else, then keep stages 2–5 running alongside your event tracks.',
  stages: [
    {
      title: 'Set up how you practise',
      why: 'Without a log and a fixed session shape you cannot tell which practice works.',
      gate: 'For each focus event you can say what your ao100 was a month ago and what it is today.',
      plan: 'Every session: 5 min warm-up → 20–30 min one drill from the current stage → 15 min of averages. Same order every day.',
      items: [
        L('base-focus', 'Pick 1–2 focus events per 6-week block. Every other event gets maintenance only (a few averages a week).', [], {
          note: 'Calendar facts: FTO becomes official on 2 Jan 2027 and Clock is held for the last time at Worlds 2027 (Uppsala). Plan blocks around both.' }),
        D('base-log', 'Log every solve in one timer, one session per event, and write what you were drilling in the session name.', [], { site: ['⏱ Timer', 'index.html'] }),
        D('base-quota', 'Set a daily solve quota in the timer and keep the streak. A small daily quota beats one long weekend session.', [], { site: ['⏱ Timer', 'index.html'] }),
        L('base-shape', 'Give every session the same shape: warm-up → one deliberate drill → averages.', [
          ['CubeSkills: practising', CS('practicing')], ['One skill per session beats volume', 'https://www.thecubicle.com/blogs/thecubicle-blogs/how-to-improve-at-speedcubing']]),
        D('base-trend', 'Write down each focus event\'s ao100 every Sunday. Flat for 4 weeks = change the drill, not the hours.'),
      ],
      stuck: ['If you skip sessions, shrink them: 15 minutes every day beats 2 hours on Saturday.', 'If the log is a chore, log only ao100 per week per event.'],
    },
    {
      title: 'Find your weaknesses',
      why: 'Most plateaus come from one or two specific time losses you do not see while solving.',
      gate: 'A written list of your 3 biggest time losses per focus event, each backed by reconstructions.',
      plan: 'Once a month: film 10 solves per focus event, reconstruct the 3 slowest, update the mistake list.',
      items: [
        D('base-film', 'Film 10 solves of each focus event a month and reconstruct the 3 slowest.', [], { site: ['🎬 Reconstruct', 'index.html'] }),
        L('base-fund', 'Learn what solve speed is made of: move count, turning speed, and pauses.', [['CubeSkills: fundamentals of solve speed', CS('fundamentals-of-solve-speed')]]),
        D('base-compare', 'Put your splits next to a top solver\'s reconstruction of a similar solve.', [['Example: commented WR-level recons', 'https://cubeskills.com/blog/553-reconstructions-and-commentary']]),
        D('base-mistakes', 'Keep a mistake list (lockups, pauses, misrecognitions, DNF causes) and pick each week\'s drill from it.'),
      ],
      stuck: ['Count pauses over 0.3 s in a reconstruction. Pauses are usually a bigger loss than slow turning.'],
    },
    {
      title: 'Compete like you practise',
      why: 'An official result is the only one that counts for rankings, and your data shows a real home-to-comp gap.',
      gate: 'Your official averages land within 3% of your home ao100 in every focus event, championships included.',
      plan: 'One comp-sim session a week; before each comp, two weeks of comp-sim only for the events you are entered in.',
      items: [
        L('base-gap', 'Know your home-to-comp gap and set home targets from it. The gates on this page show the home ao100 you need.', [], {
          note: 'Measured from your csTimer export and 105 comp averages (Nov 2026): comps ~3% slower overall; 2x2 +24%, Pyraminx +14%, Clock +8%; big cubes hold up; African Champs short events 17–26% slower.' }),
        D('base-compsim', 'Weekly comp-sim: cold ao5s with 15 s inspection, a stackmat, and someone watching.'),
        L('base-advice', 'Competition advice from the top.', [['CubeSkills: competition advice', CS('competition-advice')]]),
        D('base-routine', 'Build a fixed pre-solve routine (same grip, same breath, same inspection order) and use it at home too.'),
        C('base-review', 'After every comp, write down one thing to change. Start the next block with it.'),
        L('base-cal', 'Keep a list of upcoming South African comps and which events each holds.', [WCA_COMPS_ZA]),
      ],
      stuck: ['If comps are much slower than home, add a judge and a 15 s inspection to every home average for a month.', 'For short events, do one warm-up average right before your round.'],
    },
    {
      title: 'Hardware and body',
      why: 'A lost solve to a catch or pop is a pure waste of all the training before it.',
      gate: 'No solve in your last comp was lost to a puzzle problem.',
      items: [
        L('base-main', 'A main and a set-up backup for each focus event, tensioned and lubed the same.'),
        D('base-service', 'Service mains on a schedule (monthly is a start), not when they start catching.'),
        D('base-warm', 'A 5-minute warm-up you do before every comp round.'),
      ],
    },
    {
      title: 'Monthly review',
      why: 'The roadmap only works if you look at it.',
      gate: 'Three monthly reviews done in a row.',
      plan: 'First Sunday of the month, 20 minutes.',
      items: [
        C('base-rev-prs', 'Press "Load PRs" on this page and see which gates moved.'),
        C('base-rev-ticks', 'Tick what you can now do without looking it up; untick what you have forgotten.'),
        C('base-rev-next', 'Choose next month\'s focus events and the one drill for each.'),
      ],
    },
  ],
};
