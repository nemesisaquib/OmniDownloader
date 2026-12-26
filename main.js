const { app, BrowserWindow, ipcMain, shell, dialog, clipboard, Tray, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { execFile } = require('child_process');
const { DownloadManager } = require('./engine');
const { isMagnetUrl, isLocalTorrentFile } = require('./torrent-engine');

const logFile = path.join(process.env.USERPROFILE || 'C:\\Users\\aquib', 'omni_lifecycle.log');
function log(msg) {
  try {
    fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${msg}\n`);
  } catch (e) {}
}

// Windows Chromium sandbox privilege bypass & V8 heap guard
app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=1024 --expose-gc');

log('App starting');

process.on('uncaughtException', (err) => {
  log(`UNCAUGHT EXCEPTION: ${err.stack || err}`);
});

process.on('unhandledRejection', (reason) => {
  log(`UNHANDLED REJECTION: ${reason.stack || reason}`);
});

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  log('Another instance of OmniDownloader is already running. Quitting duplicate.');
  app.quit();
  process.exit(0);
}

if (process.defaultApp) {
  if (process.argv.length >= 2) {
    app.setAsDefaultProtocolClient('omnidl', process.execPath, [path.resolve(process.argv[1])]);
  }
} else {
  app.setAsDefaultProtocolClient('omnidl');
}

let mainWindow;
let manager;
let tray = null;
let isQuitting = false;
let lastClipboardUrl = '';
let clipboardTimer = null;
let lastExtensionPing = 0;

const CLIPBOARD_EXT_RE = /\.(zip|rar|7z|tar|gz|bz2|xz|iso|exe|msi|bin|apk|dmg|pkg|mp4|mkv|avi|mov|webm|flv|mp3|wav|flac|m4a|aac|ogg|pdf|docx?|xlsx?|pptx?|csv|torrent)(\?.*)?$/i;

function getDefaultSettings() {
  return {
    autoStartImmediately: false,
    minimizeToTray: true,
    autoStartWithWindows: false,
    autoCategorize: true,
    useAllNetworks: true,
    watchClipboard: true,
    handleTorrentUrlsAsTorrents: true,
    seedAfterComplete: false,
    connections: 8,
    theme: 'light',
    defaultFolder: app.getPath('downloads')
  };
}

function getSettingsPath() {
  return path.join(app.getPath('userData'), 'omni_settings.json');
}

function loadSettings() {
  const defaults = getDefaultSettings();
  try {
    const sp = getSettingsPath();
    if (fs.existsSync(sp)) {
      const saved = JSON.parse(fs.readFileSync(sp, 'utf8'));
      return { ...defaults, ...saved };
    }
  } catch (e) {}
  return defaults;
}

function saveSettings(newSettings) {
  try {
    const sp = getSettingsPath();
    const current = loadSettings();
    const merged = { ...current, ...newSettings };
    fs.writeFileSync(sp, JSON.stringify(merged, null, 2), 'utf8');
    return merged;
  } catch (e) {
    return loadSettings();
  }
}

function startClipboardMonitor() {
  if (clipboardTimer) clearInterval(clipboardTimer);
  try {
    lastClipboardUrl = (clipboard.readText() || '').trim();
  } catch (e) {}

  clipboardTimer = setInterval(async () => {
    try {
      const settings = loadSettings();
      if (settings.watchClipboard === false) return;

      const text = (clipboard.readText() || '').trim();
      if (!text || text === lastClipboardUrl) return;
      lastClipboardUrl = text;

      if (!/^https?:\/\/\S+$/i.test(text)) return;
      let parsed;
      try { parsed = new URL(text); } catch (e) { return; }
      if (!CLIPBOARD_EXT_RE.test(parsed.pathname + parsed.search)) return;

      log(`Clipboard download URL detected: ${text}`);
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }

      if (settings.autoStartImmediately) {
        await manager.addDownload({
          url: text,
          connections: settings.connections || 8,
          autoCategorize: settings.autoCategorize !== false,
          useAllNetworks: settings.useAllNetworks !== false,
          autoStart: true
        });
      } else if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('browser-download-prompt', { url: text });
      }
    } catch (e) {}
  }, 1200);
}

function createTray() {
  if (tray) return;
  const iconPath = path.join(__dirname, 'assets', 'icon-32.png');

  try {
    tray = new Tray(iconPath);
  } catch (err) {
    log(`Tray creation error: ${err.message}`);
    return;
  }

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Open OmniDownloader',
      click: () => {
        if (mainWindow) {
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.focus();
        }
      }
    },
    {
      label: 'Add Download...',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.webContents.send('open-add-modal');
        }
      }
    },
    { type: 'separator' },
    {
      label: 'Open Downloads Folder',
      click: () => {
        shell.openPath(manager ? manager.defaultFolder : app.getPath('downloads'));
      }
    },
    { type: 'separator' },
    {
      label: 'Exit OmniDownloader',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);

  tray.setToolTip('OmniDownloader');
  tray.setContextMenu(contextMenu);
  tray.on('double-click', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function applyLoginItemSettings(enable) {
  const loginOpts = { openAtLogin: Boolean(enable), openAsHidden: true };
  if (process.platform === 'win32') {
    if (process.defaultApp && process.argv.length >= 2) {
      loginOpts.path = process.execPath;
      loginOpts.args = [path.resolve(process.argv[1]), '--hidden'];
    } else {
      loginOpts.args = ['--hidden'];
    }
  }
  app.setLoginItemSettings(loginOpts);
}

function isHiddenStartupLaunch(argv) {
  const args = Array.isArray(argv) ? argv : [];
  if (args.includes('--hidden') || args.includes('--minimized') || args.includes('--tray')) {
    return true;
  }
  try {
    const loginDefault = app.getLoginItemSettings();
    const loginHidden = process.platform === 'win32'
      ? app.getLoginItemSettings({ args: ['--hidden'] })
      : loginDefault;
    return Boolean(
      loginDefault.wasOpenedAtLogin ||
      loginDefault.wasOpenedAsHidden ||
      loginHidden.wasOpenedAtLogin ||
      loginHidden.wasOpenedAsHidden
    );
  } catch (e) {
    return false;
  }
}

function createWindow(showOnCreate = true) {
  log(`createWindow called (show=${showOnCreate})`);
  const settings = loadSettings();
  const isDark = settings.theme === 'dark';

  mainWindow = new BrowserWindow({
    width: 1160,
    height: 740,
    minWidth: 880,
    minHeight: 560,
    icon: path.join(__dirname, 'assets', 'icon.png'),
    backgroundColor: isDark ? '#1e1e1e' : '#f3f4f6',
    title: 'OmniDownloader',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    },
    autoHideMenuBar: true,
    show: Boolean(showOnCreate)
  });

  mainWindow.webContents.on('console-message', (e, level, msg, line, src) => {
    log(`RENDERER CONSOLE [${level}]: ${msg} (${src}:${line})`);
  });

  mainWindow.webContents.on('render-process-gone', (event, details) => {
    log(`RENDER PROCESS GONE: ${JSON.stringify(details)}`);
  });

  mainWindow.webContents.on('did-fail-load', (e, code, desc) => {
    log(`DID FAIL LOAD: ${code} - ${desc}`);
  });

  mainWindow.on('close', (e) => {
    const curSettings = loadSettings();
    if (!isQuitting && curSettings.minimizeToTray !== false) {
      e.preventDefault();
      mainWindow.hide();
      log('MainWindow minimized to tray');
    }
  });

  mainWindow.on('closed', () => {
    log('MainWindow event: closed');
    mainWindow = null;
  });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));
  log('loadFile called');
}

function handleProtocolUrl(rawUrl) {
  try {
    log(`Handling protocol url: ${rawUrl}`);
    const parsed = new URL(rawUrl);
    const downloadUrl = parsed.searchParams.get('url');
    const filename = parsed.searchParams.get('filename');
    if (downloadUrl && mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      mainWindow.webContents.send('browser-download-prompt', {
        url: downloadUrl,
        filename: filename
      });
    }
  } catch (e) {
    log(`Protocol url parsing error: ${e.message}`);
  }
}

function handleExternalArgs(commandLine) {
  if (!Array.isArray(commandLine)) return;
  for (const arg of commandLine) {
    if (!arg || typeof arg !== 'string') continue;
    if (arg.startsWith('omnidl://')) {
      handleProtocolUrl(arg);
      return;
    }
    if (isMagnetUrl(arg) || isLocalTorrentFile(arg)) {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
        mainWindow.webContents.send('browser-download-prompt', {
          url: arg,
          asTorrent: true
        });
      }
      return;
    }
  }
}

app.on('second-instance', (event, commandLine) => {
  log(`Second instance launched: ${JSON.stringify(commandLine)}`);
  const launchedHidden = Array.isArray(commandLine) && (
    commandLine.includes('--hidden') ||
    commandLine.includes('--minimized') ||
    commandLine.includes('--tray')
  );
  if (mainWindow && !launchedHidden) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
  handleExternalArgs(commandLine);
});

function startLocalApiServer() {
  const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
      res.writeHead(200);
      res.end();
      return;
    }

    if (req.method === 'GET' && req.url === '/ping') {
      lastExtensionPing = Date.now();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        status: 'ok',
        app: 'OmniDownloader',
        version: '2.0.0',
        activeDownloads: manager ? Array.from(manager.downloads.values()).filter(d => d.status === 'downloading').length : 0
      }));
      return;
    }

    if (req.method === 'POST' && req.url === '/download') {
      lastExtensionPing = Date.now();
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', async () => {
        try {
          const data = JSON.parse(body);
          if (data && data.url) {
            log(`Received download request from browser extension: ${data.url} (${data.filename || 'unknown'})`);

            if (mainWindow) {
              if (mainWindow.isMinimized()) mainWindow.restore();
              mainWindow.show();
              mainWindow.focus();
            }

            const currentSettings = loadSettings();
            const isTorrentCandidate = isMagnetUrl(data.url) ||
              isLocalTorrentFile(data.url) ||
              /\.torrent(\?.*)?$/i.test(data.url) ||
              /\.torrent$/i.test(data.filename || '') ||
              /bittorrent/i.test(data.mime || '');
            const useTorrentEngine = isMagnetUrl(data.url) || isLocalTorrentFile(data.url) ||
              (isTorrentCandidate && currentSettings.handleTorrentUrlsAsTorrents !== false && data.asTorrent !== false);

            if (currentSettings.autoStartImmediately || data.autoStart === true) {
              const item = await manager.addDownload({
                url: data.url,
                filename: data.filename,
                connections: data.connections || currentSettings.connections || 8,
                headers: data.headers,
                cookies: data.cookies,
                referrer: data.referrer,
                userAgent: data.userAgent,
                totalBytes: data.totalBytes,
                category: useTorrentEngine ? 'torrent' : data.category,
                asTorrent: useTorrentEngine,
                seedAfterComplete: currentSettings.seedAfterComplete === true,
                autoCategorize: currentSettings.autoCategorize !== false,
                useAllNetworks: currentSettings.useAllNetworks !== false,
                autoStart: true
              });

              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: true, item, mode: 'direct' }));
            } else {
              if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('browser-download-prompt', {
                  url: data.url,
                  filename: data.filename,
                  totalBytes: data.totalBytes,
                  referrer: data.referrer,
                  cookies: data.cookies,
                  userAgent: data.userAgent,
                  category: useTorrentEngine ? 'torrent' : data.category,
                  asTorrent: useTorrentEngine,
                  isTorrentCandidate: isTorrentCandidate
                });
              }

              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: true, mode: 'prompt' }));
            }
          } else {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Missing url' }));
          }
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: err.message }));
        }
      });
      return;
    }

    res.writeHead(404);
    res.end();
  });

  server.on('error', (err) => {
    log(`HTTP Server error: ${err.message}`);
  });

  server.listen(9669, '127.0.0.1', () => {
    log('Browser extension interception server listening on 127.0.0.1:9669');
  });
}

async function deleteFileFromDisk(filePath) {
  if (!filePath) return false;
  try {
    if (fs.existsSync(filePath)) {
      log(`Attempting to delete file from disk: ${filePath}`);
      try {
        await shell.trashItem(filePath);
        log(`shell.trashItem successfully trashed: ${filePath}`);
        return true;
      } catch (trashErr) {
        log(`shell.trashItem error (${trashErr.message}), falling back to fs.unlinkSync`);
      }
      try {
        fs.unlinkSync(filePath);
        log(`fs.unlinkSync succeeded for: ${filePath}`);
        return true;
      } catch (unlinkErr) {
        log(`fs.unlinkSync error: ${unlinkErr.message}`);
      }
    }
  } catch (err) {
    log(`deleteFileFromDisk exception: ${err.message}`);
  }
  return false;
}

async function removeDownloadFiles(dl) {
  if (!dl) return;
  const candidates = new Set();
  if (dl.filePath) candidates.add(dl.filePath);
  if (dl.torrentFilePath) candidates.add(dl.torrentFilePath);
  if (dl.destFolder && dl.filename) candidates.add(path.join(dl.destFolder, dl.filename));
  if (manager && manager.defaultFolder && dl.filename) {
    candidates.add(path.join(manager.defaultFolder, dl.filename));
    for (const sub of ['Videos', 'Programs', 'Compressed', 'Music', 'Documents', 'Torrents']) {
      candidates.add(path.join(manager.defaultFolder, sub, dl.filename));
    }
  }

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      const stat = fs.statSync(candidate);
      if (stat.isDirectory()) {
        try { await shell.trashItem(candidate); } catch (e) {
          try { fs.rmSync(candidate, { recursive: true, force: true }); } catch (e2) {}
        }
      } else {
        await deleteFileFromDisk(candidate);
      }
    }
    const meta1 = candidate + '.omni.meta';
    const meta2 = candidate + '.omni_meta';
    if (fs.existsSync(meta1)) { try { fs.unlinkSync(meta1); } catch (e) {} }
    if (fs.existsSync(meta2)) { try { fs.unlinkSync(meta2); } catch (e) {} }
  }
}

function runRegCommand(args) {
  return new Promise((resolve) => {
    execFile('reg.exe', args, { windowsHide: true, timeout: 4000 }, (err, stdout, stderr) => {
      resolve({ ok: !err, stdout: stdout || '', stderr: stderr || '' });
    });
  });
}

function getLaunchCommandForProtocol() {
  if (process.defaultApp && process.argv.length >= 2) {
    return `"${process.execPath}" "${path.resolve(process.argv[1])}" "%1"`;
  }
  return `"${process.execPath}" "%1"`;
}

function getBitTorrentExePath() {
  const candidates = [
    path.join(process.env.APPDATA || '', 'BitTorrent', 'BitTorrent.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'BitTorrent', 'BitTorrent.exe')
  ];
  return candidates.find(p => p && fs.existsSync(p)) || null;
}

async function getTorrentAssociationsStatus() {
  if (process.platform !== 'win32') {
    return { magnet: 'unsupported', torrent: 'unsupported', bitTorrentInstalled: false };
  }
  const magRes = await runRegCommand(['query', 'HKCU\\Software\\Classes\\Magnet\\shell\\open\\command', '/ve']);
  const torRes = await runRegCommand(['query', 'HKCU\\Software\\Classes\\.torrent', '/ve']);

  const detect = (out) => {
    const lower = out.toLowerCase();
    if (lower.includes('omnidownloader')) return 'omnidownloader';
    if (lower.includes('bittorrent')) return 'bittorrent';
    return 'other';
  };

  return {
    magnet: detect(magRes.stdout),
    torrent: detect(torRes.stdout),
    bitTorrentInstalled: Boolean(getBitTorrentExePath())
  };
}

async function setTorrentAssociations(target) {
  if (process.platform !== 'win32') return await getTorrentAssociationsStatus();
  if (target === 'omnidownloader') {
    const cmd = getLaunchCommandForProtocol();
    await runRegCommand(['add', 'HKCU\\Software\\Classes\\Magnet', '/ve', '/t', 'REG_SZ', '/d', 'Magnet URI', '/f']);
    await runRegCommand(['add', 'HKCU\\Software\\Classes\\Magnet', '/v', 'URL Protocol', '/t', 'REG_SZ', '/d', '', '/f']);
    await runRegCommand(['add', 'HKCU\\Software\\Classes\\Magnet\\shell\\open\\command', '/ve', '/t', 'REG_SZ', '/d', cmd, '/f']);
    await runRegCommand(['add', 'HKCU\\Software\\Classes\\OmniDownloader.torrent', '/ve', '/t', 'REG_SZ', '/d', 'Torrent File', '/f']);
    await runRegCommand(['add', 'HKCU\\Software\\Classes\\OmniDownloader.torrent\\shell\\open\\command', '/ve', '/t', 'REG_SZ', '/d', cmd, '/f']);
    await runRegCommand(['add', 'HKCU\\Software\\Classes\\.torrent', '/ve', '/t', 'REG_SZ', '/d', 'OmniDownloader.torrent', '/f']);
  } else if (target === 'bittorrent') {
    const btPath = getBitTorrentExePath();
    if (btPath) {
      const btCmd = `"${btPath}" "%1"`;
      await runRegCommand(['add', 'HKCU\\Software\\Classes\\Magnet', '/ve', '/t', 'REG_SZ', '/d', 'Magnet URI', '/f']);
      await runRegCommand(['add', 'HKCU\\Software\\Classes\\Magnet', '/v', 'URL Protocol', '/t', 'REG_SZ', '/d', '', '/f']);
      await runRegCommand(['add', 'HKCU\\Software\\Classes\\Magnet\\shell\\open\\command', '/ve', '/t', 'REG_SZ', '/d', btCmd, '/f']);
      await runRegCommand(['add', 'HKCU\\Software\\Classes\\.torrent', '/ve', '/t', 'REG_SZ', '/d', 'BitTorrent', '/f']);
    }
  }
  return await getTorrentAssociationsStatus();
}

app.whenReady().then(() => {
  log('app.whenReady resolved');
  try {
    const initialSettings = loadSettings();
    const defaultDownloadPath = initialSettings.defaultFolder || app.getPath('downloads');
    const appDataDir = app.getPath('userData');
    manager = new DownloadManager(defaultDownloadPath, appDataDir);
    manager.useAllNetworks = initialSettings.useAllNetworks !== false;
    if (initialSettings.autoStartWithWindows === true) {
      applyLoginItemSettings(true);
    }

    ipcMain.handle('add-download', async (event, options) => manager.addDownload(options));
    ipcMain.handle('probe-url', async (event, options) => manager.probeUrl(options));
    ipcMain.handle('pause-download', (event, id) => { manager.pauseDownload(id); return true; });
    ipcMain.handle('resume-download', (event, id) => { manager.resumeDownload(id); return true; });
    ipcMain.handle('cancel-download', (event, id) => manager.cancelDownload(id));
    ipcMain.handle('clear-completed', () => manager.clearCompleted());
    ipcMain.handle('delete-download', async (event, { id, deleteFile }) => {
      const dl = manager.downloads.get(id);
      const res = manager.deleteDownload(id, deleteFile);
      if (deleteFile && dl) {
        await removeDownloadFiles(dl);
      }
      return res;
    });
    ipcMain.handle('delete-multiple-downloads', async (event, { ids, deleteFile }) => {
      if (Array.isArray(ids)) {
        for (const id of ids) {
          const dl = manager.downloads.get(id);
          manager.deleteDownload(id, deleteFile);
          if (deleteFile && dl) {
            await removeDownloadFiles(dl);
          }
        }
      }
      return true;
    });
    ipcMain.handle('get-all-downloads', () => manager.getAll());
    ipcMain.handle('get-default-folder', () => manager.defaultFolder);
    ipcMain.handle('get-network-interfaces', () => manager.getNetworkInterfaces());
    ipcMain.handle('get-extension-status', () => ({
      listening: true,
      port: 9669,
      connectedRecently: lastExtensionPing > 0 && (Date.now() - lastExtensionPing < 45000),
      lastPing: lastExtensionPing
    }));
    ipcMain.handle('get-settings', () => loadSettings());
    ipcMain.handle('save-settings', (event, s) => {
      const saved = saveSettings(s);
      if (manager) {
        manager.useAllNetworks = saved.useAllNetworks !== false;
        if (saved.defaultFolder) {
          manager.defaultFolder = saved.defaultFolder;
        }
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setBackgroundColor(saved.theme === 'dark' ? '#1e1e1e' : '#f3f4f6');
      }
      return saved;
    });
    ipcMain.handle('set-login-item', (event, enable) => {
      applyLoginItemSettings(enable);
      return true;
    });

    ipcMain.handle('select-directory', async () => {
      const result = await dialog.showOpenDialog(mainWindow, {
        properties: ['openDirectory', 'createDirectory'],
        title: 'Select Destination Folder'
      });
      if (!result.canceled && result.filePaths.length > 0) return result.filePaths[0];
      return null;
    });
    ipcMain.handle('select-torrent-file', async () => {
      const result = await dialog.showOpenDialog(mainWindow, {
        properties: ['openFile'],
        title: 'Open .torrent File',
        filters: [{ name: 'Torrent Files', extensions: ['torrent'] }]
      });
      if (!result.canceled && result.filePaths.length > 0) return result.filePaths[0];
      return null;
    });
    ipcMain.handle('set-torrent-files', (event, { id, selectedIndices }) => {
      return manager ? manager.setTorrentFiles(id, selectedIndices) : null;
    });
    ipcMain.handle('get-torrent-associations', () => getTorrentAssociationsStatus());
    ipcMain.handle('set-torrent-associations', (event, target) => setTorrentAssociations(target));
    ipcMain.handle('open-file', async (event, filePath) => {
      if (filePath) await shell.openPath(filePath);
      return true;
    });
    ipcMain.handle('open-folder', (event, filePath) => {
      if (filePath) shell.showItemInFolder(filePath);
      return true;
    });
    ipcMain.handle('read-clipboard', () => clipboard.readText());
    ipcMain.handle('write-clipboard', (event, text) => {
      if (typeof text === 'string') {
        lastClipboardUrl = text.trim();
        clipboard.writeText(text);
      }
      return true;
    });
    ipcMain.handle('get-extension-paths', () => ({
      chromium: path.join(__dirname, 'browser-extension'),
      firefox: path.join(__dirname, 'firefox-extension')
    }));
    ipcMain.handle('open-browser-extensions', async () => {
      const extDir = path.join(__dirname, 'browser-extension');
      lastClipboardUrl = extDir;
      clipboard.writeText(extDir);
      shell.openPath(extDir);
      const { exec } = require('child_process');
      const cmds = [
        'start "" chrome "chrome://extensions"',
        'start "" brave "brave://extensions"',
        'start "" msedge "edge://extensions"',
        'start "" firefox "about:debugging#/runtime/this-firefox"'
      ];
      for (const c of cmds) {
        exec(c, { windowsHide: true }, () => {});
      }
      return extDir;
    });

    manager.on('item-progress', (data) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('download-progress', data);
    });
    manager.on('item-status', (data) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('download-status', data);
    });
    manager.on('item-completed', (data) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('download-completed', data);
    });
    manager.on('item-probed', (data) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('download-probed', data);
    });
    manager.on('item-deleted', (id) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('download-deleted', id);
    });

    const hasExternalArg = process.argv.some(arg => arg && (arg.startsWith('omnidl://') || isMagnetUrl(arg) || isLocalTorrentFile(arg)));
    const startHidden = !hasExternalArg && isHiddenStartupLaunch(process.argv);

    createWindow(!startHidden);
    createTray();
    startLocalApiServer();
    startClipboardMonitor();

    if (hasExternalArg && mainWindow) {
      mainWindow.webContents.once('did-finish-load', () => {
        handleExternalArgs(process.argv);
      });
    }
  } catch (err) {
    log(`Error in whenReady: ${err.stack || err}`);
  }
});

app.on('before-quit', async () => {
  isQuitting = true;
  log('app event: before-quit');
  if (manager && typeof manager.shutdown === 'function') {
    try { await manager.shutdown(); } catch (e) {}
  }
});

app.on('window-all-closed', () => {
  log('app event: window-all-closed');
  const settings = loadSettings();
  if (settings.minimizeToTray === false) {
    app.quit();
  }
});

app.on('will-quit', () => {
  log('app event: will-quit');
});

app.on('quit', (e, code) => {
  log(`app event: quit with code ${code}`);
});
