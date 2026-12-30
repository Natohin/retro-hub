import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { API_METHODS, type Bridge } from '@shared/api'
import type { PadNews } from '@shared/pads'
import type { ScanProgress } from '@shared/types'

const allowed = new Set<string>(API_METHODS)

const listen = <T>(channel: string, listener: (payload: T) => void): (() => void) => {
  const handler = (_event: unknown, payload: T): void => listener(payload)
  ipcRenderer.on(channel, handler)
  return () => { ipcRenderer.off(channel, handler) }
}

const bridge: Bridge = {
  invoke: (method, args) => allowed.has(method) ? ipcRenderer.invoke(`rh:${method}`, ...args) : Promise.reject(new Error('Méthode inconnue')),
  onChanged: (listener) => listen<void>('rh:changed', listener),
  onScan: (listener) => listen<ScanProgress>('rh:scan', listener),
  onTuning: (listener) => listen<number>('rh:tuning', listener),
  onUpdateProgress: (listener) => listen<number>('rh:update', listener),
  onPads: (listener) => listen<PadNews>('rh:pads', listener),
  pathForFile: (file) => webUtils.getPathForFile(file)
}
contextBridge.exposeInMainWorld('retrohub', bridge)
