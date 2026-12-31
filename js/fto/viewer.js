// Interactive 3D FTO viewer — hand-rolled WebGL1, zero dependencies.
// Geometry comes straight from core.js (the same data the solver uses), so the
// picture can never disagree with the math.
//
//   const v = new FTOViewer(canvas);
//   v.setState(colors);           // Uint8Array(72)
//   v.enqueueMove(m, 220);        // animated 120° turn
//   v.onMoveApplied = (m) => {};  // fires when a queued turn lands
//   v.onFaceClick = (face, ccw) => {};
//
// Turning layers stay flush with the rest of the puzzle (the cut plane is
// invariant under the turn), so the animation is two draw calls per mesh:
// static facelets + rotating facelets.

import * as C from './core.js';

// ---------------------------------------------------------------- matrices --
function mat4Identity() { return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; }
function mat4Mul(a, b) { // column-major a·b
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return o;
}
function mat4Perspective(fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY / 2), nf = 1 / (near - far);
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
}
function mat4FromRows(x, y, z) { // rotation with given row vectors
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, 0, 0, 0, 1];
}
function mat4RotAxis(n, t) {
  const c = Math.cos(t), s = Math.sin(t), k = 1 - c, [x, y, z] = n;
  return [
    k * x * x + c, k * x * y + s * z, k * x * z - s * y, 0,
    k * x * y - s * z, k * y * y + c, k * y * z + s * x, 0,
    k * x * z + s * y, k * y * z - s * x, k * z * z + c, 0,
    0, 0, 0, 1];
}
function applyMat4Vec3(m, v) {
  return [
    m[0] * v[0] + m[4] * v[1] + m[8] * v[2],
    m[1] * v[0] + m[5] * v[1] + m[9] * v[2],
    m[2] * v[0] + m[6] * v[1] + m[10] * v[2]];
}
const vNorm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const vCross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const vDot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// keep an accumulated rotation matrix orthonormal (Gram-Schmidt on columns)
function orthonormalize(m) {
  let x = vNorm([m[0], m[1], m[2]]);
  let y = [m[4], m[5], m[6]];
  y = vNorm([y[0] - vDot(y, x) * x[0], y[1] - vDot(y, x) * x[1], y[2] - vDot(y, x) * x[2]]);
  const z = vCross(x, y);
  return [x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, 0, 0, 0, 1];
}

// display orientation (official FTO view): U face up, F = the up-pointing
// lower-front face toward the viewer, R/L above it flanking U
const SQ2 = Math.SQRT2, SQ3 = Math.sqrt(3), SQ6 = Math.sqrt(6);
const DISPLAY = mat4FromRows(
  [0, 1 / SQ2, -1 / SQ2],
  [1 / SQ3, 1 / SQ3, 1 / SQ3],
  [2 / SQ6, -1 / SQ6, -1 / SQ6],
);

const VS = `
attribute vec3 aPos; attribute vec3 aNrm; attribute vec3 aCol;
uniform mat4 uProj, uView, uModel;
varying vec3 vCol; varying vec3 vNrm;
void main() {
  gl_Position = uProj * uView * uModel * vec4(aPos, 1.0);
  vNrm = mat3(uView) * mat3(uModel) * aNrm;
  vCol = aCol;
}`;
const FS = `
precision mediump float;
varying vec3 vCol; varying vec3 vNrm;
void main() {
  vec3 n = normalize(vNrm);
  float d1 = max(dot(n, normalize(vec3(0.25, 0.45, 0.86))), 0.0);
  float d2 = max(dot(n, normalize(vec3(-0.5, -0.2, 0.4))), 0.0);
  float li = 0.34 + 0.58 * d1 + 0.16 * d2;
  gl_FragColor = vec4(vCol * li, 1.0);
}`;

const hexToRgb = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];

