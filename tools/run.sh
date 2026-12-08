#!/usr/bin/env bash
# Start the viewer in the terminal. Works on macOS and Linux.
#
# macOS: opens the native HUD window if the binary exists (build it with
#        `npm run build:hud`).
# Linux: opens the web app in your default browser, since the HUD is AppKit.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if ! command -v node >/dev/null 2>&1; then
  echo "error: Node.js 18 or newer is required (https://nodejs.org)." >&2
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "Installing dependencies..."
  npm install
fi

if [ "$(uname -s)" = "Darwin" ] && [ ! -x viewer/ReMarkableHUD ] && command -v swiftc >/dev/null 2>&1; then
  echo "Building the macOS HUD..."
  npm run build:hud
fi

exec node server.mjs "$@"
