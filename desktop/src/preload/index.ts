import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { VaultaAPI } from '../shared/types'

function on<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_e: IpcRendererEvent, payload: T): void => cb(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api: VaultaAPI = {
  getUser: () => ipcRenderer.invoke('session:user'),
  login: (email, password) => ipcRenderer.invoke('session:login', email, password),
  logout: () => ipcRenderer.invoke('session:logout'),
  request: (method, path, body) => ipcRenderer.invoke('api:request', method, path, body),
  checkForUpdate: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdateProgress: (cb) => on('update-progress', cb),
  uploadStatus: () => ipcRenderer.invoke('upload:status'),
  chooseUploadFolder: () => ipcRenderer.invoke('upload:choose-folder'),
  stopUpload: () => ipcRenderer.invoke('upload:stop'),
  onUploadStatus: (cb) => on('upload:status', cb),
  syncUpload: () => ipcRenderer.send('upload:sync'),
  downloadStatus: () => ipcRenderer.invoke('download:status'),
  checkDownload: () => ipcRenderer.send('download:check'),
  startDownload: () => ipcRenderer.send('download:start'),
  onDownloadStatus: (cb) => on('download:status', cb),
  scanControl: (cmd) => ipcRenderer.send('scan:control', cmd),
  onScanProgress: (cb) => on('scan:progress', cb),
  onScanControl: (cb) => on('scan:control', cb),
  scanReport: (p) => ipcRenderer.send('scan:progress', p),
  fetchImage: (url) => ipcRenderer.invoke('scan:fetch-image', url),
  prepareFaceEngine: () => ipcRenderer.invoke('scan:prepare'),
  detectFaces: (img) => ipcRenderer.invoke('scan:detect', img)
}

contextBridge.exposeInMainWorld('api', api)
