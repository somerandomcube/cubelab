# Algorithm lists

`OLL.json`, `PLL.json`, `COLL.json`, `ZBLL.json`, `F2L.json`, `Winter-Variation.json` are copied
unchanged from [spencerchubb/cubingapp](https://github.com/spencerchubb/cubingapp)
(`tanstack/src/routes/algorithms/algs/`, fetched 2026-11-18), MIT License, © 2024 Spencer Chubb —
see `LICENSE.cubingapp.txt`.

Camera Cube builds its case-recognition tables from these lists by applying each algorithm's
inverse to a solved cube (`js/camera/recon/cases.js`); `js/camera/tests/cases.test.js` verifies
every table (all 57 OLL / 21 PLL distinct and complete modulo AUF, every alg produces its case).
