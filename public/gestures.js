/**
 * Detects 3 quick pen taps inside one small area to enter Command Mode.
 * Each tap must be a dot or a very short straight line, so handwriting strokes
 * and curved marks do not count as taps.
 */
export class TripleTapDetector {
  constructor({
    maxTapDurationMs = 320,
    maxTapDotDiagonal = 0.0045,
    maxTapDotPath = 0.012,
    maxTapDiagonal = 0.018,
    maxTapPath = 0.022,
    maxTapLinePathRatio = 1.2,
    maxTapLineDeviation = 0.0015,
    maxGapMs = 500,
    maxClusterWidth = 0.045,
    maxClusterHeight = 0.045,
  } = {}) {
    this.maxTapDurationMs = maxTapDurationMs;
    this.maxTapDotDiagonal = maxTapDotDiagonal;
    this.maxTapDotPath = maxTapDotPath;
    this.maxTapDiagonal = maxTapDiagonal;
    this.maxTapPath = maxTapPath;
    this.maxTapLinePathRatio = maxTapLinePathRatio;
    this.maxTapLineDeviation = maxTapLineDeviation;
    this.maxGapMs = maxGapMs;
    this.maxClusterWidth = maxClusterWidth;
    this.maxClusterHeight = maxClusterHeight;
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
      minX,
      maxX,
      minY,
      maxY,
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

  #isShortStraightLine(points, pathLength) {
    const first = points[0];
    const last = points[points.length - 1];
    const dx = last.x - first.x;
    const dy = last.y - first.y;
    const chord = Math.hypot(dx, dy);
    if (chord === 0 || pathLength / chord > this.maxTapLinePathRatio) return false;

    for (const pt of points) {
      const projection = Math.max(0, Math.min(1, ((pt.x - first.x) * dx + (pt.y - first.y) * dy) / (chord * chord)));
      const nearestX = first.x + projection * dx;
      const nearestY = first.y + projection * dy;
      if (Math.hypot(pt.x - nearestX, pt.y - nearestY) > this.maxTapLineDeviation) return false;
    }

    return true;
  }

  #fitsCluster(taps) {
    const minX = Math.min(...taps.map((tap) => tap.minX));
    const maxX = Math.max(...taps.map((tap) => tap.maxX));
    const minY = Math.min(...taps.map((tap) => tap.minY));
    const maxY = Math.max(...taps.map((tap) => tap.maxY));
    return maxX - minX <= this.maxClusterWidth && maxY - minY <= this.maxClusterHeight;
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

    const pathLength = this.#getPathLength(pts);
    if (diag <= this.maxTapDotDiagonal) return pathLength <= this.maxTapDotPath;
    if (pathLength > this.maxTapPath) return false;

    return this.#isShortStraightLine(pts, pathLength);
  }

  recordStroke(stroke) {
    if (!this.isTapStroke(stroke)) {
      this.recentTaps = [];
      return { triggered: false };
    }

    const bounds = this.#getBounds(stroke.points);
    const tap = {
      ...bounds,
      startTime: stroke.startTime ?? 0,
      endTime: stroke.endTime ?? stroke.startTime ?? 0,
    };

    if (this.recentTaps.length > 0) {
      const prev = this.recentTaps[this.recentTaps.length - 1];
      const gap = tap.startTime - prev.endTime;

      if (gap > this.maxGapMs || gap < -50 || !this.#fitsCluster([...this.recentTaps, tap])) {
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
