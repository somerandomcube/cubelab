// A silly story out of letter-pair words, in memo order. Every image acts on the next one and
// each sentence starts from the last image of the one before, so one word leads to the next.
// Words are used exactly as typed, whatever they are.

import { getWord, keyFor } from './store.js';

// ------------------------------------------------------------------ grammar of one word

const set = (s) => new Set(s.toLowerCase().split('|'));
// people and characters, places and names that take no article
const PEOPLE = set('Ajax|Buzz Lightyear|Dexter|Ed Sheeran|Einstein|Eminem|Eeyore|E.T.|Ezio|G.I. Joe|George Washington|Harry Potter|Iago|Iron Man|James Bond|Jeff Bezos|Jacques|Jesus|Jay-Z|Khaleesi|Kim Jong-un|Kermit|Kevin|LeBron James|Mbappe|Michael Jordan|Mario|Mewtwo|Nelson Mandela|Nemo|Nixon|Obama|Odin|Ozzy Osbourne|Pikachu|Quagmire|Qui-Gon Jinn|Quixote|Ronaldo|Ryan Reynolds|Samuel L Jackson|Steve|Taylor Swift|Tarzan|Ultron|Usain Bolt|Vader|Voldemort|Vivaldi|Wall-E|Walter White|Xi Jinping|Xavier|Xzibit|Yoda|Yosemite Sam|Yves Saint Laurent|Zoidberg|Zelda|Zac Efron|Zuckerberg|Zlatan|Zorro|Zeus|Zverev|Zayn Malik|ZZ Top');
const PLACES = set('Ayers Rock|Dairy Queen|eBay|Everest|Excalibur|Facebook|Fiji|headquarters|IKEA|Internet Explorer|Italy|Ibiza|Jaws|McDonald\'s|Netflix|NASA|New York|Ohio|Quahog|Rio de Janeiro|Uganda|Uluru|Uruguay|Unix|Venezuela|Yahtzee|Zara|Zimbabwe');
const THE = set('Bahamas|Eiffel Tower|Illuminati|Taj Mahal|Wu-Tang Clan|X Factor|equator');
// things you have some of
const SOME = set('abs|bacon|beef|Cajun spice|celery|coffee|dynamite|earphones|fog|food|flip-flops|foam|garlic|golf|goggles|hair|hockey|honey|ibuprofen|ice|ice skates|ink|iodine|ivy|itchy powder|judo|jujitsu|juice|jam|jelly|jeans|karate|ketchup|kelp|kung fu|liquorice|lips|lungs|lava|mud|mayo|nachos|Nesquik|orange juice|oil|opaque glass|peanut butter|pyjamas|Quaker Oats|quicksand|quinoa|rain|rugby|sugar|soda|sushi|syrup|scissors|toast|tofu|toilet paper|twins|tequila|tzatziki|unagi|Uno cards|Ugg boots|utensils|underwear|UV light|vampire fangs|vegetables|vinyl|water|wax|wine|X-ray goggles|XO kisses|excess baggage|xenon light|yoga|yummy yoghurt|Yeezys|bagpipes|quartz|zinc|lasagna|noodles|shit|piss|vomit|poo|poop|sweat|blood|snot|porn|weed|cocaine|beer|milk|bread|rice|money|cheese');
// capitalised things that still take "a"
const THINGS = set('Audi|Aztec|Ewok|Uber|Nintendo|Nokia|Lego|Vespa|Viking|Rolls-Royce|Rolex|Suzuki|Kleenex|Kit Kat|Oreo|Xbox|PlayStation|Quaffle|Jedi|Wii remote|Nimbus 2000|Nerf gun|Gucci bag|Union Jack|Ouija board|Wicked Queen|Yu-Gi-Oh|Xmas tree|Zulu shield|EpiPen|X-ray|X-wing|Q-tip|Uzi|Oompa Loompa');

