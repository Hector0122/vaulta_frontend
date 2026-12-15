import type { ScanCounts } from './scan'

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

  uploadStatus(): Promise<UploadStatus>
  /** Opens the system's folder picker; what is already in the folder is left alone, new files upload. */
  chooseUploadFolder(): Promise<UploadStatus>
  stopUpload(): Promise<UploadStatus>
  onUploadStatus(cb: (s: UploadStatus) => void): () => void

  /** Starts or pauses the face scan (it runs in a hidden window). Starting twice is harmless. */
  scanControl(cmd: ScanCommand): void
  onScanProgress(cb: (p: ScanProgress) => void): () => void
  // Used only by the hidden scanner window:
  onScanControl(cb: (cmd: ScanCommand) => void): () => void
  scanReport(p: ScanProgress): void
  /** Downloads a photo through the main process (the renderer cannot read R2 pixels: no CORS). */
  fetchImage(url: string): Promise<Uint8Array<ArrayBuffer>>
}

/** "Carpeta de Vaulta": what is put in this folder uploads by itself. */
export interface UploadStatus {
  folder: string | null
  state: 'off' | 'idle' | 'uploading' | 'error'
  /** Files still to upload in this pass. */
  pending: number
  /** Uploaded since the app opened. */
  uploaded: number
  error?: string
}

export type ScanCommand = 'start' | 'pause'

export interface ScanProgress extends ScanCounts {
  state: 'running' | 'paused' | 'idle' | 'error'
  error?: string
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
