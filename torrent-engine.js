const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const { URL } = require('url');

const DEFAULT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const FALLBACK_TRACKERS = [
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.stealth.si:80/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'udp://exodus.desync.com:6969/announce',
  'udp://open.demonii.com:1337/announce',
  'udp://tracker.openbittorrent.com:6969/announce',
  'http://tracker.opentrackr.org:1337/announce',
  'https://tracker.tamersunion.org:443/announce',
  'wss://tracker.openwebtorrent.com'
];

let _wtModulePromise = null;
let _parseTorrentPromise = null;
let _sharedClient = null;
let _clientInitPromise = null;

async function getParseTorrent() {
  if (!_parseTorrentPromise) {
    _parseTorrentPromise = import('parse-torrent');
  }
  return _parseTorrentPromise;
}

async function getWebTorrentClient() {
  if (_sharedClient && !_sharedClient.destroyed) {
    return _sharedClient;
  }
  if (_clientInitPromise) {
    return _clientInitPromise;
  }
  _clientInitPromise = (async () => {
    if (!_wtModulePromise) {
      _wtModulePromise = import('webtorrent');
    }
    const mod = await _wtModulePromise;
    const WebTorrent = mod.default;
    const client = new WebTorrent({
      utp: false,
      dht: true,
      tracker: true,
      lsd: true,
      webSeeds: true,
      utPex: true,
      maxConns: 220,
      downloadLimit: -1,
      uploadLimit: -1
    });
    client.on('error', (err) => {
      console.error('[TorrentEngine] Client error:', err && err.message ? err.message : err);
    });
    _sharedClient = client;
    _clientInitPromise = null;
    return client;
  })();
  return _clientInitPromise;
}

async function destroyWebTorrentClient() {
  if (_sharedClient && !_sharedClient.destroyed) {
    const c = _sharedClient;
    _sharedClient = null;
    await new Promise((resolve) => {
      try {
        c.destroy(() => resolve());
      } catch (e) {
        resolve();
      }
    });
  }
}

function fetchTorrentBuffer(targetUrl, options = {}, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    if (redirectCount > 10) return reject(new Error('Too many redirects fetching .torrent'));
    let parsedUrl;
    try {
      parsedUrl = new URL(targetUrl);
    } catch (e) {
      return reject(e);
    }
    const protocol = parsedUrl.protocol === 'https:' ? https : http;
    const headers = {
      'User-Agent': options.userAgent || DEFAULT_UA,
      'Accept': 'application/x-bittorrent, */*',
      ...(options.headers || {})
    };
    if (options.cookies) headers['Cookie'] = options.cookies;
    if (options.referrer) headers['Referer'] = options.referrer;

    const req = protocol.request(targetUrl, { method: 'GET', headers, timeout: 15000 }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        try {
          const nextUrl = new URL(res.headers.location, targetUrl).href;
          return fetchTorrentBuffer(nextUrl, options, redirectCount + 1).then(resolve, reject);
        } catch (e) {
          return reject(e);
        }
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`Server returned HTTP ${res.statusCode} for .torrent`));
      }
      const chunks = [];
      let total = 0;
      res.on('data', (chunk) => {
        total += chunk.length;
        if (total > 32 * 1024 * 1024) {
          req.destroy();
          return reject(new Error('.torrent file too large (> 32 MB)'));
        }
        chunks.push(chunk);
      });
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    });
    req.on('timeout', () => { req.destroy(); reject(new Error('Timed out fetching .torrent')); });
    req.on('error', reject);
    req.end();
  });
}

function sanitizeTorrentName(name) {
  return String(name || 'Torrent Download').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || 'Torrent Download';
}

function isMagnetUrl(input) {
  return typeof input === 'string' && /^magnet:\?/i.test(input.trim());
}

function isLocalTorrentFile(input) {
  if (typeof input !== 'string') return false;
  const trimmed = input.trim();
  if (/^file:\/\//i.test(trimmed)) {
    try {
      const p = new URL(trimmed).pathname.replace(/^\/([a-zA-Z]:)/, '$1');
      return p.toLowerCase().endsWith('.torrent') && fs.existsSync(p);
    } catch (e) {
      return false;
    }
  }
  return trimmed.toLowerCase().endsWith('.torrent') && fs.existsSync(trimmed);
}

function normalizeLocalPath(input) {
  if (/^file:\/\//i.test(input.trim())) {
    return decodeURIComponent(new URL(input.trim()).pathname.replace(/^\/([a-zA-Z]:)/, '$1'));
  }
  return input.trim();
}

