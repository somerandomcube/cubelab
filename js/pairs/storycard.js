// The Story card on both BLD helpers.
import { makeStory, pairKeys, startScenes, storyText } from './story.js';
import { getWord, onChange } from './store.js';
import { say } from '../phone.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** el: container. Returns render(parts), parts = [{ name, letters: ['A', 'B', …] }] in memo order. */
export function storyCard(el, { toast = () => {} } = {}) {
  let parts = [], seed = 0, stories = [];
  el.innerHTML = '<div class="card-head"><div class="card-title">Story</div><div class="btn-row tight">' +
    '<button class="btn ghost small" data-act="again">🎲 Another story</button>' +
    '<button class="btn ghost small" data-act="copy">Copy story</button>' +
    '<button class="btn ghost small" data-act="ai" title="A ready-made request to paste into ChatGPT, Claude …">Copy AI prompt</button>' +
    '</div></div><div class="story"></div>' +
    `<p class="hint">Bold words are your letter pairs in memo order. ${say('Hover to see the letters, click to change the word.', 'Tap one to see its letters or change the word.')}</p>`;
  const body = el.querySelector('.story');
  const draw = () => {
    const scenes = startScenes(parts.length, seed);
    stories = parts.map((p, i) => {
      const keys = pairKeys(p.letters);
      return { name: p.name, keys, sentences: makeStory(keys, { seed, scene: scenes[i] }) };
    });
    const bit = (x) => (typeof x === 'string' ? esc(x)
      : `<b class="sw${x.missing ? ' missing' : ''}" data-pair="${esc(x.key)}" tabindex="0" role="button">${esc(x.word)}</b>`);
    body.innerHTML = stories.map((s) => `<div class="story-part"><h4>${esc(s.name)}</h4>${s.sentences.length
      ? `<p>${s.sentences.map((sen) => sen.map(bit).join('')).join(' ')}</p>`
      : '<div class="memo-empty">Nothing to memorise.</div>'}</div>`).join('');
  };
  const copy = async (text, msg) => {
    try { await navigator.clipboard.writeText(text); toast(msg); } catch { toast('Copy failed'); }
  };
  el.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'again') { seed++; draw(); }
    if (act === 'copy') copy(stories.filter((s) => s.sentences.length).map((s) => `${s.name}: ${storyText(s.sentences)}`).join('\n\n'), 'Story copied');
    if (act === 'ai') {
      copy('Write a short, vivid, funny story for each list below so I can memorise it. Use every word exactly once, in exactly this order, in bold, ' +
        'and let each word act on the next one. Two words per sentence, and nothing else worth remembering in between.\n\n' +
        stories.filter((s) => s.keys.length).map((s) => `${s.name}: ${s.keys.map((k) => getWord(k) || k).join(', ')}`).join('\n'), 'AI prompt copied');
    }
  });
  onChange(() => { if (parts.length) draw(); });
  return (p) => { parts = p; draw(); };
}
