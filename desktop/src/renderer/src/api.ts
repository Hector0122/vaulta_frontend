// Renderer side of the API: every call goes through main (which holds the tokens).
let expired: () => void = () => {}
export const onSessionExpired = (cb: () => void): void => {
  expired = cb
}

/** Electron prefixes errors thrown in main with "Error invoking remote method …"; show only the message. */
export function errorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  return msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

export async function api<T>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  try {
    return await window.api.request<T>(method, path, body)
  } catch (e) {
    if (errorText(e) === 'Sesión expirada') expired()
    throw new Error(errorText(e))
  }
}

/** Runs fn over items a few at a time: the API allows 300 requests/min. */
export async function inBatches<T>(items: T[], fn: (item: T) => Promise<unknown>, size = 6): Promise<void> {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn))
}

export const q = encodeURIComponent