export class FTOViewer {
  constructor(canvas, { labels = true } = {}) {
    this.canvas = canvas;
    this.overlay = document.createElement('canvas');
    this.overlay.style.cssText = 'position:absolute;inset:0;pointer-events:none;width:100%;height:100%;';
    canvas.parentElement.style.position = 'relative';
    canvas.parentElement.appendChild(this.overlay);

    const gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
    this.gl = gl;
    if (!gl) { // no 3D in this browser: the page works on, turns land at once, only the picture is missing
      Object.assign(this, { colors: new Uint8Array(C.SOLVED_STATE), dim: null, labels, queue: [], anim: null, onMoveApplied: null, onFaceClick: null, onStickerClick: null });
      this.overlay.replaceWith(Object.assign(document.createElement('p'), { className: 'no-3d', textContent: 'This browser can’t draw in 3D right now, so the puzzle isn’t shown. Everything else works.' }));
      return;
    }

    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    this.prog = prog;
    this.loc = {
      aPos: gl.getAttribLocation(prog, 'aPos'),
      aNrm: gl.getAttribLocation(prog, 'aNrm'),
      aCol: gl.getAttribLocation(prog, 'aCol'),
      uProj: gl.getUniformLocation(prog, 'uProj'),
      uView: gl.getUniformLocation(prog, 'uView'),
      uModel: gl.getUniformLocation(prog, 'uModel'),
    };
    gl.enable(gl.DEPTH_TEST);

    // ---- geometry: 72 colored inset facelets + 72 dark backing triangles ----
    // vertex layout: [facelet mesh (72×3), backing mesh (72×3)]
    const pos = new Float32Array(144 * 3 * 3);
    const nrm = new Float32Array(144 * 3 * 3);
    this.colArr = new Float32Array(144 * 3 * 3);
    const INSET = 0.80, LIFT = 0.012, SINK = 0.004;
    for (let i = 0; i < 72; i++) {
      const f = C.facelets[i];
      const cen = f.centroid, n = f.normal;
      for (let v = 0; v < 3; v++) {
        const p = f.verts[v];
        const o = i * 9 + v * 3;
        for (let k = 0; k < 3; k++) {
          pos[o + k] = cen[k] + (p[k] - cen[k]) * INSET + n[k] * LIFT;
          nrm[o + k] = n[k];
          pos[648 + o + k] = p[k] * 1.0 - n[k] * SINK;
          nrm[648 + o + k] = n[k];
        }
        for (let k = 0; k < 3; k++) this.colArr[648 + o + k] = 0.07;
      }
    }
    this.posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
    this.nrmBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.nrmBuf);
    gl.bufferData(gl.ARRAY_BUFFER, nrm, gl.STATIC_DRAW);
    this.colBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.colArr, gl.DYNAMIC_DRAW);

    this.idxStatic = gl.createBuffer();
    this.idxMoving = gl.createBuffer();
    this.nStatic = 0; this.nMoving = 0;

    this.colors = new Uint8Array(C.SOLVED_STATE);
    // colour 8 = blank / unknown sticker (editor and partial-state playback)
    this.palette = [...C.COLORS, '#2b3242'].map(hexToRgb);
    this.dim = null;          // Uint8Array(72): positions drawn darkened
    this.labels = labels;
    this.onStickerClick = null; // (facelet, event) → editor painting

    // camera: fully unlocked trackball (orbit is a free rotation matrix)
    this.orbit = mat4RotAxis([1, 0, 0], 0.10);
    this.dist = 4.4;
    this.lastTs = 0;

    // animation queue
    this.queue = [];
    this.anim = null; // {move, start, dur}
    this.onMoveApplied = null;
    this.onFaceClick = null;

    this._initInput();
    this._uploadColors();
    this._buildIndices(null);

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
      if (w && h && (canvas.width !== w || canvas.height !== h)) {
        canvas.width = w; canvas.height = h;
        this.overlay.width = w; this.overlay.height = h;
      }
    };
    new ResizeObserver(resize).observe(canvas);
    resize();

    let lastRaf = 0;
    const tick = (ts) => { lastRaf = performance.now(); this._frame(ts); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    // rAF is suspended in hidden/occluded tabs, and page timers get
    // intensively throttled after a few hidden minutes — so the fallback tick
    // is driven by a tiny Web Worker (worker timers stay unthrottled and its
    // messages wake the page), keeping queued turns landing during playback.
    const fallback = () => {
      if (performance.now() - lastRaf > 400) this._frame(performance.now());
    };
    try {
      const src = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 200);'], { type: 'text/javascript' }));
      const ticker = new Worker(src);
      ticker.onmessage = fallback;
    } catch {
      setInterval(fallback, 200); // fallback fallback (may be throttled)
    }
  }

  // ---------------------------------------------------------------- state --
  setState(colors) {
    this.queue.length = 0;
    this.anim = null;
    this.colors = new Uint8Array(colors);
    this._uploadColors();
    this._buildIndices(null);
  }

  enqueueMove(m, dur = 220) {
    this.queue.push({ move: m, dur });
    if (!this.gl) setTimeout(() => this.flush(), 0);
  }
  get busy() { return this.queue.length > 0 || this.anim !== null; }
  clearQueue() { this.queue.length = 0; }

  // instantly apply everything queued (fires onMoveApplied for each move)
  flush() {
    const apply = (m) => {
      this.colors = C.applyMoveToState(this.colors, m);
      if (this.onMoveApplied) this.onMoveApplied(m);
    };
    if (this.anim) { const m = this.anim.move; this.anim = null; apply(m); }
    while (this.queue.length) apply(this.queue.shift().move);
    this._uploadColors();
    this._buildIndices(null);
  }

  setDim(mask) {
    this.dim = mask ? Uint8Array.from(mask) : null;
    this._uploadColors();
  }

  _uploadColors() {
    if (!this.gl) return;
    for (let i = 0; i < 72; i++) {
      const rgb = this.palette[this.colors[i]];
      const k = this.dim && this.dim[i] ? 0.3 : 1;
      for (let v = 0; v < 3; v++) this.colArr.set([rgb[0] * k, rgb[1] * k, rgb[2] * k], i * 9 + v * 3);
    }
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.colArr, gl.DYNAMIC_DRAW);
  }

  _buildIndices(moveOrNull) {
    if (!this.gl) return;
    const stat = [], mov = [];
    const movingList = moveOrNull === null ? null : C.moveMoving[moveOrNull];
    const isMoving = new Uint8Array(72);
    if (movingList) for (const i of movingList) isMoving[i] = 1;
    for (let i = 0; i < 72; i++) {
      const t = isMoving[i] ? mov : stat;
      t.push(i * 3, i * 3 + 1, i * 3 + 2);                      // facelet
      t.push(216 + i * 3, 216 + i * 3 + 1, 216 + i * 3 + 2);    // backing
    }
    const gl = this.gl;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idxStatic);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(stat), gl.DYNAMIC_DRAW);
    this.nStatic = stat.length;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idxMoving);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(mov), gl.DYNAMIC_DRAW);
    this.nMoving = mov.length;
  }

  // ---------------------------------------------------------------- input --
  _initInput() {
    const el = this.canvas;
    let down = null, moved = false, last = null;
    const on = new Map(); let apart = 0; // fingers on the picture; how far apart two of them were
    const gap = () => { const [a, b] = [...on.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    const off = (e) => { on.delete(e.pointerId); apart = 0; };
    el.addEventListener('pointercancel', (e) => { off(e); down = null; });
    el.addEventListener('pointerdown', (e) => {
      on.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (on.size === 2) { apart = gap(); moved = true; return; }
      down = { x: e.clientX, y: e.clientY, button: e.button, shift: e.shiftKey, at: e.timeStamp, finger: e.pointerType === 'touch' };
      last = { x: e.clientX, y: e.clientY };
      moved = false;
      try { el.setPointerCapture(e.pointerId); } catch { /* synthetic pointers */ }
    });
    el.addEventListener('pointermove', (e) => {
      if (on.has(e.pointerId)) on.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (on.size === 2) { const g = gap(); if (apart > 0 && g > 0) this.dist = Math.max(3.1, Math.min(8, this.dist * apart / g)); apart = g; return; }
      if (!down) return;
      if (Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y) > 6) moved = true;
      if (moved) {
        // unlocked trackball: rotate in view space about view-Y (horizontal
        // drag) and view-X (vertical drag); combinations roll freely
        const k = 0.011;
        const r = mat4Mul(
          mat4RotAxis([1, 0, 0], (e.clientY - last.y) * k),
          mat4RotAxis([0, 1, 0], (e.clientX - last.x) * k),
        );
        this.orbit = orthonormalize(mat4Mul(r, this.orbit));
      }
      last = { x: e.clientX, y: e.clientY };
    });
    el.addEventListener('dblclick', () => { this.orbit = mat4RotAxis([1, 0, 0], 0.10); this.dist = 4.4; });
    el.addEventListener('pointerup', (e) => {
      const more = on.size > 1; off(e); if (more) { last = { ...[...on.values()][0] }; return; } // the finger that stays turns on from where it is
      if (down && !moved && this.onStickerClick) {
        const i = this.pickFacelet(e);
        if (i >= 0) this.onStickerClick(i, e);
      } else if (down && !moved && this.onFaceClick) {
        const face = this._pickFace(e);
        if (face >= 0) this.onFaceClick(face, down.button === 2 || down.shift || (down.finger && e.timeStamp - down.at > 400));
      }
      down = null;
    });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.dist = Math.max(3.1, Math.min(8, this.dist + e.deltaY * 0.0022));
    }, { passive: false });
  }

  _viewMatrix() {
    const v = mat4Mul(this.orbit, DISPLAY);
    const t = mat4Identity(); t[14] = -this.dist;
    return mat4Mul(t, v);
  }

  // facelet under the pointer (nearest hit among the 72 sticker triangles)
  pickFacelet(e) {
    const { orig, d } = this._ray(e);
    let best = -1, bestT = Infinity;
    for (let i = 0; i < 72; i++) {
      const [a, b, c] = C.facelets[i].verts;
      const t = this._rayTri(orig, d, a, b, c);
      if (t !== null && t < bestT) { bestT = t; best = i; }
    }
    return best;
  }

  _ray(e) {
    const rect = this.canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const y = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
    const fovY = 0.62, aspect = rect.width / rect.height;
    const dir = [x * Math.tan(fovY / 2) * aspect, y * Math.tan(fovY / 2), -1];
    const R = mat4Mul(this.orbit, DISPLAY);
    const inv = (v) => [
      R[0] * v[0] + R[1] * v[1] + R[2] * v[2],
      R[4] * v[0] + R[5] * v[1] + R[6] * v[2],
      R[8] * v[0] + R[9] * v[1] + R[10] * v[2]];
    return { orig: inv([0, 0, this.dist]), d: inv(dir) };
  }

  _pickFace(e) {
    const rect = this.canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const y = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
    const fovY = 0.62, aspect = rect.width / rect.height;
    // ray in eye space
    const dir = [x * Math.tan(fovY / 2) * aspect, y * Math.tan(fovY / 2), -1];
    // rotate into model space: model rotation R = orbit·DISPLAY (no translation)
    const R = mat4Mul(this.orbit, DISPLAY);
    // inverse of pure rotation = transpose
    const inv = (v) => [
      R[0] * v[0] + R[1] * v[1] + R[2] * v[2],
      R[4] * v[0] + R[5] * v[1] + R[6] * v[2],
      R[8] * v[0] + R[9] * v[1] + R[10] * v[2]];
    const orig = inv([0, 0, this.dist]);
    const d = inv(dir);
    let best = -1, bestT = Infinity;
    for (let f = 0; f < 8; f++) {
      const s = C.FACE_SIGNS[f];
      const t = this._rayTri(orig, d, [s[0], 0, 0], [0, s[1], 0], [0, 0, s[2]]);
      if (t !== null && t < bestT) { bestT = t; best = f; }
    }
    return best;
  }

  _rayTri(o, d, a, b, c) {
    const E = 1e-9;
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
    const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
    if (Math.abs(det) < E) return null;
    const it = 1 / det;
    const tv = [o[0] - a[0], o[1] - a[1], o[2] - a[2]];
    const u = (tv[0] * p[0] + tv[1] * p[1] + tv[2] * p[2]) * it;
    if (u < -0.001 || u > 1.001) return null;
    const q = [tv[1] * e1[2] - tv[2] * e1[1], tv[2] * e1[0] - tv[0] * e1[2], tv[0] * e1[1] - tv[1] * e1[0]];
    const v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) * it;
    if (v < -0.001 || u + v > 1.001) return null;
    const t = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) * it;
    return t > E ? t : null;
  }

  // ---------------------------------------------------------------- frame --
  _frame(ts) {
    this.lastTs = ts;
    // advance animation
    if (!this.anim && this.queue.length) {
      const next = this.queue.shift();
      this.anim = { ...next, start: ts };
      this._buildIndices(next.move);
    }
    let model = mat4Identity();
    if (this.anim) {
      const a = this.anim;
      let t = (ts - a.start) / a.dur;
      if (t >= 1) {
        this.colors = C.applyMoveToState(this.colors, a.move);
        this._uploadColors();
        this.anim = null;
        this._buildIndices(this.queue.length ? this.queue[0].move : null);
        if (this.onMoveApplied) this.onMoveApplied(a.move);
      } else {
        const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; // easeInOutCubic
        const { axis, angle } = C.moveAxis[a.move];
        model = mat4RotAxis(axis, angle * e);
      }
    }

    const gl = this.gl, canvas = this.canvas;
    if (!canvas.width || !canvas.height) return;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const proj = mat4Perspective(0.62, canvas.width / canvas.height, 0.1, 30);
    const view = this._viewMatrix();
    gl.useProgram(this.prog);
    gl.uniformMatrix4fv(this.loc.uProj, false, proj);
    gl.uniformMatrix4fv(this.loc.uView, false, view);

    const bind = (buf, loc, size) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    };
    bind(this.posBuf, this.loc.aPos, 3);
    bind(this.nrmBuf, this.loc.aNrm, 3);
    bind(this.colBuf, this.loc.aCol, 3);

    gl.uniformMatrix4fv(this.loc.uModel, false, mat4Identity());
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idxStatic);
    gl.drawElements(gl.TRIANGLES, this.nStatic, gl.UNSIGNED_SHORT, 0);
    if (this.nMoving) {
      gl.uniformMatrix4fv(this.loc.uModel, false, model);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idxMoving);
      gl.drawElements(gl.TRIANGLES, this.nMoving, gl.UNSIGNED_SHORT, 0);
    }

    this._drawLabels(proj, view);
  }

  _drawLabels(proj, view) {
    const ctx = this.overlay.getContext('2d');
    ctx.clearRect(0, 0, this.overlay.width, this.overlay.height);
    if (!this.labels) return;
    const pv = mat4Mul(proj, view);
    ctx.font = `600 ${Math.round(this.overlay.width * 0.032)}px Inter, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let f = 0; f < 8; f++) {
      const s = C.FACE_SIGNS[f];
      // face centroid = (s0,s1,s2)/3, pushed outward a bit
      const p = [s[0] / 3 * 1.30, s[1] / 3 * 1.30, s[2] / 3 * 1.30];
      const nrmEye = applyMat4Vec3(view, C.facelets[f * 9].normal);
      if (nrmEye[2] < 0.28) continue; // facing away
      const x = pv[0] * p[0] + pv[4] * p[1] + pv[8] * p[2] + pv[12];
      const y = pv[1] * p[0] + pv[5] * p[1] + pv[9] * p[2] + pv[13];
      const w = pv[3] * p[0] + pv[7] * p[1] + pv[11] * p[2] + pv[15];
      const sx = (x / w * 0.5 + 0.5) * this.overlay.width;
      const sy = (-y / w * 0.5 + 0.5) * this.overlay.height;
      ctx.fillStyle = 'rgba(10,13,20,0.72)';
      ctx.beginPath();
      ctx.arc(sx, sy, this.overlay.width * 0.026, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e7ecf5';
      ctx.fillText(C.FACE_NAMES[f], sx, sy + 1);
    }
  }
}
