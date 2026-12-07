// Synthetic camera renderer for Camera Cube (dev harness + training data). WebGL2.
//
// Draws a 3x3 speed cube (stickerless WRM-style tiles or stickered), procedural hands that
// grip it (the right hand turns with R moves, the left with L, index fingers flick U),
// forearms, the solver's torso/shirt, a desk, two lights, real motion blur (sub-frame
// accumulation over the exposure window), sensor noise, and a label pass with per-pixel
// ground truth (facelet id / cube plastic / hand / background).
//
// Units: one cubie = 1 (a 56 mm cube is 3 units, so 1 unit ≈ 18.7 mm).
// World/user frame: x → solver's right, y → up, z → toward the solver.

import { mat4, compile, mesh, boxGeom, quadGeom, sphereGeom, cylinderGeom, add, sub, scl, norm, cross, dot } from './gl.js';
import { POS, NORMAL, layerOf } from '../cube/cube.js';

const VS = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec2 aUV;
uniform mat4 uModel, uViewProj;
out vec3 vN; out vec3 vW; out vec2 vUV; out vec3 vTx; out vec3 vTy;
void main() {
  vec4 w = uModel * vec4(aPos, 1.0);
  vW = w.xyz; vN = mat3(uModel) * aNrm; vUV = aUV;
  vTx = mat3(uModel) * vec3(1.0, 0.0, 0.0); vTy = mat3(uModel) * vec3(0.0, 1.0, 0.0);
  gl_Position = uViewProj * w;
}`;

const FS = `#version 300 es
precision highp float;
in vec3 vN; in vec3 vW; in vec2 vUV; in vec3 vTx; in vec3 vTy;
uniform vec3 uColor; uniform vec2 uSpec; uniform int uKind; uniform vec2 uTile; uniform float uCap, uBevel;
uniform vec3 uEye, uL1, uL1c, uL2, uL2c, uAmb; uniform float uSeed;
uniform int uLabel; uniform float uId;
out vec4 o;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
void main() {
  vec3 base = uColor;
  vec3 Nb = vN;
  if (uKind == 1) { // rounded "pillow" tile: discard outside a rounded square, bevel the edges
    vec2 c2 = vUV - 0.5;
    vec2 q = abs(c2) * 2.0;                    // 0 at centre, 1 at quad edge
    float h = uTile.x, r = uTile.y;            // tile half-size (fraction), corner radius
    vec2 d = q - vec2(h - r);
    float sd = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
    if (sd > 0.0) discard;
    // bevel: tilt the normal outward near the edge (stickerless tiles are domed / chamfered)
    float bw = max(uBevel, 1e-3);
    float t = clamp(1.0 + sd / bw, 0.0, 1.0);  // 0 inside, 1 at the edge
    vec2 g = d.x > d.y ? vec2(sign(c2.x), 0.0) : vec2(0.0, sign(c2.y));
    if (d.x > 0.0 && d.y > 0.0) g = normalize(max(d, 0.0) * sign(c2));
    vec3 gw = normalize(g.x * vTx + g.y * vTy);
    Nb = normalize(normalize(vN) + gw * (t * t) * 1.6);
    base *= 1.0 - 0.18 * t * t;
    if (uCap > 0.5) { // centre cap: a ring and four dimples (like GAN centres)
      float rr = length(c2);
      base *= 1.0 - 0.12 * (1.0 - smoothstep(0.012, 0.03, abs(rr - 0.30)));
      for (int k = 0; k < 4; k++) {
        vec2 dp = vec2(k < 2 ? -0.11 : 0.11, (k == 0 || k == 2) ? -0.11 : 0.11);
        base *= 1.0 - 0.35 * (1.0 - smoothstep(0.02, 0.035, length(c2 - dp)));
      }
    }
  } else if (uKind == 2) { // desk: wood-ish noise
    float n = vnoise(vW.xz * vec2(0.15, 1.2) + uSeed) * 0.6 + vnoise(vW.xz * 2.0 + uSeed) * 0.4;
    base *= 0.75 + 0.5 * n;
  } else if (uKind == 3) { // fabric with folds
    vec2 pw = vW.xy + vec2(vW.z * 0.5);
    float fold = sin(pw.x * 0.9 + 3.0 * vnoise(pw * 0.25 + uSeed)) * 0.5 + 0.5;
    base *= 0.7 + 0.25 * fold + 0.15 * vnoise(pw * 6.0 + uSeed);
  }
  if (uLabel == 1) { o = vec4(uId / 255.0, 0.0, 0.0, 1.0); return; }
  vec3 N = normalize(Nb); vec3 V = normalize(uEye - vW);
  if (dot(N, V) < 0.0) N = -N;
  vec3 col = uAmb * base;
  vec3 Ls[2] = vec3[2](normalize(uL1), normalize(uL2)); vec3 Lc[2] = vec3[2](uL1c, uL2c);
  for (int i = 0; i < 2; i++) {
    float nl = uKind == 5 ? max((dot(N, Ls[i]) + 0.35) / 1.35, 0.0) : max(dot(N, Ls[i]), 0.0); // skin: wrap lighting
    vec3 H = normalize(Ls[i] + V);
    col += Lc[i] * (base * nl + uSpec.x * pow(max(dot(N, H), 0.0), uSpec.y) * step(0.0, nl));
  }
  o = vec4(col, 1.0);
}`;

const POST_VS = `#version 300 es
const vec2 P[3] = vec2[3](vec2(-1,-1), vec2(3,-1), vec2(-1,3));
out vec2 vUV;
void main(){ gl_Position = vec4(P[gl_VertexID], 0.0, 1.0); vUV = (P[gl_VertexID] + 1.0) * 0.5; }`;
const ACC_FS = `#version 300 es
precision highp float; in vec2 vUV; uniform sampler2D uTex; uniform float uW; out vec4 o;
void main(){ o = vec4(texture(uTex, vUV).rgb * uW, uW); }`;
const OUT_FS = `#version 300 es
precision highp float; in vec2 vUV; uniform sampler2D uTex; uniform float uNoise, uSeed, uExposure, uMirror;
uniform float uBlur, uSharp; uniform vec2 uTexel;
out vec4 o;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + uSeed) * 43758.5453); }
void main(){
  vec2 uv = vec2(uMirror > 0.5 ? 1.0 - vUV.x : vUV.x, vUV.y);
  vec3 c0 = texture(uTex, uv).rgb;
  vec3 c = c0;
  if (uBlur > 0.01 || uSharp > 0.01) { // phone-camera look: defocus blur, then unsharp masking
    vec3 acc = vec3(0.0); float wsum = 0.0;
    float rad = max(uBlur, 0.6);
    for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
      vec2 o2 = vec2(float(x), float(y));
      float w = exp(-dot(o2, o2) / 2.0);
      acc += w * texture(uTex, uv + o2 * uTexel * rad * 0.5).rgb; wsum += w;
    }
    vec3 bl = acc / wsum;
    c = mix(c0, bl, clamp(uBlur, 0.0, 1.0));
    c = c + uSharp * (c - bl);
  }
  c *= uExposure;
  c = c / (1.0 + 0.15 * c);                       // soft shoulder
  c = pow(max(c, 0.0), vec3(1.0 / 2.2));          // to display gamma
  float n1 = hash(gl_FragCoord.xy), n2 = hash(gl_FragCoord.yx + 7.0);
  float g = sqrt(-2.0 * log(max(n1, 1e-6))) * cos(6.2831853 * n2);   // gaussian
  c += uNoise * g * (0.5 + 0.5 * sqrt(c));       // signal-dependent sensor noise
  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

