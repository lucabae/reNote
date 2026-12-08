import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { existsSync, statSync, accessSync, constants as fsConstants } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Client } from 'ssh2';
import { WebSocketServer } from 'ws';
import { EvdevPenParser } from './lib/evdev.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const CAPTURES_DIR = path.join(__dirname, 'captures');
const HISTORY_DIR = path.join(__dirname, 'history');
const SETTINGS_FILE = path.join(__dirname, 'settings.json');

const DEFAULT_PROMPT = 'Look at this note and read it: {file}';
const DEFAULT_ZOOM_ENABLED = true;
const DEFAULT_ZOOM_LEVEL = 1.8;
const MIN_ZOOM_LEVEL = 1.2;
const MAX_ZOOM_LEVEL = 3.0;

function normalizeZoomLevel(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_ZOOM_LEVEL;
  const clamped = Math.max(MIN_ZOOM_LEVEL, Math.min(MAX_ZOOM_LEVEL, num));
  return Math.round(clamped * 10) / 10;
}

const IS_MAC = process.platform === 'darwin';
const IS_WIN = process.platform === 'win32';

// Finder-launched apps (and some terminals) get a minimal PATH. Always look in
// the usual user tool directories too, otherwise CLIs like agy look "missing".
const EXTRA_BIN_DIRS = [
  path.join(os.homedir(), '.local', 'bin'),
  path.join(os.homedir(), 'bin'),
  path.join(os.homedir(), '.bun', 'bin'),
  path.join(os.homedir(), '.npm-global', 'bin'),
  '/opt/homebrew/bin',
  '/opt/homebrew/sbin',
  '/usr/local/bin',
  '/opt/local/bin',
];

const AGENTS = [
  { id: 'opencode', label: 'OpenCode', kind: 'terminal', bin: ['opencode'] },
  { id: 'commandcode', label: 'Command Code', kind: 'terminal', bin: ['commandcode'] },
  { id: 'claude', label: 'Claude CLI', kind: 'terminal', bin: ['claude', 'claude-code'] },
  { id: 'agy', label: 'Antigravity CLI (agy)', kind: 'terminal', bin: ['agy'] },
  { id: 'antigravity', label: 'Antigravity (app)', kind: 'app', app: 'Antigravity' },
];

