import { TripleTapDetector } from '/gestures.js';
import { recognizeCommandLetter, resolveCommandRecognition } from '/recognizer.js';
import { sound } from '/sound.js';

const PAPER_BG = '#FBFAF7';
const INK_COLOR = '#141416';
const CMD_COLOR = '#2563EB';
const BASE_WIDTH = 1.3;
const RM_PORTRAIT_W = 1404;
const RM_PORTRAIT_H = 1872;
const DEFAULT_ZOOM_ENABLED = true;
const DEFAULT_ZOOM_LEVEL = 1.8;
const MIN_ZOOM_LEVEL = 1.2;
const MAX_ZOOM_LEVEL = 3.0;
const ZOOM_IDLE_OUT_MS = 1800;
const ZOOM_DEADZONE_FRAC = 0.14;
const ZOOM_ENGAGE_DIST = 0.005;
const ZOOM_ENGAGE_HOLD_MS = 120;
const ZOOM_IN_TAU_S = 0.13;
const ZOOM_OUT_TAU_S = 0.21;
const ZOOM_PAN_TAU_S = 0.11;

const pillBar = document.getElementById('pillBar');
const statusBtn = document.getElementById('statusBtn');
const statusDot = document.getElementById('statusDot');
const undoBtn = document.getElementById('undoBtn');
const clearBtn = document.getElementById('clearBtn');
const saveHistoryBtn = document.getElementById('saveHistoryBtn');
const historyBtn = document.getElementById('historyBtn');
const hideBtn = document.getElementById('hideBtn');
const sendBtn = document.getElementById('sendBtn');
const settingsBtn = document.getElementById('settingsBtn');
const soundBtn = document.getElementById('soundBtn');

const inkCanvas = document.getElementById('inkCanvas');
const commandCanvas = document.getElementById('commandCanvas');
const cursorCanvas = document.getElementById('cursorCanvas');
const emptyHint = document.getElementById('emptyHint');
const commandBanner = document.getElementById('commandBanner');
const commandTimerBar = document.getElementById('commandTimerBar');
const toastEl = document.getElementById('toast');
const pageWipe = document.getElementById('pageWipe');
const saveBadge = document.getElementById('saveBadge');
const zoomBadge = document.getElementById('zoomBadge');

const connectionChip = document.getElementById('connectionChip');
const connectionChipBtn = document.getElementById('connectionChipBtn');
const connectionText = document.getElementById('connectionText');

const historyModal = document.getElementById('historyModal');
const closeHistoryBtn = document.getElementById('closeHistoryBtn');
const historyGrid = document.getElementById('historyGrid');
const historyEmpty = document.getElementById('historyEmpty');
const historyMeta = document.getElementById('historyMeta');

const connectModal = document.getElementById('connectModal');
const closeModalBtn = document.getElementById('closeModalBtn');
const connectForm = document.getElementById('connectForm');
const hostInput = document.getElementById('hostInput');
const userInput = document.getElementById('userInput');
const passwordInput = document.getElementById('passwordInput');
const passwordToggle = document.getElementById('passwordToggle');
const rememberInput = document.getElementById('rememberInput');
const submitConnectBtn = document.getElementById('submitConnectBtn');
const modalError = document.getElementById('modalError');

const settingsModal = document.getElementById('settingsModal');
const closeSettingsBtn = document.getElementById('closeSettingsBtn');
const settingsForm = document.getElementById('settingsForm');
const zoomEnabledInput = document.getElementById('zoomEnabledInput');
const zoomLevelField = document.getElementById('zoomLevelField');
const zoomLevelInput = document.getElementById('zoomLevelInput');
const zoomLevelValue = document.getElementById('zoomLevelValue');
const agentList = document.getElementById('agentList');
const promptInput = document.getElementById('promptInput');
const saveSettingsBtn = document.getElementById('saveSettingsBtn');

const confirmModal = document.getElementById('confirmModal');
const confirmTitle = document.getElementById('confirmTitle');
const confirmText = document.getElementById('confirmText');
const confirmCloseBtn = document.getElementById('confirmCloseBtn');
const confirmCancelBtn = document.getElementById('confirmCancelBtn');
const confirmDeleteBtn = document.getElementById('confirmDeleteBtn');

const fixWindow = document.getElementById('fixWindow');
const fixCanvas = document.getElementById('fixCanvas');
const fixHint = document.getElementById('fixHint');
const fixCloseBtn = document.getElementById('fixCloseBtn');

function isModalOpen() {
  return !connectModal.hidden || !historyModal.hidden || !settingsModal.hidden || !confirmModal.hidden;
}

function updateEmptyHint() {
  const hasInk = state.strokes.length > 0 || state.activeStroke !== null;
  const hide = hasInk || isModalOpen() || commandState.active || fixState.active;
  emptyHint?.classList.toggle('is-hidden', hide);
  document.body.classList.toggle('has-modal', isModalOpen());
}

const tripleTap = new TripleTapDetector();

const state = {
  connectionStatus: 'disconnected',
  strokes: [],
  undoStack: [],
  activeStroke: null,
  lastDrawnIndex: 0,
  cursor: null,
  currentHistoryId: null,
  sheetW: window.innerWidth || 300,
  sheetH: window.innerHeight || 400,
  dpr: window.devicePixelRatio || 1,
  userDismissedModal: false,
  hasSeenInitialStatus: false,
};

const commandState = {
  active: false,
  strokes: [],
  activeStroke: null,
  lastDrawnIndex: 0,
  idleTimer: null,
  submitTimer: null,
};

const fixState = {
  active: false,
  native: false,
  x: 0,
  y: 0,
  w: 0,
  h: 0,
  lastPenX: 0,
  lastPenY: 0,
  hasLastPen: false,
  wasTouching: false,
  lastTapTime: 0,
};

const zoomSettings = {
  enabled: DEFAULT_ZOOM_ENABLED,
  level: DEFAULT_ZOOM_LEVEL,
};

let loadedAgentId = null;
const strokeBoundsCache = new WeakMap();
const reducedMotionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');

const camera = {
  scale: 1,
  targetScale: 1,
  focusX: 0.5,
  focusY: 0.5,
  targetX: 0.5,
  targetY: 0.5,
  engaged: false,
  rafId: null,
  lastFrameAt: 0,
  idleTimer: null,
  strokeStartAt: 0,
  strokeTravel: 0,
};

let ws = null;
let toastTimer = null;
let toastHideTimer = null;
let saveBadgeTimer = null;
let fixWindowCloseTimer = null;
let visionReqSeq = 0;
const pendingVisionReqs = new Map();

const CREDENTIALS_KEY = 'remarkable.credentials';
let autoConnectAttempted = false;

function loadRememberedCredentials() {
  try {
    const raw = localStorage.getItem(CREDENTIALS_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (data && typeof data.password === 'string' && data.password.length > 0) {
      return {
        host: typeof data.host === 'string' ? data.host : '',
        username: typeof data.username === 'string' ? data.username : '',
        password: data.password,
      };
    }
  } catch {}
  return null;
}

function saveRememberedCredentials() {
  try {
    if (rememberInput.checked && passwordInput.value) {
      localStorage.setItem(
        CREDENTIALS_KEY,
        JSON.stringify({
          host: hostInput.value.trim(),
          username: userInput.value.trim(),
          password: passwordInput.value,
        }),
      );
    } else {
      localStorage.removeItem(CREDENTIALS_KEY);
    }
  } catch {}
}

const rememberedCredentials = loadRememberedCredentials();
if (rememberedCredentials) {
  if (rememberedCredentials.host) hostInput.value = rememberedCredentials.host;
  if (rememberedCredentials.username) userInput.value = rememberedCredentials.username;
  passwordInput.value = rememberedCredentials.password;
  rememberInput.checked = true;
}

function sendConnect(host, username, password) {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    openConnectModal('No connection to the local server');
    return false;
  }
  modalError.hidden = true;
  ws.send(JSON.stringify({ type: 'connect', host, username, password }));
  return true;
}

window.__onVisionRecognize = (reqId, candidates) => {
  const resolver = pendingVisionReqs.get(reqId);
  if (resolver) {
    pendingVisionReqs.delete(reqId);
    resolver(Array.isArray(candidates) ? candidates : []);
  }
};

function recognizeWithVision(strokes) {
  const handler = window.webkit?.messageHandlers?.hud;
  if (!handler) {
    return Promise.resolve([]);
  }
  const reqId = ++visionReqSeq;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingVisionReqs.delete(reqId);
      resolve([]);
    }, 450);

    pendingVisionReqs.set(reqId, (candidates) => {
      clearTimeout(timer);
      resolve(candidates);
    });

    try {
      handler.postMessage({
        action: 'recognize',
        reqId,
        strokes: strokes.map((s) => (s.points || []).map((p) => [p.x, p.y])),
      });
    } catch {
      clearTimeout(timer);
      pendingVisionReqs.delete(reqId);
      resolve([]);
    }
  });
}

function notifyHud(action, payload = {}) {
  try {
    window.webkit?.messageHandlers?.hud?.postMessage({ action, ...payload });
  } catch {}
}

function hasNativeHud() {
  try {
    return Boolean(window.webkit?.messageHandlers?.hud?.postMessage);
  } catch {
    return false;
  }
}

