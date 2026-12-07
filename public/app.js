import { TripleTapDetector } from '/gestures.js';
import { recognizeCommandLetter, resolveCommandRecognition } from '/recognizer.js';

const PAPER_BG = '#FBFAF7';
const INK_COLOR = '#141416';
const CMD_COLOR = '#2563EB';
const BASE_WIDTH = 1.3;
const RM_PORTRAIT_W = 1404;
const RM_PORTRAIT_H = 1872;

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

const inkCanvas = document.getElementById('inkCanvas');
const commandCanvas = document.getElementById('commandCanvas');
const cursorCanvas = document.getElementById('cursorCanvas');
const commandBanner = document.getElementById('commandBanner');
const toastEl = document.getElementById('toast');

const historyModal = document.getElementById('historyModal');
const closeHistoryBtn = document.getElementById('closeHistoryBtn');
const historyGrid = document.getElementById('historyGrid');
const historyEmpty = document.getElementById('historyEmpty');

const connectModal = document.getElementById('connectModal');
const closeModalBtn = document.getElementById('closeModalBtn');
const connectForm = document.getElementById('connectForm');
const hostInput = document.getElementById('hostInput');
const userInput = document.getElementById('userInput');
const passwordInput = document.getElementById('passwordInput');
const rememberInput = document.getElementById('rememberInput');
const submitConnectBtn = document.getElementById('submitConnectBtn');
const modalError = document.getElementById('modalError');

const settingsModal = document.getElementById('settingsModal');
const closeSettingsBtn = document.getElementById('closeSettingsBtn');
const settingsForm = document.getElementById('settingsForm');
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
  moving: false,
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

let ws = null;
let toastTimer = null;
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
    openConnectModal('Sin conexión con el servidor local');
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