function isExecutableFile(filePath) {
  try {
    if (!statSync(filePath).isFile()) return false;
    if (IS_WIN) return true;
    accessSync(filePath, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function binaryNames(name) {
  if (!IS_WIN) return [name];
  const exts = (process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean);
  const names = [name];
  for (const ext of exts) {
    names.push(name + ext.toLowerCase(), name + ext.toUpperCase());
  }
  return names;
}

function searchDirs() {
  const fromEnv = (process.env.PATH || '').split(path.delimiter);
  return [...new Set([...fromEnv, ...EXTRA_BIN_DIRS])].filter(Boolean);
}

function findBinary(bins) {
  const dirs = searchDirs();
  for (const bin of bins) {
    if (bin.includes(path.sep) && isExecutableFile(bin)) return bin;
    for (const name of binaryNames(bin)) {
      for (const dir of dirs) {
        const full = path.join(dir, name);
        if (isExecutableFile(full)) return full;
      }
    }
  }
  return null;
}

function isAgentAvailable(agent) {
  if (agent.kind === 'app') {
    if (!IS_MAC) return false;
    return ['/Applications', path.join(os.homedir(), 'Applications')].some((dir) =>
      existsSync(path.join(dir, `${agent.app}.app`)),
    );
  }
  return Boolean(findBinary(agent.bin));
}

async function loadSettings() {
  let stored = {};
  try {
    stored = JSON.parse(await fs.readFile(SETTINGS_FILE, 'utf8'));
  } catch {}
  const agent = AGENTS.some((a) => a.id === stored.agent) ? stored.agent : AGENTS[0].id;
  const prompt =
    typeof stored.prompt === 'string' && stored.prompt.trim() ? stored.prompt.trim() : DEFAULT_PROMPT;
  const zoomEnabled = typeof stored.zoomEnabled === 'boolean' ? stored.zoomEnabled : DEFAULT_ZOOM_ENABLED;
  const zoomLevel = normalizeZoomLevel(stored.zoomLevel);
  return { agent, prompt, zoomEnabled, zoomLevel };
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function runDetached(bin, args) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(bin, args, { detached: true, stdio: 'ignore' });
    } catch (err) {
      reject(err);
      return;
    }
    child.on('error', reject);
    child.on('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

function openInTerminal(command) {
  if (IS_MAC) {
    const escaped = command.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const script = `tell application "Terminal"\n  activate\n  do script "${escaped}"\nend tell`;
    return new Promise((resolve, reject) => {
      const child = spawn('osascript', ['-e', script]);
      let stderr = '';
      child.stderr.on('data', (chunk) => {
        stderr += chunk;
      });
      child.on('error', reject);
      child.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(stderr.trim() || 'Could not open Terminal'));
      });
    });
  }

  if (IS_WIN) {
    return runDetached('cmd.exe', ['/c', `start "" cmd /k ${command}`]);
  }

  const run = `${command}; exec bash`;
  const terminals = [
    ['x-terminal-emulator', ['-e', 'bash', '-lc', run]],
    ['gnome-terminal', ['--', 'bash', '-lc', run]],
    ['konsole', ['-e', 'bash', '-lc', run]],
    ['kitty', ['bash', '-lc', run]],
    ['alacritty', ['-e', 'bash', '-lc', run]],
    ['wezterm', ['start', '--', 'bash', '-lc', run]],
    ['xterm', ['-e', 'bash', '-lc', run]],
  ];
  for (const [bin, args] of terminals) {
    const found = findBinary([bin]);
    if (found) return runDetached(found, args);
  }

  // No terminal emulator found: run it in the background anyway.
  return runDetached('bash', ['-lc', command]);
}

function openExternal(url) {
  const target = IS_MAC
    ? ['open', [url]]
    : IS_WIN
      ? ['cmd.exe', ['/c', 'start', '', url]]
      : ['xdg-open', [url]];
  runDetached(target[0], target[1]).catch(() => {});
}

async function sendToAgent({ agentId, promptTemplate, filePath }) {
  const agent = AGENTS.find((a) => a.id === agentId) || AGENTS[0];
  const prompt = promptTemplate.includes('{file}')
    ? promptTemplate.split('{file}').join(filePath)
    : `${promptTemplate}\n\n${filePath}`;

  if (agent.kind === 'app') {
    if (!IS_MAC) {
      throw new Error(`${agent.label} is only available on macOS`);
    }
    if (!isAgentAvailable(agent)) {
      throw new Error(`${agent.label} is not installed`);
    }
    try {
      execFileSync('/usr/bin/pbcopy', { input: prompt });
    } catch {}
    const child = spawn('/usr/bin/open', ['-a', agent.app, path.dirname(filePath)], { detached: true, stdio: 'ignore' });
    child.unref();
    return { ok: true, agent: agent.id, agentLabel: agent.label, kind: 'app', copied: true };
  }

  const bin = findBinary(agent.bin);
  if (!bin) {
    throw new Error(`${agent.label} is not installed`);
  }

  let command;
  if (agent.id === 'opencode') {
    command = `${shellQuote(bin)} run --file ${shellQuote(filePath)} ${shellQuote(prompt)}`;
  } else if (agent.id === 'agy') {
    command = `${shellQuote(bin)} -i ${shellQuote(prompt)}`;
  } else {
    command = `${shellQuote(bin)} ${shellQuote(prompt)}`;
  }

  await openInTerminal(`cd ${shellQuote(path.dirname(filePath))} && ${command}`);
  return { ok: true, agent: agent.id, agentLabel: agent.label, kind: 'terminal', command };
}

function isSafeId(id) {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]+$/.test(id);
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function mapConnectionError(err, host) {
  const msg = String(err?.message || err || '');
  const code = err?.code || '';
  if (err?.level === 'client-authentication' || /authentication/i.test(msg)) {
    return 'Incorrect SSH password';
  }
  if (
    code === 'ETIMEDOUT' ||
    code === 'EHOSTUNREACH' ||
    code === 'ENETUNREACH' ||
    code === 'ECONNREFUSED' ||
    /timed out|timeout|unreachable|ECONNREFUSED/i.test(msg)
  ) {
    return `Cannot connect to ${host} — check the USB-C cable`;
  }
  return msg || `Error al conectar con ${host}`;
}

function detectEventSize(arch) {
  if (/^(aarch64|arm64|x86_64|amd64)$/i.test(arch)) {
    return 24;
  }
  return 16;
}

class RemarkableConnection {
  constructor(onStatus, onPenEvents) {
    this.onStatus = onStatus;
    this.onPenEvents = onPenEvents;

    this.client = null;
    this.stream = null;
    this.parser = null;
    this.generation = 0;

    this.state = {
      status: 'disconnected',
      host: '10.11.99.1',
      username: 'root',
      deviceInfo: null,
      error: null,
    };
  }

  getStatus() {
    return { ...this.state };
  }

  #setState(patch) {
    this.state = { ...this.state, ...patch };
    this.onStatus(this.getStatus());
  }

  async connect({ host = '10.11.99.1', username = 'root', password = '' }) {
    await this.disconnect({ silent: true });

    const cleanHost = String(host || '10.11.99.1').trim() || '10.11.99.1';
    const cleanUser = String(username || 'root').trim() || 'root';
    const gen = ++this.generation;

    this.#setState({
      status: 'connecting',
      host: cleanHost,
      username: cleanUser,
      deviceInfo: null,
      error: null,
    });

    const client = new Client();
    this.client = client;

    client.on('ready', async () => {
      if (gen !== this.generation) return;
      try {
        const deviceInfo = await this.#probeDevice(client);
        if (gen !== this.generation) return;

        this.parser = new EvdevPenParser({ eventSize: deviceInfo.eventSize });
        this.#startStream(client, deviceInfo, gen);
      } catch (err) {
        if (gen !== this.generation) return;
        this.#cleanupClient();
        this.#setState({
          status: 'error',
          deviceInfo: null,
          error: mapConnectionError(err, cleanHost),
        });
      }
    });

    client.on('error', (err) => {
      if (gen !== this.generation) return;
      this.#cleanupClient();
      this.#setState({
        status: 'error',
        deviceInfo: null,
        error: mapConnectionError(err, cleanHost),
      });
    });

    client.on('close', () => {
      if (gen !== this.generation) return;
      this.#cleanupClient();
      if (this.state.status === 'connected' || this.state.status === 'connecting') {
        this.#setState({
          status: 'disconnected',
          deviceInfo: null,
        });
      }
    });

    try {
      client.connect({
        host: cleanHost,
        port: 22,
        username: cleanUser,
        password: String(password ?? ''),
        readyTimeout: 10000,
        keepaliveInterval: 5000,
        keepaliveCountMax: 3,
      });
    } catch (err) {
      if (gen !== this.generation) return;
      this.#cleanupClient();
      this.#setState({
        status: 'error',
        deviceInfo: null,
        error: mapConnectionError(err, cleanHost),
      });
    }
  }

  #probeDevice(client) {
    const cmd =
      'uname -m; for d in /sys/class/input/event*; do echo "$(basename "$d"):$(cat "$d/device/name" 2>/dev/null)"; done';

    return new Promise((resolve, reject) => {
      client.exec(cmd, (err, stream) => {
        if (err) return reject(err);
        let stdout = '';
        let stderr = '';
        stream.on('data', (chunk) => {
          stdout += chunk.toString('utf8');
        });
        stream.stderr.on('data', (chunk) => {
          stderr += chunk.toString('utf8');
        });
        stream.on('close', (code) => {
          if (code !== 0 && !stdout.trim()) {
            return reject(new Error(stderr.trim() || `Probe exited with code ${code}`));
          }
          const lines = stdout
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean);
          const arch = lines[0] || 'armv7l';
          const eventSize = detectEventSize(arch);

          let devicePath = '/dev/input/event1';
          let deviceName = 'Wacom I2C Digitizer';

          for (const line of lines.slice(1)) {
            const idx = line.indexOf(':');
            if (idx === -1) continue;
            const dev = line.slice(0, idx).trim();
            const name = line.slice(idx + 1).trim();
            if (/wacom|digitizer|stylus|pen/i.test(name)) {
              devicePath = `/dev/input/${dev}`;
              deviceName = name;
              break;
            }
          }

          resolve({ arch, eventSize, devicePath, deviceName });
        });
      });
    });
  }

  #startStream(client, deviceInfo, gen) {
    // CRITICAL: Do NOT pass { pty: true } — TTY mangles binary evdev structs.
    client.exec(`/bin/cat ${deviceInfo.devicePath}`, (err, stream) => {
      if (gen !== this.generation) return;
      if (err) {
        this.#cleanupClient();
        this.#setState({
          status: 'error',
          deviceInfo: null,
          error: mapConnectionError(err, this.state.host),
        });
        return;
      }

      this.stream = stream;
      let stderrBuf = '';

      this.#setState({
        status: 'connected',
        deviceInfo,
        error: null,
      });

      stream.on('data', (chunk) => {
        if (gen !== this.generation || !this.parser) return;
        const events = this.parser.push(chunk);
        if (events.length > 0) {
          this.onPenEvents(events);
        }
      });

      stream.stderr.on('data', (chunk) => {
        stderrBuf += chunk.toString('utf8');
      });

      stream.on('close', (code) => {
        if (gen !== this.generation) return;
        this.stream = null;
        this.#cleanupClient();
        if (code && code !== 0 && stderrBuf.trim()) {
          this.#setState({
            status: 'error',
            deviceInfo: null,
            error: stderrBuf.trim(),
          });
        } else if (this.state.status === 'connected') {
          this.#setState({
            status: 'disconnected',
            deviceInfo: null,
          });
        }
      });
    });
  }

  #cleanupClient() {
    if (this.stream) {
      try {
        this.stream.signal('TERM');
      } catch {}
      try {
        this.stream.close();
      } catch {}
      this.stream = null;
    }
    if (this.client) {
      try {
        this.client.end();
      } catch {}
      this.client = null;
    }
    this.parser = null;
  }

  async disconnect({ silent = false } = {}) {
    this.generation++;
    this.#cleanupClient();
    if (!silent) {
      this.#setState({
        status: 'disconnected',
        deviceInfo: null,
        error: null,
      });
    }
  }
}

