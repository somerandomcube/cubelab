// Minimal test registry for Camera Cube (runs in the browser, headless via tools/camera/run_tests.py).

const tests = [];
export const test = (name, fn) => tests.push({ name, fn });

export function assert(cond, msg = 'assertion failed') {
  if (!cond) throw new Error(msg);
}
export function eq(a, b, msg = '') {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  if (A !== B) throw new Error(`${msg} expected ${B}, got ${A}`);
}
export function near(a, b, tol, msg = '') {
  if (!(Math.abs(a - b) <= tol)) throw new Error(`${msg} expected ${b}±${tol}, got ${a}`);
}

/** filter: part of a name, or "2/4" = every fourth test starting with the second, so a run can be shared between browsers */
export async function runAll(filter = '') {
  const results = [];
  const [, part, of] = /^(\d+)\/(\d+)$/.exec(filter) || [];
  for (const [i, t] of tests.entries()) {
    if (of ? i % of !== part - 1 : filter && !t.name.includes(filter)) continue;
    const t0 = performance.now();
    try {
      await t.fn();
      results.push({ name: t.name, ok: true, ms: performance.now() - t0 });
    } catch (e) {
      results.push({ name: t.name, ok: false, ms: performance.now() - t0, error: String(e && e.stack || e).slice(0, 600) });
    }
  }
  return results;
}

/** Deterministic PRNG (mulberry32) so failures reproduce. */
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
