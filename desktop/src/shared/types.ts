import type { FaceBox } from './crop'
import type { DetectedFace, ScanCounts } from './scan'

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
  /** Looks for new files in the folder now (e.g. when the connection comes back). */
  syncUpload(): void

  downloadStatus(): Promise<DownloadStatus>
  /** Compares the cloud with the folder again. */
  checkDownload(): void
  /** Brings to the folder the cloud files it is missing; nothing already there is replaced. */
  startDownload(): void
  onDownloadStatus(cb: (s: DownloadStatus) => void): () => void

  /** Starts or pauses the face scan (it runs in a hidden window). Starting twice is harmless. */
  scanControl(cmd: ScanCommand): void
  onScanProgress(cb: (p: ScanProgress) => void): () => void
  // Used only by the hidden scanner window:
  onScanControl(cb: (cmd: ScanCommand) => void): () => void
  scanReport(p: ScanProgress): void
  /** Downloads a photo through the main process (the renderer cannot read R2 pixels: no CORS). */
  fetchImage(url: string): Promise<Uint8Array<ArrayBuffer>>
  /** Loads the face engine, downloading its models the first time (progress comes as ScanProgress.model). */
  prepareFaceEngine(): Promise<void>
  /** Faces in an RGBA picture (canvas ImageData), boxes in its pixels. */
  detectFaces(img: { data: Uint8ClampedArray; width: number; height: number }): Promise<DetectedFace[]>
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

/** Cloud → folder: files that are in the cloud and not in the folder. */
export interface DownloadStatus {
  state: 'off' | 'checking' | 'idle' | 'downloading' | 'error'
  /** Files in the cloud at the last comparison; cloud - missing are already in the folder. */
  cloud: number
  /** Cloud files the folder does not have (still to download). */
  missing: number
  /** Downloaded since the app opened. */
  downloaded: number
  error?: string
}

export type ScanCommand = 'start' | 'pause'

export interface ScanProgress extends ScanCounts {
  state: 'running' | 'paused' | 'idle' | 'error'
  error?: string
  /** 0..1 while the face models download (first scan only). */
  model?: number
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
  /** The picture the face was detected on and where it is (not sent by servers before December 2026). */
  faceUri?: string
  box?: FaceBox
  suggestions: { personName: string; distance: number }[]
}

/** A named face the engine doubts. suggestion: who it looks like instead; null = the new engine sees no face there. */
export interface DoubtfulFace {
  id: string
  photoId: string
  personName: string
  suggestion: string | null
  faceUri: string
  box: FaceBox
}

/** "¿Quién es?": unnamed faces that look alike. key: any of its faces, to ask for the rest. */
export interface FaceGroup {
  key: string
  size: number
  /** Who the group looks like, if anyone is close enough. */
  suggestion: string | null
  faceUri: string
  box: FaceBox
}

/** ready=false the first time, while the server groups the faces; updating: it is grouping new faces. */
export interface FaceGroups {
  ready: boolean
  updating: boolean
  groups: FaceGroup[]
}

export interface GroupFace {
  id: string
  photoId: string
  faceUri: string
  box: FaceBox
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
  faceUri?: string
  box?: FaceBox
  distance: number
}
