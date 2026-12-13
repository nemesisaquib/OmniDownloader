const OMNI_API_BASE = 'http://127.0.0.1:9669';

const interceptedIds = new Set();
const recentlySentUrls = new Map();
let bypassUntil = 0;

const INTERCEPTED_EXTS = /\.(zip|rar|7z|tar|gz|bz2|xz|iso|exe|msi|bin|apk|dmg|pkg|mp4|mkv|avi|mov|webm|flv|mp3|wav|flac|m4a|aac|ogg|pdf|docx?|xlsx?|pptx?|csv|torrent)$/i;

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'omni-download-link',
      title: 'Download with OmniDownloader',
      contexts: ['link', 'image', 'video', 'audio']
    });
  });

  chrome.storage.local.get(['enabled', 'showNotifications', 'interceptAllFiles'], (cur) => {
    chrome.storage.local.set({
      enabled: cur.enabled !== undefined ? cur.enabled : true,
      showNotifications: cur.showNotifications !== undefined ? cur.showNotifications : true,
      interceptAllFiles: cur.interceptAllFiles !== undefined ? cur.interceptAllFiles : true
    });
  });

  checkAppStatus();
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === 'omni-download-link') {
    const targetUrl = info.linkUrl || info.srcUrl;
    if (targetUrl) {
      await processDownload({
        url: targetUrl,
        referrer: tab ? tab.url : undefined
      }, true);
    }
  }
});

chrome.runtime.onMessage.addListener((message) => {
  if (!message) return;
  if (message.type === 'BYPASS_NEXT') {
    bypassUntil = Date.now() + 3000;
    return;
  }
  if (message.type === 'DOWNLOAD_MEDIA' || message.type === 'LINK_CLICKED') {
    processDownload({
      url: message.url,
      filename: message.filename,
      referrer: message.referrer,
      category: message.category
    }, true);
  }
});

// Master Browser Download Interceptor (fires after redirects, cookies, MIME, and filename resolve)
chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  handleBrowserDownload(item, suggest);
  return true;
});

async function handleBrowserDownload(item, suggest) {
  let didIntercept = false;
  try {
    if (!item || !item.id || interceptedIds.has(item.id)) return;
    if (Date.now() < bypassUntil) return;

    const settings = await chrome.storage.local.get({
      enabled: true,
      showNotifications: true,
      interceptAllFiles: true
    });

    if (!settings.enabled) return;

    const targetUrl = item.finalUrl || item.url;
    if (!targetUrl || /^(blob|data|chrome|edge|brave|chrome-extension|moz-extension|about):/i.test(targetUrl)) {
      return;
    }

    let filename = '';
    if (item.filename) {
      filename = item.filename.split(/[\\/]/).pop();
    }

    const mime = (item.mime || '').toLowerCase();
    const isHtmlPage = (mime === 'text/html' || mime === 'application/xhtml+xml') && !INTERCEPTED_EXTS.test(filename || '');

    const matchesExt = INTERCEPTED_EXTS.test(targetUrl) || (filename && INTERCEPTED_EXTS.test(filename));
    const isAttachment = mime.includes('octet-stream') || mime.includes('zip') || mime.includes('x-rar') ||
      mime.includes('application/x-msdownload') || mime.includes('pdf') || mime.includes('video/') ||
      mime.includes('audio/') || mime.includes('bittorrent');

    if (!settings.interceptAllFiles && !matchesExt && !isAttachment) {
      return;
    }
    if (settings.interceptAllFiles && isHtmlPage && !matchesExt) {
      return;
    }

    // Check OmniDownloader is actually running BEFORE cancelling the browser's own download
    const isOnline = await pingOmniDownloader();
    if (!isOnline) {
      return;
    }

    interceptedIds.add(item.id);

    const sent = await processDownload({
      url: targetUrl,
      originalUrl: item.url !== targetUrl ? item.url : undefined,
      filename: filename,
      totalBytes: item.fileSize > 0 ? item.fileSize : undefined,
      referrer: item.referrer || '',
      mime: item.mime
    }, false);

    if (sent) {
      didIntercept = true;
      try {
        chrome.downloads.cancel(item.id, () => {
          chrome.downloads.erase({ id: item.id });
        });
      } catch (e) {}
    } else {
      interceptedIds.delete(item.id);
    }
  } catch (err) {
    console.error('[OmniDownloader] Interception error:', err);
  } finally {
    if (!didIntercept && typeof suggest === 'function') {
      try { suggest(); } catch (e) {}
    }
  }
}

async function collectCookiesForUrl(url, altUrl) {
  const cookieMap = new Map();
  for (const u of [altUrl, url]) {
    if (!u) continue;
    try {
      const cookies = await chrome.cookies.getAll({ url: u });
      for (const c of cookies || []) {
        cookieMap.set(c.name, c.value);
      }
    } catch (e) {}
  }
  return Array.from(cookieMap.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
}

async function processDownload(payload, wakeIfOffline = true) {
  const now = Date.now();
  const lastTime = recentlySentUrls.get(payload.url) || 0;
  if (now - lastTime < 1500) {
    return true;
  }
  recentlySentUrls.set(payload.url, now);

  const cookieString = await collectCookiesForUrl(payload.url, payload.originalUrl);

  const fullPayload = {
    url: payload.url,
    filename: payload.filename || undefined,
    totalBytes: payload.totalBytes || undefined,
    referrer: payload.referrer || undefined,
    cookies: cookieString || undefined,
    userAgent: navigator.userAgent,
    category: payload.category || undefined
  };

  const isOnline = await pingOmniDownloader();

  if (isOnline) {
    const success = await sendToOmniDownloader(fullPayload);
    if (success) {
      const settings = await chrome.storage.local.get({ showNotifications: true });
      if (settings.showNotifications) {
        chrome.notifications.create({
          type: 'basic',
          iconUrl: 'icon128.png',
          title: 'OmniDownloader',
          message: `Added "${payload.filename || 'Download'}" to OmniDownloader.`
        });
      }
    }
    return success;
  }

  if (wakeIfOffline) {
    const protoUrl = `omnidl://download?url=${encodeURIComponent(payload.url)}&filename=${encodeURIComponent(payload.filename || '')}`;
    chrome.tabs.create({ url: protoUrl, active: false }, (newTab) => {
      setTimeout(() => {
        if (newTab && newTab.id) chrome.tabs.remove(newTab.id);
      }, 1000);
    });
  }
  return false;
}

async function pingOmniDownloader() {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 1200);

    const res = await fetch(`${OMNI_API_BASE}/ping`, {
      method: 'GET',
      signal: controller.signal
    });
    clearTimeout(timeoutId);

    if (res.ok) {
      updateBadge(true);
      return true;
    }
  } catch (e) {}

  updateBadge(false);
  return false;
}

async function sendToOmniDownloader(payload) {
  try {
    const res = await fetch(`${OMNI_API_BASE}/download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return res.ok;
  } catch (err) {
    console.error('[OmniDownloader] Send error:', err);
    return false;
  }
}

function updateBadge(isOnline) {
  if (isOnline) {
    chrome.action.setBadgeText({ text: 'ON' });
    chrome.action.setBadgeBackgroundColor({ color: '#16a34a' });
  } else {
    chrome.action.setBadgeText({ text: 'OFF' });
    chrome.action.setBadgeBackgroundColor({ color: '#6b7280' });
  }
}

function checkAppStatus() {
  pingOmniDownloader();
}
setInterval(checkAppStatus, 20000);