function showToast(message, type = 'info', { silent = false } = {}) {
  toastEl.textContent = message;
  toastEl.dataset.type = type;
  toastEl.hidden = false;
  toastEl.classList.remove('is-shown');
  void toastEl.offsetWidth;
  toastEl.classList.add('is-shown');
  clearTimeout(toastTimer);
  clearTimeout(toastHideTimer);
  toastTimer = setTimeout(hideToast, 2600);
  if (!silent) {
    if (type === 'error') {
      sound.play('error');
    } else if (type === 'success') {
      sound.play('success');
    }
  }
}

function hideToast() {
  toastEl.classList.remove('is-shown');
  clearTimeout(toastHideTimer);
  toastHideTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 220);
}

function playPageWipe() {
  pageWipe.classList.remove('is-active');
  void pageWipe.offsetWidth;
  pageWipe.classList.add('is-active');
}

function flashSaved() {
  saveBadge.classList.add('is-shown');
  clearTimeout(saveBadgeTimer);
  saveBadgeTimer = setTimeout(() => {
    saveBadge.classList.remove('is-shown');
  }, 1600);
}

function pulseButton(button) {
  button.classList.remove('is-success');
  void button.offsetWidth;
  button.classList.add('is-success');
  setTimeout(() => button.classList.remove('is-success'), 720);
}

const overlayCloseTimers = new WeakMap();
const OVERLAY_CLOSE_MS = 180;

function openOverlay(element) {
  const pending = overlayCloseTimers.get(element);
  if (pending) {
    clearTimeout(pending);
    overlayCloseTimers.delete(element);
  }
  disengageZoom();
  hideBarForPen();
  hideToast();
  element.classList.remove('is-closing');
  element.hidden = false;
  updateEmptyHint();
  updateZoomBadge();
  sound.play('open');
}

function closeOverlay(element, { silent = false } = {}) {
  if (element.hidden) return;
  element.classList.add('is-closing');
  updateEmptyHint();
  updateZoomBadge();
  if (!silent) {
    sound.play('close');
  }
  const timer = setTimeout(() => {
    element.hidden = true;
    element.classList.remove('is-closing');
    overlayCloseTimers.delete(element);
    updateEmptyHint();
    updateZoomBadge();
  }, OVERLAY_CLOSE_MS);
  overlayCloseTimers.set(element, timer);
}

function isTypingTarget(element) {
  return Boolean(
    element &&
      (element.tagName === 'INPUT' || element.tagName === 'TEXTAREA' || element.isContentEditable),
  );
}

for (const eventName of ['pointerdown', 'keydown']) {
  window.addEventListener(eventName, () => sound.unlock(), { once: true, capture: true });
}

const SILENT_CLICK_IDS = new Set([
  'undoBtn',
  'clearBtn',
  'saveHistoryBtn',
  'sendBtn',
  'historyBtn',
  'settingsBtn',
  'hideBtn',
  'soundBtn',
  'closeHistoryBtn',
  'closeSettingsBtn',
  'closeModalBtn',
  'confirmCloseBtn',
  'confirmCancelBtn',
  'confirmDeleteBtn',
  'saveSettingsBtn',
]);
let lastToggleSoundAt = 0;

document.addEventListener(
  'click',
  (event) => {
    const target =
      event.target instanceof Element
        ? event.target.closest('button, .history-card, .agent-option, #rememberInput, #zoomEnabledInput')
        : null;
    if (!target || target.disabled) return;
    if (SILENT_CLICK_IDS.has(target.id)) return;
    if (
      target.classList.contains('history-card') ||
      target.classList.contains('history-delete') ||
      target.classList.contains('history-send')
    ) {
      return;
    }
    if (target.classList.contains('agent-option')) {
      if (target.classList.contains('is-unavailable')) return;
      const now = performance.now();
      if (now - lastToggleSoundAt > 40) {
        lastToggleSoundAt = now;
        sound.play('toggle');
      }
      return;
    }
    if (target.id === 'passwordToggle' || target.id === 'rememberInput' || target.id === 'zoomEnabledInput') {
      const now = performance.now();
      if (now - lastToggleSoundAt > 40) {
        lastToggleSoundAt = now;
        sound.play('toggle');
      }
      return;
    }
    sound.play('tap');
  },
  true,
);

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function normalizeZoomLevel(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_ZOOM_LEVEL;
  const clamped = clamp(num, MIN_ZOOM_LEVEL, MAX_ZOOM_LEVEL);
  return Math.round(clamped * 10) / 10;
}

function getClampedCamera() {
  const scale = Math.max(1, camera.scale);
  const half = 0.5 / scale;
  return {
    scale,
    cx: clamp(camera.focusX, half, 1 - half),
    cy: clamp(camera.focusY, half, 1 - half),
  };
}

function applyCameraTransform(ctx) {
  const { scale, cx, cy } = getClampedCamera();
  const tx = state.sheetW / 2 - cx * state.sheetW * scale;
  const ty = state.sheetH / 2 - cy * state.sheetH * scale;
  ctx.setTransform(state.dpr * scale, 0, 0, state.dpr * scale, state.dpr * tx, state.dpr * ty);
}

function paperToScreenXY(nx, ny) {
  const { scale, cx, cy } = getClampedCamera();
  const tx = state.sheetW / 2 - cx * state.sheetW * scale;
  const ty = state.sheetH / 2 - cy * state.sheetH * scale;
  return {
    x: nx * state.sheetW * scale + tx,
    y: ny * state.sheetH * scale + ty,
  };
}

function getStrokeBounds(stroke) {
  let cached = strokeBoundsCache.get(stroke);
  if (cached && cached.len === stroke.points.length) {
    return cached;
  }
  const pts = stroke.points;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const pt of pts) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }
  cached = { len: pts.length, minX, maxX, minY, maxY };
  strokeBoundsCache.set(stroke, cached);
  return cached;
}

function updateZoomBadge() {
  if (!zoomBadge) return;
  const show =
    zoomSettings.enabled &&
    (camera.engaged || camera.scale > 1.04) &&
    !isModalOpen() &&
    !commandState.active &&
    !fixState.active;
  zoomBadge.textContent = `${zoomSettings.level.toFixed(1)}×`;
  zoomBadge.classList.toggle('is-shown', show);
}

function stopCameraAnimation() {
  if (camera.rafId !== null) {
    cancelAnimationFrame(camera.rafId);
    camera.rafId = null;
  }
  camera.lastFrameAt = 0;
}

function stepCamera(now) {
  camera.rafId = null;
  const dt = camera.lastFrameAt ? Math.min(0.05, Math.max(0.001, (now - camera.lastFrameAt) / 1000)) : 1 / 60;
  camera.lastFrameAt = now;

  if (reducedMotionQuery?.matches) {
    camera.scale = camera.targetScale;
    camera.focusX = camera.targetX;
    camera.focusY = camera.targetY;
  } else {
    const scaleTau = camera.targetScale >= camera.scale ? ZOOM_IN_TAU_S : ZOOM_OUT_TAU_S;
    const scaleAlpha = 1 - Math.exp(-dt / scaleTau);
    const panAlpha = 1 - Math.exp(-dt / ZOOM_PAN_TAU_S);
    camera.scale += (camera.targetScale - camera.scale) * scaleAlpha;
    camera.focusX += (camera.targetX - camera.focusX) * panAlpha;
    camera.focusY += (camera.targetY - camera.focusY) * panAlpha;
  }

  const scaleDone = Math.abs(camera.targetScale - camera.scale) < 0.001;
  const panDone =
    !camera.engaged ||
    (Math.abs(camera.targetX - camera.focusX) < 0.0004 && Math.abs(camera.targetY - camera.focusY) < 0.0004);

  if (scaleDone && panDone) {
    camera.scale = camera.targetScale;
    if (!camera.engaged && camera.targetScale === 1) {
      camera.focusX = 0.5;
      camera.focusY = 0.5;
      camera.targetX = 0.5;
      camera.targetY = 0.5;
    } else {
      camera.focusX = camera.targetX;
      camera.focusY = camera.targetY;
    }
  }

  redrawAllStrokes();
  drawCursor();
  updateZoomBadge();

  if (!(scaleDone && panDone)) {
    camera.rafId = requestAnimationFrame(stepCamera);
  } else {
    camera.lastFrameAt = 0;
  }
}

function startCameraAnimation() {
  if (camera.rafId !== null) return;
  camera.lastFrameAt = 0;
  camera.rafId = requestAnimationFrame(stepCamera);
}

function updateZoomTargetForPoint(nx, ny, { forceCenter = false } = {}) {
  const z = Math.max(1, zoomSettings.level);
  const half = 0.5 / z;
  const px = clamp(nx, 0, 1);
  const py = clamp(ny, 0, 1);

  if (forceCenter) {
    camera.targetX = clamp(px, half, 1 - half);
    camera.targetY = clamp(py, half, 1 - half);
  } else {
    const dead = ZOOM_DEADZONE_FRAC / z;
    let tx = camera.targetX;
    let ty = camera.targetY;
    if (px - tx > dead) tx = px - dead;
    else if (px - tx < -dead) tx = px + dead;
    if (py - ty > dead) ty = py - dead;
    else if (py - ty < -dead) ty = py + dead;
    camera.targetX = clamp(tx, half, 1 - half);
    camera.targetY = clamp(ty, half, 1 - half);
  }

  if (camera.scale <= 1.005) {
    camera.focusX = camera.targetX;
    camera.focusY = camera.targetY;
  }
}

