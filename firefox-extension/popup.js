const OMNI_API_BASE = 'http://127.0.0.1:9669';

const statusCard = document.getElementById('status-card');
const statusTitle = document.getElementById('status-title');
const statusDesc = document.getElementById('status-desc');
const toggleIntercept = document.getElementById('toggle-intercept');
const toggleInterceptAll = document.getElementById('toggle-intercept-all');
const inputQuickUrl = document.getElementById('input-quick-url');
const btnQuickDownload = document.getElementById('btn-quick-download');
const quickStatus = document.getElementById('quick-status');
const btnLaunchApp = document.getElementById('btn-launch-app');

async function checkStatus() {
  try {
    const res = await fetch(`${OMNI_API_BASE}/ping`, { method: 'GET' });
    if (res.ok) {
      const data = await res.json();
      statusCard.className = 'status-card connected';
      statusTitle.textContent = 'OmniDownloader Active';
      statusDesc.textContent = `Connected (${data.activeDownloads || 0} active downloads)`;
      return true;
    }
  } catch (e) {}

  statusCard.className = 'status-card offline';
  statusTitle.textContent = 'OmniDownloader Offline';
  statusDesc.textContent = 'Click "Open OmniDownloader App" below';
  return false;
}

// Load saved settings
chrome.storage.local.get({ enabled: true, interceptAllFiles: true }, (data) => {
  toggleIntercept.checked = data.enabled !== false;
  toggleInterceptAll.checked = data.interceptAllFiles !== false;
});

// Update interception toggles
toggleIntercept.addEventListener('change', () => {
  chrome.storage.local.set({ enabled: toggleIntercept.checked });
});

toggleInterceptAll.addEventListener('change', () => {
  chrome.storage.local.set({ interceptAllFiles: toggleInterceptAll.checked });
});

// Launch app via omnidl:// protocol
btnLaunchApp.addEventListener('click', () => {
  chrome.tabs.create({ url: 'omnidl://open', active: false }, (tab) => {
    setTimeout(() => {
      if (tab && tab.id) chrome.tabs.remove(tab.id);
    }, 1000);
  });
  setTimeout(checkStatus, 2000);
});

// Quick download submit
btnQuickDownload.addEventListener('click', async () => {
  const url = inputQuickUrl.value.trim();
  if (!url) {
    quickStatus.className = 'quick-status error';
    quickStatus.textContent = 'Please enter a valid URL';
    return;
  }

  btnQuickDownload.disabled = true;
  quickStatus.className = 'quick-status';
  quickStatus.textContent = 'Sending to OmniDownloader...';

  try {
    let cookieString = '';
    try {
      const cookies = await chrome.cookies.getAll({ url });
      if (cookies && cookies.length > 0) {
        cookieString = cookies.map(c => `${c.name}=${c.value}`).join('; ');
      }
    } catch (e) {}

    const res = await fetch(`${OMNI_API_BASE}/download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url,
        cookies: cookieString,
        userAgent: navigator.userAgent
      })
    });

    const data = await res.json();
    if (data.success) {
      quickStatus.className = 'quick-status success';
      quickStatus.textContent = data.mode === 'prompt' ? 'Download dialog opened in app.' : 'Download started.';
      inputQuickUrl.value = '';
    } else {
      quickStatus.className = 'quick-status error';
      quickStatus.textContent = data.error || 'Failed to start download';
    }
  } catch (err) {
    quickStatus.className = 'quick-status error';
    quickStatus.textContent = 'Cannot connect to OmniDownloader';
  } finally {
    btnQuickDownload.disabled = false;
  }
});

// Auto-fill active tab URL if it is a downloadable file
chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  if (tabs && tabs[0] && tabs[0].url) {
    const activeUrl = tabs[0].url;
    if (activeUrl.match(/\.(zip|rar|7z|tar|gz|exe|msi|iso|mp4|mkv|mp3|pdf|dmg|pkg|torrent)(\?.*)?$/i) || activeUrl.startsWith('magnet:')) {
      inputQuickUrl.value = activeUrl;
    }
  }
});

checkStatus();
