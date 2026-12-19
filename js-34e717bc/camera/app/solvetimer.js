// Camera Cube timer — the solve phases (plan §5), DOM-free so it can be unit-tested.
//
//   free / scrambling / ready ──hold space ≥ 300 ms──► armed ──release──► inspection (if on)
//                                                                        or solving
//   inspection ──hold + release──► solving ──any key──► done
//
// Times come from the key events' own timeStamp (same clock as performance.now() and the video
// frames), so the solve time and the tracked moves share one timeline. Penalties are never
// applied automatically: inspection overtime and face turns during inspection are only flagged.

export const HOLD_MS = 300;
export const INSPECTION_MS = 15000;

export class SolveTimer {
  constructor({ inspection = false, onChange = () => {} } = {}) {
    this.inspection = inspection;
    this.onChange = onChange;
    this.phase = 'idle';          // idle (free/scrambling/ready — owned by the page) | holding | armed | inspection | solving | done
    this.holdT = null; this.inspT = null; this.startT = null; this.stopT = null;
    this.flags = [];
  }

  _set(phase, t) { this.phase = phase; this.onChange(phase, t); }

  /** Space (or touch) pressed. Returns true if the event was used. */
  down(t) {
    if (this.phase === 'solving') { this.stop(t); return true; }
    if (this.phase === 'idle' || this.phase === 'done' || this.phase === 'inspection') {
      this.prevPhase = this.phase === 'inspection' ? 'inspection' : 'idle';
      this.holdT = t;
      this._set('holding', t);
      return true;
    }
    return false;
  }

  /** Called regularly (e.g. every frame) so "held long enough" can turn into armed. */
  poll(t) {
    if (this.phase === 'holding' && t - this.holdT >= HOLD_MS) this._set('armed', t);
    if (this.phase === 'inspection') {
      const e = t - this.inspT;
      if (e > INSPECTION_MS + 2000 && !this.flags.includes('inspection over 17 s (WCA: DNF)')) this.flags.push('inspection over 17 s (WCA: DNF)');
      else if (e > INSPECTION_MS && !this.flags.some((f) => f.startsWith('inspection over'))) this.flags.push('inspection over 15 s (WCA: +2)');
    }
  }

  /** Space released. */
  up(t) {
    this.poll(t);
    if (this.phase === 'holding') { this._set(this.prevPhase === 'inspection' ? 'inspection' : 'idle', t); return true; }
    if (this.phase !== 'armed') return false;
    if (this.inspection && this.prevPhase !== 'inspection') {
      this.flags = []; this.inspT = t;
      this._set('inspection', t);
    } else {
      if (!this.inspection) this.flags = [];
      this.startT = t;
      this._set('solving', t);
    }
    return true;
  }

  stop(t) {
    if (this.phase !== 'solving') return;
    this.stopT = t;
    this._set('done', t);
  }

  /** Escape: back to idle from holding / armed / inspection (a solve in progress is not cancelled). */
  cancel(t) {
    if (['holding', 'armed', 'inspection'].includes(this.phase)) { this.flags = []; this._set('idle', t); }
  }

  ms() { return this.startT !== null && this.stopT !== null ? Math.round(this.stopT - this.startT) : null; }
  elapsed(t) { return this.phase === 'solving' ? t - this.startT : this.phase === 'inspection' ? t - this.inspT : 0; }
}
