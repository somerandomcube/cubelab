// Camera Cube calibration in localStorage (this browser only; nothing leaves the PC).

import { colourModelToJSON, colourModelFromJSON } from '../track/colour.js';
import { CameraModel } from '../track/camera.js';

const KEY = 'cubelab.camera.calibration.v1';

export function saveCalibration(cal) {
  const out = { ...cal, colour: colourModelToJSON(cal.colour), savedAt: new Date().toISOString() };
  try { localStorage.setItem(KEY, JSON.stringify(out)); return true; } catch { return false; }
}

/** The saved calibration with a live ColourModel, or null. */
export function loadCalibration() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const cal = JSON.parse(raw);
    cal.colour = colourModelFromJSON(cal.colour);
    return cal;
  } catch { return null; }
}

export function clearCalibration() { try { localStorage.removeItem(KEY); } catch { /* ignore */ } }

/** Camera model at the analysis resolution from a calibration. */
export function cameraFrom(cal) {
  return CameraModel.fromFov(cal.width, cal.height, cal.fovY, cal.Rwc, [0, 0, cal.z0]);
}