async function probeTorrentSource(source, options = {}) {
  const { default: parseTorrent, toMagnetURI } = await getParseTorrent();
  let parsed = null;
  let torrentBuffer = null;
  let sourceType = 'magnet';

  if (Buffer.isBuffer(source)) {
    torrentBuffer = source;
    sourceType = 'file';
    parsed = await parseTorrent(torrentBuffer);
  } else if (isMagnetUrl(source)) {
    sourceType = 'magnet';
    parsed = await parseTorrent(source.trim());
  } else if (isLocalTorrentFile(source)) {
    const localPath = normalizeLocalPath(source);
    torrentBuffer = fs.readFileSync(localPath);
    sourceType = 'file';
    parsed = await parseTorrent(torrentBuffer);
  } else if (/^https?:\/\//i.test(String(source || '').trim())) {
    torrentBuffer = await fetchTorrentBuffer(source.trim(), options);
    sourceType = 'url';
    parsed = await parseTorrent(torrentBuffer);
  } else {
    throw new Error('Unsupported torrent source');
  }

  const files = Array.isArray(parsed.files)
    ? parsed.files.map((f, index) => ({
        index,
        name: f.name,
        path: f.path,
        length: f.length || 0,
        downloaded: 0,
        progress: 0,
        selected: true
      }))
    : [];

  const totalBytes = parsed.length || files.reduce((s, f) => s + f.length, 0);

  return {
    kind: 'torrent',
    sourceType,
    infoHash: parsed.infoHash || '',
    filename: sanitizeTorrentName(parsed.name || parsed.dn || 'Torrent Download'),
    magnetURI: toMagnetURI(parsed),
    totalBytes,
    files,
    hasMetadata: files.length > 0,
    announce: parsed.announce || [],
    torrentBuffer
  };
}

