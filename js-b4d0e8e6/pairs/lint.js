// Word check: flags letter-pair words that are easy to mix up or to read back as the wrong
// letters. lintWords() is pure (a { KEY: word } map in, issues out) so selftest.js can feed
// it made-up lists. Two levels:
//   problem: the same picture as another pair (worst: its own reverse), or a letter that is
//            silent or sounds like another letter (celery = S, knight = N, fish has no H sound)
//   hint:    the second letter comes late, behind letters that spell another pair (ibex = IB…),
//            or the word does not start with the first letter
// It cannot see meaning: abstract words, or two different words for one picture (fridge /
// freezer), are left to the user. "Keep" silences a pair until its word changes (this device only).

const KEPT = 'cubelab.pairs.lintok.v1';
const STOP = new Set(['the', 'and', 'with', 'for', 'man', 'mr', 'mrs', 'dr', 'del', 'der', 'von']);
const VOWEL = (c) => 'aeiou'.includes(c);
const plain = (w) => String(w).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// words that start ge/gi/gy but keep a hard G
const HARD_G = /^g(e(ar|cko|ek|ese|ezer|t|isha)|i(bb|bs|ft|gg?|ll|lt|mli|mp|nkgo|rd|rl|rth|ve|zm|zz))/;

function stem(t) {
  if (t.length > 4 && /(ss|sh|ch|x|z)es$/.test(t)) return t.slice(0, -2); // kisses, boxes
  if (t.length > 3 && /[^sui]s$/.test(t)) return t.slice(0, -1); // eggs, cards, Oreos
  return t;
}

// the words that carry the picture, as stem → word: "ice skates" → ice, skate; "Xbox" → xbox, box
export function pictureWords(word) {
  const out = new Map();
  const add = (t) => { const s = stem(t); if (s.length >= 3 && !STOP.has(s) && !out.has(s)) out.set(s, t); };
  for (const raw of String(word).normalize('NFD').replace(/\p{M}/gu, '').match(/\p{L}+/gu) || []) {
    const t = raw.toLowerCase();
    add(t);
    if (/^[ie]\p{Lu}/u.test(raw)) add(t.slice(1)); // iMac, iPhone, eBay
    if (t.length > 3 && /^x[^aeiouy]/.test(t)) add(t.slice(1)); // Xbox
  }
  if (!out.size) { const s = plain(word).replace(/[^\p{L}\d]/gu, ''); if (s) out.set(s, s); } // "CD", "R2"
  return out;
}

// Is the letter at s[i] heard? s is lower case, non-letters turned into spaces.
// Returns null when it is, or why not.
function unheard(s, i) {
  const c = s[i], p = s[i - 1] || ' ', n = s[i + 1] || ' ', n2 = s[i + 2] || ' ';
  const end = (j) => !/[a-z]/.test(s[j] || ' ');
  switch (c) {
    case 'h':
      // lighthouse, doghouse: the H starts a word of its own
      if ('sctpgw'.includes(p) && !/^h(ouse|ead|ole|ook|orn|all|ill|at|ammer|ound|orse|and|ive|oop|ug)/.test(s.slice(i))) {
        return `the H is part of “${p}h”, so you don't hear it`;
      }
      break;
    case 'c':
      if (p === 't' && n === 'h') return 'the C is silent (“tch”)';
      if ('eiy'.includes(n)) return 'this C sounds like S';
      break;
    case 'g':
      if (n === 'h' && VOWEL(p) && (n2 === 't' || end(i + 2))) return 'the G is silent (“gh”)';
      if (n === 'n' && (end(i + 2) || (n2 === 'e' && end(i + 3)))) return 'the G is silent (“gn”)';
      if (p === 'd' && n === 'e') return 'this G sounds like J (“dge”)';
      if ((n === 'e' || n === 'y') && end(i + 2)) return 'this G sounds like J';
      if (n === 'i' && /^(an|on|ne|c)/.test(s.slice(i + 2))) return 'this G sounds like J';
      break;
    case 'k':
      if (n === 'n') return 'the K is silent (“kn”)';
      break;
    case 'p':
      if (n === 'h') return '“ph” sounds like F';
      if (end(i - 1) && 'stn'.includes(n)) return `the P is silent (“p${n}”)`;
      break;
    case 'w':
      if (n === 'r' && end(i - 1)) return 'the W is silent (“wr”)';
      break;
    case 'b':
      if (p === 'm' && end(i + 1)) return 'the B is silent (“mb”)';
      break;
    case 'l':
      if ((p === 'a' && 'km'.includes(n)) || (p === 'a' && n === 'f' && end(i + 2)) || (p === 'o' && n === 'k')) return 'the L is silent';
      break;
    case 't':
      if (p === 's' && /^(le|en|m)/.test(s.slice(i + 1))) return 'the T is silent';
      break;
    case 's':
      if (p === 'i' && n === 'l') return 'the S is silent';
      break;
    case 'e':
      if (end(i + 1) && !VOWEL(p) && p !== 'y' && i >= 2 && !end(i - 2)) return 'the E at the end is silent';
      break;
    case 'u':
      if (p === 'q') return 'the U is part of “qu”';
      if (p === 'g' && VOWEL(n)) return 'the U is silent (“gu”)';
      break;
    case 'n':
      if (p === 'm' && end(i + 1)) return 'the N is silent (“mn”)';
      break;
    default:
  }
  return null;
}

// the letter you hear at s[i]: itself, s / j / f for a soft C, soft G or PH, '' when silent
function heardAs(s, i) {
  const why = unheard(s, i);
  if (!why) return s[i];
  return why.includes('like S') ? 's' : why.includes('like J') ? 'j' : why.includes('like F') ? 'f' : '';
}

