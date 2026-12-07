// Duolingo-style daily quota streak. A day counts when you hit the quota;
// miss a day and the streak resets.

import { store, save, allSolves, dateStr, todayStr, toast } from './state.js';

const $ = (sel) => document.querySelector(sel);

function dayCounts() {
  const counts = {};
  for (const s of allSolves()) {
    const d = dateStr(s.ts);
    counts[d] = (counts[d] || 0) + 1;
  }
  return counts;
}

const shiftDay = (base, delta) => {
  const d = new Date(base + 'T12:00:00');
  d.setDate(d.getDate() + delta);
  return dateStr(d.getTime());
};

function computeStreak(counts, quota) {
  const today = todayStr();
  let streak = 0;
  if ((counts[today] || 0) >= quota) streak++;
  let d = shiftDay(today, -1);
  while ((counts[d] || 0) >= quota) {
    streak++;
    d = shiftDay(d, -1);
  }
  return streak;
}

let lastMet = null;

export function renderStreak() {
  const quota = store.quota;
  const counts = dayCounts();
  const today = todayStr();
  const doneToday = counts[today] || 0;
  const met = doneToday >= quota;
  const streak = computeStreak(counts, quota);

  $('#streakDays').textContent = streak;
  $('#streakFlame').classList.toggle('lit', met);
  $('#streakLabel').textContent = streak === 1 ? 'day streak' : 'day streak';
  $('#quotaProgressText').textContent = `${doneToday} / ${quota} today`;
  const pct = Math.min(100, (doneToday / quota) * 100);
  $('#quotaBar').style.width = pct + '%';
  $('#streakStatus').textContent = met
    ? '✓ quota met — streak safe for today'
    : `${quota - doneToday} more to keep the streak`;
  $('#streakStatus').classList.toggle('safe', met);

  // last 7 days
  const dots = $('#weekDots');
  dots.innerHTML = '';
  const letters = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  for (let i = 6; i >= 0; i--) {
    const d = shiftDay(today, -i);
    const wd = new Date(d + 'T12:00:00').getDay();
    const el = document.createElement('div');
    el.className = 'week-dot';
    if ((counts[d] || 0) >= quota) el.classList.add('met');
    if (i === 0) el.classList.add('today');
    el.innerHTML = `<span>${letters[wd]}</span>`;
    el.title = `${d}: ${counts[d] || 0} solve${counts[d] === 1 ? '' : 's'}`;
    dots.appendChild(el);
  }

  if (lastMet === false && met) toast(`🔥 Daily quota hit! Streak: ${streak}`);
  lastMet = met;
}

export function initStreak() {
  const input = $('#quotaInput');
  input.value = store.quota;
  input.addEventListener('change', () => {
    const v = Math.max(1, Math.min(9999, Math.round(Number(input.value) || 1)));
    input.value = v;
    store.quota = v;
    save();
    lastMet = null;
    renderStreak();
  });
  document.addEventListener('solves-changed', renderStreak);
  renderStreak();
}
