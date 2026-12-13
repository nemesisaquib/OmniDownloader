// State
let downloads = [];
let currentFilter = 'all';
let currentCategory = null;
let searchQuery = '';
let selectedSegmentItem = null;
let appSettings = {};
let defaultBaseFolder = '';
let activePromptData = null;
let detectedInterfaces = [];
let contextMenuTargetId = null;

// DOM Elements
const listContainer = document.getElementById('downloads-list');
const emptyState = document.getElementById('empty-state');
const globalSpeedEl = document.getElementById('global-speed');
const statusTaskCount = document.getElementById('status-task-count');
const statusDestination = document.getElementById('status-destination');
const statusConnectionsInfo = document.getElementById('status-connections-info');
const extStatusDot = document.getElementById('extension-status-dot');
const extStatusText = document.getElementById('extension-status-text');

// Toolbar & Theme
const btnToggleTheme = document.getElementById('btn-toggle-theme');
const themeIconSun = document.getElementById('theme-icon-sun');
const themeIconMoon = document.getElementById('theme-icon-moon');
const btnClearCompleted = document.getElementById('btn-clear-completed');
const btnOpenTorrent = document.getElementById('btn-open-torrent');

// Add Modal Elements
const modalOverlay = document.getElementById('modal-overlay');
const btnOpenModal = document.getElementById('btn-open-modal');
const btnModalClose = document.getElementById('modal-close');
const btnModalCancel = document.getElementById('btn-modal-cancel');
const btnModalDownload = document.getElementById('btn-modal-download');
const inputUrl = document.getElementById('input-url');
const addUrlError = document.getElementById('add-url-error');
const addAsTorrentRow = document.getElementById('add-as-torrent-row');
const checkAsTorrent = document.getElementById('check-as-torrent');
const btnPickTorrentInModal = document.getElementById('btn-pick-torrent-in-modal');
const inputFolder = document.getElementById('input-folder');
const btnBrowseFolder = document.getElementById('btn-browse-folder');
const btnPasteClipboard = document.getElementById('btn-paste-clipboard');
const selectConnections = document.getElementById('select-connections');
const checkAutostart = document.getElementById('check-autostart');

// IDM Confirmation Modal Elements
const idmModalOverlay = document.getElementById('idm-modal-overlay');
const idmModalClose = document.getElementById('idm-modal-close');
const idmInputUrl = document.getElementById('idm-input-url');
const idmInputFilename = document.getElementById('idm-input-filename');
const idmInputFolder = document.getElementById('idm-input-folder');
const idmBtnBrowseFolder = document.getElementById('idm-btn-browse-folder');
const idmBtnCopyUrl = document.getElementById('idm-btn-copy-url');
const idmMetaSize = document.getElementById('idm-meta-size');
const idmMetaRange = document.getElementById('idm-meta-range');
const idmSelectThreads = document.getElementById('idm-select-threads');
const idmTorrentModeRow = document.getElementById('idm-torrent-mode-row');
const idmCheckAsTorrent = document.getElementById('idm-check-as-torrent');
const idmTorrentFilesGroup = document.getElementById('idm-torrent-files-group');
const idmTorrentFilesList = document.getElementById('idm-torrent-files-list');
const idmBtnToggleAllFiles = document.getElementById('idm-btn-toggle-all-files');
const idmCheckDontAsk = document.getElementById('idm-check-dont-ask');
const idmBtnStart = document.getElementById('idm-btn-start');
const idmBtnLater = document.getElementById('idm-btn-later');
const idmBtnCancel = document.getElementById('idm-btn-cancel');
const idmCatPills = document.querySelectorAll('.cat-pill');

// Settings Modal Elements
const settingsModalOverlay = document.getElementById('settings-modal-overlay');
const btnOpenSettings = document.getElementById('btn-open-settings');
const settingsModalClose = document.getElementById('settings-modal-close');
const settingsBtnCancel = document.getElementById('settings-btn-cancel');
const settingsBtnSave = document.getElementById('settings-btn-save');
const setTheme = document.getElementById('set-theme');
const setConnections = document.getElementById('set-connections');
const setPromptDialog = document.getElementById('set-prompt-dialog');
const setMinimizeTray = document.getElementById('set-minimize-tray');
const setStartWindows = document.getElementById('set-start-windows');
const setAutoCategorize = document.getElementById('set-auto-categorize');
const setUseAllNetworks = document.getElementById('set-use-all-networks');
const setWatchClipboard = document.getElementById('set-watch-clipboard');
const setHandleTorrentUrls = document.getElementById('set-handle-torrent-urls');
const setSeedAfterComplete = document.getElementById('set-seed-after-complete');
const setTorrentAssocDesc = document.getElementById('set-torrent-assoc-desc');
const setBtnAssocOmni = document.getElementById('set-btn-assoc-omni');
const setBtnAssocBt = document.getElementById('set-btn-assoc-bt');
const setBtnBrowserSetup = document.getElementById('set-btn-browser-setup');
const setDefaultFolder = document.getElementById('set-default-folder');
const setBtnBrowseFolder = document.getElementById('set-btn-browse-folder');

// Segment Modal Elements
const segmentModalOverlay = document.getElementById('segment-modal-overlay');
const segmentModalClose = document.getElementById('segment-modal-close');
const segmentGrid = document.getElementById('segment-grid');
const segUrl = document.getElementById('seg-url');
const segSize = document.getElementById('seg-size');
const segAccel = document.getElementById('seg-accel');

// Delete Modal Elements
const deleteModalOverlay = document.getElementById('delete-modal-overlay');
const delModalClose = document.getElementById('del-modal-close');
const delBtnCancel = document.getElementById('del-btn-cancel');
const delBtnConfirm = document.getElementById('del-btn-confirm');
const delPreviewIcon = document.getElementById('del-preview-icon');
const delPreviewName = document.getElementById('del-preview-name');
const delPreviewMeta = document.getElementById('del-preview-meta');
const delPreviewPath = document.getElementById('del-preview-path');
const delCheckDisk = document.getElementById('del-check-disk');
let pendingDeleteItem = null;
let pendingDeleteMode = 'single';

// Context Menu
const rowContextMenu = document.getElementById('row-context-menu');
const ctxOpenBtn = document.getElementById('ctx-open');
const ctxToggleBtn = document.getElementById('ctx-toggle');

// Multi-Selection Elements
const checkSelectAll = document.getElementById('check-select-all');
const btnDeleteSelected = document.getElementById('btn-delete-selected');
const selectedCountEl = document.getElementById('selected-count');
let selectedIds = new Set();

