<p align="center">
  <img src="public/logo.svg" width="88" alt="reNote logo">
</p>

<h1 align="center">reNote</h1>

<p align="center"><em>Handwritten notes, right beside your work.</em></p>

<p align="center">
  A reMarkable 2 becomes a quiet, floating page on your desktop.<br>
  Write naturally, keep the good bits, and send a note along when it is ready.
</p>

<p align="center"><sub>macOS floating window · Linux and Windows in your browser</sub></p>

<p align="center">
  <img src="assets/readme/live-ink.png" width="390" alt="A handwritten page open in the reNote floating desktop window">
</p>

<p align="center"><sub>Live ink from your tablet, one cable away.</sub></p>

## A page that keeps up

<table>
  <tr>
    <td width="50%" align="center">
      <img src="assets/readme/pen-commands.png" width="300" alt="The blue command mode with a handwritten S gesture">
      <br><strong>Move at pen speed</strong><br>
      <sub>Triple-tap, draw a letter, and keep writing.</sub>
    </td>
    <td width="50%" align="center">
      <img src="assets/readme/note-history.png" width="300" alt="A gallery of saved handwritten notes">
      <br><strong>Pick up an old thought</strong><br>
      <sub>Browse saved pages with their original strokes.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="assets/readme/connect-tablet.png" width="300" alt="The reNote tablet connection screen">
      <br><strong>Connect over USB-C</strong><br>
      <sub>Use your tablet's SSH details and start writing.</sub>
    </td>
    <td width="50%" align="center">
      <img src="assets/readme/send-to-agent.png" width="300" alt="Choosing an installed coding agent for a note">
      <br><strong>Send a note onward</strong><br>
      <sub>Turn a page into an image for your coding agent.</sub>
    </td>
  </tr>
</table>

## Pen shortcuts

Triple-tap the page, then draw one uppercase letter.

<table>
  <tr>
    <td align="center"><kbd>N</kbd><br><sub>New page</sub></td>
    <td align="center"><kbd>S</kbd><br><sub>Save &amp; start fresh</sub></td>
    <td align="center"><kbd>F</kbd><br><sub>Float this note</sub></td>
    <td align="center"><kbd>H</kbd><br><sub>Open history</sub></td>
    <td align="center"><kbd>M</kbd><br><sub>Hide the window</sub></td>
  </tr>
</table>

## Start writing

You will need Node.js 18+, a reMarkable 2 connected over USB-C, and SSH enabled on the tablet. Its default USB address is `10.11.99.1`.

**macOS** — install the floating app and open it from Finder, Spotlight, or the Dock:

```sh
npm install
npm run install:macos
```

**Linux or Windows** — start the browser version with `./tools/run.sh` or `tools\run.cmd`.

The tablet's SSH password appears under **Settings → Help → Copyrights**. Notes stay on this machine; the password stays in memory unless you choose to remember it in your browser.

<p align="center"><sub>Make a mark. Keep moving.</sub></p>
