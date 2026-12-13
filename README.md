<div align="center">

<img src="assets/icon-256.png" alt="OmniDownloader Logo" width="128" height="128"/>

# OmniDownloader

**Multi-connection desktop download manager & torrent client for Windows**

![Electron](https://img.shields.io/badge/Electron-33.2-47848F?style=for-the-badge&logo=electron&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-JavaScript-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![WebTorrent](https://img.shields.io/badge/Torrents-WebTorrent-2E86DE?style=for-the-badge)
![License](https://img.shields.io/badge/License-MIT-5B4BFF?style=for-the-badge)

</div>

---

## Features

- **Multi-Connection Segmented Engine (`engine.js`):** Splits HTTP/HTTPS downloads into concurrent segments (`512 KB+` threshold) with dynamic work-stealing, `256 KB` write coalescing, stall detection, and automatic resume/retry.
- **Multi-Network Interface Pooling (`net-pool.js`):** Discovers active physical network adapters (Ethernet, Wi-Fi, USB/mobile tethering) via OS routing metrics while filtering out virtual adapters.
- **Torrent & Magnet Support (`torrent-engine.js`):** Built-in `webtorrent` support for `.torrent` files and `magnet:` links with tracker fallback.
- **Browser Interception Extensions (`browser-extension/`, `firefox-extension/`):** IDM-style Chromium (Chrome/Edge) and Firefox extensions communicating with the desktop app over local HTTP (`127.0.0.1:9669`) and `omnidl://` protocol links.
- **Smart Organization & Tray Integration:** Automatic file categorization (`Programs`, `Compressed`, `Videos`, `Music`, `Documents`, `Torrents`), clipboard URL watcher, dark/light themes, and background system tray mode.

---

## Project Structure

```text
download-manager/
├── assets/               # App icons (icon.png, icon.ico, size variants)
├── browser-extension/    # Chrome / Edge Manifest V3 interceptor extension
├── firefox-extension/    # Firefox browser interceptor extension
├── engine.js             # Multi-connection segmented HTTP/HTTPS engine
├── net-pool.js           # Multi-NIC routing & interface pool
├── torrent-engine.js     # WebTorrent magnet & .torrent handler
├── main.js               # Electron main process, tray & local API server
├── preload.js            # Context-isolated IPC bridge
├── renderer.js           # Desktop UI controller
├── index.html            # Desktop UI layout
├── styles.css            # Desktop UI styles (light & dark themes)
└── sync.js               # Release app synchronization script
```

---

## Getting Started

### Run from Source
```bash
npm install
npm start
```

### Build Windows Portable Package
```bash
npm run dist
```

### Load Browser Extension (Chrome / Edge)
1. Open `chrome://extensions/` (or `edge://extensions/`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the `browser-extension` folder.