function showToast(message) {
  toastEl.textContent = message;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 2400);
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

  for (const stroke of state.strokes) {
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

  const pt = toCanvasXY(state.cursor.x, state.cursor.y);
  const scaleFactor = state.sheetW / 360;
  const uiMode = isModalOpen() || uiTouch.active || pillBar.classList.contains('is-pen-open');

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
    const r = (strokeWidthForPoint(0.5, 'eraser') * scaleFactor) / 2;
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
    throw new Error(data.error || 'No se pudo guardar en historial');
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
      if (!res.ok) throw new Error('No se pudo autoguardar');
    })
    .catch((err) => {
      showToast(`Error al guardar: ${err.message}`);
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
  if (historyModal.hidden) return;
  const availW = historyGrid.clientWidth;
  const availH = historyGrid.clientHeight - 28;
  if (availW <= 0 || availH <= 0) return;

  const gap = 8;
  const metaH = 22;
  const widthFromColumns = (availW - gap) / 2;
  const widthFromRows = ((availH - gap) / 2 - metaH) * (3 / 4);
  const cardW = Math.max(64, Math.floor(Math.min(widthFromColumns, widthFromRows)));

  historyGrid.style.gridTemplateColumns = `repeat(2, ${cardW}px)`;
}

async function refreshHistoryList() {
  try {
    const res = await fetch('/api/history');
    const data = await res.json();
    const items = Array.isArray(data.items) ? data.items : [];
    historyGrid.innerHTML = '';

    if (items.length === 0) {
      historyEmpty.hidden = false;
      return;
    }

    historyEmpty.hidden = true;
    for (const item of items) {
      const card = document.createElement('div');
      card.className = 'history-card';
      card.setAttribute('role', 'button');
      card.tabIndex = 0;

      const img = document.createElement('img');
      img.className = 'history-thumb';
      img.src = `${item.imageUrl}?v=${Date.now()}`;
      img.alt = 'Nota guardada';
      img.loading = 'lazy';

      const meta = document.createElement('div');
      meta.className = 'history-meta';
      meta.textContent = formatHistoryDate(item.createdAt) || `${item.strokeCount} trazos`;

      const delBtn = document.createElement('button');
      delBtn.className = 'history-delete';
      delBtn.type = 'button';
      delBtn.title = 'Eliminar';
      delBtn.textContent = '×';
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openConfirm({
          title: 'Borrar nota',
          text: 'Se eliminará esta nota del historial. No se puede deshacer.',
          confirmLabel: 'Borrar',
          onConfirm: async () => {
            await fetch(`/api/history/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
            if (state.currentHistoryId === item.id) {
              state.currentHistoryId = null;
            }
            await refreshHistoryList();
            showToast('Nota borrada');
          },
        });
      });

      const sendItemBtn = document.createElement('button');
      sendItemBtn.className = 'history-send';
      sendItemBtn.type = 'button';
      sendItemBtn.title = 'Enviar a agente';
      sendItemBtn.setAttribute('aria-label', 'Enviar a agente');
      sendItemBtn.innerHTML =
        '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2 7.2 8.8"/><path d="M14 2 9.4 14 7.2 8.8 2 6.6 14 2Z"/></svg>';
      sendItemBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        try {
          sendItemBtn.disabled = true;
          await sendHistoryToAgent(item.id);
        } catch (err) {
          showToast(`Error: ${err.message}`);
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
        state.undoStack.push({
          type: 'replace',
          previousStrokes: state.strokes.slice(),
          previousHistoryId: state.currentHistoryId,
        });
        state.strokes = entry.strokes;
        state.currentHistoryId = item.id;
        redrawAllStrokes();
        updateActionButtons();
        closeHistoryModal();
        showToast('Nota cargada · se guarda sola');
      };

      card.addEventListener('click', loadEntry);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          loadEntry();
        }
      });

      card.append(img, meta, delBtn, sendItemBtn);
      historyGrid.appendChild(card);
    }
  } catch (err) {
    showToast(`Error historial: ${err.message}`);
  }
}

async function openHistoryModal() {
  historyModal.hidden = false;
  sizeHistoryGrid();
  await refreshHistoryList();
  sizeHistoryGrid();
}

function closeHistoryModal() {
  historyModal.hidden = true;
}

async function sendHistoryToAgent(id) {
  const res = await fetch(`/api/history/${encodeURIComponent(id)}/send`, { method: 'POST' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'No se pudo enviar al agente');
  }
  showToast(
    data.kind === 'app'
      ? `Prompt copiado · abriendo ${data.agentLabel}`
      : `Enviado a ${data.agentLabel}`,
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
    stateLabel.textContent = agent.available ? (agent.kind === 'app' ? 'app' : 'terminal') : 'no instalado';

    option.append(input, name, stateLabel);
    agentList.appendChild(option);
  }
}

async function openSettingsModal() {
  settingsModal.hidden = false;
  try {
    const res = await fetch('/api/settings');
    if (!res.ok) throw new Error('No se pudieron cargar los ajustes');
    const data = await res.json();
    const agents = Array.isArray(data.agents) ? data.agents : [];
    const available = agents.filter((a) => a.available);
    let selectedId = data.agent;
    if (!available.some((a) => a.id === selectedId) && available.length > 0) {
      selectedId = available[0].id;
    }
    renderAgentList(agents, selectedId);
    promptInput.value = data.prompt || '';
  } catch (err) {
    showToast(`Error: ${err.message}`);
  }
}

function closeSettingsModal() {
  settingsModal.hidden = true;
}

let confirmAction = null;

function openConfirm({ title, text, confirmLabel = 'Borrar', onConfirm }) {
  confirmTitle.textContent = title;
  confirmText.textContent = text;
  confirmDeleteBtn.textContent = confirmLabel;
  confirmAction = onConfirm;
  confirmModal.hidden = false;
}

function closeConfirm() {
  confirmModal.hidden = true;
  confirmAction = null;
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

  fixState.native = hasNativeHud();
  renderFixWindow(fixState.native ? 640 : null);

  fixState.active = true;
  fixState.moving = true;
  fixState.x = Math.max(0, Math.round((state.sheetW - fixState.w) / 2));
  fixState.y = Math.max(0, Math.round((state.sheetH - fixState.h) / 2));
  fixState.hasLastPen = false;
  fixState.wasTouching = false;
  fixState.lastTapTime = 0;
  fixState.ignoreUntilPenUp = false;

  if (fixState.native) {
    fixWindow.hidden = true;
    notifyHud('fixWindow', {
      image: fixCanvas.toDataURL('image/png'),
      width: fixState.w,
      height: fixState.h,
    });
  } else {
    fixWindow.hidden = false;
    fixWindow.classList.add('is-moving');
    fixWindow.classList.remove('is-fixed');
    fixHint.hidden = false;
    applyFixPosition();
  }
  return true;
}

function moveFixWindow(dx, dy) {
  if (fixState.native) {
    // El área activa de la tableta se mapea a la ventana del HUD; un pequeño
    // factor hace que la nota recorra la pantalla del Mac con naturalidad.
    notifyHud('fixMove', { dx: dx * 2, dy: dy * 2 });
    return;
  }
  const maxX = Math.max(0, state.sheetW - fixState.w);
  const maxY = Math.max(0, state.sheetH - fixState.h);
  fixState.x = Math.min(Math.max(0, fixState.x + dx), maxX);
  fixState.y = Math.min(Math.max(0, fixState.y + dy), maxY);
  applyFixPosition();
}

function fixFixWindow() {
  fixState.moving = false;
  fixState.hasLastPen = false;
  fixState.wasTouching = false;
  fixState.lastTapTime = 0;
  fixState.ignoreUntilPenUp = true;

  if (fixState.native) {
    notifyHud('fixPin');
  } else {
    fixWindow.classList.remove('is-moving');
    fixWindow.classList.add('is-fixed');
    fixHint.hidden = true;
  }
  showToast('F · Ventana fijada');
}

function closeFixWindow() {
  if (fixState.native) {
    notifyHud('fixClose');
  }
  fixState.active = false;
  fixState.moving = false;
  fixState.native = false;
  fixState.hasLastPen = false;
  fixState.wasTouching = false;
  fixState.lastTapTime = 0;
  fixState.ignoreUntilPenUp = false;
  fixWindow.hidden = true;
  fixWindow.classList.remove('is-moving', 'is-fixed');
  fixHint.hidden = false;
  clearPenHover();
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
  const cssX = ev.x * state.sheetW;
  const cssY = ev.y * state.sheetH;

  if (!fixState.hasLastPen) {
    fixState.lastPenX = cssX;
    fixState.lastPenY = cssY;
    fixState.hasLastPen = true;
  }

  const dx = cssX - fixState.lastPenX;
  const dy = cssY - fixState.lastPenY;
  fixState.lastPenX = cssX;
  fixState.lastPenY = cssY;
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
  commandState.active = true;
  commandState.strokes = [];
  commandState.activeStroke = null;
  commandState.lastDrawnIndex = 0;
  redrawCommandStrokes();
  commandBanner.hidden = false;

  commandState.idleTimer = setTimeout(() => {
    exitCommandMode();
    showToast('Comando cancelado');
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
  commandBanner.hidden = true;
}

async function executeCommandLetter(letter) {
  if (letter === 'N') {
    closeHistoryModal();
    clearPage();
    showToast('N · Nuevo');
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
    closeHistoryModal();
    if (state.strokes.length === 0) {
      showToast('S · Página vacía');
      return;
    }
    try {
      await saveCurrentToHistory();
      clearPage();
      showToast('S · Guardado y nuevo');
    } catch (err) {
      showToast(`Error: ${err.message}`);
    }
    return;
  }

  if (letter === 'F') {
    closeHistoryModal();
    if (openFixWindow()) {
      showToast('F · Mueve la ventana y toca dos veces para fijarla');
    } else {
      showToast('F · Página vacía');
    }
    return;
  }

  showToast('Comando no reconocido');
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
    '.pill-btn, .pill-status, .modal-close, .history-delete, .history-send, .history-card, .fix-close, input, textarea, .agent-option, .btn-connect, .btn-danger, .btn-secondary',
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
  if (targetEl.tagName === 'INPUT' || targetEl.tagName === 'TEXTAREA') {
    notifyHud('focusForInput');
    targetEl.focus();
    return;
  }
  targetEl.click();
}

let mouseBarTimer = null;

function showBarForMouse() {
  clearTimeout(mouseBarTimer);
  pillBar.classList.add('is-mouse-visible');
  mouseBarTimer = setTimeout(() => {
    pillBar.classList.remove('is-mouse-visible');
  }, 2200);
}

function hideBarForPen() {
  clearTimeout(mouseBarTimer);
  pillBar.classList.remove('is-mouse-visible');
  pillBar.classList.remove('is-pen-open');
}

window.addEventListener('mousemove', showBarForMouse, { passive: true });
window.addEventListener('mouseenter', showBarForMouse);
window.addEventListener('mouseleave', () => {
  clearTimeout(mouseBarTimer);
  pillBar.classList.remove('is-mouse-visible');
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
      const target = hit?.closest('button, .history-card, .fix-close, input, textarea, .agent-option') || null;
      const scrollEl = hit?.closest('#historyGrid') || (modalOpen && !historyModal.hidden ? historyGrid : null);
      uiTouch.active = true;
      uiTouch.startX = cssX;
      uiTouch.startY = cssY;
      uiTouch.lastY = cssY;
      uiTouch.moved = false;
      uiTouch.scrollEl = scrollEl;
      uiTouch.targetEl = target;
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
    if (!uiTouch.moved) {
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
    if (fixState.moving) {
      handleFixPenEvent(ev);
      return;
    }

    if (fixState.ignoreUntilPenUp) {
      if (ev.type === 'pen') state.cursor = ev;
      if (ev.type !== 'pen' || !ev.touching) fixState.ignoreUntilPenUp = false;
      drawCursor();
      return;
    }

    if (ev.type === 'pen' && ev.touching) {
      const fxCssX = ev.x * state.sheetW;
      const fxCssY = ev.y * state.sheetH;
      if (document.elementFromPoint(fxCssX, fxCssY)?.closest('.fix-close')) {
        handleUiTouchEvent(ev, { modalOpen: false });
        return;
      }
    }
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

  if (!state.activeStroke && !ev.touching) {
    if (ev.y >= 0.84) {
      pillBar.classList.add('is-pen-open');
    } else if (ev.y < 0.78) {
      pillBar.classList.remove('is-pen-open');
    }
    if (pillBar.classList.contains('is-pen-open')) {
      updatePenHover(cssX, cssY);
    } else {
      clearPenHover();
    }
  }

  if (ev.touching && !state.activeStroke) {
    const hitPill = document.elementFromPoint(cssX, cssY)?.closest('#pillBar');
    if (hitPill) {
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
    }

    const pts = state.activeStroke.points;
    const prev = pts[pts.length - 1];
    if (!prev || Math.hypot(ev.x - prev.x, ev.y - prev.y) > 0.00025 || Math.abs(ev.p - prev.p) > 0.01) {
      pts.push({ x: ev.x, y: ev.y, p: ev.p });
      const ctx = inkCanvas.getContext('2d');
      ctx.save();
      ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
      drawStrokeSegment(ctx, state.activeStroke, Math.max(1, state.lastDrawnIndex), pts.length - 1);
      ctx.restore();
      state.lastDrawnIndex = pts.length - 1;
      updateActionButtons();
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
  connectModal.hidden = false;
  notifyHud('focusForInput');
  setTimeout(() => passwordInput.focus(), 40);
}

function closeConnectModal() {
  connectModal.hidden = true;
}

function applyStatus(msg) {
  state.connectionStatus = msg.status || 'disconnected';
  if (msg.host) hostInput.value = msg.host;
  if (msg.username) userInput.value = msg.username;

  statusDot.className = `status-dot is-${state.connectionStatus}`;
  pillBar.classList.toggle(
    'is-alert',
    state.connectionStatus === 'disconnected' || state.connectionStatus === 'error',
  );

  if (state.connectionStatus === 'connected') {
    statusBtn.title = `Conectado (${msg.deviceInfo?.deviceName || 'reMarkable'}) · Clic para desconectar`;
    submitConnectBtn.disabled = false;
    submitConnectBtn.textContent = 'Conectar';
    state.userDismissedModal = false;
    closeConnectModal();
  } else if (state.connectionStatus === 'connecting') {
    statusBtn.title = `Conectando a ${msg.host || '10.11.99.1'}…`;
    submitConnectBtn.disabled = true;
    submitConnectBtn.textContent = 'Conectando…';
  } else if (state.connectionStatus === 'error') {
    statusBtn.title = msg.error || 'Error de conexión';
    submitConnectBtn.disabled = false;
    submitConnectBtn.textContent = 'Conectar';
    openConnectModal(msg.error || 'No se pudo conectar');
  } else {
    statusBtn.title = 'Desconectado · Clic para conectar';
    submitConnectBtn.disabled = false;
    submitConnectBtn.textContent = 'Conectar';
    if (!state.hasSeenInitialStatus && !state.userDismissedModal) {
      if (rememberedCredentials && !autoConnectAttempted) {
        autoConnectAttempted = true;
        sendConnect(rememberedCredentials.host || '10.11.99.1', rememberedCredentials.username || 'root', rememberedCredentials.password);
      } else {
        openConnectModal();
      }
    }
  }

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
}

function clearPage() {
  if (state.activeStroke) {
    finalizeActiveStroke({ skipTripleTap: true });
  }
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
}

undoBtn.addEventListener('click', undo);
clearBtn.addEventListener('click', clearPage);

hideBtn.addEventListener('click', () => {
  notifyHud('minimize');
});

saveHistoryBtn.addEventListener('click', async () => {
  try {
    saveHistoryBtn.disabled = true;
    const res = await saveCurrentToHistory();
    showToast(res.empty ? 'Página vacía' : 'Guardado en historial');
  } catch (err) {
    showToast(`Error: ${err.message}`);
  } finally {
    saveHistoryBtn.disabled = false;
  }
});

historyBtn.addEventListener('click', () => {
  if (historyModal.hidden) {
    openHistoryModal();
  } else {
    closeHistoryModal();
  }
});

closeHistoryBtn.addEventListener('click', closeHistoryModal);

sendBtn.addEventListener('click', async () => {
  try {
    sendBtn.disabled = true;
    const res = await saveCurrentToHistory();
    if (res.empty) {
      showToast('Página vacía');
      return;
    }
    await sendHistoryToAgent(res.item.id);
  } catch (err) {
    showToast(`Error: ${err.message}`);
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

closeSettingsBtn.addEventListener('click', closeSettingsModal);

settingsForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const checked = agentList.querySelector('input[name="agent"]:checked');
  if (!checked) {
    showToast('Elige un agente disponible');
    return;
  }
  try {
    saveSettingsBtn.disabled = true;
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agent: checked.value, prompt: promptInput.value }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || 'No se pudieron guardar los ajustes');
    }
    closeSettingsModal();
    showToast('Ajustes guardados');
  } catch (err) {
    showToast(`Error: ${err.message}`);
  } finally {
    saveSettingsBtn.disabled = false;
  }
});

confirmCloseBtn.addEventListener('click', closeConfirm);
confirmCancelBtn.addEventListener('click', closeConfirm);
confirmDeleteBtn.addEventListener('click', async () => {
  const action = confirmAction;
  closeConfirm();
  if (!action) return;
  try {
    await action();
  } catch (err) {
    showToast(`Error: ${err.message}`);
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

connectForm.addEventListener('submit', (e) => {
  e.preventDefault();
  saveRememberedCredentials();
  sendConnect(hostInput.value.trim(), userInput.value.trim(), passwordInput.value);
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
connectWebSocket();
