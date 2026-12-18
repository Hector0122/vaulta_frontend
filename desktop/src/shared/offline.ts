/** What a request says when the server can't be reached (no internet, or the server is down). */
export const OFFLINE = 'Sin conexión'

/** Also catches network errors that did not go through Session (file downloads, the scanner's image fetches). */
export const isOffline = (msg: string | undefined): boolean =>
  !!msg && (msg === OFFLINE || /fetch failed|Failed to fetch/i.test(msg))