async function readJsonBody(req, limitBytes = 25 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > limitBytes) {
      throw new Error('Payload too large');
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

function formatTimestampForFilename(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(
    date.getHours(),
  )}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
}

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function serveStatic(reqPath, res) {
  const cleanPath = reqPath === '/' ? '/index.html' : reqPath;
  const resolved = path.resolve(PUBLIC_DIR, `.${cleanPath}`);
  if (!resolved.startsWith(PUBLIC_DIR + path.sep) && resolved !== PUBLIC_DIR) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  try {
    const content = await fs.readFile(resolved);
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(content);
  } catch {
    res.writeHead(404);
    res.end('Not Found');
  }
}

let hudProc = null;
let shuttingDown = false;
let lastWakeAt = 0;

function sendHudCommand(cmd) {
  if (hudProc && hudProc.stdin && !hudProc.stdin.destroyed && hudProc.stdin.writable) {
    try {
      hudProc.stdin.write(`${cmd}\n`);
    } catch {}
  }
}

function triggerWake() {
  const now = Date.now();
  if (now - lastWakeAt >= 350) {
    lastWakeAt = now;
    sendHudCommand('WAKE');
  }
}

function launchViewerWindow(url) {
  const hudBin = path.join(__dirname, 'viewer', 'ReMarkableHUD');
  const canUseHud = IS_MAC && existsSync(hudBin);
  if (!canUseHud) {
    openExternal(url);
    return;
  }
  hudProc = spawn(hudBin, [url], {
    stdio: ['pipe', 'inherit', 'inherit'],
  });
  hudProc.on('error', () => {
    hudProc = null;
    openExternal(url);
  });
  hudProc.on('exit', () => {
    hudProc = null;
    if (!shuttingDown) {
      shutdown();
    }
  });
}