function engageZoomAt(nx, ny, { forceCenter = false } = {}) {
  if (!zoomSettings.enabled || zoomSettings.level <= 1) return;
  if (isModalOpen() || commandState.active || fixState.active || uiTouch.active) return;

  clearTimeout(camera.idleTimer);
  camera.idleTimer = null;

  const wasEngaged = camera.engaged;
  camera.engaged = true;
  camera.targetScale = zoomSettings.level;
  updateZoomTargetForPoint(nx, ny, { forceCenter: forceCenter || !wasEngaged });
  updateZoomBadge();
  startCameraAnimation();
}

function scheduleZoomOut(delayMs = ZOOM_IDLE_OUT_MS) {
  clearTimeout(camera.idleTimer);
  camera.idleTimer = setTimeout(() => {
    camera.idleTimer = null;
    disengageZoom();
  }, delayMs);
}

function disengageZoom({ immediate = false } = {}) {
  clearTimeout(camera.idleTimer);
  camera.idleTimer = null;
  camera.engaged = false;
  camera.targetScale = 1;
  camera.targetX = camera.focusX;
  camera.targetY = camera.focusY;

  if (immediate) {
    stopCameraAnimation();
    camera.scale = 1;
    camera.focusX = 0.5;
    camera.focusY = 0.5;
    camera.targetX = 0.5;
    camera.targetY = 0.5;
    redrawAllStrokes();
    drawCursor();
    updateZoomBadge();
    return;
  }

  updateZoomBadge();
  if (Math.abs(camera.scale - 1) > 0.001) {
    startCameraAnimation();
  } else {
    camera.scale = 1;
    camera.focusX = 0.5;
    camera.focusY = 0.5;
    camera.targetX = 0.5;
    camera.targetY = 0.5;
    drawCursor();
  }
}

function toCanvasXY(nx, ny, width = state.sheetW, height = state.sheetH) {
  return {
    x: nx * width,
    y: ny * height,
  };
}

function strokeWidthForPoint(pressure, tool, isCommand = false) {
  if (isCommand) {
    return 2.4;
  }
  if (tool === 'eraser') {
    return 14;
  }
  const p = Math.max(0, Math.min(1, pressure ?? 0.5));
  // Pluma/boli: grosor casi constante, la presión solo lo afina un poco.
  return BASE_WIDTH * (0.94 + 0.14 * p);
}

function resizePaper() {
  state.sheetW = Math.max(120, window.innerWidth);
  state.sheetH = Math.max(160, window.innerHeight);
  state.dpr = window.devicePixelRatio || 1;

  for (const canvas of [inkCanvas, commandCanvas, cursorCanvas]) {
    canvas.width = Math.round(state.sheetW * state.dpr);
    canvas.height = Math.round(state.sheetH * state.dpr);
  }

  redrawAllStrokes();
  redrawCommandStrokes();
  drawCursor();
}

