const GRID_SIZE = 24;
const GRID_LEN = GRID_SIZE * GRID_SIZE;
const PADDING = 0.12;
const SPAN = 1 - PADDING * 2;
const SIGMA = 1.35;
const RADIUS = 3;

function createNormalizedGrid(strokes) {
  const allPts = [];
  for (const stroke of strokes || []) {
    if (!stroke?.points) continue;
    for (const pt of stroke.points) {
      allPts.push(pt);
    }
  }

  if (allPts.length < 4) return null;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const pt of allPts) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }

  const w = maxX - minX;
  const h = maxY - minY;
  if (Math.max(w, h) < 0.025) return null;

  const effW = Math.max(w, h * 0.42);
  const scale = SPAN / Math.max(effW, h);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  const grid = new Float32Array(GRID_LEN);

  const splat = (nx, ny) => {
    const gx = nx * (GRID_SIZE - 1);
    const gy = ny * (GRID_SIZE - 1);
    const ix0 = Math.max(0, Math.floor(gx) - RADIUS);
    const ix1 = Math.min(GRID_SIZE - 1, Math.ceil(gx) + RADIUS);
    const iy0 = Math.max(0, Math.floor(gy) - RADIUS);
    const iy1 = Math.min(GRID_SIZE - 1, Math.ceil(gy) + RADIUS);
    const denom = 2 * SIGMA * SIGMA;

    for (let iy = iy0; iy <= iy1; iy++) {
      const dy = iy - gy;
      for (let ix = ix0; ix <= ix1; ix++) {
        const dx = ix - gx;
        const val = Math.exp(-(dx * dx + dy * dy) / denom);
        const idx = iy * GRID_SIZE + ix;
        if (val > grid[idx]) {
          grid[idx] = val;
        }
      }
    }
  };

  for (const stroke of strokes) {
    const pts = stroke?.points;
    if (!pts || pts.length === 0) continue;

    if (pts.length === 1) {
      splat(0.5 + (pts[0].x - cx) * scale, 0.5 + (pts[0].y - cy) * scale);
      continue;
    }

    for (let i = 1; i < pts.length; i++) {
      const x0 = 0.5 + (pts[i - 1].x - cx) * scale;
      const y0 = 0.5 + (pts[i - 1].y - cy) * scale;
      const x1 = 0.5 + (pts[i].x - cx) * scale;
      const y1 = 0.5 + (pts[i].y - cy) * scale;
      const dist = Math.hypot(x1 - x0, y1 - y0);
      const steps = Math.max(1, Math.ceil(dist / 0.015));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        splat(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
      }
    }
  }

  let normSq = 0;
  for (let i = 0; i < GRID_LEN; i++) {
    normSq += grid[i] * grid[i];
  }
  if (normSq === 0) return null;

  const invNorm = 1 / Math.sqrt(normSq);
  const unit = new Float32Array(GRID_LEN);
  for (let i = 0; i < GRID_LEN; i++) {
    unit[i] = grid[i] * invNorm;
  }

  return { raw: grid, unit };
}

function pts(coords) {
  return { points: coords.map(([x, y]) => ({ x, y })) };
}

function curvePoints(fn, steps = 20) {
  const out = [];
  for (let i = 0; i <= steps; i++) {
    out.push(fn(i / steps));
  }
  return out;
}

