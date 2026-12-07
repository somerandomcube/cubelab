// App bootstrap: tab routing + module init.

import { emit } from './state.js';

let current = 'timer';
export const activeTab = () => current;

export function switchTab(name) {
  current = name;
  document.querySelectorAll('.tab-btn').forEach((b) =>
    b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tab-section').forEach((s) =>
    s.classList.toggle('active', s.id === 'tab-' + name));
  emit('tab-changed', name);
  if (name === 'solver') import('./solver.js').then((m) => m.activateSolver());
}

const boot = async () => {
  document.querySelectorAll('.tab-btn').forEach((b) =>
    b.addEventListener('click', () => switchTab(b.dataset.tab)));

  const { initTimer } = await import('./timer.js');
  const { initStreak } = await import('./streak.js');
  const { initRecon } = await import('./recon.js');
  initTimer();
  initStreak();
  initRecon();
};

boot();