function drawStrokeSegment(
  ctx,
  stroke,
  fromIndex,
  toIndex,
  width = state.sheetW,
  height = state.sheetH,
  { colorOverride = null, isCommand = false } = {},
) {
  const pts = stroke.points;
  if (pts.length === 0) return;

  ctx.save();
  if (!isCommand && stroke.tool === 'eraser') {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = '#000';
    ctx.fillStyle = '#000';
  } else {
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = colorOverride || INK_COLOR;
    ctx.fillStyle = colorOverride || INK_COLOR;
  }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const scaleFactor = width / 360;

  if (pts.length === 1) {
    const p0 = pts[0];
    const c0 = toCanvasXY(p0.x, p0.y, width, height);
    const w0 = strokeWidthForPoint(p0.p, stroke.tool, isCommand) * scaleFactor;
    ctx.beginPath();
    ctx.arc(c0.x, c0.y, w0 / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  const start = Math.max(1, fromIndex);
  const end = Math.min(pts.length - 1, toIndex);

  for (let i = start; i <= end; i++) {
    const pPrev = pts[i - 1];
    const pCurr = pts[i];
    const cPrev = toCanvasXY(pPrev.x, pPrev.y, width, height);
    const cCurr = toCanvasXY(pCurr.x, pCurr.y, width, height);

    let x0 = cPrev.x;
    let y0 = cPrev.y;
    const cx = cPrev.x;
    const cy = cPrev.y;
    let x1 = (cPrev.x + cCurr.x) / 2;
    let y1 = (cPrev.y + cCurr.y) / 2;

    if (i >= 2) {
      const pPrev2 = pts[i - 2];
      const cPrev2 = toCanvasXY(pPrev2.x, pPrev2.y, width, height);
      x0 = (cPrev2.x + cPrev.x) / 2;
      y0 = (cPrev2.y + cPrev.y) / 2;
    }

    if (i === pts.length - 1) {
      x1 = cCurr.x;
      y1 = cCurr.y;
    }

    ctx.lineWidth = strokeWidthForPoint((pPrev.p + pCurr.p) / 2, stroke.tool, isCommand) * scaleFactor;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cx, cy, x1, y1);
    ctx.stroke();
  }

  ctx.restore();
}

function redrawAllStrokes() {
  const ctx = inkCanvas.getContext('2d');
  ctx.save();
  ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
  ctx.clearRect(0, 0, state.sheetW, state.sheetH);
  applyCameraTransform(ctx);

  const { scale, cx, cy } = getClampedCamera();
  const cull = scale > 1.02;
  const half = 0.5 / scale;
  const pad = 0.04;
  const viewMinX = cx - half - pad;
  const viewMaxX = cx + half + pad;
  const viewMinY = cy - half - pad;
  const viewMaxY = cy + half + pad;

  for (const stroke of state.strokes) {
    if (cull && stroke.points.length > 0) {
      const b = getStrokeBounds(stroke);
      if (b.maxX < viewMinX || b.minX > viewMaxX || b.maxY < viewMinY || b.minY > viewMaxY) {
        continue;
      }
    }
    drawStrokeSegment(ctx, stroke, 1, stroke.points.length - 1);
  }
  if (state.activeStroke) {
    drawStrokeSegment(ctx, state.activeStroke, 1, state.activeStroke.points.length - 1);
  }
  ctx.restore();
}

function redrawCommandStrokes() {
  const ctx = commandCanvas.getContext('2d');
  ctx.save();
  ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
  ctx.clearRect(0, 0, state.sheetW, state.sheetH);

  for (const stroke of commandState.strokes) {
    drawStrokeSegment(ctx, stroke, 1, stroke.points.length - 1, state.sheetW, state.sheetH, {
      colorOverride: CMD_COLOR,
      isCommand: true,
    });
  }
  if (commandState.activeStroke) {
    drawStrokeSegment(
      ctx,
      commandState.activeStroke,
      1,
      commandState.activeStroke.points.length - 1,
      state.sheetW,
      state.sheetH,
      { colorOverride: CMD_COLOR, isCommand: true },
    );
  }
  ctx.restore();
}

function drawCursor() {
  const ctx = cursorCanvas.getContext('2d');
  ctx.save();
  ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
  ctx.clearRect(0, 0, state.sheetW, state.sheetH);

  if (!state.cursor || !state.cursor.inRange) {
    ctx.restore();
    return;
  }

  const uiMode = isModalOpen() || uiTouch.active || pillBar.classList.contains('is-pen-open');
  const screenMode = uiMode || commandState.active || fixState.active;
  const pt = screenMode ? toCanvasXY(state.cursor.x, state.cursor.y) : paperToScreenXY(state.cursor.x, state.cursor.y);
  const scaleFactor = state.sheetW / 360;

  if (uiMode && !commandState.active) {
    const r = state.cursor.touching ? 3.5 : 4.5;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.fillStyle = state.cursor.touching ? CMD_COLOR : 'rgba(37, 99, 235, 0.55)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (!commandState.active && state.cursor.tool === 'eraser') {
    const camScale = screenMode ? 1 : getClampedCamera().scale;
    const r = (strokeWidthForPoint(0.5, 'eraser') * scaleFactor * camScale) / 2;
    ctx.strokeStyle = 'rgba(20, 20, 22, 0.55)';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    const color = commandState.active ? CMD_COLOR : INK_COLOR;
    const r = state.cursor.touching ? 1.8 : 3.2;
    ctx.strokeStyle = state.cursor.touching ? color : 'rgba(20, 20, 22, 0.4)';
    ctx.fillStyle = state.cursor.touching ? color : 'rgba(20, 20, 22, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

function updateActionButtons() {
  undoBtn.disabled = state.undoStack.length === 0;
  clearBtn.disabled = state.strokes.length === 0 && !state.activeStroke;
  updateEmptyHint();
}

function renderCompositePngDataUrl() {
  const out = document.createElement('canvas');
  out.width = RM_PORTRAIT_W;
  out.height = RM_PORTRAIT_H;

  const ctx = out.getContext('2d');
  ctx.fillStyle = PAPER_BG;
  ctx.fillRect(0, 0, RM_PORTRAIT_W, RM_PORTRAIT_H);

  const inkLayer = document.createElement('canvas');
  inkLayer.width = RM_PORTRAIT_W;
  inkLayer.height = RM_PORTRAIT_H;
  const inkCtx = inkLayer.getContext('2d');
  for (const stroke of state.strokes) {
    drawStrokeSegment(inkCtx, stroke, 1, stroke.points.length - 1, RM_PORTRAIT_W, RM_PORTRAIT_H);
  }
  ctx.drawImage(inkLayer, 0, 0);

  return out.toDataURL('image/png');
}

async function saveCurrentToHistory({ asNew = false } = {}) {
  if (state.activeStroke) {
    finalizeActiveStroke({ skipTripleTap: true });
  }
  clearTimeout(historySaveTimer);
  if (state.strokes.length === 0) {
    return { saved: false, empty: true };
  }

  const targetId = asNew ? null : state.currentHistoryId;
  const res = await fetch(targetId ? `/api/history/${encodeURIComponent(targetId)}` : '/api/history', {
    method: targetId ? 'PUT' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      pngDataUrl: renderCompositePngDataUrl(),
      strokes: state.strokes,
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Could not save to history');
  }
  state.currentHistoryId = data.item?.id || targetId || null;
  return { saved: true, item: data.item };
}

let historySaveTimer = null;
let historySaveChain = Promise.resolve();

function scheduleHistoryAutosave() {
  if (!state.currentHistoryId) return;
  clearTimeout(historySaveTimer);
  historySaveTimer = setTimeout(() => {
    queueHistoryAutosave();
  }, 600);
}

function queueHistoryAutosave() {
  const id = state.currentHistoryId;
  if (!id) return;
  historySaveChain = historySaveChain
    .then(async () => {
      if (state.currentHistoryId !== id) return;
      const res = await fetch(`/api/history/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pngDataUrl: renderCompositePngDataUrl(),
          strokes: state.strokes,
        }),
      });
      if (!res.ok) throw new Error('Could not autosave');
      flashSaved();
    })
    .catch((err) => {
      showToast(`Save error: ${err.message}`, 'error');
    });
}

function formatHistoryDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (sameDay) return `${hh}:${mm}`;
  const dd = String(d.getDate()).padStart(2, '0');
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mo} ${hh}:${mm}`;
}

function sizeHistoryGrid() {
  // El CSS usa auto-fill con miniaturas pequeñas; no fijamos columnas por JS.
}

async function refreshHistoryList() {
  try {
    const res = await fetch('/api/history');
    const data = await res.json();
    const items = Array.isArray(data.items) ? data.items : [];
    historyGrid.innerHTML = '';
    historyMeta.textContent = items.length === 0 ? 'No notes yet' : `${items.length} note${items.length === 1 ? '' : 's'}`;

    if (items.length === 0) {
      historyEmpty.hidden = false;
      return;
    }

    historyEmpty.hidden = true;
    let cardIndex = 0;
    for (const item of items) {
      const card = document.createElement('div');
      card.className = 'history-card';
      card.classList.toggle('is-current', item.id === state.currentHistoryId);
      card.style.animationDelay = `${Math.min(cardIndex, 12) * 24}ms`;
      cardIndex += 1;
      card.setAttribute('role', 'button');
      card.setAttribute('aria-label', `Open note from ${formatHistoryDate(item.createdAt) || 'history'}`);
      card.tabIndex = 0;

      const img = document.createElement('img');
      img.className = 'history-thumb';
      img.src = `${item.imageUrl}?v=${Date.now()}`;
      img.alt = 'Saved note';
      img.loading = 'lazy';

      const meta = document.createElement('div');
      meta.className = 'history-meta';
      const timeSpan = document.createElement('span');
      timeSpan.className = 'history-time';
      timeSpan.textContent = formatHistoryDate(item.createdAt) || 'Saved';
      const strokesSpan = document.createElement('span');
      strokesSpan.className = 'history-strokes';
      const count = item.strokeCount ?? 0;
      strokesSpan.textContent = `${count} ${count === 1 ? 'stroke' : 'strokes'}`;
      meta.append(timeSpan, strokesSpan);

      const delBtn = document.createElement('button');
      delBtn.className = 'history-delete';
      delBtn.type = 'button';
      delBtn.title = 'Delete';
      delBtn.setAttribute('aria-label', 'Delete note');
      delBtn.textContent = '×';
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openConfirm({
          title: 'Delete note',
          text: 'This removes the note from history. You cannot undo this.',
          confirmLabel: 'Delete',
          onConfirm: async () => {
            card.classList.add('is-deleting');
            await Promise.all([
              fetch(`/api/history/${encodeURIComponent(item.id)}`, { method: 'DELETE' }),
              new Promise((r) => setTimeout(r, 180)),
            ]);
            if (state.currentHistoryId === item.id) {
              state.currentHistoryId = null;
            }
            await refreshHistoryList();
            sound.play('delete');
            showToast('Note deleted');
          },
        });
      });

      const sendItemBtn = document.createElement('button');
      sendItemBtn.className = 'history-send';
      sendItemBtn.type = 'button';
      sendItemBtn.title = 'Send to agent';
      sendItemBtn.setAttribute('aria-label', 'Send to agent');
      sendItemBtn.innerHTML =
        '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2 7.2 8.8"/><path d="M14 2 9.4 14 7.2 8.8 2 6.6 14 2Z"/></svg>';
      sendItemBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        try {
          sendItemBtn.disabled = true;
          await sendHistoryToAgent(item.id);
        } catch (err) {
          showToast(`Error: ${err.message}`, 'error');
        } finally {
          sendItemBtn.disabled = false;
        }
      });

      const loadEntry = async () => {
        const entryRes = await fetch(`/api/history/${encodeURIComponent(item.id)}`);
        if (!entryRes.ok) return;
        const entry = await entryRes.json();
        if (!Array.isArray(entry.strokes)) return;
        clearTimeout(historySaveTimer);
        disengageZoom({ immediate: true });
        state.undoStack.push({
          type: 'replace',
          previousStrokes: state.strokes.slice(),
          previousHistoryId: state.currentHistoryId,
        });
        state.strokes = entry.strokes;
        state.currentHistoryId = item.id;
        redrawAllStrokes();
        updateActionButtons();
        playPageWipe();
        sound.play('load');
        closeHistoryModal({ silent: true });
        showToast('Note loaded · autosaving', 'success', { silent: true });
      };

      card.addEventListener('click', loadEntry);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          loadEntry();
        }
      });

      card.append(img, meta, delBtn, sendItemBtn);
      if (item.id === state.currentHistoryId) {
        const badge = document.createElement('span');
        badge.className = 'history-current';
        badge.textContent = 'Open';
        card.append(badge);
      }
      historyGrid.appendChild(card);
    }
  } catch (err) {
    showToast(`History error: ${err.message}`, 'error');
  }
}

async function openHistoryModal() {
  openOverlay(historyModal);
  sizeHistoryGrid();
  await refreshHistoryList();
  sizeHistoryGrid();
}

function closeHistoryModal(opts = {}) {
  closeOverlay(historyModal, opts);
}