class TorrentItem extends EventEmitter {
  constructor(options) {
    super();
    this.id = options.id || ('tor_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8));
    this.kind = 'torrent';
    this.url = options.url; // magnet URI, local .torrent path, or http .torrent URL
    this.destFolder = options.destFolder;
    this.metaDir = options.metaDir || path.join(this.destFolder, '.omni_torrents');
    this.filename = sanitizeTorrentName(options.filename || 'Fetching torrent metadata...');
    this.category = 'torrent';
    this.supportsRanges = true;
    this.useAllNetworks = false;

    this.infoHash = options.infoHash || '';
    this.magnetURI = options.magnetURI || (isMagnetUrl(this.url) ? this.url : '');
    this.sourceFilePath = options.sourceFilePath || (isLocalTorrentFile(this.url) ? normalizeLocalPath(this.url) : null);
    this.torrentFilePath = options.torrentFilePath || null;
    this.filePath = options.filePath || null;

    this.totalBytes = options.totalBytes || 0;
    this.downloadedBytes = options.downloadedBytes || 0;
    this.uploadedBytes = options.uploadedBytes || 0;
    this.speed = 0;
    this.uploadSpeed = 0;
    this.numPeers = 0;
    this.eta = 0;
    this.progress = this.totalBytes > 0 ? Math.min(1, this.downloadedBytes / this.totalBytes) : 0;

    this.status = options.status || 'queued'; // queued, probing, downloading, paused, completed, error, canceled
    this.error = options.error || null;
    this.files = Array.isArray(options.files) ? options.files : [];
    this.selectedFiles = Array.isArray(options.selectedFiles) ? options.selectedFiles : null;
    this.seedAfterComplete = Boolean(options.seedAfterComplete);
    this.connections = 0;
    this.chunks = [];
    this.activeInterfaces = [];

    this._headers = options.headers || {};
    this._cookies = options.cookies || '';
    this._referrer = options.referrer || '';
    this._userAgent = options.userAgent || '';

    this._torrent = null;
    this._pollTimer = null;
    this._isPaused = false;
    this._pendingBuffer = options.torrentBuffer || null;
    this.checking = false;
    this.checkProgress = 0;
    this._destroyPromise = null;
    this._lastBitfieldSaveAt = 0;
    this._lastSwarmOptimizeAt = 0;
    this._lastDiscoveryBoostAt = 0;
  }

  toJSON() {
    return {
      id: this.id,
      kind: 'torrent',
      url: this.url,
      filename: this.filename,
      destFolder: this.destFolder,
      filePath: this.filePath,
      totalBytes: this.totalBytes,
      downloadedBytes: this.downloadedBytes,
      uploadedBytes: this.uploadedBytes,
      status: this.status,
      error: this.error,
      checking: Boolean(this.checking),
      checkProgress: this.checkProgress || 0,
      connections: this.numPeers,
      numPeers: this.numPeers,
      speed: this.speed,
      uploadSpeed: this.uploadSpeed,
      eta: this.eta,
      progress: this.progress,
      category: this.category,
      supportsRanges: true,
      useAllNetworks: false,
      infoHash: this.infoHash,
      magnetURI: this.magnetURI,
      torrentFilePath: this.torrentFilePath,
      sourceFilePath: this.sourceFilePath,
      selectedFiles: this.selectedFiles,
      seedAfterComplete: this.seedAfterComplete,
      files: this.files.map(f => ({
        index: f.index,
        name: f.name,
        path: f.path,
        length: f.length,
        downloaded: f.downloaded,
        progress: f.progress,
        selected: f.selected
      })),
      chunks: [],
      activeInterfaces: []
    };
  }

  async probe() {
    if (this._isPaused || this.status === 'canceled') return;
    this.status = 'probing';
    this.emit('status-changed', this.toJSON());

    try {
      const info = await probeTorrentSource(this._pendingBuffer || this.sourceFilePath || this.magnetURI || this.url, {
        headers: this._headers,
        cookies: this._cookies,
        referrer: this._referrer,
        userAgent: this._userAgent
      });
      this.infoHash = info.infoHash || this.infoHash;
      if (info.filename) this.filename = info.filename;
      if (info.magnetURI) this.magnetURI = info.magnetURI;
      if (info.totalBytes > 0) this.totalBytes = info.totalBytes;
      if (info.files && info.files.length > 0) {
        this.files = info.files;
        this._applySelectionFlagsToModel();
      }
      if (info.torrentBuffer) {
        this._pendingBuffer = info.torrentBuffer;
        this._saveTorrentFile(info.torrentBuffer);
      }
    } catch (err) {
      this.error = err.message || 'Failed to parse torrent';
    }
  }

  _saveTorrentFile(buf) {
    if (!buf || !this.infoHash) return;
    try {
      if (!fs.existsSync(this.metaDir)) {
        fs.mkdirSync(this.metaDir, { recursive: true });
      }
      const target = path.join(this.metaDir, `${this.infoHash}.torrent`);
      fs.writeFileSync(target, buf);
      this.torrentFilePath = target;
    } catch (e) {}
  }

  _getBitfieldPath() {
    if (!this.infoHash) return null;
    return path.join(this.metaDir, `${this.infoHash}.bitfield`);
  }

  _getCheckStatePath() {
    if (!this.infoHash) return null;
    return path.join(this.metaDir, `${this.infoHash}.checkstate.json`);
  }

  _saveBitfield(force = false) {
    const t = this._torrent;
    if (!t || !t.bitfield || !t.bitfield.buffer || !this.infoHash) return;
    if (!t.ready) return;
    const now = Date.now();
    if (!force && now - this._lastBitfieldSaveAt < 2500) return;
    this._lastBitfieldSaveAt = now;
    try {
      if (!fs.existsSync(this.metaDir)) {
        fs.mkdirSync(this.metaDir, { recursive: true });
      }
      const target = this._getBitfieldPath();
      if (target) {
        fs.writeFileSync(target, Buffer.from(t.bitfield.buffer));
      }
    } catch (e) {}
  }

  _loadBitfield(expectedPieceCount) {
    const p = this._getBitfieldPath();
    if (!p || !fs.existsSync(p) || !expectedPieceCount) return null;
    try {
      const buf = fs.readFileSync(p);
      const expectedBytes = Math.ceil(expectedPieceCount / 8);
      if (buf.length === expectedBytes) return buf;
    } catch (e) {}
    return null;
  }

  _clearSavedBitfield() {
    for (const p of [this._getBitfieldPath(), this._getCheckStatePath()]) {
      if (p && fs.existsSync(p)) {
        try { fs.unlinkSync(p); } catch (e) {}
      }
    }
  }

  _resolveDiskFiles(parsed) {
    const rawFiles = Array.isArray(parsed.files) && parsed.files.length > 0
      ? parsed.files
      : [{ path: parsed.name || this.filename, length: parsed.length || 0, offset: 0 }];

    let runningOffset = 0;
    return rawFiles.map((f, index) => {
      const length = f.length || 0;
      const offset = typeof f.offset === 'number' ? f.offset : runningOffset;
      runningOffset = offset + length;
      const rel = String(f.path || f.name || '').replace(/[<>:"|?*\x00-\x1f]/g, '');
      const diskPath = path.resolve(this.destFolder, rel);
      let exists = false;
      let diskSize = 0;
      let mtimeMs = 0;
      try {
        const st = fs.statSync(diskPath);
        if (st.isFile()) {
          exists = true;
          diskSize = st.size;
          mtimeMs = st.mtimeMs;
        }
      } catch (e) {}
      return { index, path: rel, diskPath, offset, length, exists, diskSize, mtimeMs };
    });
  }

  async _fastVerifyExistingFiles(parsed) {
    if (!parsed || !Array.isArray(parsed.pieces) || parsed.pieces.length === 0 || !parsed.pieceLength) {
      return null;
    }

    const totalPieces = parsed.pieces.length;
    const pieceLength = parsed.pieceLength;
    const totalLength = parsed.length || 0;
    const fileInfos = this._resolveDiskFiles(parsed);
    const anyOnDisk = fileInfos.some(f => f.exists && f.diskSize > 0);
    if (!anyOnDisk) {
      return null;
    }

    const expectedBytes = Math.ceil(totalPieces / 8);
    const bf = Buffer.alloc(expectedBytes);
    const filesSig = fileInfos.map(f => `${f.diskSize}:${Math.round(f.mtimeMs)}`).join('|');
    const checkStatePath = this._getCheckStatePath();

    let startPiece = 0;
    let verifiedBytes = 0;
    if (checkStatePath && fs.existsSync(checkStatePath)) {
      try {
        const saved = JSON.parse(fs.readFileSync(checkStatePath, 'utf8'));
        if (saved && saved.filesSig === filesSig && saved.bitfieldBase64 && Number.isInteger(saved.nextPiece)) {
          const prevBf = Buffer.from(saved.bitfieldBase64, 'base64');
          if (prevBf.length === expectedBytes) {
            prevBf.copy(bf);
            startPiece = Math.max(0, Math.min(totalPieces, saved.nextPiece));
            for (let k = 0; k < startPiece; k++) {
              if (bf[k >> 3] & (128 >> (k & 7))) {
                const pStart = k * pieceLength;
                const pEnd = Math.min(totalLength, pStart + pieceLength);
                verifiedBytes += (pEnd - pStart);
              }
            }
          }
        }
      } catch (e) {}
    }

    this.checking = true;
    this.checkProgress = startPiece / totalPieces;
    this.status = 'downloading';
    this.speed = 0;
    this.uploadSpeed = 0;
    this.numPeers = 0;
    this.connections = 0;
    this.eta = 0;
    if (verifiedBytes > 0 && this.totalBytes > 0) {
      this.downloadedBytes = Math.min(this.totalBytes, verifiedBytes);
      this.progress = Math.min(1, this.downloadedBytes / this.totalBytes);
    }
    this.emit('status-changed', this.toJSON());

    const handles = new Map();
    const pieceBuf = Buffer.allocUnsafe(pieceLength);
    let lastEmitAt = Date.now();
    let fileCursor = 0;

    const saveCheckpoint = (nextPiece) => {
      if (!checkStatePath) return;
      try {
        if (!fs.existsSync(this.metaDir)) fs.mkdirSync(this.metaDir, { recursive: true });
        fs.writeFileSync(checkStatePath, JSON.stringify({
          nextPiece,
          filesSig,
          bitfieldBase64: bf.toString('base64')
        }), 'utf8');
      } catch (e) {}
    };

    try {
      for (let i = startPiece; i < totalPieces; i++) {
        if (this._isPaused || this.status === 'canceled') {
          saveCheckpoint(i);
          return null;
        }

        const pStart = i * pieceLength;
        const pEnd = Math.min(totalLength, pStart + pieceLength);
        const pLen = pEnd - pStart;

        while (fileCursor < fileInfos.length && (fileInfos[fileCursor].offset + fileInfos[fileCursor].length) <= pStart) {
          fileCursor++;
        }

        let canReadAll = true;
        const slices = [];
        for (let fiIdx = fileCursor; fiIdx < fileInfos.length; fiIdx++) {
          const fi = fileInfos[fiIdx];
          if (fi.offset >= pEnd) break;
          if (fi.length === 0) continue;
          const overlapStart = Math.max(pStart, fi.offset);
          const overlapEnd = Math.min(pEnd, fi.offset + fi.length);
          const localStart = overlapStart - fi.offset;
          const localEnd = overlapEnd - fi.offset;
          if (!fi.exists || fi.diskSize < localEnd) {
            canReadAll = false;
            break;
          }
          slices.push({
            fi,
            localStart,
            len: overlapEnd - overlapStart,
            bufOffset: overlapStart - pStart
          });
        }

        if (canReadAll && slices.length > 0) {
          let readOk = true;
          for (const sl of slices) {
            let fh = handles.get(sl.fi.diskPath);
            if (!fh) {
              fh = await fs.promises.open(sl.fi.diskPath, 'r');
              handles.set(sl.fi.diskPath, fh);
            }
            const { bytesRead } = await fh.read(pieceBuf, sl.bufOffset, sl.len, sl.localStart);
            if (bytesRead !== sl.len) {
              readOk = false;
              break;
            }
          }
          if (readOk) {
            const actualHex = crypto.createHash('sha1').update(pieceBuf.subarray(0, pLen)).digest('hex');
            if (actualHex === parsed.pieces[i]) {
              bf[i >> 3] |= (128 >> (i & 7));
              verifiedBytes += pLen;
            }
          }
        }

        if ((i & 7) === 7) {
          await new Promise(resolve => setImmediate(resolve));
        }

        if (i > 0 && i % 250 === 0) {
          saveCheckpoint(i + 1);
        }

        const now = Date.now();
        if (now - lastEmitAt >= 250 || i === totalPieces - 1) {
          lastEmitAt = now;
          this.checkProgress = (i + 1) / totalPieces;
          if (this.totalBytes > 0) {
            this.downloadedBytes = Math.min(this.totalBytes, verifiedBytes);
            this.progress = Math.min(1, this.downloadedBytes / this.totalBytes);
          }
          this.emit('progress', this.toJSON());
        }
      }

      if (!fs.existsSync(this.metaDir)) {
        fs.mkdirSync(this.metaDir, { recursive: true });
      }
      const bfPath = this._getBitfieldPath();
      if (bfPath) {
        fs.writeFileSync(bfPath, bf);
      }
      if (checkStatePath && fs.existsSync(checkStatePath)) {
        try { fs.unlinkSync(checkStatePath); } catch (e) {}
      }
      this.checkProgress = 1;
      return bf;
    } finally {
      for (const fh of handles.values()) {
        try { await fh.close(); } catch (e) {}
      }
    }
  }

  _applySelectionFlagsToModel() {
    if (!Array.isArray(this.files) || this.files.length === 0) return;
    const selSet = Array.isArray(this.selectedFiles) ? new Set(this.selectedFiles) : null;
    this.files.forEach((f, idx) => {
      f.selected = selSet ? selSet.has(idx) : true;
    });
    const selected = this.files.filter(f => f.selected);
    this.totalBytes = selected.reduce((sum, f) => sum + (f.length || 0), 0);
  }

  _applySelectionToActiveTorrent() {
    if (!this._torrent || !Array.isArray(this._torrent.files)) return;
    const selSet = Array.isArray(this.selectedFiles) ? new Set(this.selectedFiles) : null;
    this._torrent.files.forEach((file, idx) => {
      const shouldSelect = selSet ? selSet.has(idx) : true;
      try {
        if (shouldSelect) file.select();
        else file.deselect();
      } catch (e) {}
    });
  }

  setFileSelection(selectedIndices) {
    this.selectedFiles = Array.isArray(selectedIndices) ? selectedIndices : null;
    this._applySelectionFlagsToModel();
    this._applySelectionToActiveTorrent();
    this._syncFromTorrent();
    this.emit('status-changed', this.toJSON());
  }

  _syncFromTorrent() {
    const t = this._torrent;
    if (!t) return;

    if (t.name) this.filename = sanitizeTorrentName(t.name);
    if (t.infoHash) this.infoHash = t.infoHash;
    if (t.magnetURI) this.magnetURI = t.magnetURI;

    const selSet = Array.isArray(this.selectedFiles) ? new Set(this.selectedFiles) : null;

    if (Array.isArray(t.files) && t.files.length > 0) {
      this.files = t.files.map((f, index) => {
        const selected = selSet ? selSet.has(index) : true;
        return {
          index,
          name: f.name,
          path: f.path,
          length: f.length || 0,
          downloaded: f.downloaded || 0,
          progress: f.progress || 0,
          selected
        };
      });

      const activeFiles = this.files.filter(f => f.selected);
      const calcTotal = activeFiles.reduce((s, f) => s + f.length, 0);
      const calcDownloaded = activeFiles.reduce((s, f) => s + Math.min(f.length, f.downloaded), 0);

      this.totalBytes = calcTotal;
      this.downloadedBytes = calcDownloaded;
      this.progress = calcTotal > 0 ? Math.min(1, calcDownloaded / calcTotal) : (t.progress || 0);

      if (t.files.length === 1) {
        this.filePath = path.join(this.destFolder, t.files[0].path);
      } else {
        this.filePath = path.join(this.destFolder, t.name || this.filename);
      }
    } else {
      this.totalBytes = t.length || this.totalBytes;
      this.downloadedBytes = t.downloaded || this.downloadedBytes;
      this.progress = t.progress || 0;
    }

    this.uploadedBytes = t.uploaded || 0;
    this.speed = Math.round(t.downloadSpeed || 0);
    this.uploadSpeed = Math.round(t.uploadSpeed || 0);
    this.numPeers = t.numPeers || 0;
    this.connections = this.numPeers;

    if (this.speed > 0 && this.totalBytes > this.downloadedBytes) {
      this.eta = Math.round((this.totalBytes - this.downloadedBytes) / this.speed);
    } else {
      this.eta = 0;
    }
  }

  _isSelectedDownloadDone() {
    if (!this._torrent) return false;
    if (!Array.isArray(this.selectedFiles) || this.files.length === 0) {
      return Boolean(this._torrent.done);
    }
    const selSet = new Set(this.selectedFiles);
    const activeFiles = this._torrent.files.filter((_, idx) => selSet.has(idx));
    if (activeFiles.length === 0) return false;
    return activeFiles.every(f => f.done || f.downloaded >= f.length);
  }

  async start() {
    if (this.status === 'canceled') return;
    this._isPaused = false;
    this.error = null;
    this.checking = this.files.length > 0;
    this.checkProgress = 0;

    if (this._destroyPromise) {
      try { await this._destroyPromise; } catch (e) {}
    }
    if (this._isPaused || this.status === 'canceled') return;

    if (!fs.existsSync(this.destFolder)) {
      fs.mkdirSync(this.destFolder, { recursive: true });
    }

    this.status = this.files.length > 0 ? 'downloading' : 'probing';
    this.emit('status-changed', this.toJSON());

    try {
      const client = await getWebTorrentClient();
      if (this._isPaused || this.status === 'canceled') return;

      // Resolve cached/local .torrent buffer or HTTP URL if needed
      let torrentInput = null;
      if (this._pendingBuffer) {
        torrentInput = this._pendingBuffer;
      } else if (this.torrentFilePath && fs.existsSync(this.torrentFilePath)) {
        torrentInput = fs.readFileSync(this.torrentFilePath);
      } else if (this.sourceFilePath && fs.existsSync(this.sourceFilePath)) {
        torrentInput = fs.readFileSync(this.sourceFilePath);
      } else if (this.magnetURI) {
        torrentInput = this.magnetURI;
      } else if (/^https?:\/\//i.test(this.url)) {
        const buf = await fetchTorrentBuffer(this.url, {
          headers: this._headers,
          cookies: this._cookies,
          referrer: this._referrer,
          userAgent: this._userAgent
        });
        this._pendingBuffer = buf;
        torrentInput = buf;
      } else {
        torrentInput = this.url;
      }

      if (this._isPaused || this.status === 'canceled') return;

      // Remove any existing handle with same infoHash before adding
      if (this.infoHash) {
        const existing = await client.get(this.infoHash);
        if (existing) {
          await new Promise((res) => existing.destroy({ destroyStore: false }, res));
        }
      }

      let parsedMeta = null;
      if (Buffer.isBuffer(torrentInput)) {
        try {
          const { default: parseTorrent } = await getParseTorrent();
          parsedMeta = await parseTorrent(torrentInput);
          if (parsedMeta && parsedMeta.infoHash && !this.infoHash) {
            this.infoHash = parsedMeta.infoHash;
          }
        } catch (e) {}
      }

      let savedBitfield = null;
      if (parsedMeta && Array.isArray(parsedMeta.pieces) && parsedMeta.pieces.length > 0) {
        const diskFiles = this._resolveDiskFiles(parsedMeta);
        const anyOnDisk = diskFiles.some(f => f.exists && f.diskSize > 0);
        if (!anyOnDisk) {
          this._clearSavedBitfield();
        } else {
          savedBitfield = this._loadBitfield(parsedMeta.pieces.length);
          if (!savedBitfield) {
            savedBitfield = await this._fastVerifyExistingFiles(parsedMeta);
            if (this._isPaused || this.status === 'canceled') {
              this.checking = false;
              return;
            }
          }
        }
      }

      const addOpts = {
        path: this.destFolder,
        strategy: 'rarest',
        maxWebConns: 16,
        uploads: 14,
        noPeersIntervalTime: 10
      };
      const existingAnnounce = parsedMeta && Array.isArray(parsedMeta.announce) ? parsedMeta.announce : [];
      if (existingAnnounce.length > 0 || (typeof torrentInput === 'string' && isMagnetUrl(torrentInput))) {
        addOpts.announce = Array.from(new Set([...existingAnnounce, ...FALLBACK_TRACKERS]));
      } else if (Buffer.isBuffer(torrentInput)) {
        addOpts.announce = FALLBACK_TRACKERS;
      }
      if (savedBitfield) {
        addOpts.bitfield = savedBitfield;
      }

      const torrent = client.add(torrentInput, addOpts);
      this._torrent = torrent;

      torrent.on('wire', (wire) => {
        if (this._isPaused || this.status === 'canceled') return;
        wire._omniConnectedAt = Date.now();
        wire._omniLastBytes = wire.downloaded || 0;
        wire._omniLastCheckedAt = wire._omniConnectedAt;

        if (wire.type !== 'webSeed' && typeof wire.setTimeout === 'function') {
          try { wire.setTimeout(15000, true); } catch (e) {}
        }

        wire.on('unchoke', () => {
          if (this._isPaused || this.status === 'canceled' || !torrent.ready) return;
          this._primeWirePipeline(torrent, wire);
        });
      });

      torrent.on('error', (err) => {
        if (this._isPaused || this.status === 'canceled') return;
        this.checking = false;
        this.status = 'error';
        this.error = err.message || 'Torrent error';
        this._stopPolling();
        this.emit('error', this.error);
        this.emit('status-changed', this.toJSON());
      });

      torrent.on('verified', () => {
        if (this._isPaused || this.status === 'canceled') return;
        this._saveBitfield(false);
      });

      torrent.on('ready', () => {
        if (this._isPaused || this.status === 'canceled') return;
        this.checking = false;
        this.checkProgress = 1;
        this._saveBitfield(true);
        this._syncFromTorrent();
        this.emit('status-changed', this.toJSON());
      });

      const onMetadata = () => {
        if (this._isPaused || this.status === 'canceled') return;
        this.status = 'downloading';
        this.checking = !torrent.ready;
        if (torrent.torrentFile) {
          this._saveTorrentFile(Buffer.from(torrent.torrentFile));
        }
        this._applySelectionToActiveTorrent();
        this._syncFromTorrent();
        this.emit('status-changed', this.toJSON());
      };

      if (torrent.metadata) {
        onMetadata();
      } else {
        torrent.once('metadata', onMetadata);
      }

      torrent.on('done', () => {
        if (this._isPaused || this.status === 'canceled') return;
        this.checking = false;
        this._saveBitfield(true);
        this._handleCompletion();
      });

      this._startPolling();
    } catch (err) {
      if (!this._isPaused && this.status !== 'canceled') {
        this.checking = false;
        this.status = 'error';
        this.error = err.message || 'Failed to start torrent';
        this._stopPolling();
        this.emit('error', this.error);
        this.emit('status-changed', this.toJSON());
      }
    }
  }

  _handleCompletion() {
    this._syncFromTorrent();
    if (this.totalBytes > 0) {
      this.downloadedBytes = this.totalBytes;
      this.progress = 1;
    }
    this.status = 'completed';
    this.speed = 0;
    this.uploadSpeed = 0;
    this.numPeers = 0;
    this.eta = 0;
    this._stopPolling();

    const t = this._torrent;
    if (t && !this.seedAfterComplete) {
      this._torrent = null;
      try {
        t.destroy({ destroyStore: false });
      } catch (e) {}
    }

    this.emit('completed', this.toJSON());
    this.emit('status-changed', this.toJSON());
  }

  _primeWirePipeline(torrent, wire) {
    if (!torrent || !wire || wire.destroyed || wire.peerChoking || !torrent.ready) return;
    if (!Array.isArray(torrent.pieces) || !torrent.bitfield || typeof torrent._request !== 'function') return;

    const reqq = (wire.peerExtendedHandshake && typeof wire.peerExtendedHandshake.reqq === 'number' && wire.peerExtendedHandshake.reqq > 0)
      ? wire.peerExtendedHandshake.reqq
      : 64;
    const targetReqs = Math.min(reqq, 16);
    if (wire.requests && wire.requests.length >= targetReqs) return;

    // Quickly seed initial block requests on newly unchoked peers instead of stalling on a 1-block slow-start
    const total = torrent.pieces.length;
    const stride = Math.max(1, Math.floor(total / 256));
    const startOffset = Math.floor(Math.random() * stride);
    let attempts = 0;

    for (let idx = startOffset; idx < total && attempts < 120; idx += stride) {
      if (wire.requests.length >= targetReqs) break;
      if (!torrent.pieces[idx] || torrent.bitfield.get(idx)) continue;
      if (wire.peerPieces && !wire.peerPieces.get(idx)) continue;
      attempts++;
      try {
        while (wire.requests.length < targetReqs && torrent._request(wire, idx, false)) {
          // fill pipeline up to targetReqs
        }
      } catch (e) {
        break;
      }
    }
  }

  _optimizeSwarm() {
    const t = this._torrent;
    if (!t || !t.ready || t.destroyed || this._isPaused || this.status === 'canceled') return;
    const now = Date.now();
    if (now - this._lastSwarmOptimizeAt < 8000) return;
    this._lastSwarmOptimizeAt = now;

    // Replenish peers via DHT if swarm is thin
    if (t.numPeers < 25 && t.discovery && (now - this._lastDiscoveryBoostAt >= 25000)) {
      this._lastDiscoveryBoostAt = now;
      try {
        if (t.discovery.dht && typeof t.discovery.dht.lookup === 'function') {
          t.discovery.dht.lookup(t.infoHash);
        }
        if (t.discovery.tracker && typeof t.discovery.tracker.update === 'function') {
          t.discovery.tracker.update();
        }
      } catch (e) {}
    }

    // Recycle stagnant/choked peers when new peers are waiting in WebTorrent's dial queue
    const wires = Array.isArray(t.wires) ? t.wires : [];
    const queueLen = Array.isArray(t._queue) ? t._queue.length : 0;
    if (queueLen === 0 || wires.length < 45) return;

    const candidates = [];
    for (const wire of wires) {
      if (!wire || wire.destroyed) continue;
      const connectedAt = wire._omniConnectedAt || now;
      const ageMs = now - connectedAt;
      const curBytes = wire.downloaded || 0;
      const prevBytes = wire._omniLastBytes || 0;
      const dtSec = Math.max(1, (now - (wire._omniLastCheckedAt || connectedAt)) / 1000);
      const recentRate = (curBytes - prevBytes) / dtSec;

      wire._omniLastBytes = curBytes;
      wire._omniLastCheckedAt = now;

      if (wire.peerChoking && ageMs >= 25000 && recentRate < 1024) {
        candidates.push({ wire, score: ageMs });
      } else if (ageMs >= 35000 && recentRate < 2048 && (typeof wire.downloadSpeed === 'function' ? wire.downloadSpeed() : 0) < 2048) {
        candidates.push({ wire, score: ageMs * 0.5 });
      }
    }

    if (candidates.length === 0) return;
    candidates.sort((a, b) => b.score - a.score);
    const dropLimit = Math.min(8, queueLen, candidates.length);
    for (let i = 0; i < dropLimit; i++) {
      try { candidates[i].wire.destroy(); } catch (e) {}
    }
  }

  _startPolling() {
    this._stopPolling();
    this._pollTimer = setInterval(() => {
      if (!this._torrent || this._isPaused || this.status === 'canceled') return;
      this.checking = Boolean(this._torrent.metadata && !this._torrent.ready);
      this._optimizeSwarm();
      this._syncFromTorrent();
      if (this._isSelectedDownloadDone() && this.totalBytes > 0) {
        this._handleCompletion();
        return;
      }
      this.emit('progress', this.toJSON());
    }, 350);
  }

  _stopPolling() {
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
  }

  pause() {
    this._isPaused = true;
    this.checking = false;
    this.status = 'paused';
    this.speed = 0;
    this.uploadSpeed = 0;
    this.numPeers = 0;
    this.eta = 0;
    this._stopPolling();

    const t = this._torrent;
    this._torrent = null;
    if (t) {
      try {
        if (t.ready && t.bitfield && t.bitfield.buffer && this.infoHash) {
          if (!fs.existsSync(this.metaDir)) fs.mkdirSync(this.metaDir, { recursive: true });
          const target = this._getBitfieldPath();
          if (target) fs.writeFileSync(target, Buffer.from(t.bitfield.buffer));
        }
        this._torrent = t;
        this._syncFromTorrent();
        this._torrent = null;
        this.speed = 0;
        this.uploadSpeed = 0;
        this.numPeers = 0;
        this.eta = 0;
        this._destroyPromise = new Promise((resolve) => {
          try {
            t.destroy({ destroyStore: false }, () => {
              this._destroyPromise = null;
              resolve();
            });
          } catch (e) {
            this._destroyPromise = null;
            resolve();
          }
        });
      } catch (e) {}
    }

    this.emit('status-changed', this.toJSON());
    return this._destroyPromise;
  }

  cancel(deleteFile = false) {
    this._isPaused = true;
    this.checking = false;
    this.status = 'canceled';
    this.speed = 0;
    this.uploadSpeed = 0;
    this.numPeers = 0;
    this.eta = 0;
    this._stopPolling();

    const t = this._torrent;
    this._torrent = null;
    if (t) {
      try {
        t.destroy({ destroyStore: Boolean(deleteFile) });
      } catch (e) {}
    }

    if (deleteFile) {
      setTimeout(() => {
        this._clearSavedBitfield();
        if (this.torrentFilePath && fs.existsSync(this.torrentFilePath)) {
          try { fs.unlinkSync(this.torrentFilePath); } catch (e) {}
        }
        if (this.filePath && fs.existsSync(this.filePath)) {
          try { fs.rmSync(this.filePath, { recursive: true, force: true }); } catch (e) {}
        }
      }, 100);
    }

    this.emit('status-changed', this.toJSON());
  }
}

module.exports = {
  TorrentItem,
  probeTorrentSource,
  isMagnetUrl,
  isLocalTorrentFile,
  destroyWebTorrentClient,
  getWebTorrentClient
};
