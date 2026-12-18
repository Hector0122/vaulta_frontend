// Renderer side of the API: every call goes through main (which holds the tokens).
import { isOffline } from '../../shared/offline'

let expired: () => void = () => {}
export const onSessionExpired = (cb: () => void): void => {
  expired = cb
}

/** Electron prefixes errors thrown in main with "Error invoking remote method …"; show only the message. */
export function errorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  return msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

/** Whether the server is out of reach: every call tells, one "Sin conexión" notice shows it. */
let offline = false
const offlineListeners = new Set<(offline: boolean) => void>()
export function setOffline(value: boolean): void {
  if (value === offline) return
  offline = value
  offlineListeners.forEach((l) => l(value))
}
export function onOfflineChange(cb: (offline: boolean) => void): () => void {
  offlineListeners.add(cb)
  return () => offlineListeners.delete(cb)
}

export async function api<T>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  try {
    const res = await window.api.request<T>(method, path, body)
    setOffline(false)
    return res
  } catch (e) {
    const msg = errorText(e)
    setOffline(isOffline(msg)) // any other error came from the server, so it is reachable
    if (msg === 'Sesión expirada') expired()
    throw new Error(msg)
  }
}

/** Runs fn over items a few at a time: the API allows 300 requests/min. */
export async function inBatches<T>(items: T[], fn: (item: T) => Promise<unknown>, size = 6): Promise<void> {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn))
}

export const q = encodeURIComponent