async function listenWithFallback(server, startPort, maxAttempts = 20) {
  for (let i = 0; i < maxAttempts; i++) {
    const port = startPort + i;
    try {
      await new Promise((resolve, reject) => {
        const onError = (err) => {
          server.off('listening', onListening);
          reject(err);
        };
        const onListening = () => {
          server.off('error', onError);
          resolve();
        };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(port, '127.0.0.1');
      });
      return port;
    } catch (err) {
      if (err?.code !== 'EADDRINUSE' || i === maxAttempts - 1) {
        throw err;
      }
    }
  }
}

const clients = new Set();

function broadcast(payload) {
  const text = JSON.stringify(payload);
  for (const ws of clients) {
    if (ws.readyState === 1) {
      ws.send(text);
    }
  }
}

const rm = new RemarkableConnection(
  (status) => broadcast({ type: 'status', ...status }),
  (events) => {
    let shouldWake = false;
    for (const ev of events) {
      if (ev.type === 'pen' && ev.touching === true) {
        shouldWake = true;
      }
      broadcast(ev);
    }
    if (shouldWake) {
      triggerWake();
    }
  },
);

const httpServer = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1');

  if (req.method === 'GET' && url.pathname === '/api/status') {
    sendJson(res, 200, rm.getStatus());
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/settings') {
    const settings = await loadSettings();
    sendJson(res, 200, {
      ...settings,
      promptTemplate: DEFAULT_PROMPT,
      agents: AGENTS.map((agent) => ({
        id: agent.id,
        label: agent.label,
        kind: agent.kind,
        available: isAgentAvailable(agent),
      })),
    });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/settings') {
    try {
      const current = await loadSettings();
      const body = await readJsonBody(req);
      const agent = AGENTS.some((a) => a.id === body.agent) ? body.agent : current.agent;
      const prompt =
        typeof body.prompt === 'string' && body.prompt.trim()
          ? body.prompt.trim()
          : body.prompt === undefined
            ? current.prompt
            : DEFAULT_PROMPT;
      const zoomEnabled = typeof body.zoomEnabled === 'boolean' ? body.zoomEnabled : current.zoomEnabled;
      const zoomLevel = body.zoomLevel !== undefined ? normalizeZoomLevel(body.zoomLevel) : current.zoomLevel;
      const next = { agent, prompt, zoomEnabled, zoomLevel };
      await fs.writeFile(SETTINGS_FILE, JSON.stringify(next, null, 2));
      sendJson(res, 200, { ok: true, ...next });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err?.message || 'Could not save settings' });
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/hud/wake') {
    sendHudCommand('WAKE');
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/hud/hide') {
    sendHudCommand('HIDE');
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/hud/reload') {
    sendHudCommand('RELOAD');
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/history') {
    try {
      let entries = [];
      try {
        entries = await fs.readdir(HISTORY_DIR);
      } catch (err) {
        if (err?.code === 'ENOENT') {
          sendJson(res, 200, { items: [] });
          return;
        }
        throw err;
      }

      const items = [];
      for (const file of entries) {
        if (!file.endsWith('.json')) continue;
        try {
          const raw = await fs.readFile(path.join(HISTORY_DIR, file), 'utf8');
          const parsed = JSON.parse(raw);
          const id = parsed.id || file.slice(0, -5);
          if (!isSafeId(id)) continue;
          items.push({
            id,
            createdAt: parsed.createdAt || '',
            strokeCount: Array.isArray(parsed.strokes) ? parsed.strokes.length : 0,
            imageUrl: `/api/history/${id}.png`,
          });
        } catch {}
      }

      items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      sendJson(res, 200, { items });
    } catch (err) {
      sendJson(res, 500, { error: err?.message || 'Error al leer historial' });
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/history') {
    try {
      const body = await readJsonBody(req);
      const strokes = Array.isArray(body.strokes) ? body.strokes : [];
      await fs.mkdir(HISTORY_DIR, { recursive: true });
      const id = `${formatTimestampForFilename()}_${Math.random().toString(36).slice(2, 6)}`;
      const createdAt = new Date().toISOString();

      if (typeof body.pngDataUrl === 'string' && body.pngDataUrl.startsWith('data:image/png;base64,')) {
        const base64 = body.pngDataUrl.slice('data:image/png;base64,'.length);
        await fs.writeFile(path.join(HISTORY_DIR, `${id}.png`), Buffer.from(base64, 'base64'));
      }

      await fs.writeFile(
        path.join(HISTORY_DIR, `${id}.json`),
        JSON.stringify({ id, createdAt, strokes }, null, 2),
      );

      sendJson(res, 200, {
        ok: true,
        item: {
          id,
          createdAt,
          strokeCount: strokes.length,
          imageUrl: `/api/history/${id}.png`,
        },
      });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err?.message || 'Error al guardar en el historial' });
    }
    return;
  }

  if (url.pathname.startsWith('/api/history/')) {
    const tail = url.pathname.slice('/api/history/'.length);

    if (req.method === 'POST' && tail.endsWith('/send')) {
      const id = tail.slice(0, -'/send'.length);
      if (!isSafeId(id)) {
        sendJson(res, 400, { ok: false, error: 'Invalid ID' });
        return;
      }
      const pngPath = path.join(HISTORY_DIR, `${id}.png`);
      if (!existsSync(pngPath)) {
        sendJson(res, 400, { ok: false, error: 'La nota no tiene imagen' });
        return;
      }
      try {
        const settings = await loadSettings();
        const result = await sendToAgent({
          agentId: settings.agent,
          promptTemplate: settings.prompt,
          filePath: pngPath,
        });
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err?.message || 'Could not send to agent' });
      }
      return;
    }

    if (req.method === 'GET' && tail.endsWith('.png')) {
      const id = tail.slice(0, -4);
      if (!isSafeId(id)) {
        res.writeHead(400);
        res.end('Invalid ID');
        return;
      }
      try {
        const img = await fs.readFile(path.join(HISTORY_DIR, `${id}.png`));
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
        res.end(img);
      } catch {
        res.writeHead(404);
        res.end('Not Found');
      }
      return;
    }

    if (req.method === 'GET' && !tail.includes('/')) {
      if (!isSafeId(tail)) {
        sendJson(res, 400, { error: 'Invalid ID' });
        return;
      }
      try {
        const raw = await fs.readFile(path.join(HISTORY_DIR, `${tail}.json`), 'utf8');
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(raw);
      } catch {
        sendJson(res, 404, { error: 'Not Found' });
      }
      return;
    }

    if (req.method === 'PUT' && !tail.includes('/')) {
      if (!isSafeId(tail)) {
        sendJson(res, 400, { ok: false, error: 'Invalid ID' });
        return;
      }
      try {
        const jsonPath = path.join(HISTORY_DIR, `${tail}.json`);
        let createdAt = new Date().toISOString();
        try {
          const prev = JSON.parse(await fs.readFile(jsonPath, 'utf8'));
          if (prev?.createdAt) createdAt = prev.createdAt;
        } catch {}

        const body = await readJsonBody(req);
        const strokes = Array.isArray(body.strokes) ? body.strokes : [];
        await fs.mkdir(HISTORY_DIR, { recursive: true });

        if (typeof body.pngDataUrl === 'string' && body.pngDataUrl.startsWith('data:image/png;base64,')) {
          const base64 = body.pngDataUrl.slice('data:image/png;base64,'.length);
          await fs.writeFile(path.join(HISTORY_DIR, `${tail}.png`), Buffer.from(base64, 'base64'));
        }

        await fs.writeFile(jsonPath, JSON.stringify({ id: tail, createdAt, strokes }, null, 2));

        sendJson(res, 200, {
          ok: true,
          item: {
            id: tail,
            createdAt,
            strokeCount: strokes.length,
            imageUrl: `/api/history/${tail}.png`,
          },
        });
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err?.message || 'Error al actualizar la nota' });
      }
      return;
    }

    if (req.method === 'DELETE' && !tail.includes('/')) {
      if (!isSafeId(tail)) {
        sendJson(res, 400, { ok: false, error: 'Invalid ID' });
        return;
      }
      await fs.rm(path.join(HISTORY_DIR, `${tail}.png`), { force: true });
      await fs.rm(path.join(HISTORY_DIR, `${tail}.json`), { force: true });
      sendJson(res, 200, { ok: true });
      return;
    }
  }

  if (req.method === 'POST' && url.pathname === '/api/snapshot') {
    try {
      const body = await readJsonBody(req);
      await fs.mkdir(CAPTURES_DIR, { recursive: true });
      const stamp = formatTimestampForFilename();

      const saved = {};
      if (typeof body.pngDataUrl === 'string' && body.pngDataUrl.startsWith('data:image/png;base64,')) {
        const base64 = body.pngDataUrl.slice('data:image/png;base64,'.length);
        const pngPath = path.join(CAPTURES_DIR, `nota_${stamp}.png`);
        await fs.writeFile(pngPath, Buffer.from(base64, 'base64'));
        saved.pngPath = pngPath;
      }
      if (Array.isArray(body.strokes)) {
        const jsonPath = path.join(CAPTURES_DIR, `nota_${stamp}.json`);
        await fs.writeFile(jsonPath, JSON.stringify({ savedAt: new Date().toISOString(), strokes: body.strokes }, null, 2));
        saved.jsonPath = jsonPath;
      }

      sendJson(res, 200, { ok: true, ...saved });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err?.message || 'Error al guardar captura' });
    }
    return;
  }

  if (req.method === 'GET') {
    await serveStatic(url.pathname, res);
    return;
  }

  res.writeHead(405);
  res.end('Method Not Allowed');
});