const srgbToLinear = (c) => c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));

export const DEFAULT_PALETTE = [ // sRGB, standard scheme (U white, R red, F green, D yellow, L orange, B blue)
  [0.93, 0.93, 0.92], [0.80, 0.06, 0.10], [0.05, 0.70, 0.30], [0.99, 0.86, 0.05], [1.00, 0.45, 0.04], [0.04, 0.32, 0.86],
];

// Bright stickerless colours (GAN / MoYu style "neon" plastics)
export const NEON_PALETTE = [
  [0.96, 0.96, 0.95], [0.97, 0.12, 0.18], [0.20, 0.90, 0.30], [0.93, 0.97, 0.20], [1.00, 0.50, 0.08], [0.08, 0.42, 0.98],
];

export const LABEL = { BODY: 54, HAND: 55, BG: 56, SHIRT: 57 };

// Facelet tile frames (centre, right, down, normal) in cube coordinates.
const TILE = [];
for (let i = 0; i < 54; i++) {
  const n = NORMAL[i];
  const c = POS[i].map((v) => v / 2);
  // pick in-plane axes
  const ax = n[0] ? [0, 0, 1] : [1, 0, 0];
  const right = norm(cross(n, cross(ax, n)).map((v) => -v));
  const down = cross(n, right);
  TILE.push({ c, n, right, down, cubie: [0, 1, 2].map((a) => layerOf(i, a)) });
}

