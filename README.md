# reMarkable Live Viewer

Live viewer and remote control for a reMarkable 2 tablet over USB-C.

The app streams pen input from the tablet over SSH, renders every stroke in real time in a macOS desktop window, and lets you manage pages, keep a visual history, and send handwritten notes to AI coding agents.

## Features

- Real-time pen stroke rendering with pressure-sensitive, pen-like strokes.
- Eraser support, undo and clear page.
- macOS floating HUD built with AppKit and WKWebView (always on top, resizable, 3:4 aspect).
- Handwritten command gestures recognized with Apple Vision and a built-in stroke recognizer.
- Note history with thumbnails, load, autosave, delete confirmation and pen scrolling.
- Send the current page, or any saved note, to a terminal AI agent.
- Optional "remember password" for SSH credentials.
- Works in any modern browser at `http://127.0.0.1:3789` when the HUD is not needed.

## Requirements

- macOS 13 or newer (the HUD uses AppKit, WebKit and Vision).
- Node.js 18 or newer.
- Xcode Command Line Tools to build the HUD (`swiftc`).
- A reMarkable 2 tablet connected over USB-C.
- SSH access enabled on the tablet. The password is shown on the device under **Settings → Help → Copyrights**.
- The tablet must be reachable at `10.11.99.1` (the default USB-C network address).

## Installation

```bash
npm install
npm run build:hud
npm start
```

`npm start` starts the local server on port `3789` and opens the HUD. If the HUD binary is missing, it falls back to opening the web app in the default browser.

The server automatically tries the next free port if `3789` is taken. The actual URL is printed in the terminal.

## Usage

1. Connect the tablet with a USB-C cable.
2. Open the app and enter the tablet IP (`10.11.99.1`), user (`root`) and the SSH password.
3. Start writing. Strokes appear live in the HUD.
4. Optionally check **Remember password** to skip the connection form next time. Credentials are stored only in the browser's local storage.

### HUD controls

- Drag the top strip to move the window.
- The window keeps a 3:4 aspect ratio and can be resized between 210×280 and 600×800.
- The status dot shows the SSH connection state. Click it to disconnect.

### Handwritten commands

With the pen, tap the screen three times quickly to enter command mode, then draw one uppercase letter.

| Letter | Action |
| ------ | ------ |
| `N` | New page |
| `M` | Minimize the HUD |
| `H` | Open or close the history |
| `S` | Save the current page and start a new one |
| `F` | Open the current page in a floating window |

Command mode is cancelled automatically after a few seconds without input.

### Floating note (`F`)

The `F` command takes the current page and opens it in a floating always-on-top window.

- Move the pen and the window follows the pen movement, relative to where the pen was before. The cursor position on screen does not matter.
- Tap twice anywhere to fix the window in place (`Click two times to fix`).
- While the window is fixed you can keep writing on the page underneath, and start a new page without losing the reference.
- Press `Esc` to close it.

When the HUD is not running (plain browser), the note opens as an in-app floating window with the same behavior.

### History

- Every page is saved with a thumbnail and the original stroke data.
- A page loaded from history is autosaved after each stroke, so edits persist.
- The history shows up to four notes at a time. Drag vertically with the pen to scroll through the rest.
- Deleting a note asks for confirmation first.

### Sending notes to agents

Use the paper-plane button to send the current page, or the paper-plane button on a history card to send an existing note. The app saves the page first, renders it to PNG, and launches the selected agent.

Supported agents:

| Agent | Launch method |
| ----- | ------------- |
| OpenCode | `opencode run --file <png> "<prompt>"` |
| Command Code | `commandcode "<prompt>"` |
| Claude CLI | `claude "<prompt>"` or `claude-code "<prompt>"` |
| Antigravity CLI | `agy -i "<prompt>"` |
| Antigravity app | Copies the prompt to the clipboard and opens the note folder in the app |

Only installed agents are selectable. Terminal agents open in Terminal.app; macOS may ask for Automation permission on the first run.

The gear button opens the agent settings: choose the default agent and edit the prompt. Use `{file}` as the placeholder for the absolute path of the rendered PNG.

Settings are stored in `settings.json` in the project root.

## Configuration

Environment variables:

| Variable | Default | Description |
| -------- | ------- | ----------- |
| `PORT` | `3789` | HTTP port. Falls back to the next free port. |
| `RM_HOST` | `10.11.99.1` | Tablet SSH host for automatic connection. |
| `RM_USER` | `root` | Tablet SSH user. |
| `RM_PASSWORD` | – | Tablet SSH password for automatic connection. |
| `NO_OPEN` | – | Set to `1` to skip opening the HUD or browser. |

Command-line flags:

- `--no-open` – do not launch the viewer window.

## Project structure

```
server.mjs              HTTP server, WebSocket, SSH bridge and agent launcher
lib/evdev.mjs           reMarkable evdev pen event parser
public/index.html       Web app markup
public/app.js           Canvas rendering, commands, history and UI logic
public/recognizer.js    Offline handwritten command letter recognizer
public/gestures.js      Triple-tap detector
public/style.css        App styles
viewer/ReMarkableHUD.swift  macOS HUD (AppKit + WKWebView + Vision)
open-remarkable.command macOS double-click launcher
```

## Data and privacy

- `history/` stores saved pages as PNG plus JSON stroke data.
- `captures/` stores raw captures.
- `settings.json` stores the selected agent and prompt template.
- SSH credentials are kept in memory by the server and, only if requested, in the browser local storage. They are never written to disk by the server.

These runtime directories and files are ignored by Git.

## Troubleshooting

- **Cannot connect**: make sure USB-C is connected, SSH is enabled and the password is correct. The tablet must answer at `10.11.99.1`.
- **No strokes**: only pen input is streamed; finger input is not forwarded by the tablet driver.
- **HUD does not open**: build it with `npm run build:hud` and make sure `swiftc` is available.
- **Agent does not open**: check that the CLI is installed and available in `PATH`. Terminal.app needs Automation permission.
- **Terminal permission prompt**: allow the app to control Terminal in **System Settings → Privacy & Security → Automation**.