async function sendHistoryToAgent(id) {
  const res = await fetch(`/api/history/${encodeURIComponent(id)}/send`, { method: 'POST' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Could not send to agent');
  }
  sound.play('send');
  showToast(
    data.kind === 'app'
      ? `Prompt copied · opening ${data.agentLabel}`
      : `Sent to ${data.agentLabel}`,
    'success',
    { silent: true },
  );
  return data;
}

function renderAgentList(agents, selectedId) {
  agentList.innerHTML = '';
  for (const agent of agents) {
    const option = document.createElement('label');
    option.className = `agent-option${agent.available ? '' : ' is-unavailable'}`;

    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'agent';
    input.value = agent.id;
    input.checked = agent.id === selectedId;
    input.disabled = !agent.available;

    const name = document.createElement('span');
    name.textContent = agent.label;

    const stateLabel = document.createElement('span');
    stateLabel.className = 'agent-state';
    stateLabel.textContent = agent.available ? (agent.kind === 'app' ? 'App' : 'Terminal') : 'Not installed';

    option.append(input, name, stateLabel);
    agentList.appendChild(option);
  }
}

function syncZoomControls(enabled, level) {
  const active = Boolean(enabled);
  const normalized = normalizeZoomLevel(level);
  const pct = ((normalized - MIN_ZOOM_LEVEL) / (MAX_ZOOM_LEVEL - MIN_ZOOM_LEVEL)) * 100;

  if (zoomEnabledInput) {
    zoomEnabledInput.checked = active;
  }
  if (zoomLevelInput) {
    zoomLevelInput.value = normalized.toFixed(1);
    zoomLevelInput.disabled = !active;
    zoomLevelInput.style.setProperty('--zoom-pct', `${pct.toFixed(2)}%`);
  }
  if (zoomLevelValue) {
    zoomLevelValue.textContent = `${normalized.toFixed(1)}×`;
  }
  if (zoomLevelField) {
    zoomLevelField.classList.toggle('is-disabled', !active);
  }
}

async function loadInitialSettings() {
  try {
    const res = await fetch('/api/settings');
    if (!res.ok) return;
    const data = await res.json();
    loadedAgentId = data.agent || null;
    zoomSettings.enabled = typeof data.zoomEnabled === 'boolean' ? data.zoomEnabled : DEFAULT_ZOOM_ENABLED;
    zoomSettings.level = normalizeZoomLevel(data.zoomLevel);
    syncZoomControls(zoomSettings.enabled, zoomSettings.level);
  } catch {}
}

async function openSettingsModal() {
  openOverlay(settingsModal);
  syncZoomControls(zoomSettings.enabled, zoomSettings.level);
  try {
    const res = await fetch('/api/settings');
    if (!res.ok) throw new Error('Could not load settings');
    const data = await res.json();
    const agents = Array.isArray(data.agents) ? data.agents : [];
    const available = agents.filter((a) => a.available);
    let selectedId = data.agent;
    if (!available.some((a) => a.id === selectedId) && available.length > 0) {
      selectedId = available[0].id;
    }
    loadedAgentId = data.agent || selectedId || null;
    renderAgentList(agents, selectedId);
    promptInput.value = data.prompt || '';
    const zoomEnabled = typeof data.zoomEnabled === 'boolean' ? data.zoomEnabled : DEFAULT_ZOOM_ENABLED;
    const zoomLevel = normalizeZoomLevel(data.zoomLevel);
    zoomSettings.enabled = zoomEnabled;
    zoomSettings.level = zoomLevel;
    syncZoomControls(zoomEnabled, zoomLevel);
  } catch (err) {
    showToast(`Error: ${err.message}`, 'error');
  }
}

function closeSettingsModal(opts = {}) {
  closeOverlay(settingsModal, opts);
}

let confirmAction = null;

function openConfirm({ title, text, confirmLabel = 'Delete', onConfirm }) {
  confirmTitle.textContent = title;
  confirmText.textContent = text;
  confirmDeleteBtn.textContent = confirmLabel;
  confirmAction = onConfirm;
  openOverlay(confirmModal);
}

function closeConfirm(opts = {}) {
  confirmAction = null;
  closeOverlay(confirmModal, opts);
}

function applyFixPosition() {
  fixWindow.style.transform = `translate3d(${Math.round(fixState.x)}px, ${Math.round(fixState.y)}px, 0)`;
}

function renderFixWindow(forceWidth = null) {
  const w = Math.max(120, Math.round(forceWidth ?? Math.min(state.sheetW * 0.78, 420)));
  const h = Math.max(160, Math.round(w * (state.sheetH / state.sheetW)));
  fixState.w = w;
  fixState.h = h;

  fixCanvas.width = Math.round(w * state.dpr);
  fixCanvas.height = Math.round(h * state.dpr);
  fixCanvas.style.width = `${w}px`;
  fixCanvas.style.height = `${h}px`;

  const ctx = fixCanvas.getContext('2d');
  ctx.save();
  ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
  ctx.fillStyle = PAPER_BG;
  ctx.fillRect(0, 0, w, h);
  for (const stroke of state.strokes) {
    drawStrokeSegment(ctx, stroke, 1, stroke.points.length - 1, w, h);
  }
  ctx.restore();
}

function openFixWindow() {
  if (state.strokes.length === 0) return false;
  if (fixState.active) closeFixWindow();
  if (fixWindowCloseTimer) {
    clearTimeout(fixWindowCloseTimer);
    fixWindowCloseTimer = null;
  }
  disengageZoom();

  fixState.native = hasNativeHud();
  renderFixWindow(fixState.native ? 640 : null);

  fixState.active = true;
  fixState.x = Math.max(0, Math.round((state.sheetW - fixState.w) / 2));
  fixState.y = Math.max(0, Math.round((state.sheetH - fixState.h) / 2));
  fixState.hasLastPen = false;
  fixState.wasTouching = false;
  fixState.lastTapTime = 0;

  if (fixState.native) {
    fixWindow.hidden = true;
    notifyHud('fixWindow', {
      image: fixCanvas.toDataURL('image/png'),
      width: fixState.w,
      height: fixState.h,
    });
  } else {
    fixWindow.hidden = false;
    fixWindow.classList.remove('is-closing');
    fixWindow.classList.add('is-opening');
    fixWindow.classList.add('is-moving');
    fixWindow.classList.remove('is-fixed');
    fixHint.hidden = false;
    applyFixPosition();
  }
  sound.play('noteOpen');
  updateEmptyHint();
  return true;
}

function moveFixWindow(dx, dy) {
  if (fixState.native) {
    // dx/dy are normalized pen deltas (0..1 across the tablet). The HUD maps
    // them to screen points and eases the window towards the target.
    notifyHud('fixMove', { dx, dy });
    return;
  }
  const maxX = Math.max(0, state.sheetW - fixState.w);
  const maxY = Math.max(0, state.sheetH - fixState.h);
  fixState.x = Math.min(Math.max(0, fixState.x + dx * state.sheetW), maxX);
  fixState.y = Math.min(Math.max(0, fixState.y + dy * state.sheetH), maxY);
  applyFixPosition();
}

function fixFixWindow() {
  if (fixState.native) {
    notifyHud('fixPin');
  } else {
    fixWindow.classList.remove('is-moving');
    fixWindow.classList.add('is-fixed');
    fixHint.hidden = true;
  }

  fixState.active = false;
  fixState.native = false;
  fixState.hasLastPen = false;
  fixState.wasTouching = false;
  fixState.lastTapTime = 0;
  clearPenHover();
  updateEmptyHint();
  sound.play('pin');
  showToast('Pinned · hover note to close', 'success', { silent: true });
}

const FIX_WINDOW_CLOSE_MS = 170;

window.__playNoteWindowSound = (transition) => {
  if (transition === 'open') sound.play('noteOpen');
  if (transition === 'close') sound.play('noteClose');
};

window.__playWindowSound = (transition) => {
  if (transition === 'open') sound.play('windowOpen');
  if (transition === 'close') sound.play('windowClose');
};

fixWindow.addEventListener('animationend', (event) => {
  if (event.target === fixWindow && event.animationName === 'note-window-in') {
    fixWindow.classList.remove('is-opening');
  }
});

function closeFixWindow() {
  const wasOpen = fixState.active || !fixWindow.hidden;
  if (fixState.native) {
    notifyHud('fixClose');
  }
  if (wasOpen && !fixWindow.classList.contains('is-closing')) {
    sound.play('noteClose');
  }
  fixState.active = false;
  fixState.native = false;
  fixState.hasLastPen = false;
  fixState.wasTouching = false;
  fixState.lastTapTime = 0;
  fixWindow.classList.remove('is-opening', 'is-moving', 'is-fixed');
  fixHint.hidden = false;
  if (fixWindowCloseTimer) clearTimeout(fixWindowCloseTimer);
  const closeDelay = reducedMotionQuery?.matches ? 0 : FIX_WINDOW_CLOSE_MS;
  if (closeDelay === 0) {
    fixWindow.hidden = true;
    fixWindow.classList.remove('is-closing');
  } else {
    fixWindow.classList.add('is-closing');
    fixWindowCloseTimer = setTimeout(() => {
      fixWindow.hidden = true;
      fixWindow.classList.remove('is-closing');
      fixWindowCloseTimer = null;
    }, closeDelay);
  }
  clearPenHover();
  updateEmptyHint();
}

fixCloseBtn.addEventListener('click', closeFixWindow);

function handleFixPenEvent(ev) {
  if (ev.type === 'hover_end') {
    fixState.hasLastPen = false;
    state.cursor = null;
    drawCursor();
    return;
  }

  if (ev.type !== 'pen') return;

  state.cursor = ev;

  if (!fixState.hasLastPen) {
    fixState.lastPenX = ev.x;
    fixState.lastPenY = ev.y;
    fixState.hasLastPen = true;
  }

  const dx = ev.x - fixState.lastPenX;
  const dy = ev.y - fixState.lastPenY;
  fixState.lastPenX = ev.x;
  fixState.lastPenY = ev.y;
  if (dx !== 0 || dy !== 0) {
    moveFixWindow(dx, dy);
  }

  const touching = !!ev.touching;
  if (touching && !fixState.wasTouching) {
    const now = performance.now();
    if (now - fixState.lastTapTime < 650) {
      fixFixWindow();
      drawCursor();
      return;
    }
    fixState.lastTapTime = now;
  }
  fixState.wasTouching = touching;

  drawCursor();
}

function enterCommandMode() {
  clearTimeout(commandState.idleTimer);
  clearTimeout(commandState.submitTimer);
  disengageZoom();
  commandState.active = true;
  commandState.strokes = [];
  commandState.activeStroke = null;
  commandState.lastDrawnIndex = 0;
  redrawCommandStrokes();
  commandBanner.classList.remove('is-drawing', 'is-counting');
  commandBanner.hidden = false;
  void commandBanner.offsetWidth;
  commandBanner.classList.add('is-counting');
  updateEmptyHint();
  updateZoomBadge();
  sound.play('command');

  commandState.idleTimer = setTimeout(() => {
    exitCommandMode();
    showToast('Command cancelled');
  }, 4000);
}

function exitCommandMode() {
  clearTimeout(commandState.idleTimer);
  clearTimeout(commandState.submitTimer);
  commandState.active = false;
  commandState.strokes = [];
  commandState.activeStroke = null;
  commandState.lastDrawnIndex = 0;
  redrawCommandStrokes();
  commandBanner.classList.remove('is-counting', 'is-drawing');
  commandBanner.hidden = true;
  updateEmptyHint();
}

async function executeCommandLetter(letter) {
  if (letter === 'N') {
    closeHistoryModal({ silent: true });
    clearPage();
    showToast('New page');
    return;
  }

  if (letter === 'M') {
    notifyHud('minimize');
    return;
  }

  if (letter === 'H') {
    if (historyModal.hidden) {
      await openHistoryModal();
    } else {
      closeHistoryModal();
    }
    return;
  }

  if (letter === 'S') {
    closeHistoryModal({ silent: true });
    if (state.strokes.length === 0) {
      showToast('Empty page');
      return;
    }
    try {
      await saveCurrentToHistory();
      clearPage({ silent: true });
      sound.play('save');
      flashSaved();
      showToast('Saved · new page', 'success', { silent: true });
    } catch (err) {
      showToast(`Error: ${err.message}`, 'error');
    }
    return;
  }

  if (letter === 'F') {
    closeHistoryModal({ silent: true });
    if (openFixWindow()) {
      showToast('Move window · tap twice to pin');
    } else {
      showToast('Empty page');
    }
    return;
  }

  showToast('Command not recognized');
}

function finalizeCommandStroke() {
  if (!commandState.activeStroke) return;
  if (commandState.activeStroke.points.length > 0) {
    commandState.strokes.push(commandState.activeStroke);
  }
  commandState.activeStroke = null;
  commandState.lastDrawnIndex = 0;
}

function scheduleCommandSubmit() {
  clearTimeout(commandState.submitTimer);
  if (commandState.strokes.length === 0) return;

  commandState.submitTimer = setTimeout(async () => {
    finalizeCommandStroke();
    const strokesToRecognize = commandState.strokes.slice();
    const visionCandidates = await recognizeWithVision(strokesToRecognize);
    const { letter } = resolveCommandRecognition(visionCandidates, strokesToRecognize);
    exitCommandMode();
    executeCommandLetter(letter);
  }, 850);
}

function handleCommandPenEvent(ev) {
  if (ev.type === 'hover_end') {
    if (commandState.activeStroke) {
      finalizeCommandStroke();
      scheduleCommandSubmit();
    }
    state.cursor = null;
    drawCursor();
    return;
  }

  if (ev.type !== 'pen') return;

  state.cursor = ev;
  const isDrawing = ev.touching && (ev.p > 0 || commandState.activeStroke !== null);

  if (isDrawing) {
    clearTimeout(commandState.idleTimer);
    clearTimeout(commandState.submitTimer);
    commandBanner.classList.add('is-drawing');
    commandBanner.classList.remove('is-counting');

    if (!commandState.activeStroke) {
      commandState.activeStroke = {
        tool: 'pen',
        points: [],
      };
      commandState.lastDrawnIndex = 0;
    }

    const pts = commandState.activeStroke.points;
    const prev = pts[pts.length - 1];
    if (!prev || Math.hypot(ev.x - prev.x, ev.y - prev.y) > 0.00025) {
      pts.push({ x: ev.x, y: ev.y, p: ev.p });
      const ctx = commandCanvas.getContext('2d');
      ctx.save();
      ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
      drawStrokeSegment(
        ctx,
        commandState.activeStroke,
        Math.max(1, commandState.lastDrawnIndex),
        pts.length - 1,
        state.sheetW,
        state.sheetH,
        { colorOverride: CMD_COLOR, isCommand: true },
      );
      ctx.restore();
      commandState.lastDrawnIndex = pts.length - 1;
    }
  } else if (commandState.activeStroke) {
    finalizeCommandStroke();
    scheduleCommandSubmit();
  }

  drawCursor();
}

function finalizeActiveStroke({ skipTripleTap = false } = {}) {
  if (!state.activeStroke) return;
  const finished = state.activeStroke;
  finished.endTime = Date.now();
  state.activeStroke = null;
  state.lastDrawnIndex = 0;

  if (finished.points.length > 0) {
    state.strokes.push(finished);
    state.undoStack.push({ type: 'stroke' });
  }
  updateActionButtons();

  if (finished.points.length > 0) {
    scheduleHistoryAutosave();
    if (camera.engaged) {
      scheduleZoomOut();
    }
  }

  if (!skipTripleTap && finished.points.length > 0) {
    const res = tripleTap.recordStroke(finished);
    if (res.triggered) {
      for (let i = 0; i < 3; i++) {
        state.strokes.pop();
        state.undoStack.pop();
      }
      redrawAllStrokes();
      updateActionButtons();
      enterCommandMode();
    }
  }
}

const uiTouch = {
  active: false,
  startX: 0,
  startY: 0,
  lastY: 0,
  moved: false,
  scrollEl: null,
  targetEl: null,
};

function clearPenHover() {
  document.querySelectorAll('.is-pen-hover').forEach((el) => el.classList.remove('is-pen-hover'));
  document.querySelectorAll('.is-pen-hover-card').forEach((el) => el.classList.remove('is-pen-hover-card'));
}

function updatePenHover(cssX, cssY) {
  clearPenHover();
  const el = document.elementFromPoint(cssX, cssY);
  if (!el) return;
  const target = el.closest(
    '.pill-btn, .pill-status, .modal-close, .history-delete, .history-send, .history-card, .fix-close, input, textarea, .agent-option, .toggle-row, .btn-connect, .btn-danger, .btn-secondary',
  );
  if (target) {
    target.classList.add('is-pen-hover');
  }
  const card = el.closest('.history-card');
  if (card) {
    card.classList.add('is-pen-hover-card');
  }
}

function activatePenTarget(targetEl) {
  if (!targetEl) return;
  if (
    targetEl.tagName === 'TEXTAREA' ||
    (targetEl.tagName === 'INPUT' && !['checkbox', 'radio', 'range'].includes(targetEl.type))
  ) {
    notifyHud('focusForInput');
    targetEl.focus();
    return;
  }
  targetEl.click();
}

function setRangeFromCssX(rangeEl, cssX) {
  if (!rangeEl || rangeEl.disabled) return;
  const rect = rangeEl.getBoundingClientRect();
  if (!rect || rect.width <= 0) return;
  const min = Number(rangeEl.min) || 0;
  const max = Number(rangeEl.max) || 100;
  const step = Number(rangeEl.step) || 0.1;
  const ratio = clamp((cssX - rect.left) / rect.width, 0, 1);
  const raw = min + ratio * (max - min);
  const snapped = Math.round((raw - min) / step) * step + min;
  const next = clamp(Math.round(snapped * 1000) / 1000, min, max);
  if (String(rangeEl.value) !== String(next)) {
    rangeEl.value = String(next);
    rangeEl.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

let mouseBarTimer = null;

function showBarForMouse() {
  clearTimeout(mouseBarTimer);
  pillBar.classList.add('is-mouse-visible');
  document.body.classList.add('is-mouse-active');
  mouseBarTimer = setTimeout(() => {
    pillBar.classList.remove('is-mouse-visible');
    document.body.classList.remove('is-mouse-active');
  }, 2200);
}

function hideBarForPen() {
  clearTimeout(mouseBarTimer);
  pillBar.classList.remove('is-mouse-visible');
  pillBar.classList.remove('is-pen-open');
  document.body.classList.remove('is-mouse-active');
}

window.addEventListener('mousemove', showBarForMouse, { passive: true });
window.addEventListener('mouseenter', showBarForMouse);
window.addEventListener('mouseleave', () => {
  clearTimeout(mouseBarTimer);
  pillBar.classList.remove('is-mouse-visible');
  document.body.classList.remove('is-mouse-active');
});

function handleUiTouchEvent(ev, { modalOpen }) {
  if (ev.type === 'hover_end') {
    if (uiTouch.active && !uiTouch.moved) {
      activatePenTarget(uiTouch.targetEl);
    }
    uiTouch.active = false;
    uiTouch.targetEl = null;
    uiTouch.scrollEl = null;
    clearPenHover();
    state.cursor = null;
    drawCursor();
    return;
  }

  if (ev.type !== 'pen') return;

  state.cursor = ev;
  const cssX = ev.x * state.sheetW;
  const cssY = ev.y * state.sheetH;
  updatePenHover(cssX, cssY);

  if (ev.touching) {
    if (!uiTouch.active) {
      const hit = document.elementFromPoint(cssX, cssY);
      const target =
        hit?.closest('button, .history-card, .fix-close, input, textarea, .agent-option, .toggle-row') || null;
      const scrollEl =
        hit?.closest('#historyGrid, .modal-scroll') || (modalOpen && !historyModal.hidden ? historyGrid : null);
      uiTouch.active = true;
      uiTouch.startX = cssX;
      uiTouch.startY = cssY;
      uiTouch.lastY = cssY;
      uiTouch.moved = false;
      uiTouch.scrollEl = scrollEl;
      uiTouch.targetEl = target;
      if (target?.tagName === 'INPUT' && target.type === 'range') {
        setRangeFromCssX(target, cssX);
      }
    } else if (uiTouch.targetEl?.tagName === 'INPUT' && uiTouch.targetEl.type === 'range') {
      uiTouch.moved = true;
      setRangeFromCssX(uiTouch.targetEl, cssX);
    } else {
      const dy = cssY - uiTouch.lastY;
      if (!uiTouch.moved && Math.hypot(cssX - uiTouch.startX, cssY - uiTouch.startY) > 6) {
        uiTouch.moved = true;
      }
      if (uiTouch.moved && uiTouch.scrollEl) {
        uiTouch.scrollEl.scrollTop -= dy;
      }
      uiTouch.lastY = cssY;
    }
  } else if (uiTouch.active) {
    if (!uiTouch.moved && !(uiTouch.targetEl?.tagName === 'INPUT' && uiTouch.targetEl.type === 'range')) {
      activatePenTarget(uiTouch.targetEl);
    }
    uiTouch.active = false;
    uiTouch.targetEl = null;
    uiTouch.scrollEl = null;
  }

  drawCursor();
}

function handlePenEvent(ev) {
  if (fixState.active) {
    handleFixPenEvent(ev);
    return;
  }

  if (commandState.active) {
    handleCommandPenEvent(ev);
    return;
  }

  if (isModalOpen()) {
    handleUiTouchEvent(ev, { modalOpen: true });
    return;
  }

  if (uiTouch.active) {
    handleUiTouchEvent(ev, { modalOpen: false });
    return;
  }

  if (ev.type === 'hover_end') {
    finalizeActiveStroke();
    if (camera.engaged && !camera.idleTimer) {
      scheduleZoomOut();
    }
    hideBarForPen();
    clearPenHover();
    state.cursor = null;
    drawCursor();
    return;
  }

  if (ev.type !== 'pen') return;

  state.cursor = ev;
  const cssX = ev.x * state.sheetW;
  const cssY = ev.y * state.sheetH;

  // El boli se está moviendo: el minibar desaparece hasta que se use el ratón.
  clearTimeout(mouseBarTimer);
  pillBar.classList.remove('is-mouse-visible');
  document.body.classList.remove('is-mouse-active');

  if (!state.activeStroke && !ev.touching) {
    if (!camera.engaged) {
      if (ev.y >= 0.84) {
        pillBar.classList.add('is-pen-open');
      } else if (ev.y < 0.78) {
        pillBar.classList.remove('is-pen-open');
      }
    }
    if (pillBar.classList.contains('is-pen-open')) {
      updatePenHover(cssX, cssY);
      disengageZoom();
    } else {
      clearPenHover();
      if (camera.engaged) {
        updateZoomTargetForPoint(ev.x, ev.y);
        if (Math.hypot(camera.targetX - camera.focusX, camera.targetY - camera.focusY) > 0.0005) {
          startCameraAnimation();
        }
      }
    }
  }

  if (ev.touching && !state.activeStroke) {
    const hitPill = document.elementFromPoint(cssX, cssY)?.closest('#pillBar');
    if (hitPill) {
      disengageZoom();
      handleUiTouchEvent(ev, { modalOpen: false });
      return;
    }
  }

  const isDrawing = ev.touching && (ev.tool === 'eraser' || ev.p > 0 || state.activeStroke !== null);

  if (isDrawing) {
    pillBar.classList.remove('is-pen-open');
    clearPenHover();
    if (!state.activeStroke || state.activeStroke.tool !== ev.tool) {
      finalizeActiveStroke({ skipTripleTap: true });
      state.activeStroke = {
        tool: ev.tool,
        color: INK_COLOR,
        baseWidth: BASE_WIDTH,
        startTime: Date.now(),
        points: [],
      };
      state.lastDrawnIndex = 0;
      camera.strokeStartAt = performance.now();
      camera.strokeTravel = 0;
      if (camera.engaged) {
        engageZoomAt(ev.x, ev.y);
      }
    }

    const pts = state.activeStroke.points;
    const prev = pts[pts.length - 1];
    if (!prev || Math.hypot(ev.x - prev.x, ev.y - prev.y) > 0.00025 || Math.abs(ev.p - prev.p) > 0.01) {
      if (prev) {
        camera.strokeTravel += Math.hypot(ev.x - prev.x, ev.y - prev.y);
      }
      pts.push({ x: ev.x, y: ev.y, p: ev.p });
      const ctx = inkCanvas.getContext('2d');
      ctx.save();
      applyCameraTransform(ctx);
      drawStrokeSegment(ctx, state.activeStroke, Math.max(1, state.lastDrawnIndex), pts.length - 1);
      ctx.restore();
      state.lastDrawnIndex = pts.length - 1;
      updateActionButtons();

      if (camera.engaged) {
        engageZoomAt(ev.x, ev.y);
      } else if (
        zoomSettings.enabled &&
        zoomSettings.level > 1 &&
        (camera.strokeTravel >= ZOOM_ENGAGE_DIST || performance.now() - camera.strokeStartAt >= ZOOM_ENGAGE_HOLD_MS)
      ) {
        engageZoomAt(ev.x, ev.y, { forceCenter: true });
      }
    }
  } else if (state.activeStroke) {
    finalizeActiveStroke();
  }

  drawCursor();
}

function openConnectModal(errorMessage = null) {
  if (errorMessage) {
    modalError.textContent = errorMessage;
    modalError.hidden = false;
  } else {
    modalError.hidden = true;
    modalError.textContent = '';
  }
  openOverlay(connectModal);
  if (errorMessage) {
    const card = connectModal.querySelector('.modal-card');
    card.classList.remove('is-shaking');
    void card.offsetWidth;
    card.classList.add('is-shaking');
  }
  notifyHud('focusForInput');
  setTimeout(() => passwordInput.focus(), 40);
}

function closeConnectModal(opts = {}) {
  closeOverlay(connectModal, opts);
}

connectModal.querySelector('.modal-card')?.addEventListener('animationend', (event) => {
  if (event.animationName === 'shake') {
    event.currentTarget.classList.remove('is-shaking');
  }
});

function updateConnectionChip(status) {
  const visible = status === 'disconnected' || status === 'error';
  connectionChip.hidden = !visible;
  if (!visible) return;
  connectionChip.dataset.status = status;
  connectionText.textContent = status === 'error' ? 'Connection failed' : 'reMarkable not connected';
}

function applyStatus(msg) {
  const previousStatus = state.connectionStatus;
  state.connectionStatus = msg.status || 'disconnected';
  if (msg.host) hostInput.value = msg.host;
  if (msg.username) userInput.value = msg.username;

  statusDot.className = `status-dot is-${state.connectionStatus}`;
  pillBar.classList.toggle(
    'is-alert',
    state.connectionStatus === 'disconnected' || state.connectionStatus === 'error',
  );

  if (state.connectionStatus === 'connected') {
    statusBtn.dataset.label = 'Connected';
    statusBtn.setAttribute(
      'aria-label',
      `Connected (${msg.deviceInfo?.deviceName || 'reMarkable'}), click to disconnect`,
    );
    submitConnectBtn.disabled = false;
    submitConnectBtn.textContent = 'Connect';
    state.userDismissedModal = false;
    closeConnectModal({ silent: true });
    if (previousStatus !== 'connected') {
      statusDot.classList.remove('is-just-connected');
      void statusDot.offsetWidth;
      statusDot.classList.add('is-just-connected');
      setTimeout(() => statusDot.classList.remove('is-just-connected'), 720);
      sound.play('connect');
      showToast(`Connected to ${msg.deviceInfo?.deviceName || 'reMarkable'}`, 'success', { silent: true });
    }
  } else if (state.connectionStatus === 'connecting') {
    statusBtn.dataset.label = 'Connecting…';
    statusBtn.setAttribute('aria-label', `Connecting to ${msg.host || '10.11.99.1'}`);
    submitConnectBtn.disabled = true;
    submitConnectBtn.textContent = 'Connecting…';
  } else if (state.connectionStatus === 'error') {
    statusBtn.dataset.label = 'Reconnect';
    statusBtn.setAttribute('aria-label', msg.error || 'Connection error, click to reconnect');
    submitConnectBtn.disabled = false;
    submitConnectBtn.textContent = 'Connect';
    openConnectModal(msg.error || 'Could not connect');
  } else {
    statusBtn.dataset.label = 'Connect';
    statusBtn.setAttribute('aria-label', 'Disconnected, click to connect');
    submitConnectBtn.disabled = false;
    submitConnectBtn.textContent = 'Connect';
    if (!state.hasSeenInitialStatus && !state.userDismissedModal) {
      if (rememberedCredentials && !autoConnectAttempted) {
        autoConnectAttempted = true;
        sendConnect(rememberedCredentials.host || '10.11.99.1', rememberedCredentials.username || 'root', rememberedCredentials.password);
      } else {
        openConnectModal();
      }
    }
  }

  submitConnectBtn.classList.toggle('is-busy', state.connectionStatus === 'connecting');
  updateConnectionChip(state.connectionStatus);
  state.hasSeenInitialStatus = true;
}

function connectWebSocket() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}`);

  ws.addEventListener('message', (event) => {
    let data;
    try {
      data = JSON.parse(event.data);
    } catch {
      return;
    }
    if (data.type === 'status') {
      applyStatus(data);
    } else if (data.type === 'pen' || data.type === 'hover_end') {
      handlePenEvent(data);
    }
  });

  ws.addEventListener('close', () => {
    applyStatus({ status: 'disconnected', host: hostInput.value, username: userInput.value });
    setTimeout(connectWebSocket, 1500);
  });
}

function undo() {
  if (state.activeStroke) {
    finalizeActiveStroke({ skipTripleTap: true });
  }
  const entry = state.undoStack.pop();
  if (!entry) return;
  if (entry.type === 'stroke') {
    state.strokes.pop();
  } else if (entry.type === 'clear' || entry.type === 'replace') {
    state.strokes = entry.previousStrokes;
    if ('previousHistoryId' in entry) {
      state.currentHistoryId = entry.previousHistoryId;
    }
  }
  redrawAllStrokes();
  updateActionButtons();
  scheduleHistoryAutosave();
  sound.play('undo');
}

function clearPage({ silent = false } = {}) {
  if (state.activeStroke) {
    finalizeActiveStroke({ skipTripleTap: true });
  }
  disengageZoom();
  if (state.strokes.length === 0) return;
  clearTimeout(historySaveTimer);
  state.undoStack.push({
    type: 'clear',
    previousStrokes: state.strokes.slice(),
    previousHistoryId: state.currentHistoryId,
  });
  state.strokes = [];
  state.currentHistoryId = null;
  redrawAllStrokes();
  updateActionButtons();
  if (!silent) sound.play('clear');
  playPageWipe();
}

undoBtn.addEventListener('click', undo);
clearBtn.addEventListener('click', () => clearPage());

hideBtn.addEventListener('click', () => {
  notifyHud('minimize');
});

async function savePageToHistory(triggerButton = saveHistoryBtn) {
  try {
    triggerButton.disabled = true;
    const res = await saveCurrentToHistory();
    if (res.empty) {
      showToast('Empty page');
      return;
    }
    pulseButton(triggerButton);
    flashSaved();
    sound.play('save');
    showToast('Saved to history', 'success', { silent: true });
  } catch (err) {
    showToast(`Error: ${err.message}`, 'error');
  } finally {
    triggerButton.disabled = false;
  }
}

saveHistoryBtn.addEventListener('click', () => savePageToHistory(saveHistoryBtn));

historyBtn.addEventListener('click', () => {
  if (historyModal.hidden) {
    openHistoryModal();
  } else {
    closeHistoryModal();
  }
});

closeHistoryBtn.addEventListener('click', () => closeHistoryModal());

historyModal.addEventListener('click', (e) => {
  if (e.target === historyModal) closeHistoryModal();
});

sendBtn.addEventListener('click', async () => {
  try {
    sendBtn.disabled = true;
    const res = await saveCurrentToHistory();
    if (res.empty) {
      showToast('Empty page');
      return;
    }
    await sendHistoryToAgent(res.item.id);
    pulseButton(sendBtn);
  } catch (err) {
    showToast(`Error: ${err.message}`, 'error');
  } finally {
    sendBtn.disabled = false;
  }
});

settingsBtn.addEventListener('click', () => {
  if (settingsModal.hidden) {
    openSettingsModal();
  } else {
    closeSettingsModal();
  }
});

closeSettingsBtn.addEventListener('click', () => closeSettingsModal());

settingsModal.addEventListener('click', (e) => {
  if (e.target === settingsModal) closeSettingsModal();
});

zoomEnabledInput?.addEventListener('change', () => {
  syncZoomControls(zoomEnabledInput.checked, zoomLevelInput.value);
});

zoomLevelInput?.addEventListener('input', () => {
  syncZoomControls(zoomEnabledInput.checked, zoomLevelInput.value);
});

settingsForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const checked = agentList.querySelector('input[name="agent"]:checked');
  const agent = checked?.value || loadedAgentId;
  const zoomEnabled = zoomEnabledInput ? zoomEnabledInput.checked : DEFAULT_ZOOM_ENABLED;
  const zoomLevel = normalizeZoomLevel(zoomLevelInput?.value ?? DEFAULT_ZOOM_LEVEL);
  try {
    saveSettingsBtn.disabled = true;
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(agent ? { agent } : {}),
        prompt: promptInput.value,
        zoomEnabled,
        zoomLevel,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || 'Could not save settings');
    }
    zoomSettings.enabled = typeof data.zoomEnabled === 'boolean' ? data.zoomEnabled : zoomEnabled;
    zoomSettings.level = normalizeZoomLevel(data.zoomLevel ?? zoomLevel);
    syncZoomControls(zoomSettings.enabled, zoomSettings.level);
    if (!zoomSettings.enabled) {
      disengageZoom();
    }
    closeSettingsModal({ silent: true });
    pulseButton(saveSettingsBtn);
    showToast('Settings saved', 'success');
  } catch (err) {
    showToast(`Error: ${err.message}`, 'error');
  } finally {
    saveSettingsBtn.disabled = false;
  }
});

confirmCloseBtn.addEventListener('click', () => closeConfirm());
confirmCancelBtn.addEventListener('click', () => closeConfirm());
confirmModal.addEventListener('click', (e) => {
  if (e.target === confirmModal) closeConfirm();
});
confirmDeleteBtn.addEventListener('click', async () => {
  const action = confirmAction;
  closeConfirm({ silent: true });
  if (!action) return;
  try {
    await action();
  } catch (err) {
    showToast(`Error: ${err.message}`, 'error');
  }
});

statusBtn.addEventListener('click', () => {
  if (state.connectionStatus === 'connected' || state.connectionStatus === 'connecting') {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'disconnect' }));
    }
  } else {
    state.userDismissedModal = false;
    openConnectModal();
  }
});

closeModalBtn.addEventListener('click', () => {
  state.userDismissedModal = true;
  closeConnectModal();
});

connectModal.addEventListener('click', (e) => {
  if (e.target === connectModal) {
    state.userDismissedModal = true;
    closeConnectModal();
  }
});

connectForm.addEventListener('submit', (e) => {
  e.preventDefault();
  saveRememberedCredentials();
  sendConnect(hostInput.value.trim(), userInput.value.trim(), passwordInput.value);
});

passwordToggle.addEventListener('click', () => {
  const showing = passwordInput.type === 'text';
  passwordInput.type = showing ? 'password' : 'text';
  passwordToggle.textContent = showing ? 'Show' : 'Hide';
  passwordToggle.setAttribute('aria-pressed', String(!showing));
  passwordInput.focus();
});

function updateSoundButton() {
  const muted = sound.muted;
  soundBtn.classList.toggle('is-muted', muted);
  soundBtn.setAttribute('aria-pressed', String(!muted));
  soundBtn.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
  soundBtn.dataset.label = muted ? 'Muted' : 'Sound';
}

soundBtn.addEventListener('click', () => {
  const wasMuted = sound.muted;
  sound.setMuted(!wasMuted);
  updateSoundButton();
  if (wasMuted) sound.play('tap');
});

updateSoundButton();

connectionChipBtn.addEventListener('click', () => {
  state.userDismissedModal = false;
  openConnectModal();
});

window.addEventListener('keydown', (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (isTypingTarget(document.activeElement)) return;
  const key = event.key.toLowerCase();

  if (key === 'h') {
    if (!confirmModal.hidden || !settingsModal.hidden || !connectModal.hidden) return;
    event.preventDefault();
    if (historyModal.hidden) {
      openHistoryModal();
    } else {
      closeHistoryModal();
    }
    return;
  }

  if (isModalOpen()) return;
  if (fixState.active) return;

  if (key === 'n') {
    event.preventDefault();
    const hadStrokes = state.strokes.length > 0 || state.activeStroke !== null;
    if (!hadStrokes) sound.play('tap');
    clearPage();
    showToast(hadStrokes ? 'New page' : 'Page already empty');
  } else if (key === 's') {
    event.preventDefault();
    savePageToHistory(saveHistoryBtn);
  } else if (key === 'm') {
    event.preventDefault();
    notifyHud('minimize');
  }
});

window.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
    if (document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'TEXTAREA') return;
    e.preventDefault();
    undo();
  } else if (e.key === 'Escape') {
    if (commandState.active) {
      exitCommandMode();
    } else if (!confirmModal.hidden) {
      closeConfirm();
    } else if (!settingsModal.hidden) {
      closeSettingsModal();
    } else if (!historyModal.hidden) {
      closeHistoryModal();
    } else if (fixState.active) {
      closeFixWindow();
    } else if (!connectModal.hidden) {
      state.userDismissedModal = true;
      closeConnectModal();
    } else if (camera.engaged || camera.scale > 1.01) {
      disengageZoom();
    }
  }
});

window.addEventListener('resize', () => {
  resizePaper();
  if (!historyModal.hidden) sizeHistoryGrid();
  if (fixState.active) {
    fixState.x = Math.min(fixState.x, Math.max(0, state.sheetW - fixState.w));
    fixState.y = Math.min(fixState.y, Math.max(0, state.sheetH - fixState.h));
    applyFixPosition();
  }
});

resizePaper();
updateActionButtons();
syncZoomControls(zoomSettings.enabled, zoomSettings.level);
loadInitialSettings();
connectWebSocket();
