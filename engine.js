const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const zlib = require('zlib');
const { EventEmitter } = require('events');
const { URL } = require('url');
const { NetworkPool } = require('./net-pool');
const {
  TorrentItem,
  probeTorrentSource,
  isMagnetUrl,
  isLocalTorrentFile,
  destroyWebTorrentClient
} = require('./torrent-engine');

const DEFAULT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const MIN_SEGMENTED_BYTES = 512 * 1024;       // 512 KB threshold for multi-connection
const MIN_WORK_STEAL_BYTES = 512 * 1024;      // 512 KB minimum remaining to split an active chunk
const WRITE_BUFFER_BYTES = 256 * 1024;        // 256 KB write coalescing buffer
const PROGRESS_THROTTLE_MS = 100;             // 10 Hz UI progress updates
const META_SAVE_INTERVAL_MS = 2000;           // Persist segment progress every 2s
const STALL_TIMEOUT_MS = 14000;               // 14s with zero bytes -> stall
const SLOW_WARMUP_MS = 4000;                  // Wait 4s before judging connection speed
const SLOW_CHECK_INTERVAL_MS = 1500;          // Check connection throughput every 1.5s

function parseDispositionFilename(disposition) {
  if (!disposition) return null;
  const utf8Match = disposition.match(/filename\*\s*=\s*(?:UTF-8''|utf-8'')([^;\r\n]+)/i);
  if (utf8Match) {
    try {
      return decodeURIComponent(utf8Match[1].trim().replace(/^["']|["']$/g, ''));
    } catch (e) {
      return utf8Match[1].trim().replace(/^["']|["']$/g, '');
    }
  }
  const normalMatch = disposition.match(/filename\s*=\s*["']?([^"';\r\n]+)["']?/i);
  if (normalMatch) {
    return normalMatch[1].trim();
  }
  return null;
}

function sanitizeFilename(name) {
  if (!name) return '';
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
}

function inferFilenameFromUrl(rawUrl) {
  try {
    const parsedUrl = new URL(rawUrl);
    const base = path.basename(parsedUrl.pathname);
    if (base && base !== '/' && base !== '.' && base !== '..') {
      const decoded = decodeURIComponent(base);
      if (decoded && decoded.length <= 200) {
        return sanitizeFilename(decoded);
      }
    }
  } catch (e) {}
  return '';
}

class DownloadItem extends EventEmitter {
  constructor(options) {
    super();
    this.id = options.id || ('dl_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8));
    this.url = options.url;
    this.destFolder = options.destFolder;
    this.filename = sanitizeFilename(options.filename) || 'download.bin';
    this.connections = Math.max(1, Math.min(32, parseInt(options.connections, 10) || 8));
    this.category = options.category || 'other';
    this.useAllNetworks = options.useAllNetworks !== false;
    this.networkPool = options.networkPool || null;
    this.activeInterfaces = [];
    this._ifaceStatsMap = new Map();

    this.headers = { ...(options.headers || {}) };
    if (options.cookies) {
      this.headers['Cookie'] = options.cookies;
    }
    if (options.referrer) {
      this.headers['Referer'] = options.referrer;
    }
    if (options.userAgent) {
      this.headers['User-Agent'] = options.userAgent;
    }

    this._cookieJar = new Map();
    if (this.headers['Cookie']) {
      this._seedCookieString(this.headers['Cookie']);
    }

    this.totalBytes = options.totalBytes || 0;
    this.downloadedBytes = 0;
    this.status = 'queued'; // queued, probing, downloading, paused, completed, error, canceled
    this.error = null;
    this.chunks = [];
    this.speed = 0;
    this._peakSpeed = 0;
    this.eta = 0;

    this.supportsRanges = Boolean(options.supportsRanges);
    this.filePath = options.filePath || null;
    this.metaPath = options.metaPath || (this.filePath ? this.filePath + '.omni.meta' : null);
    this.fileFd = null;

    this._speedSamples = [];
    this._speedTimer = null;
    this._activeRequests = [];
    this._activeChunkTrackers = new Map(); // chunkId -> tracker
    this._isPaused = false;
    this._lastProgressTime = Date.now();
    this._lastProgressEmit = 0;
    this._lastMetaSave = 0;
    this._probed = false;
  }

  _seedCookieString(cookieStr) {
    if (!cookieStr) return;
    for (const part of String(cookieStr).split(';')) {
      const eq = part.indexOf('=');
      if (eq > 0) {
        const k = part.slice(0, eq).trim();
        const v = part.slice(eq + 1).trim();
        if (k) this._cookieJar.set(k, v);
      }
    }
  }

  _captureSetCookies(resHeaders) {
    const setCookie = resHeaders && resHeaders['set-cookie'];
    if (!setCookie) return;
    const list = Array.isArray(setCookie) ? setCookie : [setCookie];
    for (const entry of list) {
      const firstPart = String(entry).split(';')[0];
      const eq = firstPart.indexOf('=');
      if (eq > 0) {
        const k = firstPart.slice(0, eq).trim();
        const v = firstPart.slice(eq + 1).trim();
        if (k) this._cookieJar.set(k, v);
      }
    }
  }

  _buildHeaders(extra = {}) {
    const headers = {
      'User-Agent': DEFAULT_UA,
      'Accept': '*/*',
      'Accept-Language': 'en-US,en;q=0.9',
      'Connection': 'keep-alive',
      ...this.headers,
      ...extra
    };
    if (this._cookieJar.size > 0) {
      headers['Cookie'] = Array.from(this._cookieJar.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
    }
    return headers;
  }

  toJSON() {
    return {
      id: this.id,
      kind: 'http',
      url: this.url,
      filename: this.filename,
      destFolder: this.destFolder,
      filePath: this.filePath,
      metaPath: this.metaPath,
      totalBytes: this.totalBytes,
      downloadedBytes: this.downloadedBytes,
      uploadedBytes: 0,
      status: this.status,
      error: this.error,
      connections: this.connections,
      numPeers: 0,
      uploadSpeed: 0,
      files: [],
      chunks: this.chunks.map(c => ({
        id: c.id,
        start: c.start,
        end: c.end,
        downloaded: c.downloaded,
        total: c.total,
        active: Boolean(c.active),
        interfaceName: c.interfaceName || null,
        interfaceIp: c.interfaceIp || null,
        interfaceType: c.interfaceType || null
      })),
      speed: this.speed,
      eta: this.eta,
      category: this.category,
      supportsRanges: this.supportsRanges,
      useAllNetworks: this.useAllNetworks,
      activeInterfaces: this.activeInterfaces
    };
  }

  categorizeFilename(name) {
    const ext = path.extname(name || '').toLowerCase();
    const videoExts = ['.mp4', '.mkv', '.avi', '.mov', '.wmv', '.flv', '.webm', '.m4v'];
    const audioExts = ['.mp3', '.wav', '.flac', '.aac', '.ogg', '.m4a', '.wma'];
    const docExts = ['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.csv'];
    const archiveExts = ['.zip', '.rar', '.7z', '.tar', '.gz', '.bz2', '.iso', '.7zip', '.xz'];
    const programExts = ['.exe', '.msi', '.apk', '.bat', '.cmd', '.dmg', '.pkg'];
    const imageExts = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.bmp'];

    if (videoExts.includes(ext)) return 'video';
    if (audioExts.includes(ext)) return 'audio';
    if (docExts.includes(ext)) return 'document';
    if (archiveExts.includes(ext)) return 'archive';
    if (programExts.includes(ext)) return 'program';
    if (imageExts.includes(ext)) return 'image';
    return 'other';
  }

  _updateFilenameFromHeaders(resHeaders, resolvedUrl) {
    const dispName = parseDispositionFilename(resHeaders['content-disposition']);
    if (dispName) {
      this.filename = sanitizeFilename(dispName) || this.filename;
    } else if (!this.filename || this.filename === 'download.bin') {
      const inferred = inferFilenameFromUrl(resolvedUrl || this.url);
      if (inferred) this.filename = inferred;
    }
    this.category = this.categorizeFilename(this.filename);
  }

  async probe(redirectCount = 0) {
    if (this._isPaused || this.status === 'canceled') return;
    if (redirectCount === 0) {
      this.status = 'probing';
      this.emit('status-changed', this.toJSON());
    }
    if (redirectCount > 10) {
      return this._fallbackProbe(0);
    }

    return new Promise((resolve) => {
      try {
        const parsedUrl = new URL(this.url);
        const protocol = parsedUrl.protocol === 'https:' ? https : http;

        const req = protocol.request(this.url, {
          method: 'HEAD',
          headers: this._buildHeaders(),
          timeout: 12000
        }, (res) => {
          this._captureSetCookies(res.headers);
          res.resume();

          if (this._isPaused || this.status === 'canceled') {
            req.destroy();
            return resolve();
          }

          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            try {
              this.url = new URL(res.headers.location, this.url).href;
              return this.probe(redirectCount + 1).then(resolve);
            } catch (e) {
              return resolve();
            }
          }

          if (res.statusCode >= 400) {
            return this._fallbackProbe(0).then(resolve);
          }

          const contentLength = res.headers['content-length'];
          if (contentLength !== undefined) {
            const parsedLen = parseInt(contentLength, 10);
            if (!isNaN(parsedLen) && parsedLen >= 0) {
              this.totalBytes = parsedLen;
            }
          }

          const acceptRanges = String(res.headers['accept-ranges'] || '').toLowerCase();
          const contentEncoding = String(res.headers['content-encoding'] || '').toLowerCase();
          this.supportsRanges = (acceptRanges === 'bytes') && (this.totalBytes > 0) && (!contentEncoding || contentEncoding === 'identity');

          this._updateFilenameFromHeaders(res.headers, this.url);
          this._probed = true;
          resolve();
        });

        req.on('timeout', () => {
          req.destroy();
          this._fallbackProbe(0).then(resolve);
        });

        req.on('error', () => {
          this._fallbackProbe(0).then(resolve);
        });

        req.end();
      } catch (err) {
        resolve();
      }
    });
  }

  async _fallbackProbe(redirectCount = 0) {
    if (this._isPaused || this.status === 'canceled') return;
    if (redirectCount > 10) return;

    return new Promise((resolve) => {
      try {
        const parsedUrl = new URL(this.url);
        const protocol = parsedUrl.protocol === 'https:' ? https : http;

        const req = protocol.request(this.url, {
          method: 'GET',
          headers: this._buildHeaders({ 'Range': 'bytes=0-0' }),
          timeout: 12000
        }, (res) => {
          this._captureSetCookies(res.headers);

          if (this._isPaused || this.status === 'canceled') {
            req.destroy();
            return resolve();
          }

          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            res.resume();
            try {
              this.url = new URL(res.headers.location, this.url).href;
              req.destroy();
              return this._fallbackProbe(redirectCount + 1).then(resolve);
            } catch (e) {
              req.destroy();
              return resolve();
            }
          }

          const contentEncoding = String(res.headers['content-encoding'] || '').toLowerCase();
          const contentRange = res.headers['content-range'];
          if (res.statusCode === 206 && contentRange) {
            const match = contentRange.match(/\/(\d+)/);
            if (match) {
              this.totalBytes = parseInt(match[1], 10);
              this.supportsRanges = (!contentEncoding || contentEncoding === 'identity') && (this.totalBytes > 0);
            }
          } else if (res.statusCode === 200) {
            this.supportsRanges = false;
            if (res.headers['content-length'] !== undefined) {
              const parsedLen = parseInt(res.headers['content-length'], 10);
              if (!isNaN(parsedLen) && parsedLen >= 0) {
                this.totalBytes = parsedLen;
              }
            }
          }

          this._updateFilenameFromHeaders(res.headers, this.url);
          this._probed = true;
          req.destroy();
          resolve();
        });

        req.on('timeout', () => { req.destroy(); resolve(); });
        req.on('error', () => resolve());
        req.end();
      } catch (e) {
        resolve();
      }
    });
  }

  _ensureUniqueFilePath() {
    if (!fs.existsSync(this.destFolder)) {
      fs.mkdirSync(this.destFolder, { recursive: true });
    }
    if (!this.filePath) {
      const safeName = sanitizeFilename(this.filename) || 'download.bin';
      let candidate = path.join(this.destFolder, safeName);
      const ext = path.extname(safeName);
      const base = path.basename(safeName, ext);
      let counter = 1;
      while (fs.existsSync(candidate)) {
        candidate = path.join(this.destFolder, `${base} (${counter})${ext}`);
        counter++;
      }
      this.filePath = candidate;
      this.filename = path.basename(candidate);
      this.metaPath = this.filePath + '.omni.meta';
    } else if (!this.metaPath) {
      this.metaPath = this.filePath + '.omni.meta';
    }
  }

  async start() {
    if (this._isPaused && this.status === 'paused') {
      this._isPaused = false;
    } else if (this.status === 'canceled') {
      return;
    }

    this._isPaused = false;
    this.status = 'downloading';
    this.error = null;
    this._lastProgressTime = Date.now();
    this.emit('status-changed', this.toJSON());

    // Load saved metadata if resuming after app restart
    if (this.metaPath && fs.existsSync(this.metaPath) && this.chunks.length === 0) {
      this._loadMeta();
    }

    this._startSpeedTracking();

    try {
      if (this.supportsRanges && this.totalBytes >= MIN_SEGMENTED_BYTES) {
        this._ensureUniqueFilePath();
        await this._startSegmentedDownload();
      } else {
        await this._startSingleStreamDownloadWithRetry();
      }
    } catch (err) {
      if (!this._isPaused && this.status !== 'canceled') {
        this.status = 'error';
        this.error = err.message || 'Download failed';
        this._cleanup();
        this.emit('error', this.error);
        this.emit('status-changed', this.toJSON());
      }
    }
  }

  _emitProgressThrottled(force = false) {
    const now = Date.now();
    if (force || now - this._lastProgressEmit >= PROGRESS_THROTTLE_MS) {
      this._lastProgressEmit = now;
      this.emit('progress', this.toJSON());
    }
    if (this.supportsRanges && this.metaPath && now - this._lastMetaSave >= META_SAVE_INTERVAL_MS) {
      this._lastMetaSave = now;
      this._saveMeta();
    }
  }

  _saveMeta() {
    if (!this.supportsRanges || !this.metaPath) return;
    try {
      fs.writeFileSync(this.metaPath, JSON.stringify({
        url: this.url,
        filename: this.filename,
        totalBytes: this.totalBytes,
        downloadedBytes: this.downloadedBytes,
        supportsRanges: this.supportsRanges,
        chunks: this.chunks.map(c => ({
          id: c.id,
          start: c.start,
          end: c.end,
          downloaded: c.downloaded,
          total: c.total
        }))
      }), 'utf8');
    } catch (e) {}
  }

  _loadMeta() {
    if (!this.metaPath || !fs.existsSync(this.metaPath)) return;
    try {
      const meta = JSON.parse(fs.readFileSync(this.metaPath, 'utf8'));
      if (meta && Array.isArray(meta.chunks) && meta.chunks.length > 0 && meta.totalBytes > 0) {
        this.totalBytes = meta.totalBytes;
        this.supportsRanges = meta.supportsRanges !== false;
        this.chunks = meta.chunks.map(c => ({
          id: c.id,
          start: c.start,
          end: c.end,
          downloaded: Math.min(c.downloaded || 0, c.total || 0),
          total: c.total,
          active: false,
          interfaceName: null,
          interfaceIp: null,
          interfaceType: null
        }));
        this.downloadedBytes = this.chunks.reduce((sum, c) => sum + c.downloaded, 0);
      }
    } catch (e) {}
  }

  async _resolveActiveInterfaces() {
    if (!this.useAllNetworks || !this.networkPool) return [];
    try {
      const discovered = await this.networkPool.discoverInterfaces(true);
      if (discovered.length <= 1) return discovered;
      return await this.networkPool.probeReachable(this.url, discovered);
    } catch (e) {
      return [];
    }
  }

  _initInterfaceStats(ifaces) {
    this._ifaceStatsMap.clear();
    for (const iface of ifaces) {
      this._ifaceStatsMap.set(iface.id, {
        id: iface.id,
        name: iface.name,
        ip: iface.ip,
        type: iface.type,
        gateway: iface.gateway,
        bytes: 0,
        speed: 0,
        activeChunks: 0,
        samples: [],
        failedCount: 0,
        disabled: false
      });
    }
    this._syncActiveInterfacesSnapshot();
  }

  _syncActiveInterfacesSnapshot() {
    this.activeInterfaces = Array.from(this._ifaceStatsMap.values()).map(s => ({
      id: s.id,
      name: s.name,
      ip: s.ip,
      type: s.type,
      bytes: s.bytes,
      speed: s.speed,
      activeChunks: s.activeChunks,
      disabled: s.disabled
    }));
  }

  _recordInterfaceBytes(iface, bytes) {
    if (!iface) return;
    const st = this._ifaceStatsMap.get(iface.id);
    if (!st) return;
    st.bytes += bytes;
    st.samples.push({ time: Date.now(), bytes });
  }

  _stealChunkWork() {
    let bestChunk = null;
    let bestRemaining = 0;

    for (const c of this.chunks) {
      if (!c.active) continue;
      const tracker = this._activeChunkTrackers.get(c.id);
      const pendingBufBytes = tracker ? tracker.pendingBytes : 0;
      const remaining = c.total - (c.downloaded + pendingBufBytes);
      if (remaining >= MIN_WORK_STEAL_BYTES && remaining > bestRemaining) {
        bestRemaining = remaining;
        bestChunk = c;
      }
    }

    if (!bestChunk) return null;

    const tracker = this._activeChunkTrackers.get(bestChunk.id);
    const pendingBufBytes = tracker ? tracker.pendingBytes : 0;
    const currentPos = bestChunk.start + bestChunk.downloaded + pendingBufBytes;
    const remaining = bestChunk.end - currentPos + 1;
    if (remaining < MIN_WORK_STEAL_BYTES) return null;

    const mid = currentPos + Math.floor(remaining / 2) - 1;
    const oldEnd = bestChunk.end;

    bestChunk.end = mid;
    bestChunk.total = bestChunk.end - bestChunk.start + 1;

    const newChunk = {
      id: this.chunks.length,
      start: mid + 1,
      end: oldEnd,
      downloaded: 0,
      total: oldEnd - (mid + 1) + 1,
      active: false,
      interfaceName: null,
      interfaceIp: null,
      interfaceType: null
    };
    this.chunks.push(newChunk);
    return newChunk;
  }

  async _startSegmentedDownload() {
    const activeIfaces = await this._resolveActiveInterfaces();
    this._initInterfaceStats(activeIfaces);
    const bindMulti = this.useAllNetworks && activeIfaces.length > 1;
    const effectiveConnections = bindMulti
      ? Math.min(32, Math.max(this.connections, activeIfaces.length * 4))
      : this.connections;
    const minChunkCount = bindMulti ? Math.min(32, activeIfaces.length * 4) : 2;
    const numChunks = Math.min(effectiveConnections, Math.max(minChunkCount, Math.floor(this.totalBytes / (1024 * 512))));

    if (this.chunks.length > 0) {
      this.downloadedBytes = this.chunks.reduce((sum, c) => sum + (c.downloaded || 0), 0);
    } else {
      this.chunks = [];
      const chunkSize = Math.floor(this.totalBytes / numChunks);
      for (let i = 0; i < numChunks; i++) {
        const start = i * chunkSize;
        const end = (i === numChunks - 1) ? this.totalBytes - 1 : (start + chunkSize - 1);
        this.chunks.push({
          id: i,
          start,
          end,
          downloaded: 0,
          total: end - start + 1,
          active: false,
          interfaceName: null,
          interfaceIp: null,
          interfaceType: null
        });
      }
    }

    if (!this.fileFd) {
      this.fileFd = fs.openSync(this.filePath, fs.existsSync(this.filePath) ? 'r+' : 'w+');
    }

    const pendingQueue = this.chunks.filter(c => c.downloaded < c.total);
    this._saveMeta();

    const workerPromises = [];
    if (bindMulti) {
      const workersPerIface = Math.max(2, Math.min(8, Math.ceil(effectiveConnections / activeIfaces.length)));
      for (const iface of activeIfaces) {
        for (let w = 0; w < workersPerIface; w++) {
          workerPromises.push(this._runWorkerLoop(pendingQueue, iface, true, activeIfaces));
        }
      }
    } else {
      const workerCount = Math.max(1, Math.min(effectiveConnections, Math.max(pendingQueue.length, effectiveConnections)));
      const primaryIface = activeIfaces[0] || null;
      for (let w = 0; w < workerCount; w++) {
        workerPromises.push(this._runWorkerLoop(pendingQueue, primaryIface, false, activeIfaces));
      }
    }

    await Promise.all(workerPromises);

    if (this._isPaused || this.status === 'canceled') return;

    // Catch any straggler incomplete chunks via default route
    const leftover = this.chunks.filter(c => c.downloaded < c.total);
    if (leftover.length > 0) {
      await Promise.all(leftover.map(c => this._downloadChunkWithRetry(c, 5, null, [], false)));
    }

    if (this._isPaused || this.status === 'canceled') return;

    if (this.downloadedBytes >= this.totalBytes) {
      this.status = 'completed';
      this.speed = 0;
      this.eta = 0;
      this._cleanup();
      if (this.metaPath && fs.existsSync(this.metaPath)) {
        try { fs.unlinkSync(this.metaPath); } catch (e) {}
      }
      this.emit('completed', this.toJSON());
      this.emit('status-changed', this.toJSON());
    } else {
      throw new Error(`Incomplete download (${this.downloadedBytes} of ${this.totalBytes} bytes)`);
    }
  }

  async _runWorkerLoop(pendingQueue, iface, bindLocal, allIfaces) {
    while (true) {
      if (this._isPaused || this.status === 'canceled') return;
      if (bindLocal && iface) {
        const st = this._ifaceStatsMap.get(iface.id);
        if (st && st.disabled) return;
      }

      let chunk = pendingQueue.shift();
      if (!chunk) {
        chunk = this._stealChunkWork();
      }
      if (!chunk) return;
      if (chunk.downloaded >= chunk.total) continue;

      if (bindLocal && iface) {
        const st = this._ifaceStatsMap.get(iface.id);
        try {
          await this._downloadChunkWithRetry(chunk, 3, iface, allIfaces, true);
          if (st) st.failedCount = 0;
        } catch (err) {
          if (this._isPaused || this.status === 'canceled') return;
          if (st) {
            st.failedCount += 1;
            if (st.failedCount >= 2 || (err && /HTTP 40[13]/.test(err.message))) {
              st.disabled = true;
              this._syncActiveInterfacesSnapshot();
            }
          }
          if (chunk.downloaded < chunk.total) {
            const healthyRemaining = allIfaces.some(i => {
              const s = this._ifaceStatsMap.get(i.id);
              return s && !s.disabled;
            });
            if (healthyRemaining) {
              pendingQueue.push(chunk);
            } else {
              await this._downloadChunkWithRetry(chunk, 4, null, [], false);
            }
          }
        }
      } else {
        await this._downloadChunkWithRetry(chunk, 5, iface, allIfaces, false);
      }
    }
  }

  async _downloadChunkWithRetry(chunk, maxRetries = 5, initialIface = null, fallbackIfaces = [], bindLocal = false) {
    let attempt = 0;
    let forceFreshSocket = false;
    const candidates = [initialIface, ...(fallbackIfaces || []).filter(i => !initialIface || i.id !== initialIface.id), null];

    while (attempt < maxRetries) {
      if (this._isPaused || this.status === 'canceled') return;
      if (chunk.downloaded >= chunk.total) return;

      const chosenIface = forceFreshSocket && !bindLocal
        ? null
        : candidates[Math.min(attempt, candidates.length - 1)];

      try {
        await this._downloadChunk(chunk, chosenIface, bindLocal, forceFreshSocket);
        if (chunk.downloaded >= chunk.total) return;
        // Server closed early before chunk finished; treat as retryable unless paused
        attempt++;
        forceFreshSocket = true;
      } catch (err) {
        if (this._isPaused || this.status === 'canceled') return;
        if (err && err.code === 'SLOW_CONNECTION_RECYCLE') {
          // Immediately reconnect on a fresh TCP socket without burning full retry budget
          forceFreshSocket = true;
          attempt = Math.min(attempt + 1, maxRetries - 1);
          await new Promise(r => setTimeout(r, 150));
          continue;
        }
        attempt++;
        forceFreshSocket = true;
        if (attempt >= maxRetries) {
          throw new Error(`Segment #${chunk.id + 1} failed after ${maxRetries} attempts: ${err.message}`);
        }
        const delay = Math.min(2000, 300 * Math.pow(2, attempt - 1));
        await new Promise(r => setTimeout(r, delay));
      }
    }
  }

  _downloadChunk(chunk, iface = null, bindLocal = false, forceFreshSocket = false) {
    return new Promise((resolve, reject) => {
      if (this._isPaused || this.status === 'canceled') return resolve();
      if (chunk.downloaded >= chunk.total) return resolve();

      const currentStart = chunk.start + chunk.downloaded;
      if (currentStart > chunk.end) return resolve();

      let settled = false;
      const ifaceStat = iface ? this._ifaceStatsMap.get(iface.id) : null;
      if (ifaceStat) {
        ifaceStat.activeChunks += 1;
        this._syncActiveInterfacesSnapshot();
      }
      if (iface) {
        chunk.interfaceName = iface.name;
        chunk.interfaceIp = iface.ip;
        chunk.interfaceType = iface.type;
      }

      const writeBufs = [];
      let bufferedBytes = 0;
      const tracker = {
        pendingBytes: 0,
        samples: [],
        startedAt: Date.now()
      };
      this._activeChunkTrackers.set(chunk.id, tracker);

      const flushWriteBuffer = () => {
        if (bufferedBytes <= 0 || this.fileFd === null) return;
        const combined = writeBufs.length === 1 ? writeBufs[0] : Buffer.concat(writeBufs, bufferedBytes);
        writeBufs.length = 0;
        bufferedBytes = 0;
        tracker.pendingBytes = 0;

        const maxWritable = chunk.total - chunk.downloaded;
        if (maxWritable <= 0) return;
        const writeLen = Math.min(combined.length, maxWritable);
        const writeOffset = chunk.start + chunk.downloaded;
        fs.writeSync(this.fileFd, combined, 0, writeLen, writeOffset);
        chunk.downloaded += writeLen;
        this.downloadedBytes += writeLen;
      };

      const releaseIfaceChunk = () => {
        if (ifaceStat) {
          ifaceStat.activeChunks = Math.max(0, ifaceStat.activeChunks - 1);
          this._syncActiveInterfacesSnapshot();
        }
      };

      let req = null;
      let stallTimer = null;
      let slowTimer = null;
      let redirectCount = 0;
      let requestUrl = this.url;

      const cleanupReq = () => {
        if (stallTimer) { clearTimeout(stallTimer); stallTimer = null; }
        if (slowTimer) { clearInterval(slowTimer); slowTimer = null; }
        this._activeChunkTrackers.delete(chunk.id);
        if (req) {
          const idx = this._activeRequests.indexOf(req);
          if (idx !== -1) this._activeRequests.splice(idx, 1);
        }
      };

      const doReject = (err) => {
        if (!settled) {
          settled = true;
          try { flushWriteBuffer(); } catch (e) {}
          cleanupReq();
          releaseIfaceChunk();
          chunk.active = false;
          reject(err);
        }
      };

      const doResolve = () => {
        if (!settled) {
          settled = true;
          try { flushWriteBuffer(); } catch (e) {}
          cleanupReq();
          releaseIfaceChunk();
          chunk.active = false;
          this._emitProgressThrottled(false);
          resolve();
        }
      };

      const resetStallTimer = () => {
        if (stallTimer) clearTimeout(stallTimer);
        stallTimer = setTimeout(() => {
          if (!settled && !this._isPaused) {
            if (req) {
              try { req.destroy(new Error('Segment socket stalled: no data for 14s')); } catch (e) {}
            }
            doReject(new Error('Segment socket stalled (14s without data)'));
          }
        }, STALL_TIMEOUT_MS);
      };

      const startSlowWatchdog = () => {
        if (slowTimer) clearInterval(slowTimer);
        let consecutiveSlowChecks = 0;
        slowTimer = setInterval(() => {
          if (settled || this._isPaused || this.status === 'canceled') return;
          const now = Date.now();
          if (now - tracker.startedAt < SLOW_WARMUP_MS) return;

          const remaining = chunk.total - (chunk.downloaded + bufferedBytes);
          if (remaining < 128 * 1024) return;

          const cutoff = now - 3500;
          tracker.samples = tracker.samples.filter(s => s.time >= cutoff);
          const recentBytes = tracker.samples.reduce((sum, s) => sum + s.bytes, 0);
          const spanSec = Math.max(1, (now - Math.max(tracker.startedAt, cutoff)) / 1000);
          const chunkSpeed = recentBytes / spanSec;

          const refSpeed = Math.max(this.speed, this._peakSpeed || 0);
          const fairShare = refSpeed / Math.max(1, this.connections);

          const isSeverelyThrottled =
            (refSpeed > 512 * 1024 && chunkSpeed < 120 * 1024 && chunkSpeed < fairShare * 0.2) ||
            (refSpeed > 200 * 1024 && chunkSpeed < 32 * 1024);

          if (isSeverelyThrottled) {
            consecutiveSlowChecks++;
            if (consecutiveSlowChecks >= 2) { // ~3s after warmup -> recycle socket
              const err = new Error('Connection throttled, recycling socket');
              err.code = 'SLOW_CONNECTION_RECYCLE';
              if (req) {
                try { req.destroy(err); } catch (e) {}
              }
              doReject(err);
            }
          } else {
            consecutiveSlowChecks = 0;
          }
        }, SLOW_CHECK_INTERVAL_MS);
      };

      const sendChunkRequest = (targetUrl) => {
        if (settled || this._isPaused || this.status === 'canceled') return doResolve();
        let parsedUrl;
        try {
          parsedUrl = new URL(targetUrl);
        } catch (err) {
          return doReject(err);
        }
        const protocol = parsedUrl.protocol === 'https:' ? https : http;
        const rangeStart = chunk.start + chunk.downloaded + bufferedBytes;
        if (rangeStart > chunk.end) return doResolve();

        const extraHeaders = {
          'Range': `bytes=${rangeStart}-${chunk.end}`
        };
        if (forceFreshSocket) {
          extraHeaders['Connection'] = 'close';
        }

        const reqOptions = {
          method: 'GET',
          headers: this._buildHeaders(extraHeaders),
          timeout: 20000
        };
        if (forceFreshSocket) {
          reqOptions.agent = false;
          if (bindLocal && iface && iface.ip) {
            reqOptions.localAddress = iface.ip;
          }
        } else if (bindLocal && iface && iface.ip) {
          reqOptions.localAddress = iface.ip;
          if (this.networkPool) {
            reqOptions.agent = this.networkPool.getAgent(parsedUrl.protocol, iface.ip, false);
          }
        }

        req = protocol.request(targetUrl, reqOptions, (res) => {
          this._captureSetCookies(res.headers);

          if (this._isPaused || this.status === 'canceled') {
            req.destroy();
            return doResolve();
          }

          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            res.resume();
            if (redirectCount >= 10) {
              req.destroy();
              return doReject(new Error('Too many redirects'));
            }
            redirectCount++;
            try {
              requestUrl = new URL(res.headers.location, targetUrl).href;
              this.url = requestUrl;
              const idx = this._activeRequests.indexOf(req);
              if (idx !== -1) this._activeRequests.splice(idx, 1);
              return sendChunkRequest(requestUrl);
            } catch (e) {
              return doReject(e);
            }
          }

          if (res.statusCode !== 206 && res.statusCode !== 200) {
            res.resume();
            req.destroy();
            return doReject(new Error(`Server returned HTTP ${res.statusCode}`));
          }

          chunk.active = true;
          tracker.startedAt = Date.now();
          resetStallTimer();
          startSlowWatchdog();

          res.on('data', (buf) => {
            if (settled) return;
            if (this._isPaused || this.status === 'canceled') {
              req.destroy();
              return doResolve();
            }

            resetStallTimer();
            const now = Date.now();
            this._lastProgressTime = now;

            const remainingAllowed = chunk.total - (chunk.downloaded + bufferedBytes);
            if (remainingAllowed <= 0) {
              req.destroy();
              return doResolve();
            }

            const slice = buf.length > remainingAllowed ? buf.subarray(0, remainingAllowed) : buf;
            writeBufs.push(slice);
            bufferedBytes += slice.length;
            tracker.pendingBytes = bufferedBytes;
            tracker.samples.push({ time: now, bytes: slice.length });

            this._recordSpeedBytes(slice.length);
            this._recordInterfaceBytes(iface, slice.length);

            try {
              if (bufferedBytes >= WRITE_BUFFER_BYTES || (chunk.downloaded + bufferedBytes) >= chunk.total) {
                flushWriteBuffer();
              }
            } catch (writeErr) {
              req.destroy();
              return doReject(writeErr);
            }

            this._emitProgressThrottled(false);

            if (chunk.downloaded >= chunk.total) {
              req.destroy();
              return doResolve();
            }
          });

          res.on('end', () => {
            doResolve();
          });

          res.on('error', (err) => {
            if (settled) return;
            if (this._isPaused || this.status === 'canceled') doResolve();
            else doReject(err);
          });
        });

        req.on('timeout', () => {
          if (settled) return;
          req.destroy(new Error('Connection timed out'));
          doReject(new Error('Connection timed out'));
        });

        req.on('error', (err) => {
          if (settled) return;
          if (this._isPaused || this.status === 'canceled') doResolve();
          else doReject(err);
        });

        this._activeRequests.push(req);
        resetStallTimer();
        req.end();
      };

      sendChunkRequest(requestUrl);
    });
  }

  async _startSingleStreamDownloadWithRetry(maxRetries = 3) {
    let attempt = 0;
    while (attempt < maxRetries) {
      if (this._isPaused || this.status === 'canceled') return;
      try {
        await this._startSingleStreamDownload();
        return;
      } catch (err) {
        if (this._isPaused || this.status === 'canceled') return;
        attempt++;
        if (attempt >= maxRetries) {
          throw err;
        }
        this.downloadedBytes = 0;
        const delay = Math.min(2000, 400 * attempt);
        await new Promise(r => setTimeout(r, delay));
      }
    }
  }

  async _startSingleStreamDownload() {
    this.downloadedBytes = 0;
    const activeIfaces = await this._resolveActiveInterfaces();
    this._initInterfaceStats(activeIfaces);
    const primaryIface = activeIfaces[0] || null;

    return new Promise((resolve, reject) => {
      if (this._isPaused || this.status === 'canceled') return resolve();

      let settled = false;
      let writeStream = null;
      let stallTimer = null;
      let req = null;
      let redirectCount = 0;

      const cleanupReq = () => {
        if (stallTimer) { clearTimeout(stallTimer); stallTimer = null; }
        if (req) {
          const idx = this._activeRequests.indexOf(req);
          if (idx !== -1) this._activeRequests.splice(idx, 1);
        }
      };

      const safeCloseWriteStream = () => {
        if (writeStream) {
          try { writeStream.destroy(); } catch (e) {}
          writeStream = null;
        }
      };

      const doReject = (err) => {
        if (!settled) {
          settled = true;
          cleanupReq();
          safeCloseWriteStream();
          reject(err);
        }
      };

      const doResolve = () => {
        if (!settled) {
          settled = true;
          cleanupReq();
          resolve();
        }
      };

      const resetStallTimer = () => {
        if (stallTimer) clearTimeout(stallTimer);
        stallTimer = setTimeout(() => {
          if (!settled && !this._isPaused) {
            if (req) {
              try { req.destroy(new Error('Single stream stalled')); } catch (e) {}
            }
            doReject(new Error('Single stream stalled (15s without data)'));
          }
        }, 15000);
      };

      const sendRequest = (targetUrl) => {
        if (settled || this._isPaused || this.status === 'canceled') return doResolve();

        let parsedUrl;
        try {
          parsedUrl = new URL(targetUrl);
        } catch (err) {
          return doReject(err);
        }
        const protocol = parsedUrl.protocol === 'https:' ? https : http;

        const reqOptions = {
          method: 'GET',
          headers: this._buildHeaders(),
          timeout: 20000
        };
        if (primaryIface && primaryIface.ip && this.useAllNetworks && activeIfaces.length > 1) {
          reqOptions.localAddress = primaryIface.ip;
          if (this.networkPool) {
            reqOptions.agent = this.networkPool.getAgent(parsedUrl.protocol, primaryIface.ip, false);
          }
        }

        req = protocol.request(targetUrl, reqOptions, (res) => {
          this._captureSetCookies(res.headers);

          if (this._isPaused || this.status === 'canceled') {
            req.destroy();
            return doResolve();
          }

          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            res.resume();
            if (redirectCount >= 10) {
              req.destroy();
              return doReject(new Error('Too many redirects'));
            }
            redirectCount++;
            try {
              this.url = new URL(res.headers.location, targetUrl).href;
              const idx = this._activeRequests.indexOf(req);
              if (idx !== -1) this._activeRequests.splice(idx, 1);
              return sendRequest(this.url);
            } catch (e) {
              return doReject(e);
            }
          }

          if (res.statusCode !== 200 && res.statusCode !== 206) {
            res.resume();
            req.destroy();
            return doReject(new Error(`Server returned HTTP ${res.statusCode}`));
          }

          this._updateFilenameFromHeaders(res.headers, targetUrl);
          this._ensureUniqueFilePath();

          const contentEncoding = String(res.headers['content-encoding'] || '').toLowerCase();
          if ((!contentEncoding || contentEncoding === 'identity') && res.headers['content-length']) {
            const parsedLen = parseInt(res.headers['content-length'], 10);
            if (!isNaN(parsedLen) && parsedLen >= 0) {
              this.totalBytes = parsedLen;
            }
          }

          writeStream = fs.createWriteStream(this.filePath, { flags: 'w' });
          writeStream.on('error', (writeErr) => {
            if (req) try { req.destroy(); } catch (e) {}
            doReject(writeErr);
          });

          let dataStream = res;
          if (contentEncoding === 'gzip' || contentEncoding === 'x-gzip') {
            dataStream = res.pipe(zlib.createGunzip());
          } else if (contentEncoding === 'deflate') {
            dataStream = res.pipe(zlib.createInflate());
          } else if (contentEncoding === 'br') {
            dataStream = res.pipe(zlib.createBrotliDecompress());
          }

          resetStallTimer();

          dataStream.on('data', (chunk) => {
            if (settled) return;
            if (this._isPaused || this.status === 'canceled') {
              req.destroy();
              return doResolve();
            }
            resetStallTimer();
            this._lastProgressTime = Date.now();
            this.downloadedBytes += chunk.length;
            this._recordSpeedBytes(chunk.length);
            if (primaryIface) this._recordInterfaceBytes(primaryIface, chunk.length);

            if (writeStream) {
              const ok = writeStream.write(chunk);
              if (!ok) {
                dataStream.pause();
                writeStream.once('drain', () => {
                  if (!settled && !this._isPaused) dataStream.resume();
                });
              }
            }
            this._emitProgressThrottled(false);
          });

          dataStream.on('end', () => {
            if (settled) return;
            if (!this.totalBytes || contentEncoding && contentEncoding !== 'identity') {
              this.totalBytes = this.downloadedBytes;
            }
            const ws = writeStream;
            writeStream = null;
            if (!ws) {
              return doResolve();
            }
            ws.end(() => {
              if (settled) return;
              if (!this._isPaused && this.status !== 'canceled') {
                this.status = 'completed';
                this.speed = 0;
                this.eta = 0;
                this._cleanup();
                this.emit('completed', this.toJSON());
                this.emit('status-changed', this.toJSON());
              }
              doResolve();
            });
          });

          dataStream.on('error', (err) => {
            if (settled) return;
            if (this._isPaused || this.status === 'canceled') doResolve();
            else doReject(err);
          });

          if (dataStream !== res) {
            res.on('error', (err) => {
              if (settled) return;
              if (this._isPaused || this.status === 'canceled') doResolve();
              else doReject(err);
            });
          }
        });

        req.on('timeout', () => {
          if (settled) return;
          req.destroy(new Error('Connection timed out'));
          doReject(new Error('Connection timed out'));
        });

        req.on('error', (err) => {
          if (settled) return;
          if (this._isPaused || this.status === 'canceled') doResolve();
          else doReject(err);
        });

        this._activeRequests.push(req);
        resetStallTimer();
        req.end();
      };

      sendRequest(this.url);
    });
  }

  pause() {
    this._isPaused = true;
    this.status = 'paused';
    this.speed = 0;
    this.eta = 0;

    for (const req of this._activeRequests) {
      try { req.destroy(); } catch (e) {}
    }
    this._activeRequests = [];

    if (this.supportsRanges && this.metaPath) {
      this._saveMeta();
    }

    this._cleanup();
    this.emit('status-changed', this.toJSON());
  }

  cancel(deleteFile = false) {
    this._isPaused = true;
    this.status = 'canceled';
    this.speed = 0;
    this.eta = 0;

    for (const req of this._activeRequests) {
      try { req.destroy(); } catch (e) {}
    }
    this._activeRequests = [];

    this._cleanup();

    if (deleteFile || (this.totalBytes > 0 && this.downloadedBytes < this.totalBytes)) {
      setTimeout(() => {
        this._deleteLocalFiles();
      }, 60);
    }

    this.emit('status-changed', this.toJSON());
  }

  _deleteLocalFiles() {
    const candidates = new Set();
    if (this.filePath) candidates.add(this.filePath);
    if (this.destFolder && this.filename) candidates.add(path.join(this.destFolder, this.filename));
    const defaultDir = path.join(process.env.USERPROFILE || process.env.HOME || '.', 'Downloads');
    if (this.filename) {
      candidates.add(path.join(defaultDir, this.filename));
      for (const sub of ['Videos', 'Programs', 'Compressed', 'Music', 'Documents']) {
        candidates.add(path.join(defaultDir, sub, this.filename));
        if (this.destFolder) candidates.add(path.join(this.destFolder, sub, this.filename));
      }
    }

    for (const target of candidates) {
      if (fs.existsSync(target)) {
        try { fs.unlinkSync(target); } catch (e) {}
      }
      const m1 = target + '.omni.meta';
      const m2 = target + '.omni_meta';
      if (fs.existsSync(m1)) { try { fs.unlinkSync(m1); } catch (e) {} }
      if (fs.existsSync(m2)) { try { fs.unlinkSync(m2); } catch (e) {} }
    }
  }

  _recordSpeedBytes(bytes) {
    const now = Date.now();
    this._speedSamples.push({ time: now, bytes });
  }

  _startSpeedTracking() {
    if (this._speedTimer) clearInterval(this._speedTimer);
    this._speedTimer = setInterval(() => {
      const now = Date.now();
      const cutoff = now - 1500;
      this._speedSamples = this._speedSamples.filter(s => s.time >= cutoff);

      const totalRecentBytes = this._speedSamples.reduce((sum, s) => sum + s.bytes, 0);
      const timespanSec = Math.max(0.5, (now - (this._speedSamples[0]?.time || now)) / 1000);
      this.speed = Math.round(totalRecentBytes / timespanSec);
      if (this.speed > this._peakSpeed) {
        this._peakSpeed = this.speed;
      }

      if (this.speed > 0 && this.totalBytes > this.downloadedBytes) {
        this.eta = Math.round((this.totalBytes - this.downloadedBytes) / this.speed);
      } else {
        this.eta = 0;
      }

      if (this._ifaceStatsMap.size > 0) {
        for (const st of this._ifaceStatsMap.values()) {
          st.samples = st.samples.filter(s => s.time >= cutoff);
          const ifaceBytes = st.samples.reduce((sum, s) => sum + s.bytes, 0);
          const ifaceSpan = Math.max(0.5, (now - (st.samples[0]?.time || now)) / 1000);
          st.speed = ifaceBytes > 0 ? Math.round(ifaceBytes / ifaceSpan) : 0;
        }
        this._syncActiveInterfacesSnapshot();
      }

      if (this.status === 'downloading') {
        this._emitProgressThrottled(true);
      }
    }, 500);
  }

  _cleanup() {
    if (this._speedTimer) {
      clearInterval(this._speedTimer);
      this._speedTimer = null;
    }
    this._activeChunkTrackers.clear();
    if (this._ifaceStatsMap && this._ifaceStatsMap.size > 0) {
      for (const st of this._ifaceStatsMap.values()) {
        st.speed = 0;
        st.activeChunks = 0;
        st.samples = [];
      }
      this._syncActiveInterfacesSnapshot();
    }
    if (this.fileFd !== null) {
      try { fs.closeSync(this.fileFd); } catch (e) {}
      this.fileFd = null;
    }
  }
}

class DownloadManager extends EventEmitter {
  constructor(defaultDownloadFolder, dataDir) {
    super();
    this.defaultFolder = defaultDownloadFolder || path.join(process.env.USERPROFILE || process.env.HOME || '.', 'Downloads');
    this.dataDir = dataDir || this.defaultFolder;
    this.downloads = new Map();
    this.networkPool = new NetworkPool();
    this.useAllNetworks = true;
    this.historyFile = path.join(this.dataDir, 'omni_download_history.json');
    this.torrentsMetaDir = path.join(this.dataDir, 'torrents');
    this._lastPeriodicSaveAt = 0;
    this._migrateLegacyData();
    this.loadHistory();
  }

  _migrateLegacyData() {
    if (!this.dataDir || path.resolve(this.dataDir) === path.resolve(this.defaultFolder)) return;

    const legacyHistoryFile = path.join(this.defaultFolder, '.omni_download_history.json');
    const legacyTorrentsDir = path.join(this.defaultFolder, '.omni_torrents');

    try {
      if (!fs.existsSync(this.dataDir)) {
        fs.mkdirSync(this.dataDir, { recursive: true });
      }

      if (fs.existsSync(legacyTorrentsDir)) {
        const entries = fs.readdirSync(legacyTorrentsDir);
        if (entries.length > 0) {
          if (!fs.existsSync(this.torrentsMetaDir)) {
            fs.mkdirSync(this.torrentsMetaDir, { recursive: true });
          }
          for (const entry of entries) {
            const src = path.join(legacyTorrentsDir, entry);
            const dst = path.join(this.torrentsMetaDir, entry);
            if (!fs.existsSync(dst)) {
              try {
                fs.renameSync(src, dst);
              } catch (e) {
                fs.copyFileSync(src, dst);
              }
            }
          }
        }
        try { fs.rmSync(legacyTorrentsDir, { recursive: true, force: true }); } catch (e) {}
      }

      if (fs.existsSync(legacyHistoryFile)) {
        if (!fs.existsSync(this.historyFile)) {
          try {
            const raw = fs.readFileSync(legacyHistoryFile, 'utf8');
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed) && parsed.length > 0) {
              for (const item of parsed) {
                if (item && typeof item.torrentFilePath === 'string' && item.torrentFilePath.startsWith(legacyTorrentsDir)) {
                  item.torrentFilePath = path.join(this.torrentsMetaDir, path.basename(item.torrentFilePath));
                }
              }
              fs.writeFileSync(this.historyFile, JSON.stringify(parsed, null, 2), 'utf8');
            }
          } catch (e) {}
        }
        try { fs.unlinkSync(legacyHistoryFile); } catch (e) {}
      }
    } catch (e) {
      console.error('Failed to migrate legacy OmniDownloader data:', e);
    }
  }

  async getNetworkInterfaces() {
    return this.networkPool.discoverInterfaces(true);
  }

  _attachItemEvents(dl) {
    dl.on('progress', (data) => {
      this.emit('item-progress', data);
      const now = Date.now();
      if (now - this._lastPeriodicSaveAt >= 10000) {
        this._lastPeriodicSaveAt = now;
        this.saveHistory();
      }
    });
    dl.on('status-changed', (data) => {
      this.emit('item-status', data);
      this.saveHistory();
    });
    dl.on('completed', (data) => {
      this.emit('item-completed', data);
      this.saveHistory();
    });
    dl.on('error', () => {
      // Prevent Node EventEmitter ERR_UNHANDLED_ERROR; status-changed handles reporting
      this.saveHistory();
    });
  }

  loadHistory() {
    if (!fs.existsSync(this.historyFile)) return;
    try {
      const raw = fs.readFileSync(this.historyFile, 'utf8');
      const items = JSON.parse(raw);
      for (const item of items) {
        if (item.kind === 'torrent' || isMagnetUrl(item.url)) {
          const tor = new TorrentItem({
            id: item.id,
            url: item.url,
            destFolder: item.destFolder || this.defaultFolder,
            metaDir: this.torrentsMetaDir,
            filename: item.filename,
            infoHash: item.infoHash,
            magnetURI: item.magnetURI,
            torrentFilePath: item.torrentFilePath,
            sourceFilePath: item.sourceFilePath,
            filePath: item.filePath || null,
            totalBytes: item.totalBytes || 0,
            downloadedBytes: item.downloadedBytes || 0,
            uploadedBytes: item.uploadedBytes || 0,
            selectedFiles: item.selectedFiles || null,
            seedAfterComplete: Boolean(item.seedAfterComplete),
            files: Array.isArray(item.files) ? item.files : [],
            status: (item.status === 'downloading' || item.status === 'probing') ? 'paused' : (item.status || 'paused'),
            error: item.error || null
          });
          this._attachItemEvents(tor);
          this.downloads.set(tor.id, tor);
          continue;
        }
        const dl = new DownloadItem({
          id: item.id,
          url: item.url,
          destFolder: item.destFolder || this.defaultFolder,
          filename: item.filename,
          connections: item.connections || 8,
          category: item.category,
          totalBytes: item.totalBytes || 0,
          supportsRanges: Boolean(item.supportsRanges),
          filePath: item.filePath || null,
          metaPath: item.metaPath || (item.filePath ? item.filePath + '.omni.meta' : null),
          useAllNetworks: this.useAllNetworks,
          networkPool: this.networkPool
        });
        dl.downloadedBytes = item.downloadedBytes || 0;
        dl.status = (item.status === 'downloading' || item.status === 'probing') ? 'paused' : (item.status || 'paused');
        dl.error = item.error || null;
        if (Array.isArray(item.chunks) && item.chunks.length > 0) {
          dl.chunks = item.chunks.map(c => ({ ...c, active: false }));
        }
        if (dl.metaPath && fs.existsSync(dl.metaPath)) {
          dl._loadMeta();
        }
        this._attachItemEvents(dl);
        this.downloads.set(dl.id, dl);
      }
    } catch (e) {
      console.error('Failed to load history:', e);
    }
  }

  saveHistory() {
    try {
      if (!fs.existsSync(this.dataDir)) {
        fs.mkdirSync(this.dataDir, { recursive: true });
      }
      const list = Array.from(this.downloads.values()).map(d => d.toJSON());
      fs.writeFileSync(this.historyFile, JSON.stringify(list, null, 2), 'utf8');
    } catch (e) {
      console.error('Failed to save history:', e);
    }
  }

  getCategorySubfolder(category) {
    switch (category) {
      case 'program': return 'Programs';
      case 'archive': return 'Compressed';
      case 'video': return 'Videos';
      case 'audio': return 'Music';
      case 'document': return 'Documents';
      case 'torrent': return 'Torrents';
      default: return '';
    }
  }

  _isTorrentSource(options) {
    if (!options) return false;
    if (options.kind === 'torrent' || options.asTorrent === true) return true;
    if (isMagnetUrl(options.url) || isLocalTorrentFile(options.url)) return true;
    return false;
  }

  async probeUrl(options) {
    if (this._isTorrentSource(options)) {
      const info = await probeTorrentSource(options.url, options);
      return {
        kind: 'torrent',
        url: options.url,
        filename: info.filename,
        totalBytes: info.totalBytes,
        supportsRanges: true,
        category: 'torrent',
        infoHash: info.infoHash,
        magnetURI: info.magnetURI,
        files: info.files,
        hasMetadata: info.hasMetadata
      };
    }
    const tempItem = new DownloadItem({
      url: options.url,
      destFolder: options.destFolder || this.defaultFolder,
      filename: options.filename,
      headers: options.headers,
      cookies: options.cookies,
      referrer: options.referrer,
      userAgent: options.userAgent
    });
    await tempItem.probe();
    return tempItem.toJSON();
  }

  async addDownload(options) {
    if (this._isTorrentSource(options)) {
      let destFolder = options.destFolder;
      if (!destFolder) {
        destFolder = options.autoCategorize
          ? path.join(this.defaultFolder, 'Torrents')
          : this.defaultFolder;
      }

      const tor = new TorrentItem({
        url: options.url,
        destFolder,
        metaDir: this.torrentsMetaDir,
        filename: options.filename,
        infoHash: options.infoHash,
        magnetURI: options.magnetURI,
        selectedFiles: options.selectedFiles || null,
        seedAfterComplete: Boolean(options.seedAfterComplete),
        headers: options.headers,
        cookies: options.cookies,
        referrer: options.referrer,
        userAgent: options.userAgent
      });

      this.downloads.set(tor.id, tor);
      this._attachItemEvents(tor);

      try {
        await tor.probe();
        this.emit('item-probed', tor.toJSON());
        if (options.autoStart !== false && !tor._isPaused && tor.status !== 'paused' && tor.status !== 'canceled') {
          tor.start();
        } else if (tor.status === 'probing') {
          tor.status = 'paused';
          this.emit('item-status', tor.toJSON());
        }
        this.saveHistory();
        return tor.toJSON();
      } catch (err) {
        tor.status = 'error';
        tor.error = err.message || 'Failed to add torrent';
        this.saveHistory();
        return tor.toJSON();
      }
    }

    let destFolder = options.destFolder;
    if (!destFolder) {
      destFolder = this.defaultFolder;
      if (options.autoCategorize) {
        const dummy = new DownloadItem({ url: options.url, filename: options.filename });
        let fallbackName = options.filename;
        if (!fallbackName) {
          try { fallbackName = path.basename(new URL(options.url).pathname); } catch (e) {}
        }
        const cat = dummy.categorizeFilename(fallbackName);
        const sub = this.getCategorySubfolder(cat);
        if (sub) {
          destFolder = path.join(this.defaultFolder, sub);
        }
      }
    }

    const dl = new DownloadItem({
      url: options.url,
      destFolder,
      filename: options.filename,
      connections: options.connections || 8,
      category: options.category,
      totalBytes: options.totalBytes,
      headers: options.headers,
      cookies: options.cookies,
      referrer: options.referrer,
      userAgent: options.userAgent,
      useAllNetworks: options.useAllNetworks !== undefined ? options.useAllNetworks : this.useAllNetworks,
      networkPool: this.networkPool
    });

    this.downloads.set(dl.id, dl);
    this._attachItemEvents(dl);

    try {
      await dl.probe();
      if (!options.destFolder && options.autoCategorize) {
        const sub = this.getCategorySubfolder(dl.category);
        dl.destFolder = sub ? path.join(this.defaultFolder, sub) : this.defaultFolder;
      }
      this.emit('item-probed', dl.toJSON());
      if (options.autoStart !== false && !dl._isPaused && dl.status !== 'paused' && dl.status !== 'canceled') {
        dl.start();
      }
      this.saveHistory();
      return dl.toJSON();
    } catch (err) {
      dl.status = 'error';
      dl.error = err.message || 'Failed to probe URL';
      this.saveHistory();
      return dl.toJSON();
    }
  }

  pauseDownload(id) {
    const dl = this.downloads.get(id);
    if (dl) dl.pause();
  }

  resumeDownload(id) {
    const dl = this.downloads.get(id);
    if (dl && (dl.status === 'paused' || dl.status === 'error' || dl.status === 'queued')) {
      dl.start();
    }
  }

  setTorrentFiles(id, selectedIndices) {
    const dl = this.downloads.get(id);
    if (dl && dl.kind === 'torrent' && typeof dl.setFileSelection === 'function') {
      dl.setFileSelection(selectedIndices);
      this.saveHistory();
      return dl.toJSON();
    }
    return null;
  }

  async shutdown() {
    const pauseWaits = [];
    for (const dl of this.downloads.values()) {
      if (dl.status === 'downloading' || dl.status === 'probing') {
        try {
          const p = dl.pause();
          if (p && typeof p.then === 'function') pauseWaits.push(p);
        } catch (e) {}
      }
    }
    this.saveHistory();
    if (pauseWaits.length > 0) {
      await Promise.race([Promise.allSettled(pauseWaits), new Promise(r => setTimeout(r, 2500))]);
    }
    await destroyWebTorrentClient();
  }

  clearCompleted() {
    let removed = 0;
    for (const [id, dl] of this.downloads.entries()) {
      if (dl.status === 'completed') {
        this.downloads.delete(id);
        this.emit('item-deleted', id);
        removed++;
      }
    }
    if (removed > 0) this.saveHistory();
    return removed;
  }

  deleteDownload(id, deleteFile = false) {
    const dl = this.downloads.get(id);
    if (dl) {
      dl.cancel(deleteFile);
      this.downloads.delete(id);
      this.saveHistory();
      this.emit('item-deleted', id);
      return true;
    }
    return false;
  }

  cancelDownload(id) {
    return this.deleteDownload(id, false);
  }

  getAll() {
    return Array.from(this.downloads.values()).map(d => d.toJSON());
  }
}

module.exports = { DownloadManager, DownloadItem };