const RAW_TEMPLATES = {
  N: [
    // Standard
    [pts([[0.15, 0.9], [0.15, 0.1], [0.85, 0.9], [0.85, 0.1]])],
    // Medium
    [pts([[0.24, 0.9], [0.24, 0.1], [0.76, 0.9], [0.76, 0.1]])],
    // Wide
    [pts([[0.05, 0.9], [0.05, 0.1], [0.95, 0.9], [0.95, 0.1]])],
    // Narrow
    [pts([[0.34, 0.9], [0.34, 0.1], [0.66, 0.9], [0.66, 0.1]])],
    // Slanted italic
    [pts([[0.1, 0.9], [0.24, 0.1], [0.76, 0.9], [0.9, 0.1]])],
    // Bowed diagonal
    [pts([[0.15, 0.9], [0.15, 0.1], [0.46, 0.45], [0.85, 0.9], [0.85, 0.1]])],
  ],
  M: [
    // Classic mid-V
    [pts([[0.1, 0.9], [0.1, 0.1], [0.5, 0.58], [0.9, 0.1], [0.9, 0.9]])],
    // Narrower classic M
    [pts([[0.18, 0.9], [0.18, 0.1], [0.5, 0.58], [0.82, 0.1], [0.82, 0.9]])],
    // Deep-V
    [pts([[0.18, 0.9], [0.18, 0.1], [0.5, 0.84], [0.82, 0.1], [0.82, 0.9]])],
    // Shallow-V
    [pts([[0.18, 0.9], [0.18, 0.1], [0.5, 0.38], [0.82, 0.1], [0.82, 0.9]])],
    // Splayed wide legs
    [pts([[0.05, 0.9], [0.18, 0.1], [0.5, 0.6], [0.82, 0.1], [0.95, 0.9]])],
    // Rounded humps
    [
      pts([
        ...curvePoints((t) => [0.1 + t * 0.04, 0.9 - t * 0.72], 8),
        ...curvePoints((t) => [0.14 + t * 0.36, 0.18 + Math.sin(t * Math.PI * 0.5) * 0.42], 8),
        ...curvePoints((t) => [0.5 + t * 0.36, 0.6 - Math.sin(t * Math.PI * 0.5) * 0.42], 8),
        ...curvePoints((t) => [0.86 + t * 0.04, 0.18 + t * 0.72], 8),
      ]),
    ],
    // Slanted italic
    [pts([[0.08, 0.9], [0.22, 0.1], [0.52, 0.55], [0.88, 0.1], [0.84, 0.9]])],
  ],
  H: [
    // Standard mid-bar
    [
      pts([[0.18, 0.1], [0.18, 0.9]]),
      pts([[0.82, 0.1], [0.82, 0.9]]),
      pts([[0.18, 0.5], [0.82, 0.5]]),
    ],
    // High-bar
    [
      pts([[0.18, 0.1], [0.18, 0.9]]),
      pts([[0.82, 0.1], [0.82, 0.9]]),
      pts([[0.18, 0.38], [0.82, 0.38]]),
    ],
    // Low-bar
    [
      pts([[0.18, 0.1], [0.18, 0.9]]),
      pts([[0.82, 0.1], [0.82, 0.9]]),
      pts([[0.18, 0.62], [0.82, 0.62]]),
    ],
    // Wide
    [
      pts([[0.08, 0.1], [0.08, 0.9]]),
      pts([[0.92, 0.1], [0.92, 0.9]]),
      pts([[0.08, 0.5], [0.92, 0.5]]),
    ],
    // Narrow / slanted
    [
      pts([[0.28, 0.1], [0.22, 0.9]]),
      pts([[0.78, 0.1], [0.72, 0.9]]),
      pts([[0.25, 0.5], [0.75, 0.5]]),
    ],
  ],
  F: [
    // Standard: left stem, top bar, mid bar
    [
      pts([[0.24, 0.1], [0.24, 0.9]]),
      pts([[0.24, 0.1], [0.8, 0.1]]),
      pts([[0.24, 0.5], [0.66, 0.5]]),
    ],
    // Narrow
    [
      pts([[0.32, 0.1], [0.32, 0.9]]),
      pts([[0.32, 0.1], [0.74, 0.1]]),
      pts([[0.32, 0.5], [0.62, 0.5]]),
    ],
    // Wide, longer mid bar
    [
      pts([[0.14, 0.1], [0.14, 0.9]]),
      pts([[0.14, 0.1], [0.88, 0.1]]),
      pts([[0.14, 0.5], [0.76, 0.5]]),
    ],
    // High bar
    [
      pts([[0.22, 0.1], [0.22, 0.9]]),
      pts([[0.22, 0.08], [0.78, 0.08]]),
      pts([[0.22, 0.38], [0.68, 0.38]]),
    ],
    // Low bar
    [
      pts([[0.22, 0.1], [0.22, 0.9]]),
      pts([[0.22, 0.1], [0.78, 0.1]]),
      pts([[0.22, 0.62], [0.68, 0.62]]),
    ],
    // Slanted italic
    [
      pts([[0.3, 0.1], [0.2, 0.9]]),
      pts([[0.3, 0.1], [0.84, 0.1]]),
      pts([[0.27, 0.5], [0.7, 0.5]]),
    ],
  ],
  S: [
    // Classic smooth S
    [
      pts(
        curvePoints((t) => {
          const y = 0.1 + t * 0.8;
          const x =
            t < 0.5
              ? 0.78 - 0.54 * Math.sin((t / 0.5) * Math.PI * 0.5)
              : 0.24 + 0.54 * Math.sin(((t - 0.5) / 0.5) * Math.PI * 0.5);
          // Proper S curve: top-right -> top-left -> center -> bottom-right -> bottom-left
          return [
            t < 0.25
              ? 0.78 - (t / 0.25) * 0.52
              : t < 0.5
                ? 0.26 + ((t - 0.25) / 0.25) * 0.24
                : t < 0.75
                  ? 0.5 + ((t - 0.5) / 0.25) * 0.28
                  : 0.78 - ((t - 0.75) / 0.25) * 0.56,
            y,
          ];
        }, 28),
      ),
    ],
    // Classic rounded double-arc S
    [
      pts([
        ...curvePoints((t) => {
          const a = -0.35 + t * (Math.PI * 1.15);
          return [0.5 + Math.cos(a) * 0.28, 0.3 + Math.sin(-a) * 0.2];
        }, 14),
        ...curvePoints((t) => {
          const a = Math.PI * 0.65 - t * (Math.PI * 1.25);
          return [0.5 + Math.cos(a) * 0.3, 0.7 - Math.sin(a) * 0.2];
        }, 14),
      ]),
    ],
    // Tall narrow S
    [pts([[0.72, 0.16], [0.5, 0.1], [0.28, 0.22], [0.3, 0.4], [0.7, 0.58], [0.72, 0.78], [0.5, 0.9], [0.28, 0.82]])],
    // Wide S
    [pts([[0.86, 0.18], [0.5, 0.1], [0.14, 0.22], [0.2, 0.42], [0.8, 0.56], [0.86, 0.78], [0.5, 0.9], [0.14, 0.8]])],
    // Boxy / angular S
    [pts([[0.82, 0.12], [0.2, 0.12], [0.2, 0.48], [0.82, 0.48], [0.82, 0.88], [0.18, 0.88]])],
    // Slanted italic S
    [pts([[0.84, 0.16], [0.58, 0.1], [0.3, 0.24], [0.36, 0.42], [0.72, 0.58], [0.68, 0.8], [0.42, 0.9], [0.18, 0.82]])],
  ],
};