const ICONS = {
  pause: `<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect></svg>`,
  resume: `<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><polygon points="6 3 20 12 6 21 6 3"></polygon></svg>`,
  open: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>`,
  folder: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>`,
  trash: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>`,
  program: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"></rect><line x1="8" y1="20" x2="16" y2="20"></line><line x1="12" y1="16" x2="12" y2="20"></line></svg>`,
  archive: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polyline points="21 8 21 21 3 21 3 8"></polyline><rect x="1" y="3" width="22" height="5"></rect><line x1="10" y1="12" x2="14" y2="12"></line></svg>`,
  video: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"></rect><polygon points="10 9 16 12 10 15 10 9"></polygon></svg>`,
  audio: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg>`,
  document: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line></svg>`,
  torrent: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle><path d="M8 12l4 4 4-4"></path><path d="M12 8v8"></path></svg>`,
  image: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>`,
  other: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path><polyline points="13 2 13 9 20 9"></polyline></svg>`
};

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function applyTheme(theme) {
  const isDark = theme === 'dark';
  document.body.classList.toggle('theme-dark', isDark);
  if (themeIconSun && themeIconMoon) {
    themeIconSun.style.display = isDark ? 'block' : 'none';
    themeIconMoon.style.display = isDark ? 'none' : 'block';
  }
}

function formatDisplayUrl(rawUrl) {
  if (!rawUrl) return '';
  try {
    const u = new URL(rawUrl);
    return u.hostname + u.pathname;
  } catch (e) {
    return rawUrl.split('?')[0];
  }
}

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

function formatSpeed(bytesPerSec) {
  if (!bytesPerSec || bytesPerSec <= 0) return '0 B/s';
  return formatBytes(bytesPerSec) + '/s';
}

function formatETA(seconds) {
  if (!seconds || seconds <= 0 || !isFinite(seconds)) return '--';
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m < 60) return `${m}m ${s}s`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  return `${h}h ${remM}m`;
}

function getCategoryIconSVG(cat) {
  return ICONS[cat] || ICONS.other;
}

function getCategorySubfolder(category) {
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

function detectCategoryFromFilename(filename) {
  const ext = (filename || '').split('.').pop().toLowerCase();
  const videoExts = ['mp4', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'webm', 'm4v'];
  const audioExts = ['mp3', 'wav', 'flac', 'aac', 'ogg', 'm4a', 'wma'];
  const docExts = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv'];
  const archiveExts = ['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'iso', 'xz'];
  const programExts = ['exe', 'msi', 'apk', 'bat', 'cmd', 'dmg', 'pkg'];
  const imageExts = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp'];

  if (ext === 'torrent') return 'torrent';
  if (videoExts.includes(ext)) return 'video';
  if (audioExts.includes(ext)) return 'audio';
  if (docExts.includes(ext)) return 'document';
  if (archiveExts.includes(ext)) return 'archive';
  if (programExts.includes(ext)) return 'program';
  if (imageExts.includes(ext)) return 'image';
  return 'other';
}

function isMagnetLike(val) {
  return typeof val === 'string' && /^magnet:\?/i.test(val.trim());
}

function isLocalTorrentLike(val) {
  return typeof val === 'string' && (/^file:\/\//i.test(val.trim()) || /^[a-zA-Z]:[\\/]/.test(val.trim()) || val.trim().startsWith('\\\\')) && /\.torrent$/i.test(val.trim());
}

function isTorrentUrlLike(val) {
  return typeof val === 'string' && /\.torrent(\?.*)?$/i.test(val.trim());
}

async function copyTextSafely(text) {
  if (!text) return;
  if (window.electronAPI && window.electronAPI.writeClipboard) {
    await window.electronAPI.writeClipboard(text);
  } else if (navigator.clipboard) {
    await navigator.clipboard.writeText(text);
  }
}

async function init() {
  appSettings = await window.electronAPI.getSettings();
  applyTheme(appSettings.theme || 'light');

  defaultBaseFolder = appSettings.defaultFolder || await window.electronAPI.getDefaultFolder();
  inputFolder.value = defaultBaseFolder;
  statusDestination.textContent = `Save folder: ${defaultBaseFolder}`;
  if (selectConnections) selectConnections.value = String(appSettings.connections || 8);
  if (idmSelectThreads) idmSelectThreads.value = String(appSettings.connections || 8);
  if (statusConnectionsInfo) {
    statusConnectionsInfo.textContent = `Default Connections: ${appSettings.connections || 8}`;
  }

  downloads = await window.electronAPI.getAllDownloads();
  renderList();
  updateBadges();
  await refreshNetworkInterfaces();
  await refreshExtensionStatus();
  setInterval(refreshNetworkInterfaces, 5000);
  setInterval(refreshExtensionStatus, 10000);

  window.electronAPI.onProgress((data) => {
    updateOrAddItem(data);
    updateRowDOM(data);
    updateGlobalSpeed();
    renderNetworkInterfacesPanel();
    if (selectedSegmentItem && selectedSegmentItem.id === data.id && segmentModalOverlay.classList.contains('open')) {
      selectedSegmentItem = { ...selectedSegmentItem, ...data };
      renderSegmentGrid(selectedSegmentItem);
    }
  });

  window.electronAPI.onStatus((data) => {
    updateOrAddItem(data);
    renderList();
    updateBadges();
    updateGlobalSpeed();
    renderNetworkInterfacesPanel();
  });

  window.electronAPI.onCompleted((data) => {
    updateOrAddItem(data);
    renderList();
    updateBadges();
    updateGlobalSpeed();
    renderNetworkInterfacesPanel();
  });

  window.electronAPI.onProbed((data) => {
    updateOrAddItem(data);
    renderList();
  });

  window.electronAPI.onBrowserDownloadPrompt((data) => {
    openIdmPrompt(data);
  });

  window.electronAPI.onOpenAddModal(() => {
    btnOpenModal.click();
  });

  if (window.electronAPI.onDeleted) {
    window.electronAPI.onDeleted((deletedId) => {
      downloads = downloads.filter(d => d.id !== deletedId);
      selectedIds.delete(deletedId);
      renderList();
      updateBadges();
      updateGlobalSpeed();
    });
  }
}

async function refreshExtensionStatus() {
  if (!window.electronAPI || !window.electronAPI.getExtensionStatus) return;
  try {
    const st = await window.electronAPI.getExtensionStatus();
    if (extStatusDot && extStatusText) {
      if (st.connectedRecently) {
        extStatusDot.className = 'status-dot online';
        extStatusText.textContent = 'Browser Extension: Connected';
      } else {
        extStatusDot.className = 'status-dot';
        extStatusText.textContent = 'Browser Hook: Port 9669';
      }
    }
  } catch (e) {}
}

function updateOrAddItem(item) {
  const idx = downloads.findIndex(d => d.id === item.id);
  if (idx !== -1) {
    downloads[idx] = { ...downloads[idx], ...item };
  } else {
    downloads.unshift(item);
  }
}

function updateGlobalSpeed() {
  const totalSpeed = downloads
    .filter(d => d.status === 'downloading')
    .reduce((sum, d) => sum + (d.speed || 0), 0);
  globalSpeedEl.textContent = formatSpeed(totalSpeed);
}

async function refreshNetworkInterfaces() {
  if (!window.electronAPI || !window.electronAPI.getNetworkInterfaces) return;
  try {
    detectedInterfaces = await window.electronAPI.getNetworkInterfaces();
    renderNetworkInterfacesPanel();
  } catch (e) {}
}

function getInterfaceIcon(type) {
  if (type === 'wifi') return 'WIFI';
  if (type === 'mobile') return 'USB';
  if (type === 'ethernet') return 'ETH';
  return 'NET';
}

function renderNetworkInterfacesPanel() {
  const listEl = document.getElementById('network-interfaces-list');
  const modeEl = document.getElementById('net-pool-mode');
  if (!listEl) return;

  const multiOn = appSettings.useAllNetworks !== false;
  if (modeEl) {
    modeEl.textContent = multiOn
      ? (detectedInterfaces.length > 1 ? `Multi (${detectedInterfaces.length})` : 'Auto')
      : 'Single';
    modeEl.className = `net-pool-mode ${multiOn ? 'on' : 'off'}`;
  }

  const liveSpeeds = new Map();
  for (const d of downloads) {
    if (d.status !== 'downloading' || !Array.isArray(d.activeInterfaces)) continue;
    for (const st of d.activeInterfaces) {
      liveSpeeds.set(st.id, (liveSpeeds.get(st.id) || 0) + (st.speed || 0));
    }
  }

  if (!detectedInterfaces || detectedInterfaces.length === 0) {
    listEl.innerHTML = '<div class="net-chip"><span class="net-name dim">No active adapters</span></div>';
    return;
  }

  listEl.innerHTML = detectedInterfaces.map(iface => {
    const spd = liveSpeeds.get(iface.id) || 0;
    const spdLabel = spd > 0 ? formatSpeed(spd) : iface.ip;
    return `<div class="net-chip" title="${escapeHtml(iface.name)} (${escapeHtml(iface.ip)})">
      <span class="net-name"><span class="net-tag">${getInterfaceIcon(iface.type)}</span>${escapeHtml(iface.name)}</span>
      <span class="net-speed ${spd > 0 ? 'active' : ''}">${spdLabel}</span>
    </div>`;
  }).join('');
}

function updateBadges() {
  document.getElementById('badge-all').textContent = downloads.length;
  document.getElementById('badge-downloading').textContent = downloads.filter(d => d.status === 'downloading').length;
  document.getElementById('badge-completed').textContent = downloads.filter(d => d.status === 'completed').length;
  document.getElementById('badge-paused').textContent = downloads.filter(d => d.status === 'paused').length;
  document.getElementById('badge-error').textContent = downloads.filter(d => d.status === 'error').length;
  statusTaskCount.textContent = `${downloads.length} ${downloads.length === 1 ? 'download' : 'downloads'}`;
}

function getFilteredDownloads() {
  return downloads.filter(item => {
    if (currentFilter === 'downloading' && item.status !== 'downloading') return false;
    if (currentFilter === 'completed' && item.status !== 'completed') return false;
    if (currentFilter === 'paused' && item.status !== 'paused') return false;
    if (currentFilter === 'error' && item.status !== 'error') return false;
    if (currentCategory && item.category !== currentCategory) return false;
    if (searchQuery && !(item.filename || '').toLowerCase().includes(searchQuery.toLowerCase())) return false;
    return true;
  });
}

function updateSelectionUI() {
  const visible = getFilteredDownloads();
  const visibleIds = visible.map(d => d.id);
  const count = selectedIds.size;

  if (selectedCountEl) selectedCountEl.textContent = count;
  if (btnDeleteSelected) {
    btnDeleteSelected.style.display = count > 0 ? 'inline-flex' : 'none';
  }

  if (checkSelectAll) {
    if (visibleIds.length > 0 && visibleIds.every(id => selectedIds.has(id))) {
      checkSelectAll.checked = true;
      checkSelectAll.indeterminate = false;
    } else if (visibleIds.some(id => selectedIds.has(id))) {
      checkSelectAll.checked = false;
      checkSelectAll.indeterminate = true;
    } else {
      checkSelectAll.checked = false;
      checkSelectAll.indeterminate = false;
    }
  }

  listContainer.querySelectorAll('.download-row').forEach(row => {
    const id = row.dataset.id;
    const isSel = selectedIds.has(id);
    row.classList.toggle('selected', isSel);
    const cb = row.querySelector('.row-checkbox');
    if (cb) cb.checked = isSel;
  });
}

if (checkSelectAll) {
  checkSelectAll.onchange = () => {
    const visible = getFilteredDownloads();
    if (checkSelectAll.checked) {
      visible.forEach(d => selectedIds.add(d.id));
    } else {
      visible.forEach(d => selectedIds.delete(d.id));
    }
    updateSelectionUI();
  };
}

if (btnDeleteSelected) {
  btnDeleteSelected.onclick = () => {
    if (selectedIds.size === 0) return;
    openBatchDeleteModal();
  };
}

function getStatusLabel(item) {
  if (item.status === 'downloading') {
    if (item.kind === 'torrent') {
      if (item.checking) {
        const pct = Math.round((item.checkProgress || 0) * 100);
        return pct > 0 ? `Checking ${pct}%` : 'Checking files...';
      }
      const peers = item.numPeers || 0;
      return `${formatSpeed(item.speed)} (${peers}p)`;
    }
    return formatSpeed(item.speed);
  }
  if (item.status === 'completed') return 'Completed';
  if (item.status === 'paused') return 'Paused';
  if (item.status === 'error') return 'Failed';
  if (item.status === 'probing') return item.kind === 'torrent' ? 'Metadata...' : 'Connecting...';
  return 'Queued';
}

function getProgressButtonLabel(item) {
  if (item.kind === 'torrent') {
    const fileCount = Array.isArray(item.files) ? item.files.length : 0;
    if (item.checking) {
      return fileCount > 0 ? `Files (${fileCount}) • Checking...` : 'Checking files...';
    }
    const peers = item.numPeers || 0;
    if (fileCount > 0) return `Files (${fileCount}) • ${peers} peers`;
    return `Torrent • ${peers} peers`;
  }
  return item.chunks && item.chunks.length > 1 ? `${item.chunks.length} connections` : 'Single stream';
}

function getStatusBadgeHTML(item) {
  const label = getStatusLabel(item);
  if (item.status === 'downloading') {
    return `<span class="status-dot downloading"></span><span>${escapeHtml(label)}</span>`;
  }
  return `<span>${escapeHtml(label)}</span>`;
}

function getActionButtonsHTML(item) {
  const isDownloading = item.status === 'downloading';
  const isResumable = item.status === 'paused' || item.status === 'error' || item.status === 'queued';
  const isCompleted = item.status === 'completed';

  let html = '';
  if (isDownloading) {
    html += `<button class="icon-btn action-pause" title="Pause">${ICONS.pause}</button>`;
  } else if (isResumable) {
    html += `<button class="icon-btn action-resume" title="${item.status === 'error' ? 'Retry' : 'Resume'}">${ICONS.resume}</button>`;
  }

  if (isCompleted) {
    html += `<button class="icon-btn action-open" title="Open File">${ICONS.open}</button>`;
  }

  html += `<button class="icon-btn action-folder" title="Open Folder">${ICONS.folder}</button>`;
  html += `<button class="icon-btn danger action-delete" title="Delete">${ICONS.trash}</button>`;
  return html;
}

function renderList() {
  const filtered = getFilteredDownloads();

  if (filtered.length === 0) {
    emptyState.style.display = 'flex';
    listContainer.querySelectorAll('.download-row').forEach(r => r.remove());
    updateSelectionUI();
    return;
  }

  emptyState.style.display = 'none';
  const existingRows = new Map();
  listContainer.querySelectorAll('.download-row').forEach(row => {
    existingRows.set(row.dataset.id, row);
  });

  filtered.forEach(item => {
    let row = existingRows.get(item.id);
    if (!row) {
      row = createRowDOM(item);
      listContainer.appendChild(row);
    } else {
      updateRowDOM(item, row);
      existingRows.delete(item.id);
    }
  });

  existingRows.forEach(row => row.remove());
  updateSelectionUI();
}

function createRowDOM(item) {
  const row = document.createElement('div');
  const isSelected = selectedIds.has(item.id);
  row.className = `download-row status-${item.status} ${isSelected ? 'selected' : ''}`;
  row.dataset.id = item.id;
  row.dataset.status = item.status;

  const percent = item.totalBytes > 0
    ? Math.min(100, Math.floor((item.downloadedBytes / item.totalBytes) * 100))
    : (item.status === 'completed' ? 100 : 0);

  const iconSvg = getCategoryIconSVG(item.category);
  const sizeText = item.totalBytes > 0
    ? `${formatBytes(item.downloadedBytes)} / ${formatBytes(item.totalBytes)}`
    : `${formatBytes(item.downloadedBytes)}`;

  const etaText = (item.status === 'downloading') ? formatETA(item.eta) : '--';
  const cleanUrl = formatDisplayUrl(item.url);
  const subInfo = (item.status === 'error' && item.error)
    ? `<span class="file-error-msg" title="${escapeHtml(item.error)}">${escapeHtml(item.error)}</span>`
    : `<span class="file-url text-truncate" title="${escapeHtml(item.url)}">${escapeHtml(cleanUrl)}</span>`;

  const segLabel = getProgressButtonLabel(item);

  row.innerHTML = `
    <div class="col col-check">
      <input type="checkbox" class="row-checkbox" ${isSelected ? 'checked' : ''}>
    </div>
    <div class="col col-file">
      <div class="file-icon-box">${iconSvg}</div>
      <div class="file-info-box">
        <span class="file-name" title="${escapeHtml(item.filename)}">${escapeHtml(item.filename)}</span>
        ${subInfo}
      </div>
    </div>
    <div class="col col-size">
      <span class="size-text">${sizeText}</span>
      <span class="percent-label">${percent}%</span>
    </div>
    <div class="col col-status">
      <span class="status-pill ${item.status}" title="${escapeHtml(item.error || '')}">
        ${getStatusBadgeHTML(item)}
      </span>
    </div>
    <div class="col col-eta">
      <span class="eta-text">${etaText}</span>
    </div>
    <div class="col col-progress">
      <div class="progress-bar-container">
        <div class="progress-fill" style="width: ${percent}%;"></div>
      </div>
      <button class="segments-btn" type="button">${segLabel}</button>
    </div>
    <div class="col col-actions">
      ${getActionButtonsHTML(item)}
    </div>
  `;

  return row;
}

function updateRowDOM(item, targetRow) {
  const row = targetRow || listContainer.querySelector(`.download-row[data-id="${item.id}"]`);
  if (!row) return;

  const percent = item.totalBytes > 0
    ? Math.min(100, Math.floor((item.downloadedBytes / item.totalBytes) * 100))
    : (item.status === 'completed' ? 100 : 0);

  const sizeText = item.totalBytes > 0
    ? `${formatBytes(item.downloadedBytes)} / ${formatBytes(item.totalBytes)}`
    : `${formatBytes(item.downloadedBytes)}`;

  const etaText = (item.status === 'downloading') ? formatETA(item.eta) : '--';

  const nameEl = row.querySelector('.file-name');
  if (nameEl && nameEl.textContent !== item.filename) {
    nameEl.textContent = item.filename;
    nameEl.title = item.filename;
  }

  const percentEl = row.querySelector('.percent-label');
  if (percentEl) percentEl.textContent = `${percent}%`;

  const sizeEl = row.querySelector('.size-text');
  if (sizeEl) sizeEl.textContent = sizeText;

  const fillEl = row.querySelector('.progress-fill');
  if (fillEl) fillEl.style.width = `${percent}%`;

  const etaEl = row.querySelector('.eta-text');
  if (etaEl) etaEl.textContent = etaText;

  const segBtn = row.querySelector('.segments-btn');
  if (segBtn) {
    segBtn.textContent = getProgressButtonLabel(item);
  }

  const pillEl = row.querySelector('.status-pill');
  if (pillEl) {
    pillEl.className = `status-pill ${item.status}`;
    pillEl.title = item.error || '';
    pillEl.innerHTML = getStatusBadgeHTML(item);
  }

  if (row.dataset.status !== item.status) {
    row.dataset.status = item.status;
    row.className = `download-row status-${item.status} ${selectedIds.has(item.id) ? 'selected' : ''}`;
    const infoBox = row.querySelector('.file-info-box');
    if (infoBox) {
      const subEl = infoBox.querySelector('.file-url, .file-error-msg');
      if (subEl) {
        if (item.status === 'error' && item.error) {
          subEl.className = 'file-error-msg';
          subEl.textContent = item.error;
          subEl.title = item.error;
        } else {
          subEl.className = 'file-url text-truncate';
          subEl.textContent = formatDisplayUrl(item.url);
          subEl.title = item.url;
        }
      }
    }
    const actionsCol = row.querySelector('.col-actions');
    if (actionsCol) {
      actionsCol.innerHTML = getActionButtonsHTML(item);
    }
  }
}

listContainer.addEventListener('click', (e) => {
  const btn = e.target.closest('button, input[type="checkbox"]');
  const row = e.target.closest('.download-row');
  if (!row) return;

  const id = row.dataset.id;
  const item = downloads.find(d => d.id === id);
  if (!item) return;

  if (!btn) {
    if (e.target.classList.contains('file-name') && item.status === 'completed') {
      window.electronAPI.openFile(item.filePath);
    }
    return;
  }

  if (btn.classList.contains('action-pause')) {
    e.stopPropagation();
    window.electronAPI.pauseDownload(id);
    return;
  }

  if (btn.classList.contains('action-resume')) {
    e.stopPropagation();
    window.electronAPI.resumeDownload(id);
    return;
  }

  if (btn.classList.contains('action-open')) {
    e.stopPropagation();
    window.electronAPI.openFile(item.filePath);
    return;
  }

  if (btn.classList.contains('action-folder')) {
    e.stopPropagation();
    window.electronAPI.openFolder(item.filePath || item.destFolder);
    return;
  }

  if (btn.classList.contains('action-delete')) {
    e.stopPropagation();
    openDeleteModal(item);
    return;
  }

  if (btn.classList.contains('segments-btn')) {
    e.stopPropagation();
    openSegmentInspector(id);
    return;
  }

  if (btn.classList.contains('row-checkbox')) {
    e.stopPropagation();
    if (btn.checked) selectedIds.add(id);
    else selectedIds.delete(id);
    updateSelectionUI();
  }
});

listContainer.addEventListener('dblclick', (e) => {
  const row = e.target.closest('.download-row');
  if (!row) return;
  const item = downloads.find(d => d.id === row.dataset.id);
  if (!item) return;
  if (item.status === 'completed') {
    window.electronAPI.openFile(item.filePath);
  } else if (item.status === 'paused' || item.status === 'error' || item.status === 'queued') {
    window.electronAPI.resumeDownload(item.id);
  }
});

listContainer.addEventListener('contextmenu', (e) => {
  const row = e.target.closest('.download-row');
  if (!row) return;
  e.preventDefault();
  const item = downloads.find(d => d.id === row.dataset.id);
  if (!item) return;

  contextMenuTargetId = item.id;
  if (ctxOpenBtn) {
    ctxOpenBtn.style.display = item.status === 'completed' ? 'block' : 'none';
  }
  if (ctxToggleBtn) {
    if (item.status === 'downloading') {
      ctxToggleBtn.style.display = 'block';
      ctxToggleBtn.textContent = 'Pause';
    } else if (item.status === 'paused' || item.status === 'error' || item.status === 'queued') {
      ctxToggleBtn.style.display = 'block';
      ctxToggleBtn.textContent = item.status === 'error' ? 'Retry' : 'Resume';
    } else {
      ctxToggleBtn.style.display = 'none';
    }
  }

  const menuWidth = 190;
  const menuHeight = 200;
  const x = Math.min(e.clientX, window.innerWidth - menuWidth - 8);
  const y = Math.min(e.clientY, window.innerHeight - menuHeight - 8);
  rowContextMenu.style.left = `${x}px`;
  rowContextMenu.style.top = `${y}px`;
  rowContextMenu.classList.add('open');
});

document.addEventListener('click', (e) => {
  if (rowContextMenu && !rowContextMenu.contains(e.target)) {
    rowContextMenu.classList.remove('open');
  }
});

if (rowContextMenu) {
  rowContextMenu.addEventListener('click', async (e) => {
    const btn = e.target.closest('.ctx-item');
    if (!btn || !contextMenuTargetId) return;
    const action = btn.dataset.action;
    const item = downloads.find(d => d.id === contextMenuTargetId);
    rowContextMenu.classList.remove('open');
    if (!item) return;

    if (action === 'open') window.electronAPI.openFile(item.filePath);
    else if (action === 'folder') window.electronAPI.openFolder(item.filePath || item.destFolder);
    else if (action === 'toggle') {
      if (item.status === 'downloading') window.electronAPI.pauseDownload(item.id);
      else window.electronAPI.resumeDownload(item.id);
    } else if (action === 'copy-url') await copyTextSafely(item.url);
    else if (action === 'segments') openSegmentInspector(item.id);
    else if (action === 'delete') openDeleteModal(item);
  });
}

// IDM / Torrent Confirmation Prompt
function renderPromptTorrentFiles(files) {
  if (!idmTorrentFilesList || !idmTorrentFilesGroup) return;
  if (!Array.isArray(files) || files.length === 0) {
    idmTorrentFilesGroup.style.display = 'none';
    idmTorrentFilesList.innerHTML = '';
    return;
  }
  idmTorrentFilesGroup.style.display = 'flex';
  idmTorrentFilesList.innerHTML = files.map(f => `
    <label class="torrent-file-row" title="${escapeHtml(f.path || f.name)}">
      <input type="checkbox" class="idm-tor-file-cb" data-index="${f.index}" ${f.selected !== false ? 'checked' : ''}>
      <span class="torrent-file-name">${escapeHtml(f.path || f.name)}</span>
      <span class="torrent-file-size">${formatBytes(f.length)}</span>
    </label>
  `).join('');
}

function getSelectedPromptTorrentFileIndices() {
  if (!idmTorrentFilesList) return null;
  const cbs = Array.from(idmTorrentFilesList.querySelectorAll('.idm-tor-file-cb'));
  if (cbs.length === 0) return null;
  return cbs.filter(cb => cb.checked).map(cb => parseInt(cb.dataset.index, 10));
}

if (idmBtnToggleAllFiles) {
  idmBtnToggleAllFiles.onclick = () => {
    const cbs = Array.from(idmTorrentFilesList.querySelectorAll('.idm-tor-file-cb'));
    if (cbs.length === 0) return;
    const allChecked = cbs.every(cb => cb.checked);
    cbs.forEach(cb => { cb.checked = !allChecked; });
  };
}

function runIdmProbe(data, useTorrent) {
  idmMetaSize.textContent = data.totalBytes && data.totalBytes > 0 ? formatBytes(data.totalBytes) : 'Checking...';
  idmMetaRange.textContent = useTorrent ? 'Parsing torrent...' : 'Checking...';
  if (!useTorrent) {
    renderPromptTorrentFiles([]);
  }

  window.electronAPI.probeUrl({
    url: data.url,
    filename: idmInputFilename.value.trim(),
    headers: data.headers,
    cookies: data.cookies,
    referrer: data.referrer,
    userAgent: data.userAgent,
    asTorrent: useTorrent
  }).then(probed => {
    if (!probed) return;
    if (probed.totalBytes > 0) {
      idmMetaSize.textContent = formatBytes(probed.totalBytes);
    } else {
      idmMetaSize.textContent = 'Unknown';
    }
    if (probed.kind === 'torrent') {
      idmMetaRange.textContent = probed.hasMetadata ? `${probed.files.length} file(s)` : 'Magnet (metadata on start)';
      if (probed.filename) {
        idmInputFilename.value = probed.filename;
      }
      renderPromptTorrentFiles(probed.files || []);
    } else {
      idmMetaRange.textContent = probed.supportsRanges ? 'Supported' : 'Single stream';
      if (probed.filename && (!idmInputFilename.value || idmInputFilename.value === 'download.bin')) {
        idmInputFilename.value = probed.filename;
        const newCat = detectCategoryFromFilename(probed.filename);
        updateActiveCategoryPill(newCat);
        updateIdmFolderForCategory(newCat);
      }
    }
  }).catch(() => {
    idmMetaSize.textContent = 'Unknown';
    idmMetaRange.textContent = useTorrent ? 'Magnet / Peer transfer' : 'Standard';
  });
}

function openIdmPrompt(data) {
  activePromptData = data;
  idmInputUrl.value = data.url;

  const isDirectTorrent = isMagnetLike(data.url) || isLocalTorrentLike(data.url);
  const isHttpTorrent = !isDirectTorrent && (data.isTorrentCandidate || isTorrentUrlLike(data.url) || /\.torrent$/i.test(data.filename || ''));
  const defaultAsTorrent = isDirectTorrent || (isHttpTorrent && (data.asTorrent !== undefined ? data.asTorrent : appSettings.handleTorrentUrlsAsTorrents !== false));

  let filename = data.filename;
  if (!filename || filename === 'download.bin') {
    try {
      if (isMagnetLike(data.url)) {
        const u = new URL(data.url);
        filename = u.searchParams.get('dn') || 'Magnet Download';
      } else if (isLocalTorrentLike(data.url)) {
        filename = data.url.split(/[\\/]/).pop();
      } else {
        filename = decodeURIComponent(new URL(data.url).pathname.split('/').pop());
      }
    } catch (e) {}
  }
  if (!filename) filename = 'download.bin';
  idmInputFilename.value = filename;

  const category = defaultAsTorrent ? 'torrent' : (data.category || detectCategoryFromFilename(filename));
  updateActiveCategoryPill(category);
  updateIdmFolderForCategory(category);
  if (idmSelectThreads) {
    idmSelectThreads.value = String(appSettings.connections || 8);
  }

  if (idmTorrentModeRow && idmCheckAsTorrent) {
    if (isHttpTorrent) {
      idmTorrentModeRow.style.display = 'flex';
      idmCheckAsTorrent.checked = defaultAsTorrent;
      idmCheckAsTorrent.onchange = () => {
        const checked = idmCheckAsTorrent.checked;
        activePromptData.asTorrent = checked;
        const cat = checked ? 'torrent' : detectCategoryFromFilename(idmInputFilename.value);
        updateActiveCategoryPill(cat);
        updateIdmFolderForCategory(cat);
        runIdmProbe(activePromptData, checked);
      };
    } else {
      idmTorrentModeRow.style.display = 'none';
      idmCheckAsTorrent.checked = isDirectTorrent;
    }
  }

  renderPromptTorrentFiles([]);
  idmModalOverlay.classList.add('open');
  runIdmProbe(data, defaultAsTorrent);
}

function updateActiveCategoryPill(category) {
  idmCatPills.forEach(pill => {
    if (pill.dataset.cat === category || (category === 'other' && pill.dataset.cat === 'all')) {
      pill.classList.add('active');
    } else {
      pill.classList.remove('active');
    }
  });
}

function updateIdmFolderForCategory(category) {
  const sub = getCategorySubfolder(category);
  const base = defaultBaseFolder;
  if (sub && appSettings.autoCategorize !== false) {
    idmInputFolder.value = `${base}\\${sub}`;
  } else {
    idmInputFolder.value = base;
  }
}

idmCatPills.forEach(pill => {
  pill.onclick = () => {
    idmCatPills.forEach(p => p.classList.remove('active'));
    pill.classList.add('active');
    updateIdmFolderForCategory(pill.dataset.cat);
  };
});

idmBtnCancel.onclick = () => {
  idmModalOverlay.classList.remove('open');
  activePromptData = null;
};
idmModalClose.onclick = idmBtnCancel.onclick;

idmBtnCopyUrl.onclick = async () => {
  await copyTextSafely(idmInputUrl.value);
  idmBtnCopyUrl.textContent = 'Copied';
  setTimeout(() => { idmBtnCopyUrl.textContent = 'Copy'; }, 1500);
};

idmBtnBrowseFolder.onclick = async () => {
  const chosen = await window.electronAPI.selectDirectory();
  if (chosen) idmInputFolder.value = chosen;
};

idmBtnStart.onclick = async () => {
  if (!activePromptData) return;

  if (idmCheckDontAsk.checked) {
    appSettings.autoStartImmediately = true;
    await window.electronAPI.saveSettings(appSettings);
  }

  const urlVal = idmInputUrl.value.trim();
  const useTorrent = isMagnetLike(urlVal) || isLocalTorrentLike(urlVal) ||
    (idmTorrentModeRow && idmTorrentModeRow.style.display !== 'none' && idmCheckAsTorrent && idmCheckAsTorrent.checked);

  const selectedFiles = useTorrent ? getSelectedPromptTorrentFileIndices() : null;

  const payload = {
    ...activePromptData,
    url: urlVal,
    filename: idmInputFilename.value.trim(),
    destFolder: idmInputFolder.value.trim(),
    connections: parseInt(idmSelectThreads.value, 10) || 8,
    asTorrent: useTorrent,
    selectedFiles,
    seedAfterComplete: appSettings.seedAfterComplete === true,
    autoStart: true
  };

  idmModalOverlay.classList.remove('open');
  activePromptData = null;
  await window.electronAPI.addDownload(payload);
};

idmBtnLater.onclick = async () => {
  if (!activePromptData) return;

  const urlVal = idmInputUrl.value.trim();
  const useTorrent = isMagnetLike(urlVal) || isLocalTorrentLike(urlVal) ||
    (idmTorrentModeRow && idmTorrentModeRow.style.display !== 'none' && idmCheckAsTorrent && idmCheckAsTorrent.checked);
  const selectedFiles = useTorrent ? getSelectedPromptTorrentFileIndices() : null;

  const payload = {
    ...activePromptData,
    url: urlVal,
    filename: idmInputFilename.value.trim(),
    destFolder: idmInputFolder.value.trim(),
    connections: parseInt(idmSelectThreads.value, 10) || 8,
    asTorrent: useTorrent,
    selectedFiles,
    seedAfterComplete: appSettings.seedAfterComplete === true,
    autoStart: false
  };

  idmModalOverlay.classList.remove('open');
  activePromptData = null;
  await window.electronAPI.addDownload(payload);
};

async function refreshTorrentAssocUI() {
  if (!setTorrentAssocDesc || !window.electronAPI.getTorrentAssociations) return;
  try {
    const st = await window.electronAPI.getTorrentAssociations();
    const label = (val) => val === 'omnidownloader' ? 'OmniDownloader' : (val === 'bittorrent' ? 'BitTorrent' : 'Other');
    setTorrentAssocDesc.textContent = `Current defaults — .torrent: ${label(st.torrent)} | magnet: ${label(st.magnet)}`;
    if (setBtnAssocBt) setBtnAssocBt.disabled = !st.bitTorrentInstalled;
  } catch (e) {}
}

// Settings Modal
btnOpenSettings.onclick = async () => {
  appSettings = await window.electronAPI.getSettings();
  if (setTheme) setTheme.value = appSettings.theme || 'light';
  if (setConnections) setConnections.value = String(appSettings.connections || 8);
  setPromptDialog.checked = !appSettings.autoStartImmediately;
  setMinimizeTray.checked = appSettings.minimizeToTray !== false;
  setStartWindows.checked = appSettings.autoStartWithWindows === true;
  setAutoCategorize.checked = appSettings.autoCategorize !== false;
  if (setUseAllNetworks) setUseAllNetworks.checked = appSettings.useAllNetworks !== false;
  if (setWatchClipboard) setWatchClipboard.checked = appSettings.watchClipboard !== false;
  if (setHandleTorrentUrls) setHandleTorrentUrls.checked = appSettings.handleTorrentUrlsAsTorrents !== false;
  if (setSeedAfterComplete) setSeedAfterComplete.checked = appSettings.seedAfterComplete === true;
  setDefaultFolder.value = appSettings.defaultFolder || defaultBaseFolder;
  await refreshTorrentAssocUI();
  settingsModalOverlay.classList.add('open');
};

if (setBtnAssocOmni) {
  setBtnAssocOmni.onclick = async () => {
    await window.electronAPI.setTorrentAssociations('omnidownloader');
    await refreshTorrentAssocUI();
  };
}

if (setBtnAssocBt) {
  setBtnAssocBt.onclick = async () => {
    await window.electronAPI.setTorrentAssociations('bittorrent');
    await refreshTorrentAssocUI();
  };
}

settingsModalClose.onclick = () => settingsModalOverlay.classList.remove('open');
settingsBtnCancel.onclick = () => settingsModalOverlay.classList.remove('open');

setBtnBrowseFolder.onclick = async () => {
  const chosen = await window.electronAPI.selectDirectory();
  if (chosen) {
    setDefaultFolder.value = chosen;
  }
};

if (setBtnBrowserSetup) {
  setBtnBrowserSetup.onclick = async () => {
    if (window.electronAPI.openBrowserExtensions) {
      await window.electronAPI.openBrowserExtensions();
      setBtnBrowserSetup.textContent = 'Path Copied';
      setTimeout(() => { setBtnBrowserSetup.textContent = 'Setup Browsers'; }, 2500);
    }
  };
}

settingsBtnSave.onclick = async () => {
  if (setTheme) appSettings.theme = setTheme.value || 'light';
  if (setConnections) appSettings.connections = parseInt(setConnections.value, 10) || 8;
  appSettings.autoStartImmediately = !setPromptDialog.checked;
  appSettings.minimizeToTray = setMinimizeTray.checked;
  appSettings.autoStartWithWindows = setStartWindows.checked;
  appSettings.autoCategorize = setAutoCategorize.checked;
  if (setUseAllNetworks) appSettings.useAllNetworks = setUseAllNetworks.checked;
  if (setWatchClipboard) appSettings.watchClipboard = setWatchClipboard.checked;
  if (setHandleTorrentUrls) appSettings.handleTorrentUrlsAsTorrents = setHandleTorrentUrls.checked;
  if (setSeedAfterComplete) appSettings.seedAfterComplete = setSeedAfterComplete.checked;
  if (setDefaultFolder.value) {
    appSettings.defaultFolder = setDefaultFolder.value;
    defaultBaseFolder = setDefaultFolder.value;
    inputFolder.value = defaultBaseFolder;
    statusDestination.textContent = `Save folder: ${defaultBaseFolder}`;
  }

  appSettings = await window.electronAPI.saveSettings(appSettings);
  await window.electronAPI.setLoginItem(appSettings.autoStartWithWindows);
  applyTheme(appSettings.theme || 'light');
  if (selectConnections) selectConnections.value = String(appSettings.connections || 8);
  if (statusConnectionsInfo) statusConnectionsInfo.textContent = `Default Connections: ${appSettings.connections || 8}`;
  renderNetworkInterfacesPanel();

  settingsModalOverlay.classList.remove('open');
};

if (btnToggleTheme) {
  btnToggleTheme.onclick = async () => {
    const nextTheme = (appSettings.theme === 'dark') ? 'light' : 'dark';
    appSettings.theme = nextTheme;
    applyTheme(nextTheme);
    appSettings = await window.electronAPI.saveSettings({ theme: nextTheme });
  };
}

function updateAddModalTorrentToggle() {
  if (!addAsTorrentRow || !checkAsTorrent) return;
  const val = inputUrl.value.trim();
  if (isTorrentUrlLike(val) && !isLocalTorrentLike(val)) {
    addAsTorrentRow.style.display = 'flex';
    checkAsTorrent.checked = appSettings.handleTorrentUrlsAsTorrents !== false;
  } else {
    addAsTorrentRow.style.display = 'none';
  }
}

if (inputUrl) {
  inputUrl.addEventListener('input', updateAddModalTorrentToggle);
}

if (btnOpenTorrent) {
  btnOpenTorrent.onclick = async () => {
    if (!window.electronAPI.selectTorrentFile) return;
    const filePath = await window.electronAPI.selectTorrentFile();
    if (filePath) {
      openIdmPrompt({ url: filePath, asTorrent: true });
    }
  };
}

if (btnPickTorrentInModal) {
  btnPickTorrentInModal.onclick = async () => {
    if (!window.electronAPI.selectTorrentFile) return;
    const filePath = await window.electronAPI.selectTorrentFile();
    if (filePath) {
      inputUrl.value = filePath;
      if (addUrlError) addUrlError.textContent = '';
      updateAddModalTorrentToggle();
    }
  };
}

// Drag & Drop .torrent files onto window
document.addEventListener('dragover', (e) => {
  e.preventDefault();
  document.body.classList.add('drop-active');
});

document.addEventListener('dragleave', (e) => {
  if (e.relatedTarget === null) {
    document.body.classList.remove('drop-active');
  }
});

document.addEventListener('drop', (e) => {
  e.preventDefault();
  document.body.classList.remove('drop-active');
  const files = e.dataTransfer && e.dataTransfer.files;
  if (!files || files.length === 0) return;
  for (const file of files) {
    const filePath = window.electronAPI.getFilePath ? window.electronAPI.getFilePath(file) : (file.path || '');
    if (filePath && filePath.toLowerCase().endsWith('.torrent')) {
      openIdmPrompt({ url: filePath, asTorrent: true });
      break;
    }
  }
});

// Manual Add Modal
btnOpenModal.onclick = async () => {
  if (addUrlError) addUrlError.textContent = '';
  inputFolder.value = defaultBaseFolder;
  if (selectConnections) selectConnections.value = String(appSettings.connections || 8);
  modalOverlay.classList.add('open');
  try {
    const text = await window.electronAPI.readClipboard();
    if (text && (text.startsWith('http://') || text.startsWith('https://') || isMagnetLike(text))) {
      inputUrl.value = text.trim();
      updateAddModalTorrentToggle();
    }
  } catch (e) {}
  setTimeout(() => inputUrl.focus(), 50);
};

btnModalClose.onclick = () => modalOverlay.classList.remove('open');
btnModalCancel.onclick = () => modalOverlay.classList.remove('open');

btnBrowseFolder.onclick = async () => {
  const chosen = await window.electronAPI.selectDirectory();
  if (chosen) inputFolder.value = chosen;
};

btnPasteClipboard.onclick = async () => {
  const text = await window.electronAPI.readClipboard();
  if (text) {
    inputUrl.value = text.trim();
    if (addUrlError) addUrlError.textContent = '';
    updateAddModalTorrentToggle();
  }
};

btnModalDownload.onclick = async () => {
  const url = inputUrl.value.trim();
  if (!url) {
    if (addUrlError) addUrlError.textContent = 'Enter a download URL, magnet link, or .torrent file path.';
    inputUrl.focus();
    return;
  }

  const isMagnet = isMagnetLike(url);
  const isLocalTor = isLocalTorrentLike(url);

  if (!isMagnet && !isLocalTor) {
    try {
      const u = new URL(url);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') {
        if (addUrlError) addUrlError.textContent = 'Only http://, https://, magnet:, or .torrent files are supported.';
        return;
      }
    } catch (e) {
      if (addUrlError) addUrlError.textContent = 'Enter a valid URL, magnet: link, or .torrent path.';
      return;
    }
  }

  const useTorrent = isMagnet || isLocalTor ||
    (isTorrentUrlLike(url) && checkAsTorrent && checkAsTorrent.checked);

  const connections = parseInt(selectConnections.value, 10) || 8;
  const destFolder = inputFolder.value.trim();
  const autoStart = checkAutostart.checked;

  modalOverlay.classList.remove('open');
  inputUrl.value = '';
  if (addUrlError) addUrlError.textContent = '';
  updateAddModalTorrentToggle();

  await window.electronAPI.addDownload({
    url,
    destFolder: destFolder || undefined,
    connections,
    autoStart,
    asTorrent: useTorrent,
    seedAfterComplete: appSettings.seedAfterComplete === true,
    autoCategorize: appSettings.autoCategorize !== false
  });
};

// Segment / Torrent Inspector Modal
function openSegmentInspector(id) {
  const item = downloads.find(d => d.id === id);
  if (!item) return;

  selectedSegmentItem = item;
  const modalTitle = document.getElementById('segment-modal-title');
  if (modalTitle) {
    modalTitle.textContent = item.kind === 'torrent' ? 'Torrent Files & Peers' : 'Connection Details';
  }
  segUrl.textContent = item.magnetURI || item.url;
  segSize.textContent = item.totalBytes > 0 ? formatBytes(item.totalBytes) : 'Unknown';
  if (segAccel) {
    if (item.kind === 'torrent') {
      segAccel.textContent = `${item.numPeers || 0} peers • Up: ${formatSpeed(item.uploadSpeed || 0)}${item.infoHash ? ' • ' + item.infoHash.slice(0, 12) : ''}`;
    } else {
      segAccel.textContent = item.supportsRanges && item.chunks && item.chunks.length > 1
        ? `Segmented (${item.chunks.length} parts)`
        : 'Single stream';
    }
  }

  renderSegmentGrid(item);
  segmentModalOverlay.classList.add('open');
}

segmentModalClose.onclick = () => {
  segmentModalOverlay.classList.remove('open');
  selectedSegmentItem = null;
};

function renderSegmentGrid(item) {
  if (item.kind === 'torrent') {
    if (segAccel) {
      segAccel.textContent = `${item.numPeers || 0} peers • Up: ${formatSpeed(item.uploadSpeed || 0)}${item.infoHash ? ' • ' + item.infoHash.slice(0, 12) : ''}`;
    }
    if (!item.files || item.files.length === 0) {
      segmentGrid.innerHTML = `<div class="dim" style="padding:10px;">Waiting for torrent metadata from peers...</div>`;
      return;
    }
    segmentGrid.innerHTML = '';
    item.files.forEach((f) => {
      const pct = f.length > 0 ? Math.min(100, Math.floor((f.downloaded / f.length) * 100)) : 0;
      const div = document.createElement('div');
      div.className = 'seg-row';
      div.innerHTML = `
        <div class="seg-header">
          <label style="display:flex;align-items:center;gap:7px;cursor:pointer;min-width:0;flex:1;">
            <input type="checkbox" class="seg-tor-file-cb" data-index="${f.index}" ${f.selected !== false ? 'checked' : ''}>
            <span class="text-truncate" title="${escapeHtml(f.path || f.name)}">${escapeHtml(f.path || f.name)}</span>
          </label>
          <span style="flex-shrink:0;margin-left:8px;">${formatBytes(f.downloaded)} / ${formatBytes(f.length)} (${pct}%)</span>
        </div>
        <div class="progress-bar-container">
          <div class="progress-fill" style="width: ${pct}%;"></div>
        </div>
      `;
      segmentGrid.appendChild(div);
    });

    segmentGrid.querySelectorAll('.seg-tor-file-cb').forEach(cb => {
      cb.onchange = async () => {
        const selectedIndices = Array.from(segmentGrid.querySelectorAll('.seg-tor-file-cb'))
          .filter(x => x.checked)
          .map(x => parseInt(x.dataset.index, 10));
        if (window.electronAPI.setTorrentFiles) {
          await window.electronAPI.setTorrentFiles(item.id, selectedIndices);
        }
      };
    });
    return;
  }

  segmentGrid.innerHTML = '';
  if (!item.chunks || item.chunks.length === 0) {
    segmentGrid.innerHTML = `<div class="dim" style="padding:10px;">Single stream download (no segments).</div>`;
    return;
  }

  item.chunks.forEach((chunk, index) => {
    const pct = chunk.total > 0 ? Math.min(100, Math.floor((chunk.downloaded / chunk.total) * 100)) : 0;
    const state = chunk.downloaded >= chunk.total ? 'Done' : (chunk.active ? 'Active' : 'Queued');
    const ifaceTag = chunk.interfaceName
      ? `<span class="seg-iface-badge">${getInterfaceIcon(chunk.interfaceType)} ${escapeHtml(chunk.interfaceName)}</span>`
      : '';
    const div = document.createElement('div');
    div.className = 'seg-row';
    div.innerHTML = `
      <div class="seg-header">
        <span>Part #${index + 1} (${formatBytes(chunk.start)} - ${formatBytes(chunk.end)}) [${state}] ${ifaceTag}</span>
        <span>${formatBytes(chunk.downloaded)} / ${formatBytes(chunk.total)} (${pct}%)</span>
      </div>
      <div class="progress-bar-container">
        <div class="progress-fill" style="width: ${pct}%;"></div>
      </div>
    `;
    segmentGrid.appendChild(div);
  });
}

// Delete Modal Handlers
function openDeleteModal(item) {
  pendingDeleteMode = 'single';
  pendingDeleteItem = item;
  if (delPreviewIcon) delPreviewIcon.innerHTML = getCategoryIconSVG(item.category);
  if (delPreviewName) {
    delPreviewName.textContent = item.filename || 'Unknown File';
    delPreviewName.title = item.filename || '';
  }
  if (delPreviewMeta) {
    const sizeStr = item.totalBytes > 0
      ? `${formatBytes(item.downloadedBytes)} / ${formatBytes(item.totalBytes)}`
      : formatBytes(item.downloadedBytes);
    delPreviewMeta.textContent = `${sizeStr} • ${getStatusLabel(item)}`;
  }
  if (delPreviewPath) {
    const fullPath = item.filePath || (item.destFolder && item.filename ? `${item.destFolder}\\${item.filename}` : '');
    delPreviewPath.textContent = fullPath || formatDisplayUrl(item.url);
    delPreviewPath.title = fullPath || item.url || '';
  }
  if (delCheckDisk) delCheckDisk.checked = false;
  if (deleteModalOverlay) deleteModalOverlay.classList.add('open');
}

function openBatchDeleteModal() {
  pendingDeleteMode = 'batch';
  pendingDeleteItem = null;

  const count = selectedIds.size;
  const items = downloads.filter(d => selectedIds.has(d.id));
  const totalBytes = items.reduce((sum, d) => sum + (d.totalBytes || d.downloadedBytes || 0), 0);

  if (delPreviewIcon) delPreviewIcon.innerHTML = ICONS.trash;
  if (delPreviewName) {
    delPreviewName.textContent = `${count} downloads selected`;
    delPreviewName.title = items.map(i => i.filename).join(', ');
  }
  if (delPreviewMeta) {
    delPreviewMeta.textContent = `Total size: ${formatBytes(totalBytes)} • ${count} files`;
  }
  if (delPreviewPath) {
    delPreviewPath.textContent = `${count} selected items will be removed from queue`;
    delPreviewPath.title = '';
  }
  if (delCheckDisk) delCheckDisk.checked = false;
  if (deleteModalOverlay) deleteModalOverlay.classList.add('open');
}

function closeDeleteModal() {
  if (deleteModalOverlay) deleteModalOverlay.classList.remove('open');
  pendingDeleteItem = null;
  pendingDeleteMode = 'single';
}

if (delModalClose) delModalClose.onclick = closeDeleteModal;
if (delBtnCancel) delBtnCancel.onclick = closeDeleteModal;
if (deleteModalOverlay) {
  deleteModalOverlay.onclick = (e) => {
    if (e.target === deleteModalOverlay) closeDeleteModal();
  };
}

if (delBtnConfirm) {
  delBtnConfirm.onclick = async () => {
    const deleteFromDisk = delCheckDisk ? delCheckDisk.checked : false;
    const mode = pendingDeleteMode;
    const itemToDelete = pendingDeleteItem;
    const idsToDelete = Array.from(selectedIds);

    closeDeleteModal();

    if (mode === 'batch') {
      try {
        await window.electronAPI.deleteMultipleDownloads(idsToDelete, deleteFromDisk);
      } catch (err) {
        console.error('Failed to batch delete:', err);
      }
      downloads = downloads.filter(d => !selectedIds.has(d.id));
      selectedIds.clear();
    } else if (itemToDelete) {
      const targetId = itemToDelete.id;
      try {
        await window.electronAPI.deleteDownload(targetId, deleteFromDisk);
      } catch (err) {
        console.error('Failed to delete download:', err);
      }
      downloads = downloads.filter(d => d.id !== targetId);
      selectedIds.delete(targetId);
    }

    renderList();
    updateBadges();
    updateGlobalSpeed();
  };
}

// Filter Navigation
document.querySelectorAll('.nav-item').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');

    if (btn.dataset.filter !== undefined) {
      currentFilter = btn.dataset.filter;
      currentCategory = null;
    } else if (btn.dataset.category !== undefined) {
      currentCategory = btn.dataset.category;
      currentFilter = 'all';
    }
    renderList();
  };
});

document.getElementById('search-input').oninput = (e) => {
  searchQuery = e.target.value.trim();
  renderList();
};

document.getElementById('btn-resume-all').onclick = () => {
  downloads.filter(d => d.status === 'paused' || d.status === 'error' || d.status === 'queued').forEach(d => {
    window.electronAPI.resumeDownload(d.id);
  });
};

document.getElementById('btn-pause-all').onclick = () => {
  downloads.filter(d => d.status === 'downloading' || d.status === 'probing').forEach(d => {
    window.electronAPI.pauseDownload(d.id);
  });
};

if (btnClearCompleted) {
  btnClearCompleted.onclick = async () => {
    if (window.electronAPI.clearCompleted) {
      await window.electronAPI.clearCompleted();
      downloads = downloads.filter(d => d.status !== 'completed');
      renderList();
      updateBadges();
    }
  };
}

// Keyboard shortcuts
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    modalOverlay.classList.remove('open');
    idmModalOverlay.classList.remove('open');
    settingsModalOverlay.classList.remove('open');
    segmentModalOverlay.classList.remove('open');
    closeDeleteModal();
    if (rowContextMenu) rowContextMenu.classList.remove('open');
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
    e.preventDefault();
    btnOpenModal.click();
  } else if (e.key === 'Delete' && selectedIds.size > 0 && !document.querySelector('.modal-overlay.open')) {
    openBatchDeleteModal();
  }
});

init();
