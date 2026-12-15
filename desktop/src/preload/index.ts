import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { VaultaAPI } from '../shared/types'

const api: VaultaAPI = {
  getUser: () => ipcRenderer.invoke('session:user'),
  login: (email, password) => ipcRenderer.invoke('session:login', email, password),
  logout: () => ipcRenderer.invoke('session:logout'),
  request: (method, path, body) => ipcRenderer.invoke('api:request', method, path, body),
  checkForUpdate: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdateProgress: (cb) => {
    const listener = (_e: IpcRendererEvent, p: Parameters<typeof cb>[0]): void => cb(p)
    ipcRenderer.on('update-progress', listener)
    return () => ipcRenderer.removeListener('update-progress', listener)
  }
}

contextBridge.exposeInMainWorld('api', api)
