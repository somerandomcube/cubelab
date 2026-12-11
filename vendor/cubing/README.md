# cubing.js (vendored)

A snapshot of [cubing.js](https://github.com/cubing/cubing.js) as served by
`https://cdn.cubing.net/v0/js/` on 2026-12-11 (npm `cubing@0.66.1`), used for WCA
random-state scrambles and `<twisty-player>`. It is loaded from this folder, by a path relative to
`js/vendor.js`, because on some networks browser requests to cdn.cubing.net get 403 on
random chunks and GitHub Pages cannot proxy it.

cubing.js is © its contributors, licensed MPL-2.0 OR GPL-3.0-or-later; the source is at
https://github.com/cubing/cubing.js. The files are unchanged except that the four entry points
(`cubing/alg`, `puzzles`, `scramble`, `twisty`) got a `.js` extension, source-map comments were
removed, and `chunks/search-worker-entry.js` is a copy of the hashed worker entry. (cubing.js tries
that unhashed name first when it starts its scramble worker.)

Refresh with `python tools/vendor_cubing.py`.
