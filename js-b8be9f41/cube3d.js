// Interactive CSS-3D Rubik's cube editor: drag anywhere to orbit, click a sticker to
// paint it with the selected color. Sticker placement comes straight from the facelet
// engine's geometry, so DOM sticker i === facelet i in the solver's numbering.

import { FACES, FACE_META, COLORS, faceletPos, SOLVED } from './facelets.js';

const PITCH = 66;           // px between sticker centers
const STICKER = 58;         // sticker size
const EMPTY = '#2b3242';

const css = (v) => [v[0], -v[1], v[2]]; // engine y-up -> CSS y-down

function matrix3d(right, down, n, pos) {
  const r = css(right), d = css(down), z = css(n), p = css(pos).map((x) => x * PITCH);
  return `matrix3d(${r[0]},${r[1]},${r[2]},0,${d[0]},${d[1]},${d[2]},0,${z[0]},${z[1]},${z[2]},0,${p[0]},${p[1]},${p[2]},1)`;
}

export class CubeEditor {
  constructor(container, { onChange } = {}) {
    this.onChange = onChange;
    this.state = SOLVED.slice();
    this.brush = 'U';
    this.rx = -24;
    this.ry = -38;

    container.classList.add('scene');
    this.cube = document.createElement('div');
    this.cube.className = 'cube3d';
    container.appendChild(this.cube);

    // black face plates (cube body)
    for (const f of FACES) {
      const { n, right, down } = FACE_META[f];
      const plate = document.createElement('div');
      plate.className = 'cube-plate';
      const size = PITCH * 3 + 8;
      plate.style.width = plate.style.height = size + 'px';
      plate.style.margin = `${-size / 2}px 0 0 ${-size / 2}px`;
      plate.style.transform = matrix3d(right, down, n, n.map((x) => x * 1.5));
      this.cube.appendChild(plate);
    }

    // 54 stickers, one per facelet index
    this.stickers = [];
    for (let i = 0; i < 54; i++) {
      const face = FACES[Math.floor(i / 9)];
      const { n, right, down } = FACE_META[face];
      const el = document.createElement('div');
      el.className = 'cube-sticker';
      el.style.width = el.style.height = STICKER + 'px';
      el.style.margin = `${-STICKER / 2}px 0 0 ${-STICKER / 2}px`;
      const pos = faceletPos(i).map((x, k) => x + n[k] * 0.04); // float above plate
      el.style.transform = matrix3d(right, down, n, pos);
      el.dataset.i = i;
      if (i % 9 === 4) el.classList.add('center');
      this.cube.appendChild(el);
      this.stickers.push(el);
    }

    this._applyRotation();
    this._paintAll();
    this._bindPointer(container);
  }

  _applyRotation() {
    this.cube.style.transform = `rotateX(${this.rx}deg) rotateY(${this.ry}deg)`;
  }

  _paintAll() {
    this.state.forEach((c, i) => {
      const el = this.stickers[i];
      el.style.background = c ? COLORS[c] : EMPTY;
      el.classList.toggle('empty', !c);
    });
  }

  _bindPointer(container) {
    let down = null;
    let dragging = false;
    container.addEventListener('pointerdown', (e) => {
      down = { x: e.clientX, y: e.clientY, target: e.target };
      dragging = false;
      try { container.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
      e.preventDefault();
    });
    container.addEventListener('pointermove', (e) => {
      if (!down) return;
      const dx = e.clientX - down.x;
      const dy = e.clientY - down.y;
      if (!dragging && Math.hypot(dx, dy) > 6) dragging = true;
      if (dragging) {
        this.ry += (e.clientX - (down.lx ?? down.x)) * 0.45;
        this.rx -= (e.clientY - (down.ly ?? down.y)) * 0.45;
        this.rx = Math.max(-90, Math.min(90, this.rx));
        down.lx = e.clientX;
        down.ly = e.clientY;
        this._applyRotation();
      }
    });
    container.addEventListener('pointerup', () => {
      if (down && !dragging) {
        const el = down.target.closest?.('.cube-sticker');
        if (el && !el.classList.contains('center')) {
          const i = Number(el.dataset.i);
          this.state[i] = this.state[i] === this.brush ? null : this.brush;
          this._paintAll();
          this.onChange?.(this.state);
        }
      }
      down = null;
    });
  }

  setBrush(color) { this.brush = color; }

  setState(arr) {
    this.state = arr.slice();
    this._paintAll();
    this.onChange?.(this.state);
  }

  getState() { return this.state.slice(); }

  colorCounts() {
    const counts = Object.fromEntries(FACES.map((f) => [f, 0]));
    for (const c of this.state) if (c) counts[c]++;
    return counts;
  }
}
