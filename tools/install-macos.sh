#!/usr/bin/env bash
# Build the macOS HUD + .app bundle and install it into /Applications
# (falling back to ~/Applications). Afterwards you can launch it from Finder,
# Spotlight or the Dock.
#
#   bash tools/install-macos.sh            # build, install and open
#   bash tools/install-macos.sh --no-open  # build and install only
#   bash tools/install-macos.sh --force    # reinstall without asking
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

APP_NAME="reMarkable Live Viewer"
OPEN_AFTER=1
for arg in "$@"; do
  case "$arg" in
    --no-open) OPEN_AFTER=0 ;;
  esac
done

if [ "$(uname -s)" != "Darwin" ]; then
  echo "error: the .app bundle is macOS only. On Linux use ./tools/run.sh, on Windows tools\\run.cmd." >&2
  exit 1
fi

if ! command -v node >/dev/null 2>&1; then
  echo "error: Node.js 18 or newer is required (https://nodejs.org)." >&2
  exit 1
fi
if ! command -v swiftc >/dev/null 2>&1; then
  echo "error: Xcode Command Line Tools are required to build the HUD (xcode-select --install)." >&2
  exit 1
fi

[ -d node_modules ] || npm install
npm run build:hud
npm run build:app

DEST="/Applications"
DEST_APP="$DEST/$APP_NAME.app"
if [ ! -d "$DEST" ] || [ ! -w "$DEST" ]; then
  DEST="$HOME/Applications"
  DEST_APP="$DEST/$APP_NAME.app"
  mkdir -p "$DEST"
fi

rm -rf "$DEST_APP"
cp -R "dist/$APP_NAME.app" "$DEST_APP"

/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister \
  -f "$DEST_APP" >/dev/null 2>&1 || true

echo "Installed: $DEST_APP"
if [ "$OPEN_AFTER" = "1" ]; then
  open "$DEST_APP"
fi