/** Model matrix that maps a unit quad (XY, facing +z) onto a tile plane. */
function tileBasis(t, size, lift) {
  const c = add(t.c, scl(t.n, lift));
  const r = scl(t.right, size), d = scl(t.down, size);
  return [r[0], r[1], r[2], 0, d[0], d[1], d[2], 0, t.n[0], t.n[1], t.n[2], 0, c[0], c[1], c[2], 1];
}

/** model matrix for a capsule segment / ellipsoid */
function segmentMatrix(a, b, r) { // cylinder y∈[0,1] radius 1 → from a to b, radius r
  const d = sub(b, a), len = Math.hypot(...d) || 1e-6;
  const y = scl(d, 1 / len);
  const tmp = Math.abs(y[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const x = norm(cross(tmp, y)), z = cross(x, y);
  return [x[0] * r, x[1] * r, x[2] * r, 0, y[0] * len, y[1] * len, y[2] * len, 0, z[0] * r, z[1] * r, z[2] * r, 0, a[0], a[1], a[2], 1];
}
const sphereMatrix = (c, r) => [r[0], 0, 0, 0, 0, r[1], 0, 0, 0, 0, r[2], 0, c[0], c[1], c[2], 1];

export class SynthRenderer {
  constructor(canvas, { msaa = 4 } = {}) {
    const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false, premultipliedAlpha: false });
    if (!gl) throw new Error('WebGL2 unavailable');
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('EXT_color_buffer_float unavailable');
    this.gl = gl; this.canvas = canvas; this.msaa = msaa;
    this.prog = compile(gl, VS, FS);
    this.acc = compile(gl, POST_VS, ACC_FS);
    this.out = compile(gl, POST_VS, OUT_FS);
    this.box = mesh(gl, boxGeom());
    this.quad = mesh(gl, quadGeom());
    this.sphere = mesh(gl, sphereGeom(18));
    this.cyl = mesh(gl, cylinderGeom(16));
    this.emptyVao = gl.createVertexArray();
    this._alloc(canvas.width, canvas.height);
  }

  _alloc(w, h) {
    const gl = this.gl;
    this.w = w; this.h = h;
    const tex = (fmt, ifmt, type) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      return t;
    };
    // MSAA scene target
    this.msFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.msFbo);
    const crb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, crb);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.msaa, gl.RGBA16F, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, crb);
    const drb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, drb);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.msaa, gl.DEPTH_COMPONENT24, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, drb);
    // resolved sub-frame
    this.subTex = tex(gl.RGBA, gl.RGBA16F, gl.HALF_FLOAT);
    this.subFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.subFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.subTex, 0);
    // accumulation
    this.accTex = tex(gl.RGBA, gl.RGBA16F, gl.HALF_FLOAT);
    this.accFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.accFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.accTex, 0);
    // label target (no MSAA, exact ids)
    this.labTex = tex(gl.RGBA, gl.RGBA8, gl.UNSIGNED_BYTE);
    this.labFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.labFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.labTex, 0);
    const ldb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, ldb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, ldb);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /**
   * Render one output frame. `subframes` is an array of scene snapshots spread over the
   * exposure window (length 1 = no motion blur). `style` holds appearance; see makeStyle().
   */
  render(subframes, style, { mirror = false, seed = 0 } = {}) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.accFbo);
    gl.viewport(0, 0, this.w, this.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    for (const scene of subframes) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.msFbo);
      gl.viewport(0, 0, this.w, this.h);
      const bg = style.ambientBg;
      gl.clearColor(bg[0], bg[1], bg[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      this._drawScene(scene, style, false);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.msFbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.subFbo);
      gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, this.w, this.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      // accumulate
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.accFbo);
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(this.acc.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.subTex);
      gl.uniform1i(this.acc.u.uTex, 0);
      gl.uniform1f(this.acc.u.uW, 1 / subframes.length);
      gl.bindVertexArray(this.emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.BLEND);
    }
    // output
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.w, this.h);
    gl.useProgram(this.out.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.accTex);
    gl.uniform1i(this.out.u.uTex, 0);
    gl.uniform1f(this.out.u.uNoise, style.noise);
    gl.uniform1f(this.out.u.uSeed, (seed % 1000) * 0.137);
    gl.uniform1f(this.out.u.uExposure, style.exposure);
    gl.uniform1f(this.out.u.uMirror, mirror ? 1 : 0);
    gl.uniform1f(this.out.u.uBlur, style.blur || 0);
    gl.uniform1f(this.out.u.uSharp, style.sharp || 0);
    gl.uniform2f(this.out.u.uTexel, 1 / this.w, 1 / this.h);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Label pass for one scene snapshot → Uint8Array(w*h) of ids (0-53 facelet, LABEL.*). Row 0 = image top. */
  labels(scene, style) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.labFbo);
    gl.viewport(0, 0, this.w, this.h);
    gl.clearColor(LABEL.BG / 255, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    this._drawScene(scene, style, true);
    const px = new Uint8Array(this.w * this.h * 4);
    gl.readPixels(0, 0, this.w, this.h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const out = new Uint8Array(this.w * this.h);
    for (let y = 0; y < this.h; y++) {
      const src = (this.h - 1 - y) * this.w * 4, dst = y * this.w;
      for (let x = 0; x < this.w; x++) out[dst + x] = px[src + x * 4];
    }
    return out;
  }

  /** Read the last rendered frame as ImageData-like { width, height, data } (row 0 = top). */
  readRGBA() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const px = new Uint8Array(this.w * this.h * 4);
    gl.readPixels(0, 0, this.w, this.h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const data = new Uint8ClampedArray(this.w * this.h * 4);
    const row = this.w * 4;
    for (let y = 0; y < this.h; y++) data.set(px.subarray((this.h - 1 - y) * row, (this.h - y) * row), y * row);
    return { width: this.w, height: this.h, data };
  }

  viewProj(cam) {
    const proj = mat4.perspective(cam.fovY, this.w / this.h, 1, 400);
    return mat4.mul(proj, mat4.lookAt(cam.eye, cam.at, cam.up || [0, 1, 0]));
  }

  /** Project a world point to pixel coords (x right, y down). */
  project(cam, p) {
    const q = mat4.transformPoint(this.viewProj(cam), p);
    return [(q[0] + 1) / 2 * this.w, (1 - q[1]) / 2 * this.h, q[2]];
  }

  _drawScene(scene, style, label) {
    const gl = this.gl, P = this.prog;
    gl.useProgram(P.p);
    gl.uniformMatrix4fv(P.u.uViewProj, false, this.viewProj(scene.cam));
    gl.uniform3fv(P.u.uEye, scene.cam.eye);
    gl.uniform3fv(P.u.uL1, style.light1); gl.uniform3fv(P.u.uL1c, style.light1c);
    gl.uniform3fv(P.u.uL2, style.light2); gl.uniform3fv(P.u.uL2c, style.light2c);
    gl.uniform3fv(P.u.uAmb, style.ambient);
    gl.uniform1f(P.u.uSeed, style.seed % 97);
    gl.uniform1i(P.u.uLabel, label ? 1 : 0);
    const draw = (m, model, color, kind = 0, spec = [0.05, 16], id = 0) => {
      gl.bindVertexArray(m.vao);
      gl.uniformMatrix4fv(P.u.uModel, false, model);
      gl.uniform3fv(P.u.uColor, color);
      gl.uniform2fv(P.u.uSpec, spec);
      gl.uniform1i(P.u.uKind, kind);
      gl.uniform1f(P.u.uId, id);
      gl.drawArrays(gl.TRIANGLES, 0, m.count);
    };

    // --- environment ---
    draw(this.quad, mat4.mul(mat4.translate([0, style.deskY, 0]),
      [400, 0, 0, 0, 0, 0, -400, 0, 0, 1, 0, 0, 0, 0, 0, 1]), style.desk, 2, [0.02, 8], LABEL.BG);
    if (style.torso) {
      const t = style.torso;
      draw(this.sphere, sphereMatrix(t.c, t.r), style.shirt, 3, [0.02, 8], LABEL.SHIRT);
      draw(this.sphere, sphereMatrix(t.head, [4.2, 5.2, 4.2]), style.skin, 0, [0.08, 20], LABEL.SHIRT);
    }
    if (style.wall) draw(this.quad, style.wall.m, style.wall.color, 3, [0.0, 8], LABEL.BG);

    // --- cube ---
    const cubeM = mat4.mul(mat4.translate(scene.cube.P), mat4.fromRot3(scene.cube.R));
    const turn = scene.turn; // { axis, angles: [l=-1, l=0, l=1] } in cube body frame, degrees
    const layerRot = (cubie) => {
      if (!turn) return mat4.identity();
      const a = turn.angles[cubie[turn.axis] + 1];
      if (!a) return mat4.identity();
      const R = axisAngle4(turn.axis, a);
      return R;
    };
    const st = scene.state;
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
      if (!x && !y && !z) continue;
      const lr = layerRot([x, y, z]);
      const m = mat4.mul(cubeM, mat4.mul(lr, mat4.mul(mat4.translate([x, y, z]), mat4.scale([style.body, style.body, style.body]))));
      draw(this.box, m, style.plastic, 0, [0.25, 40], LABEL.BODY);
    }
    for (let i = 0; i < 54; i++) {
      const t = TILE[i];
      const lr = layerRot(t.cubie);
      // t.c is on the outer cube surface (1.5); the plastic surface is at 1 + body/2
      const m = mat4.mul(cubeM, mat4.mul(lr, tileBasis(t, style.body, style.body / 2 - 0.5 + 0.004)));
      gl.uniform2fv(P.u.uTile, [style.tileHalf, style.tileRadius]);
      gl.uniform1f(P.u.uCap, style.caps && i % 9 === 4 ? 1 : 0);
      gl.uniform1f(P.u.uBevel, style.bevel ?? 0.12);
      draw(this.quad, m, style.palette[st[i]], 1, style.tileSpec, i);
      gl.uniform1f(P.u.uCap, 0);
    }

    // --- hands (cube-relative, with per-move wrist turns and finger flicks) ---
    if (scene.hands) {
      for (const seg of scene.hands) {
        const a = seg.world ? seg.a : mat4.transformPoint(cubeM, seg.a);
        const b = seg.b && (seg.world ? seg.b : mat4.transformPoint(cubeM, seg.b));
        if (seg.kind === 'sphere') {
          const c = a;
          draw(this.sphere, sphereMatrix(c, seg.r3), style.skin, 5, [0.15, 18], LABEL.HAND);
        } else {
          draw(this.cyl, segmentMatrix(a, b, seg.r), style.skin, 5, [0.15, 18], LABEL.HAND);
          draw(this.sphere, sphereMatrix(a, [seg.r, seg.r, seg.r]), style.skin, 5, [0.15, 18], LABEL.HAND);
          draw(this.sphere, sphereMatrix(b, [seg.r, seg.r, seg.r]), style.skin, 5, [0.15, 18], LABEL.HAND);
        }
      }
    }
    if (scene.arms) for (const seg of scene.arms) {
      draw(this.cyl, segmentMatrix(seg.a, seg.b, seg.r), seg.sleeve ? style.shirt : style.skin, seg.sleeve ? 3 : 0, [0.05, 12], LABEL.HAND);
    }
  }
}

