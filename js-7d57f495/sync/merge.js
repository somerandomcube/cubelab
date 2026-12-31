// Joining the times of several devices through one shared copy. Pure functions: nothing here reads or
// writes storage, so every case can be tested (dev/sync-test.js).
//
// Each device remembers what the shared copy looked like after its last sync (the base). Comparing
// "mine" and "shared" with it tells who changed what. A time only ever disappears from a device when
// another device left a mark that it was deleted there; a time that is just missing is sent up again.

/** 53-bit hash of a text */
export function hash(t) { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909); return 4294967296 * (2097151 & b) + (a >>> 0); }
const stable = (x) => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, y]) => y !== undefined).sort(([p], [q]) => (p < q ? -1 : 1))) : v));
/** a solve's contents without its id, which each device picks for itself */
export const solveHash = ({ id, ...x }) => hash(stable(x)); // eslint-disable-line no-unused-vars
/** solves → Map(key → solve). The key is the second it started and its length, so the same solve imported on two devices is one solve. */
export function keyed(solves) {
  const m = new Map(); for (const x of [...solves].sort((a, b) => a.ts - b.ts)) { const k = `${Math.round((x.ts - x.ms) / 1000)}|${Math.round(x.ms)}`; let n = 1, key = k; while (m.has(key)) key = `${k}#${++n}`; m.set(key, x); }
  return m;
}
const metaOf = (s) => ({ name: s.name, event: s.event, ...(s.sub ? { sub: s.sub } : {}) }), metaHash = (s) => hash(stable(metaOf(s)));
const GONE_DAYS = 180, GONE_MAX = 5000;

/** which shared session each local one is: by what we had, by id, by name and event, else a new one */
export function pair(local, map, shared) {
  const out = {}, used = new Set(), take = (sid, key) => { out[sid] = key; used.add(key); };
  for (const s of local) if (map[s.sid] && !used.has(map[s.sid])) take(s.sid, map[s.sid]);
  for (const s of local) if (!out[s.sid] && shared[s.sid] && shared[s.sid].event === s.event && !used.has(s.sid)) take(s.sid, s.sid);
  for (const s of local) if (!out[s.sid]) { const k = Object.keys(shared).find((x) => !used.has(x) && shared[x].event === s.event && shared[x].name === s.name && (shared[x].sub || '') === (s.sub || '')); if (k) take(s.sid, k); }
  for (const s of local) if (!out[s.sid]) { let k = s.sid, n = 1; while (shared[k] || used.has(k)) k = `${s.sid}-${++n}`; take(s.sid, k); }
  return out;
}

export const emptyShared = () => ({ sessions: {}, solves: {}, gone: {}, algs: {} });
/**
 * local:  { sessions: [{ sid, name, event, sub, solves }], algs: { caseId: record } }
 * base:   { map: { sid: key }, solves: { key: { solveKey: hash } }, meta: { key: hash }, algs: { caseId: hash } } or null the first time
 * shared: { sessions: { key: { name, event, sub } }, solves: { key: [solve] }, gone: { "key solveKey": when }, algs }
 * → { todo: what to change here, shared: the new shared copy, base: the new base }
 */