const wss = new WebSocketServer({ server: httpServer });

wss.on('connection', (ws) => {
  clients.add(ws);
  ws.send(JSON.stringify({ type: 'status', ...rm.getStatus() }));

  ws.on('message', async (raw) => {
    try {
      const msg = JSON.parse(raw.toString('utf8'));
      if (msg?.type === 'connect') {
        await rm.connect({
          host: msg.host,
          username: msg.username,
          password: msg.password,
        });
      } else if (msg?.type === 'disconnect') {
        await rm.disconnect();
      }
    } catch (err) {
      ws.send(
        JSON.stringify({
          type: 'status',
          ...rm.getStatus(),
          error: err?.message || 'Invalid message',
        }),
      );
    }
  });

  ws.on('close', () => {
    clients.delete(ws);
  });
});

async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  sendHudCommand('QUIT');
  await rm.disconnect({ silent: true });
  for (const ws of clients) {
    try {
      ws.close();
    } catch {}
  }
  httpServer.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 1500).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

const basePort = Number(process.env.PORT) || 3789;
const port = await listenWithFallback(httpServer, basePort);
const viewerUrl = `http://127.0.0.1:${port}`;
console.log(`reNote listening on ${viewerUrl}`);

if (process.env.RM_PASSWORD) {
  rm.connect({
    host: process.env.RM_HOST || '10.11.99.1',
    username: process.env.RM_USER || 'root',
    password: process.env.RM_PASSWORD,
  });
}

const noOpen = process.argv.includes('--no-open') || process.env.NO_OPEN === '1';
if (!noOpen) {
  launchViewerWindow(viewerUrl);
}
