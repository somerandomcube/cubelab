# CubeLab

A sleek speedcubing timer web app. No build step — plain HTML/CSS/JS modules.

## Run it

```
python serve.py
```

then open http://localhost:5173. (Opening `index.html` directly via `file://` won't work —
ES modules need HTTP.)

Use `serve.py` rather than a plain static server: it pins correct JS MIME types (Windows'
registry often maps `.js` to `text/plain`, which browsers reject for modules) and proxies
`cdn.cubing.net` through `/cubing/*` with a disk cache (`.cdn-cache/`). Some networks 403
browser requests to that CDN, and same-origin modules also let cubing.js spawn its scramble
workers natively — plus after first use the cache makes scrambles and 3D models work
offline. On any other static host the app automatically falls back to loading cubing.js
straight from the CDN.

**Online:** https://somerandomcube.github.io/cubelab/ (GitHub Pages). `bash tools/publish.sh`
publishes what is committed (not dev pages, tools, docs or serve.py) through `_site/`, its own repo
with a fresh history.

## Pages

Every page shares one top bar (`js/nav.js`): Timer, BLD Sprint, FTO Algs, BLD, Roadmap, and a ⚙ Settings dialog
with a dark/light theme and **Archived tools**. Archived tools are still in the repo and still work
when opened directly; they only leave the menu. Switch one on in Settings to bring it back:
Reconstruct, 3×3 Solver, Camera Cube, FTO Lab, FTO Solver, FTO Practice, the LBT list, Memo Trainer
and Speffz. Their descriptions below are kept for when they're switched on.

- **Timer** (`index.html`) — laid out like csTimer: session, stats table (time, mo3, ao5, ao12, and
  ao50/ao100/ao1000 once there are enough solves; current and best, click one for its time list) and
  the times list with rolling ao5/ao12 on the left; scramble, timer and a 2D (or 3D) scramble image on
  the right. Named sessions (several per event), every WCA event plus FTO, optional WCA inspection
  (+2 / DNF, beeps at 8 s and 12 s), hold time, display while running, typing mode (`1234` = 12.34,
  `DNF`, `12.34+`), solve details with comments, a times graph, "new best" notices, and keys:
  Ctrl+1/2/3 penalty, Ctrl+Z delete (with undo), ←/→ scrambles. **Import / export** under the session
  menu uses csTimer's own file format both ways (sessions, names, events, penalties, comments, dates);
  importing merges into same-name sessions and skips duplicates.
- **Hands** (`hands.html`) — left hand against right on a Bluetooth cube: seven tricks and their mirror images, three
  clean goes each with the hands taking turns, then speed per trick and per finger. Training gives the left hand the
  tricks where it is furthest behind and a speed to beat that follows it. Also what recorded solves say about both hands.
- **FTO Algs** (`lbt.html`) — the 1L3T study list plus a built-in trainer: select cases (per case,
  group or all learned), then Random or Recap (each selected case once). Space times the solve, A shows
  the alg, and after each solve the last case appears with its diagram, algs and your per-case mean
  and best. Case data (from mihlefeld's FTO L3T Trainer, with CubeLab's checked corrections) is saved
  in `js/study/data/`, so nothing loads from another site.

- **🎬 Reconstruct** (archived) — pick any previous solve, see its scramble on a 3D player, type your
  solution and scrub through it CubeDB-style. One click exports to alg.cubing.net.
- **🧩 Solver** (archived) — an interactive 3D cube you can drag to rotate and paint sticker-by-sticker
  (or load a previous scramble). Full state validation (piece/twist/flip/parity checks),
  then Kociemba's two-phase algorithm finds a ~20-move solution and plays it back in 3D.

- **🎯 FTO Practice** (`fto-practice.html`, archived) — a timer with one session per Bencisco split:
  FC, F2T, Centres (SC + L2C, or each on its own), LBT and L3T (keys 1–7 switch). Each
  scramble is a ~20–29 move random-state scramble that leaves every earlier stage solved
  and everything else uniformly random (e.g. the LBT split gives FC + F2T + SC + L2C solved).
  Per-split stats, a 3D preview of the scrambled puzzle and an all-splits overview. Scrambles
  come from csTimer's FTO solver (vendored in `js/fto/vendor/`, works offline) driven by
  `js/fto/practice-gen.js`, which builds the target state piece by piece and checks that the
  scramble really reaches it. The solved part can land on another side (FTO has no fixed
  centres); the page then shows the whole-puzzle rotation that puts it in its usual spot.
- **🙈 BLD Memo** (`bld.html`) — paste a scramble (or roll a random 3BLD one), say how you
  hold the cube, pick an edge method (Old Pochmann, M2, Orozco, Eka, 3-Style) and a corner
  method (Old Pochmann, Orozco, Eka, 3-Style) with standard or custom buffers/helpers, and get
  the memo (letter pairs, cycle breaks, M2 second-letter swaps, weak swaps, parity) plus a
  step-by-step solution with the standard algorithms. Every step is checked against the exact
  permutation it must perform and the whole solution is replayed on the scramble. Engine in
  `js/bld/`; run `(await import('/js/bld/selftest.js')).run(200)` in the console to re-verify
  all algorithm tables and thousands of random solves.
