// All roadmap tracks, in tree order. Each track names its parent (the track whose skills it
// builds on), which draws the event tree. Content lives in tracks/*.js; helpers in tracks/h.js.

import base from './tracks/base.js';
import cubes from './tracks/cubes.js';
import bld from './tracks/bld.js';
import other from './tracks/other.js';

export { BLD_DOC } from './tracks/bld.js';

export const TRACKS = [base, ...cubes, ...bld, ...other];

// Display order of children under each parent in the tree.
export const TREE_ORDER = ['base', '333', '333bf', '444bf', '555bf', '333mbf', '333oh', '333fm', '444', '555', '666', '777', 'minx',
  '222', 'pyram', 'skewb', 'sq1', 'clock', 'fto'];
