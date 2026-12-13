<div align="center">

<img src="assets/icon-256.png" alt="OmniDownloader Logo" width="128" height="128"/>

# OmniDownloader

**A fast, IDM-style multi-connection download manager and torrent client for Windows — built with Electron, Node.js, multi-NIC network pooling, and Chrome/Firefox browser interceptors.**

![Electron](https://img.shields.io/badge/Electron-33.2-47848F?style=for-the-badge&logo=electron&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-JavaScript-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![WebTorrent](https://img.shields.io/badge/Torrents-WebTorrent-2E86DE?style=for-the-badge)
![License](https://img.shields.io/badge/License-MIT-5B4BFF?style=for-the-badge)

</div>

---

## What I Built

**OmniDownloader** replaces slow single-stream browser downloads with a desktop accelerator that splits files into parallel chunks, pools multiple active network connections (Wi-Fi + Ethernet + USB mobile tethering), intercepts downloads straight from Chrome/Edge/Firefox, and handles `.torrent` & `magnet:` links in one unified queue.

### Key Highlights
- **Up to 32 Concurrent Connections per File:** Splits downloads (`512 KB+`) into parallel byte-range segments with **dynamic work-stealing** — when one connection finishes early, it splits and helps finish slower active chunks.
- **Multi-Network Interface Pooling:** Discovers physical adapters (`Ethernet`, `Wi-Fi`, `USB/Mobile Tethering`) via Windows routing metrics (`route print`) while filtering out virtual adapters (Hyper-V, VMware, WSL, VPNs) so multiple connections can share bandwidth.
- **IDM-Style Browser Extensions (Chrome/Edge MV3 & Firefox):** Intercepts browser downloads automatically (passing along `Cookie`, `Referer`, and `User-Agent` headers so authenticated downloads don't fail) over a local HTTP API (`127.0.0.1:9669`) or `omnidl://` links.
- **Built-In Torrent & Magnet Engine:** Downloads `.torrent` files and `magnet:` URIs via `webtorrent` with tracker fallback and optional post-completion seeding toggle.
- **Crash-Safe Resume & Coalesced Disk Writes:** Buffers writes into `256 KB` blocks and persists segment state to `.omni.meta` every `2s` so paused or interrupted downloads resume exactly where they left off.
- **Auto-Categorization & System Tray:** Automatically sorts completed files (`Programs`, `Compressed`, `Videos`, `Music`, `Documents`, `Torrents`), watches the clipboard for direct file URLs, and runs quietly in the Windows tray.

---

## How It Works

```mermaid
flowchart LR
    A["Chrome / Edge / Firefox Extension"] -->|"POST 127.0.0.1:9669/download"| B["OmniDownloader Main (Electron)"]
    C["Clipboard URL Watcher / omnidl://"] --> B
    B --> D{"Source Type?"}
    D -->|"HTTP / HTTPS"| E["Segmented Engine (engine.js)"]
    D -->|"Magnet / .torrent"| F["WebTorrent Engine (torrent-engine.js)"]
    E --> G["HEAD / Range Probe + Cookie Jar"]
    G --> H["Parallel Chunks (1-32) + Work Stealing"]
    H --> I["NetworkPool (Wi-Fi + Ethernet + Mobile)"]
    I --> J["256 KB Coalesced Write + .omni.meta"]
    F --> J
    J --> K["Auto-Categorized Output Folder"]
```

1. **Capture:** The Chrome/Firefox extension (or clipboard monitor / manual URL modal) captures a download link along with its cookies and referer and sends it to `main.js` on `127.0.0.1:9669`.
2. **Route & Probe:** `main.js` routes `magnet:` / `.torrent` links to `torrent-engine.js` and HTTP/HTTPS URLs to `engine.js`, which resolves redirects, parses `Content-Disposition` filenames, and checks `Accept-Ranges` support.
3. **Accelerate & Pool:** `engine.js` divides the file into byte-range segments across `1–32` workers, uses `net-pool.js` to bind across available physical network interfaces, and runs a `1.5s` stall/speed monitor that steals work from slow connections.
4. **Persist Safely:** Data is written through `256 KB` coalesced buffers while `.omni.meta` tracks exact byte ranges for pause/resume recovery.

---

## Project Structure

```text
download-manager/
├── assets/               # App icons (icon.png, icon.ico, size variants)
├── browser-extension/    # Chrome / Edge Manifest V3 interceptor extension
├── firefox-extension/    # Firefox browser interceptor extension
├── engine.js             # Multi-connection segmented HTTP/HTTPS engine + work-stealing
├── net-pool.js           # Multi-NIC routing & physical interface pool
├── torrent-engine.js     # WebTorrent magnet & .torrent handler
├── main.js               # Electron main process, tray, clipboard watcher & HTTP API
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

### Build Windows Portable EXE
```bash
npm run dist
```

### Install the Browser Extension (Chrome / Edge)
1. Open `chrome://extensions/` (or `edge://extensions/`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and choose the `browser-extension/` folder.
