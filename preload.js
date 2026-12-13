const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  addDownload: (options) => ipcRenderer.invoke('add-download', options),
  probeUrl: (options) => ipcRenderer.invoke('probe-url', options),
  pauseDownload: (id) => ipcRenderer.invoke('pause-download', id),
  resumeDownload: (id) => ipcRenderer.invoke('resume-download', id),
  cancelDownload: (id) => ipcRenderer.invoke('cancel-download', id),
  clearCompleted: () => ipcRenderer.invoke('clear-completed'),
  deleteDownload: (id, deleteFile) => ipcRenderer.invoke('delete-download', { id, deleteFile }),
  deleteMultipleDownloads: (ids, deleteFile) => ipcRenderer.invoke('delete-multiple-downloads', { ids, deleteFile }),
  getAllDownloads: () => ipcRenderer.invoke('get-all-downloads'),
  openFile: (filePath) => ipcRenderer.invoke('open-file', filePath),
  openFolder: (filePath) => ipcRenderer.invoke('open-folder', filePath),
  selectDirectory: () => ipcRenderer.invoke('select-directory'),
  selectTorrentFile: () => ipcRenderer.invoke('select-torrent-file'),
  setTorrentFiles: (id, selectedIndices) => ipcRenderer.invoke('set-torrent-files', { id, selectedIndices }),
  getTorrentAssociations: () => ipcRenderer.invoke('get-torrent-associations'),
  setTorrentAssociations: (target) => ipcRenderer.invoke('set-torrent-associations', target),
  getFilePath: (file) => webUtils ? webUtils.getPathForFile(file) : (file && file.path ? file.path : ''),
  getDefaultFolder: () => ipcRenderer.invoke('get-default-folder'),
  getNetworkInterfaces: () => ipcRenderer.invoke('get-network-interfaces'),
  getExtensionStatus: () => ipcRenderer.invoke('get-extension-status'),
  getExtensionPaths: () => ipcRenderer.invoke('get-extension-paths'),
  openBrowserExtensions: () => ipcRenderer.invoke('open-browser-extensions'),
  readClipboard: () => ipcRenderer.invoke('read-clipboard'),
  writeClipboard: (text) => ipcRenderer.invoke('write-clipboard', text),
  getSettings: () => ipcRenderer.invoke('get-settings'),
  saveSettings: (settings) => ipcRenderer.invoke('save-settings', settings),
  setLoginItem: (enable) => ipcRenderer.invoke('set-login-item', enable),

  // Events from Main process
  onProgress: (callback) => {
    ipcRenderer.on('download-progress', (event, data) => callback(data));
  },
  onStatus: (callback) => {
    ipcRenderer.on('download-status', (event, data) => callback(data));
  },
  onCompleted: (callback) => {
    ipcRenderer.on('download-completed', (event, data) => callback(data));
  },
  onProbed: (callback) => {
    ipcRenderer.on('download-probed', (event, data) => callback(data));
  },
  onBrowserDownloadPrompt: (callback) => {
    ipcRenderer.on('browser-download-prompt', (event, data) => callback(data));
  },
  onDeleted: (callback) => {
    ipcRenderer.on('download-deleted', (event, id) => callback(id));
  },
  onOpenAddModal: (callback) => {
    ipcRenderer.on('open-add-modal', () => callback());
  }
});
