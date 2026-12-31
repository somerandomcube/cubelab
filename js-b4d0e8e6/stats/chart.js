// A line chart with a crosshair and a tooltip, as SVG drawn at the size it has on the page.
//   series: [{ name, values: [number | null], dots?: true, color }]; x labels and values come as functions

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nice = (span, n) => { const raw = span / n, p = 10 ** Math.floor(Math.log10(raw)), k = raw / p; return (k <= 1 ? 1 : k <= 2 ? 2 : k <= 5 ? 5 : 10) * p; };
const MAX = 700; // points drawn per line; more than that can't be told apart

export function lineChart(el, { series, xName = (i) => `#${i + 1}`, xTick = null, fmt = String, tickFmt = fmt, height = 240, label = '', trim = true }) {
  el.classList.add('lc'); const n = Math.max(...series.map((s) => s.values.length));
  const draw = () => {
    const W = Math.max(240, el.clientWidth), H = height, L = 46, R = 10, T = 10, B = xTick ? 22 : 10;
    const all = series.flatMap((s) => s.values.filter((v) => v !== null && Number.isFinite(v))); if (!all.length) { el.innerHTML = '<p class="hint">Nothing to draw yet.</p>'; return; }
    const sorted = [...all].sort((a, b) => a - b); let lo = sorted[0], hi = trim ? sorted[Math.max(0, Math.ceil(sorted.length * 0.985) - 1)] : sorted[sorted.length - 1]; if (hi === lo) { hi += Math.abs(hi) * 0.1 || 1; lo -= Math.abs(lo) * 0.1; }
    const step = nice(hi - lo, Math.max(2, Math.round(H / 60))), y0 = Math.floor(lo / step) * step, y1 = Math.ceil(hi / step) * step;
    const x = (i) => L + (n > 1 ? i / (n - 1) : 0.5) * (W - L - R), y = (v) => T + (1 - (Math.min(v, y1) - y0) / (y1 - y0)) * (H - T - B);
    let g = ''; for (let v = y0; v <= y1 + step / 2; v += step) g += `<line class="lc-grid" x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text class="lc-tick" x="${L - 7}" y="${(y(v) + 3.5).toFixed(1)}" text-anchor="end">${esc(tickFmt(v))}</text>`;
    if (xTick) { const k = Math.min(n, Math.max(2, Math.floor((W - L) / 110))), used = new Set(); for (let j = 0; j < k; j++) { const i = k > 1 ? Math.round((j * (n - 1)) / (k - 1)) : 0, t = xTick(i); if (used.has(t)) continue; used.add(t); g += `<text class="lc-tick" x="${x(i).toFixed(1)}" y="${H - 5}" text-anchor="${j === 0 ? 'start' : j === k - 1 ? 'end' : 'middle'}">${esc(t)}</text>`; } }
    for (const s of series) {
      const every = Math.max(1, Math.ceil(s.values.length / MAX));
      if (s.dots) { for (let i = 0; i < s.values.length; i += every) { const v = s.values[i]; if (v !== null && Number.isFinite(v)) g += `<circle class="lc-dot" cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="${n > 250 ? 1.4 : 2.2}" style="fill:${s.color}"/>`; } continue; }
      let d = '', pen = false; s.values.forEach((v, i) => { if (v === null || !Number.isFinite(v)) { pen = false; return; } if (i % every && i !== s.values.length - 1 && pen) return; d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`; pen = true; });
      g += `<path class="lc-line" d="${d}" style="stroke:${s.color}"/>`;
    }
    el.innerHTML = `${series.length > 1 ? `<div class="lc-legend">${series.map((s) => `<span><i class="${s.dots ? 'dot' : ''}" style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>` : ''}<div class="lc-box"><svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(label)}">${g}<g class="lc-at" visibility="hidden"><line class="lc-cross" y1="${T}" y2="${H - B}"/></g></svg><div class="lc-tip" hidden></div></div>`;
    const svg = el.querySelector('svg'), cur = el.querySelector('.lc-at'), tip = el.querySelector('.lc-tip');
    svg.addEventListener('pointermove', (e) => {
      const r = svg.getBoundingClientRect(), i = Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left - L) / (W - L - R)) * (n - 1)))), px = x(i);
      cur.setAttribute('visibility', 'visible'); cur.innerHTML = `<line class="lc-cross" x1="${px}" x2="${px}" y1="${T}" y2="${H - B}"/>${series.map((s) => { const v = s.values[i]; return v === null || v === undefined || !Number.isFinite(v) ? '' : `<circle cx="${px}" cy="${y(v)}" r="4" style="fill:${s.color}" class="lc-mark"/>`; }).join('')}`;
      tip.innerHTML = `<small>${esc(xName(i))}</small>${series.map((s) => { const v = s.values[i]; return v === null || v === undefined ? '' : `<span><i style="background:${s.color}"></i>${esc(s.name)} <b>${v === Infinity ? 'DNF' : esc(fmt(v))}</b></span>`; }).join('')}`;
      tip.hidden = false; const w = tip.offsetWidth; tip.style.left = `${Math.max(0, Math.min(W - w, px + (px > W / 2 ? -w - 12 : 12)))}px`;
    });
    svg.addEventListener('pointerleave', () => { cur.setAttribute('visibility', 'hidden'); tip.hidden = true; });
  };
  draw(); let w0 = el.clientWidth; const ro = new ResizeObserver(() => { if (!el.isConnected) { ro.disconnect(); return; } if (Math.abs(el.clientWidth - w0) > 4) { w0 = el.clientWidth; draw(); } }); ro.observe(el);
}
