// Pinhole camera model (OpenCV convention: x right, y down, z forward).

export class CameraModel {
  /** Rwc: world→camera rotation (row-major 3x3), twc: world→camera translation */
  constructor({ w, h, fx, fy, cx, cy, Rwc, twc }) {
    Object.assign(this, { w, h, fx, fy: fy ?? fx, cx: cx ?? w / 2, cy: cy ?? h / 2, Rwc, twc });
  }

  static fromFov(w, h, fovYdeg, Rwc = [1, 0, 0, 0, 1, 0, 0, 0, 1], twc = [0, 0, 0]) {
    const fy = (h / 2) / Math.tan((fovYdeg * Math.PI) / 360);
    return new CameraModel({ w, h, fx: fy, fy, Rwc, twc });
  }

  /** From a GL-style lookAt camera (eye, at, up) as used by the synthetic renderer. */
  static fromLookAt(w, h, cam) {
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const norm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const zgl = norm(sub(cam.eye, cam.at));
    const x = norm(cross(cam.up || [0, 1, 0], zgl));
    const ygl = cross(zgl, x);
    const Rwc = [...x, ...ygl.map((v) => -v), ...zgl.map((v) => -v)];
    const twc = [0, 1, 2].map((r) => -(Rwc[r * 3] * cam.eye[0] + Rwc[r * 3 + 1] * cam.eye[1] + Rwc[r * 3 + 2] * cam.eye[2]));
    return CameraModel.fromFov(w, h, cam.fovY, Rwc, twc);
  }

  scaled(k) { return new CameraModel({ ...this, w: this.w * k, h: this.h * k, fx: this.fx * k, fy: this.fy * k, cx: this.cx * k, cy: this.cy * k }); }
}
