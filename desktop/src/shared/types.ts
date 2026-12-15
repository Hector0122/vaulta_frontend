export interface User {
  id: string
  email: string
  name: string
}

/** What the renderer can ask the main process for (window.api). */
export interface VaultaAPI {
  getUser(): Promise<User | null>
  login(email: string, password: string): Promise<User>
  logout(): Promise<void>
  /** Authenticated call to the Vaulta API, e.g. request('GET', '/faces/people'). */
  request<T>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T>
  /** A newer release on GitHub, or null (also offline, or when running from source). */
  checkForUpdate(): Promise<UpdateOffer | null>
  /** Downloads and installs it (the system asks for the password), then restarts; an AppImage opens the page. */
  installUpdate(): Promise<void>
  onUpdateProgress(cb: (p: { stage: 'download'; percent: number } | { stage: 'install' }) => void): () => void
}

export interface UpdateOffer {
  version: string
  /** 'deb': installs in place; 'appimage': opens the release page to download it. */
  mode: 'deb' | 'appimage'
}

// Shapes returned by backend/src/faces/faces.service.ts.
export interface Person {
  name: string
  faceCount: number
  photoCount: number
  thumbnailPhotoId: string | null
  thumbnailUri: string | null
}

export interface UnconfirmedFace {
  id: string
  photoId: string
  photoUri: string | null
  suggestions: { personName: string; distance: number }[]
}

export interface PersonPhoto {
  id: string
  uri: string
  date: string
  mimeType: string
}

export interface FaceMatch {
  faceId: string
  photoId: string
  photoUri: string
  distance: number
}
