// cubing.js module loader. Load the vendored snapshot in vendor/cubing/ (same origin, so
// its scramble workers start natively, and relative to this file, so it works under the
// /cubelab/ subpath on GitHub Pages); fall back to cdn.cubing.net if that fails.

const VENDORED = new URL('../vendor/cubing/cubing/', import.meta.url).href;
const REMOTE = 'https://cdn.cubing.net/v0/js/cubing/';

export async function loadCubing(mod) {
  try {
    return await import(`${VENDORED}${mod}.js`);
  } catch (e) {
    console.warn(`vendored cubing.js failed for "${mod}", trying CDN`, e);
    return import(REMOTE + mod);
  }
}

// <twisty-player> elements that exist in the HTML before the module loads come out of
// the custom-element upgrade permanently blank, so players must be created *after*
// the definition is registered. createPlayer(mount) returns a handle that queues
// attributes until then; use it like a subset of the real element.
let twisty = null; // only fetched once a page wants a player
const twistyReady = () => twisty ||= loadCubing('twisty')
  .then(() => customElements.whenDefined('twisty-player'))
  .catch((e) => { twisty = null; console.warn('twisty-player failed to load (offline?)', e); }); // the next player tries again

const ATTR_ORDER = ['puzzle', 'background', 'control-panel', 'experimental-setup-alg', 'alg'];

export function createPlayer(mount, attrs = {}) {
  const handle = {
    el: null,
    attrs: { ...attrs },
    setAttribute(k, v) {
      this.attrs[k] = v;
      if (this.el) this.el.setAttribute(k, v);
    },
    getAttribute(k) {
      return this.el ? this.el.getAttribute(k) : (this.attrs[k] ?? null);
    },
  };
  // A player constructed while offscreen can come up permanently blank, so wait for
  // the mount to actually be visible (also defers players on hidden tabs).
  const visible = new Promise((resolve) => {
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        io.disconnect();
        resolve();
      }
    });
    io.observe(mount);
  });
  Promise.all([twistyReady(), visible]).then(() => {
    const el = document.createElement('twisty-player');
    // no display here: the player is a grid, and as a block its picture gets a height of 0
    el.style.cssText = 'width:100%;height:100%';
    const keys = [...ATTR_ORDER.filter((k) => k in handle.attrs),
                  ...Object.keys(handle.attrs).filter((k) => !ATTR_ORDER.includes(k))];
    for (const k of keys) el.setAttribute(k, handle.attrs[k]);
    mount.innerHTML = '';
    mount.appendChild(el);
    handle.el = el;
  });
  return handle;
}
