// The big LCD digits: seven-segment shapes drawn as SVG (joined at the corners, decimals smaller),
// so no font has to load. Anything that isn't a time ("solving") falls back to plain text.

const W = 56, H = 100, T = 11, c = T / 2;
const p = (...a) => 'M' + a.map(([x, y]) => `${x} ${y}`).join('L') + 'Z';
const hor = (y) => p([c, y], [T, y - c], [W - T, y - c], [W - c, y], [W - T, y + c], [T, y + c]);
const ver = (x, y0, y1) => p([x, y0], [x + c, y0 + c], [x + c, y1 - c], [x, y1], [x - c, y1 - c], [x - c, y0 + c]);
const M = H / 2;
const S = { a: hor(c), g: hor(M), d: hor(H - c), b: ver(W - c, c, M), c: ver(W - c, M, H - c), f: ver(c, c, M), e: ver(c, M, H - c) };
const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', D: 'bcdeg', N: 'ceg', F: 'aefg', '-': 'g', ' ': '' };
const diamond = (x, y, r = 6.6) => p([x, y - r], [x + r, y], [x, y + r], [x - r, y]);
const PATH = Object.fromEntries(Object.entries(SEG).map(([k, v]) => [k, [...v].map((s) => S[s]).join('')]));
PATH['.'] = diamond(9, H - 7); PATH[':'] = diamond(9, 33) + diamond(9, 67);
PATH['+'] = p([4, M - 4], [40, M - 4], [40, M + 4], [4, M + 4]) + p([18, M - 18], [26, M - 18], [26, M + 18], [18, M + 18]);
const WIDTH = { '.': 18, ':': 18, '+': 44 };

const can = (t) => /^[0-9:.+\-DNF ]+$/.test(t);

/** Draw text into el. plain = use the text font instead of the LCD shapes. */
export function setDigits(el, text, { plain = false } = {}) {
  if (el._t === text && el._plain === plain) return;
  const lcd = !plain && can(text), old = el._t || '';
  el._t = text; el._plain = plain;
  el.classList.toggle('lcd', lcd);
  if (!lcd) { el.textContent = text; el._cells = null; return; }
  const dot = text.lastIndexOf('.'), key = (i) => (i === 0 && text[0] === '1' ? '1first' : '') + (dot >= 0 && i > dot ? 's' : '') + (WIDTH[text[i]] || W);
  const shape = [...text].map((_, i) => key(i)).join('|');
  if (!el._cells || el._shape !== shape) {
    el.innerHTML = [...text].map((ch, i) => {
      const thin = i === 0 && ch === '1', w = thin ? T : WIDTH[ch] || W;
      return `<svg class="sg${dot >= 0 && i > dot ? ' s' : ''}" viewBox="${thin ? W - T : 0} 0 ${w} ${H}" style="--r:${w / H}" aria-hidden="true"><path d="${PATH[ch]}"/></svg>`;
    }).join('');
    el._cells = [...el.querySelectorAll('path')]; el._shape = shape;
  } else for (let i = 0; i < text.length; i++) if (old[i] !== text[i]) el._cells[i].setAttribute('d', PATH[text[i]]);
}
