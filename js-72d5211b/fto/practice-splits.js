// Bencisco splits offered by the FTO practice page (shared by the page and
// the scramble worker). `pre` = how many stages (in STAGE_ORDER) are already
// solved in the scramble; `stages` = what you solve while the timer runs.

export const STAGE_ORDER = ['FC', 'F2T', 'SC', 'L2C', 'LBT', 'L3T'];

export const STAGE_LONG = {
  FC: 'first centre',
  F2T: 'first two (bottom) triples',
  SC: 'second centre',
  L2C: 'last two centres',
  LBT: 'last bottom triple',
  L3T: 'last three triples',
};

export const SPLITS = [
  { id: 'fc',   name: 'First centre',       short: 'FC',      pre: 0, stages: ['FC'] },
  { id: 'f2t',  name: 'First 2 triples',    short: 'F2T',     pre: 1, stages: ['F2T'] },
  { id: 'cent', name: 'Centres',            short: 'Centres', pre: 2, stages: ['SC', 'L2C'] },
  { id: 'sc',   name: 'Second centre',      short: 'SC',      pre: 2, stages: ['SC'], sub: true },
  { id: 'l2c',  name: 'Last 2 centres',     short: 'L2C',     pre: 3, stages: ['L2C'], sub: true },
  { id: 'lbt',  name: 'Last bottom triple', short: 'LBT',     pre: 4, stages: ['LBT'] },
  { id: 'l3t',  name: 'Last layer',         short: 'L3T',     pre: 5, stages: ['L3T'] },
];
