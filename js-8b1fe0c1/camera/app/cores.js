// The tracking network needs either a graphics card (WebGPU) or several processor cores. Cores a page only gets when it is
// "isolated", by headers that sw.js adds: so not on the very first visit, before sw.js is there. Then, and only without a
// graphics card, the page opens itself once more.

const TRIES = 'cubelab.camera.cores';

/** → 'gpu' | 'cores' | 'one' (one core: about 24 ms per picture instead of 11). busy(): don't reload under somebody's hands */
export async function makeRoom(busy = () => false) {
  if ('gpu' in navigator && (await navigator.gpu.requestAdapter().catch(() => null))) return 'gpu';
  if (self.crossOriginIsolated) return 'cores';
  try {
    const n = +(sessionStorage.getItem(TRIES) || 0);
    if (n < 2 && navigator.serviceWorker && (location.protocol === 'https:' || localStorage.getItem('cubelab.sw.test'))) {
      const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => { setTimeout(r, 8000, null); })]);
      if (reg) {
        await reg.update().catch(() => {});
        const next = reg.installing || reg.waiting;
        if (next) await Promise.race([new Promise((r) => { next.addEventListener('statechange', () => { if (next.state === 'activated') r(); }); }), new Promise((r) => { setTimeout(r, 4000); })]);
        if (!busy()) { sessionStorage.setItem(TRIES, String(n + 1)); location.reload(); await new Promise(() => {}); }
      }
    }
  } catch { /* storage off: one core it is */ }
  return 'one';
}

/** what draws in this browser: the graphics card's name, a stand-in on the processor, or 'none' */
let drawer = null;
export function drawnBy() {
  if (drawer !== null) return drawer;
  try { const c = new OffscreenCanvas(1, 1).getContext('webgl'), x = c.getExtension('WEBGL_debug_renderer_info'); drawer = String(c.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : c.RENDERER)); c.getExtension('WEBGL_lose_context')?.loseContext(); } catch { drawer = 'none'; }
  return drawer;
}
export const noCard = () => /swiftshader|llvmpipe|basic render|^none$/i.test(drawnBy());

/** how to give this browser its graphics card back (the setting is off, or the browser gave up on it) */
export function cardAdvice() {
  const u = navigator.userAgent, [name, where] = /OPR\//.test(u) ? ['Opera', 'Settings → System → “Use hardware acceleration when available”'] : /Edg\//.test(u) ? ['Edge', 'Settings → System and performance → “Use graphics acceleration when available”'] : /Firefox\//.test(u) ? ['Firefox', 'Settings → General → Performance → “Use hardware acceleration when available”'] : ['the browser', 'Settings → System → “Use graphics acceleration when available”'];
  return `This browser runs without your graphics card. Everything works, but 3D and Camera Cube are slower than they could be. To turn it on: ${where}, then restart ${name}.`;
}
