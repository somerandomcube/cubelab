// What a page needs to know and do on a phone: fingers or a mouse, the screen that must not switch off,
// and the back button. In the Android app those go through js/app.js.

import { app } from './app.js';

/** the Android app around the page, or null */
export { app };

/** Fingers, not a mouse: sizes and texts go by this (html.touch, set in every head before the page is drawn). */
export const touch = document.documentElement.classList.contains('touch') || matchMedia('(pointer: coarse)').matches;
/** A phone held upright, or a window as narrow as one: tabs at the bottom. The same line is in css/style.css and css/timer.css. */
export const PHONE = matchMedia('(max-width: 760px) and (min-height: 481px), (max-width: 540px)');
/** one text for a mouse and keyboard, one for fingers */
export const say = (keys, fingers) => (touch ? fingers : keys);
/** the same for a hint with keys in it: “hold <kbd>Space</kbd>” is holding the screen, any other key a tap, Escape has its own button */
export const hint = (html) => (!touch ? html : html.replace(/\s*[·,]\s*<kbd>Esc<\/kbd>[^·<]*/g, '').replace(/(hold) <kbd>Space<\/kbd>(?: \(or press here\))?/gi, '$1 the screen').replace(/<kbd>Space<\/kbd> skips/g, 'a tap skips')
  .replace(/press <kbd>Space<\/kbd>/g, 'tap').replace(/Press <kbd>Space<\/kbd>/g, 'Tap').replace(/<kbd>Space<\/kbd>/g, 'tap').replace(/any key/g, 'a tap').replace(/press once/g, 'tap once'));

// ---------------------------------------------------------------- the screen stays on
// A lock is gone as soon as you look at another app, so it is asked for again when you're back.
const wants = new Set();
let lock = null, asking = false;
export function awake(who, on) { if (on) wants.add(who); else wants.delete(who); return settle(); }
/** on for this long after the last sign of life: scrambling and looking at a case take time too */
const until = {};
export function awakeFor(who, ms) { if (!touch) return; clearTimeout(until[who]); until[who] = setTimeout(() => awake(who, false), ms); if (!wants.has(who)) awake(who, true); }
async function settle() {
  const on = wants.size > 0;
  if (app) { app.awake(on); return; }
  if (on && !document.hidden && !lock && !asking && navigator.wakeLock) {
    asking = true;
    try { const l = lock = await navigator.wakeLock.request('screen'); l.addEventListener('release', () => { if (lock === l) lock = null; }); } catch { lock = null; /* battery saver says no */ }
    asking = false; if (!wants.size) settle();
  } else if (!on && lock) { const l = lock; lock = null; l.release().catch(() => {}); }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) settle(); });

/** a voice that says it, if there is one */
export function speak(words) {
  if (app) { app.say(words); return true; }
  if (!globalThis.speechSynthesis) return false;
  const u = new SpeechSynthesisUtterance(words); u.lang = 'en'; u.rate = 1.15; speechSynthesis.speak(u); return true;
}

// ---------------------------------------------------------------- the back button
// On a phone "back" closes what is on top (a drill, a session) before it leaves the page. Windows made with
// <dialog> do that by themselves in the browser; the app asks goBack().
const layers = [];
/** While something covers the page: fn runs instead of going a page back; if it answers true, it is still there.
 *  Returns what to call when it is gone. */
export function onBack(fn) {
  const me = { w: null, on: true }; layers.push(me);
  const gone = () => { me.on = false; const i = layers.indexOf(me); if (i >= 0) layers.splice(i, 1); if (me.w) { const w = me.w; me.w = null; w.destroy(); } };
  const arm = () => { // only for fingers: on a keyboard this would be Escape, and that is the page's own
    if (!me.on || !touch || app || !window.CloseWatcher) return;
    try { me.w = new CloseWatcher(); me.w.onclose = () => { me.w = null; me.go(); }; } catch { /* the browser's own back then */ }
  };
  me.go = () => { if (!me.on) return; if (fn() === true) arm(); else gone(); };
  arm(); return gone;
}
/** for the app: true if there was something to close */
export function goBack() {
  const d = [...document.querySelectorAll('dialog[open]')].pop();
  if (d) { if (d.dispatchEvent(new Event('cancel', { cancelable: true }))) d.close(); return true; }
  const me = layers[layers.length - 1]; if (!me) return false;
  me.go(); return true;
}
window.cubelabBack = goBack;
