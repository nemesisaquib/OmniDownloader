const os = require('os');
const net = require('net');
const http = require('http');
const https = require('https');
const { execFile } = require('child_process');
const { URL } = require('url');

const VIRTUAL_NAME_RE = /(virtualbox|host-only|vmware|vethernet|hyper-v|docker|wsl|loopback|npcap|bluetooth|tap-|tun|zerotier|tailscale|hamachi|teredo|isatap)/i;

function classifyInterface(name) {
  const lower = (name || '').toLowerCase();
  if (/(wi-?fi|wlan|wireless|802\.11)/i.test(lower)) return 'wifi';
  if (/(rndis|tether|usb|mobile|cellular|wwan|lte|5g|modem)/i.test(lower)) return 'mobile';
  if (/(ethernet|eth\d|lan|killer|realtek|intel)/i.test(lower)) return 'ethernet';
  return 'network';
}

function isUsableIPv4(addr) {
  if (!addr || addr.family !== 'IPv4' || addr.internal) return false;
  if (!addr.address || addr.address.startsWith('127.') || addr.address.startsWith('169.254.')) return false;
  return true;
}

function getCandidateOSInterfaces() {
  const raw = os.networkInterfaces();
  const list = [];
  for (const [name, addrs] of Object.entries(raw)) {
    if (VIRTUAL_NAME_RE.test(name)) continue;
    for (const addr of addrs || []) {
      if (!isUsableIPv4(addr)) continue;
      list.push({
        id: `${name}:${addr.address}`,
        name,
        ip: addr.address,
        netmask: addr.netmask,
        mac: addr.mac,
        type: classifyInterface(name),
        gateway: null,
        metric: 999
      });
    }
  }
  return list;
}

function getWindowsDefaultRoutes() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve([]);
    execFile('route', ['print', '-4', '0.0.0.0'], { windowsHide: true, timeout: 2500 }, (err, stdout) => {
      if (err || !stdout) return resolve([]);
      const routes = [];
      const lines = stdout.split(/\r?\n/);
      for (const line of lines) {
        const m = line.trim().match(/^0\.0\.0\.0\s+0\.0\.0\.0\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+)$/);
        if (m) {
          routes.push({
            gateway: m[1],
            ip: m[2],
            metric: parseInt(m[3], 10) || 999
          });
        }
      }
      resolve(routes);
    });
  });
}

class NetworkPool {
  constructor() {
    this._httpAgents = new Map();
    this._httpsAgents = new Map();
    this._cachedIfaces = [];
    this._lastScan = 0;
  }

  async discoverInterfaces(force = false) {
    const now = Date.now();
    if (!force && this._cachedIfaces.length > 0 && now - this._lastScan < 4000) {
      return this._cachedIfaces;
    }

    const osIfaces = getCandidateOSInterfaces();
    const routes = await getWindowsDefaultRoutes();

    let result;
    if (routes.length > 0) {
      const routeByIp = new Map();
      for (const r of routes) {
        const prev = routeByIp.get(r.ip);
        if (!prev || r.metric < prev.metric) {
          routeByIp.set(r.ip, r);
        }
      }
      result = osIfaces
        .filter(iface => routeByIp.has(iface.ip))
        .map(iface => {
          const r = routeByIp.get(iface.ip);
          return { ...iface, gateway: r.gateway, metric: r.metric };
        })
        .sort((a, b) => a.metric - b.metric);

      if (result.length === 0) {
        result = osIfaces;
      }
    } else {
      result = osIfaces;
    }

    this._cachedIfaces = result;
    this._lastScan = now;
    return result;
  }

  getAgent(protocolStr, localAddress, forceFresh = false) {
    if (forceFresh) {
      return false;
    }
    const key = localAddress || '__default__';
    const isHttps = protocolStr === 'https:';
    const map = isHttps ? this._httpsAgents : this._httpAgents;
    if (!map.has(key)) {
      const opts = {
        keepAlive: true,
        maxSockets: 32,
        maxFreeSockets: 8
      };
      if (localAddress) opts.localAddress = localAddress;
      map.set(key, isHttps ? new https.Agent(opts) : new http.Agent(opts));
    }
    return map.get(key);
  }

  probeReachable(targetUrl, interfaces, timeoutMs = 2500) {
    if (!interfaces || interfaces.length <= 1) {
      return Promise.resolve(interfaces || []);
    }
    let parsed;
    try {
      parsed = new URL(targetUrl);
    } catch (e) {
      return Promise.resolve(interfaces);
    }
    const host = parsed.hostname;
    const port = parsed.port ? parseInt(parsed.port, 10) : (parsed.protocol === 'https:' ? 443 : 80);

    return Promise.all(interfaces.map((iface) => new Promise((resolve) => {
      let done = false;
      const socket = net.connect({ host, port, localAddress: iface.ip });
      const timer = setTimeout(() => {
        if (!done) {
          done = true;
          try { socket.destroy(); } catch (e) {}
          resolve(null);
        }
      }, timeoutMs);

      socket.on('connect', () => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          try { socket.destroy(); } catch (e) {}
          resolve(iface);
        }
      });
      socket.on('error', () => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          try { socket.destroy(); } catch (e) {}
          resolve(null);
        }
      });
    }))).then((results) => {
      const healthy = results.filter(Boolean);
      return healthy.length > 0 ? healthy : interfaces.slice(0, 1);
    });
  }
}

module.exports = { NetworkPool, classifyInterface };
