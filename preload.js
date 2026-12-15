const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('law', {
  getState: () => ipcRenderer.invoke('state:get'),
  search: (query, opts) => ipcRenderer.invoke('search', query, opts),
  getDoc: (id) => ipcRenderer.invoke('doc:get', id),
  getArticle: (id, num) => ipcRenderer.invoke('article:get', id, num),
  updateLaws: () => ipcRenderer.invoke('laws:update'),
  lawHistory: (limit) => ipcRenderer.invoke('laws:history', limit),
  lawCommit: (sha) => ipcRenderer.invoke('laws:commit', sha),
  copy: (text) => ipcRenderer.invoke('clipboard:write', text),
  openUrl: (url) => ipcRenderer.invoke('open:url', url),
  hide: () => ipcRenderer.invoke('window:hide'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  quit: () => ipcRenderer.invoke('app:quit'),
  checkAppUpdate: () => ipcRenderer.invoke('app:check-update'),
  downloadAppUpdate: () => ipcRenderer.invoke('app:download-update'),
  onAppUpdateAvailable: (cb) => ipcRenderer.on('app:update-available', (_e, info) => cb(info)),
  onAppUpdateProgress: (cb) => ipcRenderer.on('app:update-progress', (_e, pct) => cb(pct)),
  onShown: (cb) => ipcRenderer.on('window:shown', () => cb()),
  onHidden: (cb) => ipcRenderer.on('window:hidden', () => cb()),
  onSettings: (cb) => ipcRenderer.on('settings:changed', (_e, s) => cb(s)),
});