const TEMPLATE_BANK = {};
for (const [letter, variants] of Object.entries(RAW_TEMPLATES)) {
  TEMPLATE_BANK[letter] = variants
    .map((strokes) => createNormalizedGrid(strokes))
    .filter(Boolean)
    .map((g) => g.unit);
}

function cosine(a, b) {
  let dot = 0;
  for (let i = 0; i < GRID_LEN; i++) {
    dot += a[i] * b[i];
  }
  return dot;
}

function computeFeatures(raw, unit) {
  let symX = 0;
  let sym180 = 0;

  for (let y = 0; y < GRID_SIZE; y++) {
    for (let x = 0; x < GRID_SIZE; x++) {
      const idx = y * GRID_SIZE + x;
      const mx = y * GRID_SIZE + (GRID_SIZE - 1 - x);
      const r180 = (GRID_SIZE - 1 - y) * GRID_SIZE + (GRID_SIZE - 1 - x);
      symX += unit[idx] * unit[mx];
      sym180 += unit[idx] * unit[r180];
    }
  }

  let bothPillars = 0;
  const rowCount = 18; // y = 3..20
  for (let y = 3; y <= 20; y++) {
    let leftMax = 0;
    let rightMax = 0;
    for (let x = 0; x <= 7; x++) {
      const v = raw[y * GRID_SIZE + x];
      if (v > leftMax) leftMax = v;
    }
    for (let x = 16; x <= 23; x++) {
      const v = raw[y * GRID_SIZE + x];
      if (v > rightMax) rightMax = v;
    }
    if (leftMax > 0.25 && rightMax > 0.25) {
      bothPillars++;
    }
  }

  const regionMax = (x0, x1, y0, y1) => {
    let m = 0;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const v = raw[y * GRID_SIZE + x];
        if (v > m) m = v;
      }
    }
    return m;
  };

  const regionMean = (x0, x1, y0, y1) => {
    let sum = 0;
    let count = 0;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        sum += raw[y * GRID_SIZE + x];
        count++;
      }
    }
    return count > 0 ? sum / count : 0;
  };

  return {
    symX,
    sym180,
    pillarRatio: bothPillars / rowCount,
    topCenterMean: regionMean(8, 15, 1, 5),
    bottomCenterMean: regionMean(8, 15, 18, 22),
    midCenterMax: regionMax(9, 14, 8, 15),
    topLeftInner: regionMean(6, 9, 4, 8),
    topRightInner: regionMean(14, 17, 4, 8),
    bottomLeftInner: regionMean(6, 9, 15, 19),
    bottomRightInner: regionMean(14, 17, 15, 19),
  };
}

