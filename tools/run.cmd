@echo off
rem Start the viewer on Windows. The HUD is macOS-only, so this opens the web
rem app in your default browser.
setlocal
cd /d "%~dp0\.."

where node >nul 2>nul
if errorlevel 1 (
  echo error: Node.js 18 or newer is required ^(https://nodejs.org^).
  exit /b 1
)

if not exist node_modules (
  echo Installing dependencies...
  call npm install
  if errorlevel 1 exit /b 1
)

node server.mjs %*
