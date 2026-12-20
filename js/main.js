// Timer page bootstrap. The Reconstruct and 3×3 Solver views are archived: they live on this
// page as hidden sections and open by #recon / #solver once switched on in Settings.

import { emit } from './state.js';
import { archivedOn } from './nav.js';

let current = 'timer';
export const activeTab = () => current;

export function switchTab(name) {
  if (name !== 'timer' && !archivedOn(name)) name = 'timer';
  current = name;
  document.querySelectorAll('.tab-section').forEach((s) =>
    s.classList.toggle('active', s.id === 'tab-' + name));
  document.body.classList.toggle('page-timer', name === 'timer');
  document.querySelectorAll('.topbar .nav-link').forEach((a) => {
    const h = a.getAttribute('href');
    a.classList.toggle('active', name === 'timer' ? h === 'index.html' : h.endsWith('#' + name));
  });
  const hash = name === 'timer' ? '' : '#' + name;
  if (location.hash !== hash) history.replaceState(null, '', location.pathname + location.search + hash);
  emit('tab-changed', name);
  if (name === 'solver') import('./solver.js').then((m) => m.activateSolver());
  if (name === 'recon') reconReady();
}

let recon = null;
export const reconReady = () => (recon ||= import('./recon.js').then((m) => { m.initRecon(); return m; }));

const fromHash = () => switchTab(location.hash.slice(1) || 'timer');

const boot = async () => {
  const { initTimer } = await import('./timer.js');
  initTimer();
  window.addEventListener('hashchange', fromHash);
  if (location.hash) fromHash();
};

boot().catch((e) => {
  console.error(e);
  document.getElementById('scrambleText').textContent = 'The timer didn’t start. Your times are safe. Press Ctrl + F5 to load it again.';
});
