// Helpers for writing roadmap tracks.
//
// Item kinds: learn (📘 something to study), drill (🔁 a practice routine with a target),
// check (✅ a test you pass). Links: [[label, url], ...]. opts.site = [label, href] on CubeLab,
// opts.note = small grey line, opts.opt = optional (does not block the stage).
//
// A stage: { title, why, rank, gate, plan, items, stuck }
//   rank  'africa:10' / 'world:100' …: the gate is that official ranking cut-off for the track's
//         main result (track.main), or [event, type, 'africa:10'] for another list.
//   gate  extra pass condition in words (used alone when there is no rank).
//   plan  how to spend practice time while on this stage.
//   stuck what to try when the gate hasn't moved for 4–6 weeks.
//
// Item ids are stored as progress: never rename one that has shipped.

const item = (kind) => (id, text, links = [], opts = {}) => ({ id, kind, text, links, ...opts });
export const L = item('learn');
export const D = item('drill');
export const C = item('check');

export const WCA_COMPS_ZA = ['WCA comps in South Africa', 'https://www.worldcubeassociation.org/competitions?region=South+Africa'];
export const SSW = (page) => `https://www.speedsolving.com/wiki/index.php/${page}`;
export const SCDB = (set) => `https://speedcubedb.com/a/${set}`;
export const CS = (page) => `https://www.cubeskills.com/tutorials/${page}`;