function analyzeStrokeTopology(strokes) {
  const allPts = [];
  for (const s of strokes || []) {
    if (!s?.points) continue;
    for (const p of s.points) allPts.push(p);
  }
  if (allPts.length < 4) {
    return { hasHTopology: false, mvsnPreference: null };
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of allPts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const W = Math.max(maxX - minX, 1e-4);
  const H = Math.max(maxY - minY, 1e-4);

  let leftVerticals = 0;
  let rightVerticals = 0;
  let horizontalMid = 0;

  for (const s of strokes) {
    const sPts = s?.points;
    if (!sPts || sPts.length < 2) continue;
    let sMinX = Infinity;
    let sMaxX = -Infinity;
    let sMinY = Infinity;
    let sMaxY = -Infinity;
    for (const p of sPts) {
      if (p.x < sMinX) sMinX = p.x;
      if (p.x > sMaxX) sMaxX = p.x;
      if (p.y < sMinY) sMinY = p.y;
      if (p.y > sMaxY) sMaxY = p.y;
    }
    const dx = sMaxX - sMinX;
    const dy = sMaxY - sMinY;
    const midX = ((sMinX + sMaxX) / 2 - minX) / W;
    const midY = ((sMinY + sMaxY) / 2 - minY) / H;

    if (dy >= 0.42 * H && dy > 1.5 * dx) {
      if (midX < 0.48) leftVerticals++;
      else if (midX > 0.52) rightVerticals++;
    } else if (dx >= 0.25 * W && dx > 1.45 * dy && midY >= 0.2 && midY <= 0.8) {
      horizontalMid++;
    }
  }

  const hasHTopology = horizontalMid >= 1 && leftVerticals >= 1 && rightVerticals >= 1;

  // Sequential M-path detection (top-left -> center-valley -> top-right -> bottom-right)
  let mvsnPreference = null;
  const seq = allPts.map((p) => ({
    nx: (p.x - minX) / W,
    ny: (p.y - minY) / H,
  }));

  let stage = 0; // 0: need top-left, 1: need valley, 2: need top-right, 3: need bottom-right
  let valleyY = 0;
  for (const pt of seq) {
    if (stage === 0 && pt.nx < 0.38 && pt.ny < 0.42) {
      stage = 1;
    } else if (stage === 1 && pt.nx >= 0.28 && pt.nx <= 0.72 && pt.ny > 0.34) {
      valleyY = Math.max(valleyY, pt.ny);
      stage = 2;
    } else if (stage === 2) {
      if (pt.nx >= 0.28 && pt.nx <= 0.72 && pt.ny > valleyY) {
        valleyY = pt.ny;
      } else if (pt.nx > 0.6 && pt.ny < Math.min(0.42, valleyY - 0.12)) {
        stage = 3;
      }
    } else if (stage === 3 && pt.nx > 0.58 && pt.ny > 0.62) {
      stage = 4;
      break;
    }
  }

  if (stage === 4) {
    mvsnPreference = 'M';
  }

  return { hasHTopology, mvsnPreference };
}

/**
 * Recognizes handwritten uppercase command letters ('N', 'M', 'H', 'S', 'F').
 * Returns { letter: 'N'|'M'|'H'|'S'|'F'|null, confidence: number, scores: Record<string, number> }.
 * @param {Array<{ points: Array<{ x: number, y: number }> }>} strokes
 */
export function recognizeCommandLetter(strokes) {
  const norm = createNormalizedGrid(strokes);
  if (!norm) {
    return { letter: null, confidence: 0, scores: {} };
  }

  const topo = analyzeStrokeTopology(strokes);
  if (topo.hasHTopology) {
    return {
      letter: 'H',
      confidence: 0.96,
      scores: { N: 0.4, M: 0.4, H: 0.96, S: 0.2 },
    };
  }

  const { raw, unit } = norm;
  const f = computeFeatures(raw, unit);

  // Reject closed loops like 'O' (strong top-center + bottom-center + both pillars, weak mid-center)
  const looksLikeClosedLoop =
    f.topCenterMean > 0.35 &&
    f.bottomCenterMean > 0.35 &&
    f.pillarRatio > 0.55 &&
    f.midCenterMax < 0.35;
  if (looksLikeClosedLoop) {
    return { letter: null, confidence: 0, scores: {} };
  }

  const scores = {};
  for (const [letter, templates] of Object.entries(TEMPLATE_BANK)) {
    let best = 0;
    for (const tmpl of templates) {
      const sim = cosine(unit, tmpl);
      if (sim > best) best = sim;
    }

    let adjusted = best;

    if (letter === 'M') {
      const topInner = (f.topLeftInner + f.topRightInner) / 2;
      const bottomInner = (f.bottomLeftInner + f.bottomRightInner) / 2;
      adjusted += Math.max(0, f.symX - 0.7) * 0.08;
      adjusted -= Math.max(0, f.sym180 - 0.7) * 0.1;
      adjusted += Math.max(0, topInner - bottomInner) * 0.08;
      if (topo.mvsnPreference === 'M') adjusted += 0.1;
      if (f.bottomCenterMean > 0.42) adjusted -= 0.12;
    } else if (letter === 'N') {
      const diagMain = (f.topLeftInner + f.bottomRightInner) / 2;
      const diagAnti = (f.topRightInner + f.bottomLeftInner) / 2;
      adjusted += Math.max(0, f.sym180 - 0.65) * 0.06;
      adjusted += Math.max(0, diagMain - diagAnti) * 0.12;
      if (topo.mvsnPreference === 'M') adjusted -= 0.08;
      if (f.symX > 0.92) adjusted -= 0.06;
    } else if (letter === 'H') {
      const diagMain = (f.topLeftInner + f.bottomRightInner) / 2;
      const diagAnti = (f.topRightInner + f.bottomLeftInner) / 2;
      adjusted += Math.max(0, f.symX - 0.7) * 0.06;
      adjusted -= Math.max(0, Math.abs(diagMain - diagAnti) - 0.12) * 0.25;
      if (f.topCenterMean > 0.38 || f.bottomCenterMean > 0.38) {
        adjusted -= 0.12;
      }
    } else if (letter === 'F') {
      const rightCol = (f.topRightInner + f.bottomRightInner) / 2;
      adjusted += Math.max(0, 0.5 - f.pillarRatio) * 0.1;
      adjusted -= Math.max(0, f.pillarRatio - 0.45) * 0.24;
      adjusted += Math.max(0, 0.2 - rightCol) * 0.28;
      if (f.bottomCenterMean > 0.3) adjusted -= 0.08;
    } else if (letter === 'S') {
      adjusted += Math.max(0, 0.4 - f.pillarRatio) * 0.08;
      if (f.topCenterMean > 0.3 && f.bottomCenterMean > 0.3 && f.midCenterMax > 0.4) {
        adjusted += 0.06;
      }
      if (f.pillarRatio > 0.72) {
        adjusted -= 0.1;
      }
    }

    scores[letter] = Number(adjusted.toFixed(4));
  }

  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const [bestLetter, bestScore] = ranked[0];
  const secondScore = ranked[1]?.[1] ?? 0;
  const margin = bestScore - secondScore;

  if (bestScore >= 0.56 && (margin >= 0.025 || bestScore >= 0.72)) {
    return { letter: bestLetter, confidence: bestScore, scores };
  }

  return { letter: null, confidence: bestScore, scores };
}

/**
 * Combines Apple Vision OCR candidates with stroke-topology heuristics and fallback recognizer.
 * @param {Array<{ text: string, confidence: number }>} visionCandidates
 * @param {Array<{ points: Array<{ x: number, y: number }> }>} strokes
 */
export function resolveCommandRecognition(visionCandidates, strokes) {
  const topo = analyzeStrokeTopology(strokes);
  if (topo.hasHTopology) {
    return { letter: 'H', confidence: 0.98, source: 'topology' };
  }

  const mapped = [];
  for (const cand of visionCandidates || []) {
    const raw = String(cand?.text || '').trim();
    const conf = Number(cand?.confidence ?? 0);
    if (!raw || conf < 0.25) continue;

    const upper = raw
      .replaceAll('\u0410', 'A')
      .replaceAll('\u041d', 'H')
      .replaceAll('\u041c', 'M')
      .replaceAll('\u0405', 'S')
      .toUpperCase();
    const cleaned = upper.length >= 2 && upper.startsWith('A') ? upper.slice(1) : upper;
    let letter = null;
    if (cleaned === 'N' || cleaned === 'M' || cleaned === 'H' || cleaned === 'S' || cleaned === 'F') {
      letter = cleaned;
    } else if (cleaned === '5') {
      letter = 'S';
    } else if ((raw === '#' || cleaned === 'II' || raw === '|-|' || cleaned === 'H.') && topo.hasHTopology) {
      letter = 'H';
    }

    if (letter) {
      mapped.push({ letter, confidence: conf });
    }
  }

  if (mapped.length > 0) {
    const top = mapped[0];
    const hasM = mapped.find((c) => c.letter === 'M');
    const hasN = mapped.find((c) => c.letter === 'N');
    if (
      (top.letter === 'M' || top.letter === 'N') &&
      hasM &&
      hasN &&
      Math.abs(hasM.confidence - hasN.confidence) < 0.2 &&
      topo.mvsnPreference
    ) {
      return {
        letter: topo.mvsnPreference,
        confidence: Math.max(hasM.confidence, hasN.confidence),
        source: 'vision+topology',
      };
    }

    return { letter: top.letter, confidence: top.confidence, source: 'vision' };
  }

  const fallback = recognizeCommandLetter(strokes);
  return { ...fallback, source: 'fallback' };
}
