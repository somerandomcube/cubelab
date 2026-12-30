// One row per step of a solve, as an HTML table.

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sec = (ms) => (ms / 1000).toFixed(2);
export const shortLabel = (l) => l.replace(/ \((?:white|yellow|red|green|orange|blue)(?:-[a-z]+)?(?:, [a-z-]+)*\)/, '').replace(/ \((?:ZBLS|WV)-style\)/, '').replace(/ \(ZBLL.*\)/, '');
/** one row per step: name, bar (waiting, then turning), seconds, turns, turns per second */
export function stepTable(a) {
  const top = Math.max(1, ...a.steps.map((s) => s.time));
  return `<table class="t-steps"><tr><th></th><th></th><th>time</th><th>wait</th><th>turns</th><th>tps</th></tr>${a.steps.map((s, i) => `<tr class="k-${s.kind || 'x'}" data-step="${i}" title="${esc(s.moves)}"><td>${esc(shortLabel(s.label))}</td><td class="bar"><i class="w" style="width:${(100 * s.recog) / top}%"></i><i class="e" style="width:${(100 * s.exec) / top}%"></i></td><td>${sec(s.time)}</td><td>${sec(s.recog)}</td><td>${s.n}</td><td>${s.tps ? s.tps.toFixed(1) : ''}</td></tr>`).join('')}<tr class="sum"><td>total</td><td></td><td>${sec(a.total)}</td><td>${sec(a.pause)}</td><td>${a.stm}</td><td>${a.tps.toFixed(1)}</td></tr></table>`;
}