function axisAngle4(axis, deg) {
  const t = (deg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  if (axis === 0) return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1];
  if (axis === 1) return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1];
  return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

/** Random appearance. rand() in [0,1). */
export function makeStyle(rand, opts = {}) {
  const jitter = (c, a) => c.map((v) => Math.min(1, Math.max(0, v + (rand() - 0.5) * a)));
  const palette = (opts.palette || DEFAULT_PALETTE).map((c) => srgbToLinear(jitter(c, opts.paletteJitter ?? 0.06)));
  const warm = (rand() - 0.5) * (opts.tint ?? 0.25);
  const k = opts.brightness ?? (0.8 + rand() * 0.6);
  const skins = [[0.87, 0.67, 0.53], [0.72, 0.52, 0.38], [0.55, 0.37, 0.25], [0.36, 0.23, 0.15], [0.94, 0.78, 0.66]];
  const shirts = [[0.1, 0.1, 0.12], [0.85, 0.85, 0.85], [0.2, 0.3, 0.6], [0.6, 0.1, 0.1], [0.3, 0.45, 0.3], [0.9, 0.5, 0.1], [0.5, 0.5, 0.52]];
  const pick = (a) => a[(rand() * a.length) | 0];
  const stickerless = opts.stickerless ?? true;
  return {
    seed: (rand() * 1e6) | 0,
    palette,
    plastic: srgbToLinear(stickerless ? [0.05, 0.05, 0.06] : [0.03, 0.03, 0.03]),
    body: 0.975,
    tileHalf: stickerless ? 0.96 : 0.86,
    tileRadius: stickerless ? 0.10 : 0.16,
    tileSpec: opts.tileSpec || (stickerless ? [0.25, 60] : [0.35, 80]),
    caps: opts.caps ?? false,
    bevel: opts.bevel ?? 0.12,
    blur: opts.blur ?? 0,
    sharp: opts.sharp ?? 0,
    skin: srgbToLinear(jitter(opts.skin || pick(skins), 0.05)),
    shirt: srgbToLinear(opts.shirt || pick(shirts)),
    desk: srgbToLinear(jitter(opts.desk || [0.45, 0.33, 0.22], 0.3)),
    deskY: -14,
    torso: opts.torso === false ? null : { c: [0, -9, 15], r: [10, 12, 5], head: [0, 9, 17] },
    wall: null,
    // key light anywhere in the upper hemisphere; fill light roughly opposite; rooms have lots of bounce light
    light1: norm([(rand() - 0.5) * 2, 0.6 + rand(), (rand() - 0.5) * 2]),
    light1c: [k * (1 + warm), k, k * (1 - warm)].map((v) => v * 0.75),
    light2: norm([(rand() - 0.5) * 2, 0.2 + rand() * 0.6, (rand() - 0.5) * 2]),
    light2c: [0.3, 0.3, 0.32].map((v) => v * k * (0.4 + rand() * 0.6)),
    ambient: [0.36, 0.36, 0.38].map((v) => v * (0.7 + rand() * 0.6)),
    ambientBg: srgbToLinear([0.18, 0.18, 0.2]).map((v) => v * (0.5 + rand())),
    exposure: opts.exposure ?? 1.0,
    noise: opts.noise ?? 0.012,
  };
}