function kindOf(word) {
  const w = word.toLowerCase();
  if (PEOPLE.has(w)) return 'person';
  if (PLACES.has(w)) return 'place';
  if (THE.has(w)) return 'the';
  if (SOME.has(w)) return 'some';
  if (THINGS.has(w)) return 'a';
  if (/^(an?|some|the|my|your|his|her|our|their|two|three|four|five|six|seven|eight|nine|ten|\d+)\s+\S/i.test(word)) return 'own';
  const parts = word.split(/\s+/);
  if (/^\p{Lu}[\p{Ll}'’-]+$/u.test(parts[0]) && parts.every((p) => /^(\p{Lu}|(de|van|von|of|the|al|bin|der)$)/u.test(p))) return 'person';
  if (parts.length === 1 && word.length > 3 && /[^s'’]s$/i.test(word) && !/(us|is|as|os)$/i.test(word)) return 'some';
  return 'a';
}

export function article(word) {
  const first = word.split(/\s/)[0];
  const acr = /^(\p{Lu})(?=[-.\d]|\p{Lu}|$)/u.exec(first); // spelled out: an ATM, a UFO
  if (acr) return 'AEFHILMNORSX'.includes(acr[1]) ? 'an' : 'a';
  if (/^x(box|mas|$)/i.test(first)) return 'an';
  if (/^(uni(?![mn])|use|usu|uk|ura|ute|euc|eur|ewe|one$|once|ouija)/i.test(first)) return 'a';
  if (/^(hour|honest|honou?r|heir)/i.test(first)) return 'an';
  return /^[aeiou]/i.test(first) ? 'an' : 'a';
}

// the words in front of an image the first time it appears
function lead(n) {
  if (n.kind === 'a') return `${n.again ? 'another' : article(n.word)} `;
  return { the: 'the ', some: n.again ? 'some more ' : 'some ' }[n.kind] || '';
}
// mentioned again: "the banana", "Obama", "my dad"
function again(n) {
  if (n.kind === 'person' || n.kind === 'place') return n.word;
  if (n.kind === 'own') {
    const m = /^(?:an?|some)\s+(.*)$/i.exec(n.word);
    return m ? `the ${m[1]}` : n.word;
  }
  return `the ${n.word}`;
}

// ------------------------------------------------------------------ phrases

const VERBS = ('slapped|swallowed|headbutted|tackled|kidnapped|fell madly in love with|threw up all over|sneezed all over|sat on|exploded all over|'
  + 'proposed to|got stuck inside|crashed into|set fire to|stole|licked|smashed|farted on|married|gave birth to|karate-kicked|tickled|chased|'
  + 'hid inside|danced on top of|screamed at|spat on|wrestled|juggled|rode off on|painted|kissed|stomped on|choked on|cuddled|peed on|punched|'
  + 'adopted|worshipped|arrested|got hit in the face by|got eaten alive by|got run over by|got tangled up in|tripped over|drop-kicked|'
  + 'melted all over|body-slammed|ran away with|sang to|gobbled up|bit|strangled|catapulted|laughed at|bowed down to|got beaten up by|fought|'
  + 'dug up|buried|shaved|robbed|jumped over|swung from|burped on|hatched out of|fell on top of|got dumped by|puked out|ripped open|'
  + 'got electrocuted by|sniffed|smuggled|sacrificed|threatened|pranked').split('|');

// {p} = last image so far, {a} {b} = the next two ({A} = {a} again), {v} {w} = actions
const OPEN = ['{place}, {a} {v} {b}.', '{place}, {a} suddenly {v} {b}.', '{place}, everyone watched as {a} {v} {b}.'];
const NEXT = [
  'Then {p} {v} {a}, {who} {w} {b}.',
  'Out of {p} burst {a} and {v} {b}.',
  '{P} {v} {a}. Furious, {A} {w} {b}.',
  'While {p} {v} {a}, {A} {w} {b}.',
  'Inside {p} lived {a}, {who} {v} {b}.',
  '{P} screamed so loudly that {a} {v} {b}.',
  'Without warning, {p} {v} {a}, so {A} {w} {b}.',
  'Behind {p}, {a} {v} {b}.',
  '{P} slowly turned into {a}, {who} {v} {b}.',
  'To get revenge, {p} {v} {a}, and {A} {w} {b}.',
  'Out of nowhere, {p} {v} {a} until {A} {w} {b}.',
  '{P} {v} {a}, {who} immediately {w} {b}.',
];
const LAST = ['In the end, {p} {v} {a}.', 'And that is how {p} {v} {a}.', 'Finally, {p} {v} {a}.'];
const ONLY = '{place}, there was nothing but {a}.';
const SCENES = ['At your front door', 'In your kitchen', 'In your shower', 'In your bed', 'On your couch', 'On your desk', 'In your garage', 'At the school gate',
  'On the bus', 'At the beach', 'On your roof', 'In the swimming pool', 'On the toilet', 'At a wedding', 'At a cubing competition', 'At the dentist'];

// ------------------------------------------------------------------ seeded choice

function hash(str) {
  let h = 2166136261;
  for (const c of str) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  return h >>> 0;
}
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// an endless shuffled supply without early repeats
function deck(list, rnd) {
  let pile = [];
  return () => {
    if (!pile.length) {
      pile = list.slice();
      for (let i = pile.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pile[i], pile[j]] = [pile[j], pile[i]]; }
    }
    return pile.pop();
  };
}

// ------------------------------------------------------------------ the story

const cap = (s) => s.replace(/^./u, (c) => c.toUpperCase());

/** Letters in memo order → ['AB', 'CD', 'E'] */
export function pairKeys(letters) {
  const out = [];
  for (let i = 0; i < letters.length; i += 2) out.push(keyFor(letters.slice(i, i + 2).join('')));
  return out;
}

/**
 * keys: pairs in order. Returns sentences, each a list of plain strings and
 * { key, word, missing } for the images to remember.
 */
export function makeStory(keys, { seed = 0, scene = null } = {}) {
  if (!keys.length) return [];
  const rnd = rng(hash(`${keys.join(' ')}#${seed}`));
  const verb = deck(VERBS, rnd), next = deck(NEXT, rnd);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const seen = new Set();
  const nouns = keys.map((key) => {
    const word = getWord(key);
    const n = word ? { key, word, kind: kindOf(word) } : { key, word: key, kind: 'place', missing: true };
    n.again = seen.has(n.word.toLowerCase());
    seen.add(n.word.toLowerCase());
    return n;
  });
  const sentences = [];
  const write = (tpl, { p, a, b }) => {
    const plain = {
      v: verb(), w: verb(), place: scene || pick(SCENES), who: a.kind === 'person' ? 'who' : 'which',
      p: p && again(p), P: p && cap(again(p)), A: again(a),
    };
    const out = [];
    const push = (s) => { if (typeof out[out.length - 1] === 'string') out[out.length - 1] += s; else if (s) out.push(s); };
    for (const bit of tpl.split(/(\{\w+\})/)) {
      const k = /^\{(\w+)\}$/.exec(bit)?.[1];
      if (!k) push(bit);
      else if (k === 'a' || k === 'b') {
        const n = k === 'a' ? a : b;
        push(lead(n));
        out.push({ key: n.key, word: n.word, missing: !!n.missing });
      } else push(plain[k]);
    }
    sentences.push(out);
  };
  if (nouns.length === 1) write(ONLY, { a: nouns[0] });
  else {
    write(pick(OPEN), { a: nouns[0], b: nouns[1] });
    let i = 2;
    for (; i + 1 < nouns.length; i += 2) write(next(), { p: nouns[i - 1], a: nouns[i], b: nouns[i + 1] });
    if (i < nouns.length) write(pick(LAST), { p: nouns[i - 1], a: nouns[i] });
  }
  return sentences;
}

// one starting place per part, never the same one twice
export function startScenes(n, seed) {
  const d = deck(SCENES, rng(hash(`scenes${seed}`)));
  return Array.from({ length: n }, d);
}

export const storyText = (sentences) => sentences.map((s) => s.map((x) => (typeof x === 'string' ? x : x.word)).join('')).join(' ');

export const _test = { kindOf, VERBS, NEXT };