- **🙈 4BLD Memo** (`bld4.html`, the 4×4 switch on BLD Memo) — the same for 4×4: centres (U2, Orozco,
  Eka, 3-Style), wings (r2, Old Pochmann, Orozco, Eka, 3-Style) and corners, any execution order,
  wing/corner parity, and the best of the 24 ways to pick the cube up. Engine in `js/bld4/`; run
  `await (await import('/js/bld4/selftest.js')).run(5)` in the console to re-verify.
- **🙈 Letter pairs** (`pairs.html`, next to the 3×3 / 4×4 switch) — a word for every letter pair
  (doubles like AA left out, they never come up), all editable, as a list or a grid, with import and
  backup. Hover a pair on either BLD Memo page to see its word, click to change it; both pages also
  build a story out of the words in memo order. The **🔤 Pair** button in the top bar of every page
  adds or changes a word from anywhere. **Sync** (card on the page): paste a GitHub token with only
  the `gist` scope and the words live in a secret Gist (`cubelab-letter-pairs.json`) as well, merged
  word by word (newest change wins), so the phone and the PC share them. `js/pairs/sync.js`.
- **🙈 Speffz trainer** (`speffz.html`, archived) — drills the letter of every corner
  (a–x) and edge (A–X) sticker both ways round: name the marked sticker (the cube turns to show it),
  or find a letter on a cube with its hidden faces floating behind it (drag to turn). Easy (first
  letter of each face), Medium (solved), Hard (scrambled: read the letter from the colours) and
  Expert (one sticker of each corner greyed out). Sets of N or endless with a summary; sliders for
  how much misses, slowness and few tries push a sticker up; progress net and rolling-average charts.
  Your colour orientation, buffers and own scheme come from the BLD Memo page. Stats stay in the
  browser. `(await import('/js/speffz/selftest.js')).check()` → `[]`.
- **BLD Sprint** (`sprint.html`, `js/sprint/`) — the 3BLD + 4BLD plan from 11 Dec 2026 to Pretoria
  Clocktahedron Craze (2 Jan 2027) as a daily session: a list of blocks (letter pairs, memo drills,
  execution drills, 3BLD attempts, 4BLD attempt, gates) where the open block shows its tool and the page
  moves on by itself once its "done when" is met. The plan is data in `js/sprint/plan.js`
  (`dayPlan(day, ctx)`): weeks, gates, new letter-pair sets per day, the memo-method test, light days,
  week 3 comp simulation (4BLD first and cold, 3BLD as Best of 5 inside 20:00). Attempts are timer
  solves in the 3BLD/4BLD sessions with a `bld` field (day, kind, mode, memo method, DNF cause), so the
  Timer page and its csTimer export see them; memo/exec drills, letter-flash times and comp results live
  in `cubelab.sprint.v1`; letter-pair progress is the Pair trainer's. Memo drills check a typed memo by
  replaying it on the cube (`js/sprint/memo3.js`), so any cycle breaks pass. The BLD pages open a
  scramble from `?scr=`. A small badge on the nav link shows today's progress until the comp.
- **🗺 Roadmap** (`roadmap.html`) — an event tree (every WCA event plus FTO and Foundations, 19 tracks)
  where each track is a path of stages: why, a gate, a practice plan, a checklist (📘 learn / 🔁 drill /
  ✅ check) with links to tutorials and to the matching CubeLab page, and "stuck?" tips. Gates are real
  official ranking cut-offs (world / African, `js/roadmap/bench.js`, refresh with
  `python tools/roadmap_bench.py`) that tick themselves from the live WCA PRs of the entered WCA ID, with
  a home ao100 target allowing for the measured comp gap; other gates are ticked by hand. BLD tracks
  follow the community Blindfolded Resources doc, Square-1 the SquanGo resource tree, Megaminx srm's
  resources doc, FMC the FMC Discord's lists. Content in `js/roadmap/tracks/*.js` (item ids are stored
  progress: never rename one). Ticks stay in the browser, with a JSON backup. `#clock` etc. opens a track.
- **🧠 Memo Trainer** (`memo.html`, archived) — flashes letters one click (or Space) at a time while a
  memo timer runs, then you type them back and get a letter-by-letter check (edit-distance
  alignment, so one missed letter doesn't mark the rest wrong) with how long you spent on
  each pair. *3×3 BLD* mode traces a random-state cube with the BLD engine (your buffers,
  edges/corners order, 1–50 cubes for multi-blind memo, your letter scheme from the BLD Memo
  page); *Custom* mode draws 1–999 random letters from A–X, A–Z or your own set. Options:
  1 letter or a pair per click, going back, hiding the timer. History and stats (perfect %,
  best/mean memo, seconds per letter) stay in localStorage. Code in `js/memo/app.js`.

## Under the hood

- Scrambles + 3D models for every WCA event: [cubing.js](https://js.cubing.net) from
  `cdn.cubing.net` (`randomScrambleForEvent` + `<twisty-player>`).
- Kociemba two-phase solver: [cubejs](https://github.com/ldez/cubejs) running in a Web
  Worker so table generation never blocks the UI.
- `js/facelets.js` is a geometry-driven facelet engine (Kociemba numbering) shared by the
  sticker editor and the validator, so the editor and solver can never disagree.
- All data (solves, sessions, settings) lives in `localStorage` — nothing leaves the
  browser.