export function merge(local, base, shared, now = Date.now()) {
  const b = base || { map: {}, solves: {}, meta: {}, algs: {} }, map = pair(local.sessions, b.map || {}, shared.sessions), todo = { add: [], set: [], drop: [], meta: [], algs: {} };
  const next = emptyShared(), gone = { ...shared.gone }, mine = new Map(local.sessions.map((s) => [map[s.sid], s]));
  for (const key of new Set([...mine.keys(), ...Object.keys(shared.sessions), ...Object.keys(shared.solves)])) {
    const here = mine.get(key), theirs = shared.sessions[key], was = b.solves[key] || {}, L = keyed(here ? here.solves : []), R = keyed(shared.solves[key] || []), keep = [];
    for (const k of new Set([...L.keys(), ...R.keys()])) {
      const l = L.get(k), r = R.get(k), old = was[k], mark = `${key} ${k}`;
      if (l && r) {
        const hl = solveHash(l), hr = solveHash(r);
        if (hl === hr || hr === old) keep.push(l);                                                 // the same, or changed here only
        else if (hl === old) { todo.set.push({ key, id: l.id, solve: { ...r, id: l.id } }); keep.push(r); } // changed there only
        else { const both = { ...r, ...l }; if (solveHash(both) !== hl) todo.set.push({ key, id: l.id, solve: both }); keep.push(both); } // both: put together, and this device decides
        delete gone[mark];
      } else if (l) {
        if (gone[mark] && old !== undefined && solveHash(l) === old) todo.drop.push({ key, id: l.id, solve: l }); // deleted on another device
        else { keep.push(l); delete gone[mark]; }
      } else if (old !== undefined && solveHash(r) === old) gone[mark] = now;                        // deleted here
      else { todo.add.push({ key, solve: r }); keep.push(r); delete gone[mark]; }
    }
    if (!keep.length) continue;
    let meta = here ? metaOf(here) : metaOf(theirs || { name: 'Session', event: '333' });
    if (here && theirs && metaHash(here) !== metaHash(theirs) && (b.meta[key] === undefined || b.meta[key] === metaHash(here))) { meta = metaOf(theirs); todo.meta.push({ key, meta }); }
    next.sessions[key] = meta; next.solves[key] = keep;
  }
  const old = now - GONE_DAYS * 86400e3; next.gone = Object.fromEntries(Object.entries(gone).filter(([, t]) => t > old).sort((x, y) => y[1] - x[1]).slice(0, GONE_MAX));
  for (const id of new Set([...Object.keys(local.algs), ...Object.keys(shared.algs)])) {
    const l = local.algs[id], r = shared.algs[id]; let v = l || r;
    if (l && r) { const hl = hash(stable(l)), hr = hash(stable(r)); if (hl !== hr) v = hr === b.algs[id] ? l : hl === b.algs[id] ? r : joinCase(l, r); }
    next.algs[id] = v; if (!l || hash(stable(l)) !== hash(stable(v))) todo.algs[id] = v;
  }
  return { todo, shared: next, map, base: baseOf(next, map) };
}
/** what to remember after a sync */
export function baseOf(shared, map) {
  return { map, solves: Object.fromEntries(Object.entries(shared.solves).map(([k, list]) => [k, Object.fromEntries([...keyed(list)].map(([s, x]) => [s, solveHash(x)]))])), meta: Object.fromEntries(Object.entries(shared.sessions).map(([k, s]) => [k, metaHash(s)])), algs: Object.fromEntries(Object.entries(shared.algs).map(([k, r]) => [k, hash(stable(r))])) };
}
/** one case practised on two devices since they last met: all the results, and the state of whoever did it last */
export function joinCase(l, r) {
  const last = (x) => (x.r && x.r.length ? x.r[x.r.length - 1][0] : 0), [a, b] = last(l) >= last(r) ? [l, r] : [r, l], out = { ...b, ...a }, seen = new Set(), own = new Set();
  const all = [...(a.r || []), ...(b.r || [])].filter((x) => { const k = JSON.stringify(x); return !seen.has(k) && seen.add(k); }).sort((x, y) => x[0] - y[0]).slice(-40); if (all.length) out.r = all;
  const mineToo = [...(a.own || []), ...(b.own || [])].filter((x) => !own.has(x.alg) && own.add(x.alg)); if (mineToo.length) out.own = mineToo;
  return out;
}
/** is there anything to do on this device? */
export const idle = (t) => !t.add.length && !t.set.length && !t.drop.length && !t.meta.length && !Object.keys(t.algs).length;

// ---------------------------------------------------------------- the shared copy as files
// One small index, one file of times per month (so a new solve only sends this month), one for the algs.
export const INDEX = 'cubelab-times.json', ALGS = 'cubelab-algs.json', monthFile = (m) => `cubelab-times-${m}.json`;
const month = (ts) => { const d = new Date(Number.isFinite(ts) ? ts : 0); return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 7) : '1970-01'; };
export function toFiles(shared) {
  const months = {}, counts = {}; for (const key of Object.keys(shared.solves).sort()) for (const x of [...shared.solves[key]].sort((a, b) => a.ts - b.ts || a.ms - b.ms)) { const m = month(x.ts); ((months[m] ||= {})[key] ||= []).push(x); counts[m] = (counts[m] || 0) + 1; }
  const files = {}; for (const m of Object.keys(months)) files[monthFile(m)] = `{${Object.entries(months[m]).map(([k, l]) => `${JSON.stringify(k)}:[\n${l.map(stable).join(',\n')}\n]`).join(',\n')}}`;
  files[INDEX] = stable({ app: 'cubelab-times', v: 1, sessions: shared.sessions, months: counts, gone: shared.gone }); files[ALGS] = stable(shared.algs); return files;
}
/** files → shared copy. Throws when anything is missing or doesn't add up, so a half-read copy is never taken for the truth. */
export function fromFiles(files) {
  const bad = (why) => { throw new Error(`The shared copy can’t be read (${why}). Nothing was changed.`); }, json = (n) => { try { return JSON.parse(files[n]); } catch { return bad(n); } };
  const obj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  if (files[INDEX] === undefined) bad('no index'); const ix = json(INDEX); if (!obj(ix) || ix.app !== 'cubelab-times') bad('not a CubeLab file'); if (ix.v !== 1) throw new Error('The shared copy is from a newer CubeLab. Reload this page to update it.');
  const out = { sessions: ix.sessions || {}, solves: {}, gone: ix.gone || {}, algs: files[ALGS] === undefined ? {} : json(ALGS) }; if (!obj(out.sessions) || !obj(out.gone) || !obj(out.algs)) bad(INDEX);
  for (const [m, want] of Object.entries(ix.months || {})) {
    const n = monthFile(m); if (files[n] === undefined) bad(`${n} is missing`); let got = 0; const part = json(n); if (!obj(part)) bad(n);
    for (const [key, list] of Object.entries(part)) { if (!Array.isArray(list) || !list.every((x) => obj(x) && Number.isFinite(x.ms) && Number.isFinite(x.ts))) bad(n); (out.solves[key] ||= []).push(...list); got += list.length; }
    if (got !== want) bad(`${n} has ${got} times, not ${want}`);
  }
  return out;
}