// problems with how the word starts
function startSound(a, s) {
  if (a === 'c' && /^c[eiy]/.test(s)) return 'starts with a soft C, which sounds like S';
  if (a === 'g' && /^g[eiy]/.test(s) && !HARD_G.test(s)) return 'starts with a soft G, which sounds like J';
  const silent = s.match(/^(kn|gn|wr|ps|pn|pt|mn)/);
  if (silent && silent[1][0] === a) return `the ${a.toUpperCase()} is silent: it sounds like ${silent[1][1].toUpperCase()}`;
  if (a === 'p' && s.startsWith('ph')) return '“ph” sounds like F';
  if (a === 'h' && /^(hour|honest|honou?r|heir)/.test(s)) return 'the H is silent';
  return null;
}

// Issues for every key with a word: Map key → [{ level, kind, msg, others? }].
// kept = { KEY: word } pairs the user okayed (only while the word is unchanged).
export function lintWords(words, kept = {}) {
  const keys = Object.keys(words).filter((k) => words[k] && String(words[k]).trim());
  const out = new Map(keys.map((k) => [k, []]));
  const add = (k, level, kind, msg, extra = {}) => out.get(k).push({ level, kind, msg, ...extra });
  const label = (k) => `${k} (${words[k]})`;

  // 1. the same picture word in two pairs
  const byWord = new Map(), shown = new Map();
  for (const k of keys) {
    for (const [t, w] of pictureWords(words[k])) {
      (byWord.get(t) || byWord.set(t, []).get(t)).push(k);
      if (!shown.has(t)) shown.set(t, w);
    }
  }
  for (const [stemmed, ks] of byWord) {
    const t = shown.get(stemmed);
    if (ks.length < 2) continue;
    for (const k of ks) {
      const others = ks.filter((o) => o !== k);
      const rev = k.length === 2 && others.find((o) => o === k[1] + k[0]);
      if (rev) add(k, 'problem', 'reverse', `same picture as its reverse ${label(rev)}: you'll get the letters but not their order`, { others: [rev] });
      const rest = others.filter((o) => o !== rev);
      if (!rest.length) continue;
      const names = rest.length <= 3 ? rest.map(label).join(', ') : `${rest.slice(0, 3).join(', ')} and ${rest.length - 3} more`;
      add(k, 'problem', 'same', `shares “${t}” with ${names}`, { others: rest });
    }
  }

  // 2. letters you don't hear, 3. a second letter that comes late
  for (const k of keys) {
    if (!/^[A-Z]{1,2}$/.test(k)) continue; // own letter schemes with other symbols: skip
    const s = plain(words[k]).replace(/[^a-z]+/g, ' ').trim();
    const a = k[0].toLowerCase(), b = (k[1] || '').toLowerCase();
    let start;
    if (s.startsWith(a)) start = 1;
    else if (a === 'x' && s.startsWith('ex')) start = 2;
    else { add(k, 'hint', 'start', `does not start with ${k[0]}`); continue; }
    const first = start === 1 && startSound(a, s);
    if (first) add(k, 'problem', 'sound', first);
    const head = (String(words[k]).match(/\p{L}+/u) || [''])[0];
    if (a === 'x' && start === 1 && /^x[aeiouy]/.test(s) && head.length > 2 && head !== head.toUpperCase()) {
      add(k, 'hint', 'sound', 'this X isn\'t said “ex”'); // xylophone, Xavier; not XO, XL
    }
    if (!b) continue;
    if (a === 'q' && b !== 'u' && s.startsWith('qu')) start = 2; // quack = QA
    const at = [];
    for (let i = start; i < s.length; i++) if (s[i] === b) at.push(i);
    if (!at.length) { add(k, 'hint', 'missing', `has no ${k[1]}`); continue; }
    if (at[0] === start) continue; // spelled straight after the first letter: sh, ch, th, ps …
    const why = at.map((i) => unheard(s, i));
    if (why.every(Boolean)) { add(k, 'problem', 'sound', why[0]); continue; }
    // what the start of the word reads as: the first two letters, or the first letter + the
    // first consonant you hear (island = IL, whip = WP, ice skates = IS)
    const seen = new Set([s.slice(start).replace(/[^a-z]/g, '')[0]]);
    for (let i = start; i < s.length; i++) {
      const c = /[a-z]/.test(s[i]) && !VOWEL(s[i]) ? heardAs(s, i) : '';
      if (c && c !== a) { seen.add(c); break; }
    }
    if (seen.has(b)) continue;
    const opens = [...seen].map((c) => k[0] + c.toUpperCase()).filter((o) => o[0] !== o[1]);
    const named = opens.map((o) => (words[o] ? label(o) : o)).join(' or ');
    add(k, 'hint', 'late', `opens like ${named || 'another pair'}: the ${k[1]} comes late`);
  }

  for (const [k, list] of out) if (!list.length || (kept[k] && kept[k] === words[k])) out.delete(k);
  return out;
}

// ------------------------------------------------------------------ kept (this device only)

export function keptWords() {
  try {
    const o = JSON.parse(localStorage.getItem(KEPT) || '{}');
    return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
  } catch { return {}; }
}
export function keepWord(key, word) {
  const o = keptWords();
  o[key] = word;
  try { localStorage.setItem(KEPT, JSON.stringify(o)); } catch { /* ignore */ }
}
export function unkeepAll() {
  try { localStorage.removeItem(KEPT); } catch { /* ignore */ }
}
