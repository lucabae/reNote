/**
 * Detects 3 strictly dot-like pen taps in the same spot to enter Command Mode.
 * A tap must be a dot: short in time, tiny in bounds, and with almost no path
 * length, so fast handwriting (letters, accents, ticks) never counts as a tap.
 */
export class TripleTapDetector {
  constructor({
    maxTapDurationMs = 320,
    maxTapDiagonal = 0.028,
    maxTapPath = 0.05,
    maxGapMs = 500,
    maxClusterDistance = 0.07,
  } = {}) {
    this.maxTapDurationMs = maxTapDurationMs;
    this.maxTapDiagonal = maxTapDiagonal;
    this.maxTapPath = maxTapPath;
    this.maxGapMs = maxGapMs;
    this.maxClusterDistance = maxClusterDistance;
    this.recentTaps = [];
  }

  reset() {
    this.recentTaps = [];
  }

  #getBounds(points) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (const pt of points) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }

    const diag = Math.hypot(maxX - minX, maxY - minY);
    return {
      cx: (minX + maxX) / 2,
      cy: (minY + maxY) / 2,
      diag,
    };
  }

  #getPathLength(points) {
    let total = 0;
    for (let i = 1; i < points.length; i++) {
      total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    }
    return total;
  }

  isTapStroke(stroke) {
    if (!stroke || stroke.tool !== 'pen') return false;
    const pts = stroke.points;
    if (!pts || pts.length === 0) return false;

    const startTime = stroke.startTime ?? 0;
    const endTime = stroke.endTime ?? startTime;
    if (endTime - startTime > this.maxTapDurationMs) return false;

    const { diag } = this.#getBounds(pts);
    if (diag > this.maxTapDiagonal) return false;

    return this.#getPathLength(pts) <= this.maxTapPath;
  }

  recordStroke(stroke) {
    if (!this.isTapStroke(stroke)) {
      this.recentTaps = [];
      return { triggered: false };
    }

    const { cx, cy } = this.#getBounds(stroke.points);
    const tap = {
      cx,
      cy,
      startTime: stroke.startTime ?? 0,
      endTime: stroke.endTime ?? stroke.startTime ?? 0,
    };

    if (this.recentTaps.length > 0) {
      const prev = this.recentTaps[this.recentTaps.length - 1];
      const anchor = this.recentTaps[0];
      const gap = tap.startTime - prev.endTime;
      const dist = Math.hypot(tap.cx - anchor.cx, tap.cy - anchor.cy);

      if (gap > this.maxGapMs || gap < -50 || dist > this.maxClusterDistance) {
        this.recentTaps = [tap];
        return { triggered: false };
      }
    }

    this.recentTaps.push(tap);

    if (this.recentTaps.length === 3) {
      this.recentTaps = [];
      return { triggered: true, tapCount: 3 };
    }

    return { triggered: false };
  }
}
