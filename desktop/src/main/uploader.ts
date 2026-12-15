// "Carpeta de Vaulta": photos and videos dropped into a folder upload by themselves (one way,
// laptop → cloud). What was already in the folder when it was chosen is the baseline and is never
// uploaded: only files that appear afterwards are. Deleting a file here deletes nothing in the cloud.
import { watch, type FSWatcher } from 'fs'
import type { Stats } from 'fs'
import { readdir, readFile, rename, stat, writeFile } from 'fs/promises'
import { basename, extname, join } from 'path'
import type { UploadStatus } from '../shared/types'

// Same list the server accepts (backend/src/common/constants.ts → ALLOWED_MIMES).
const MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.avi': 'video/x-msvideo',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm'
}
/** A file still being copied keeps changing: wait until it has been quiet this long. */
const STABLE_MS = 5_000
const SAVE_EVERY = 20

interface Index {
  folder: string
  /** path → "size:mtime" of every file that is already dealt with (baseline or uploaded). */
  files: Record<string, string>
}

interface MediaFile {
  path: string
  size: number
  sig: string
  mtimeMs: number
}

export const isMedia = (name: string): boolean => extname(name).toLowerCase() in MIME
export const isVideo = (name: string): boolean => MIME[extname(name).toLowerCase()]?.startsWith('video/') ?? false
/** What tells one version of a file from another without reading it. */
export const fileSig = (s: Stats): string => `${s.size}:${Math.floor(s.mtimeMs)}`

/** Every photo/video under dir, skipping hidden files and folders (.thumbnails, .Trash-1000…). */
export async function listMedia(dir: string): Promise<MediaFile[]> {
  const out: MediaFile[] = []
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    const path = join(entry.parentPath, entry.name)
    if (!entry.isFile() || !isMedia(entry.name)) continue
    if (path.slice(dir.length).split(/[\\/]/).some((part) => part.startsWith('.'))) continue
    const s = await stat(path).catch(() => null) // gone between readdir and stat
    if (s) out.push({ path, size: s.size, sig: fileSig(s), mtimeMs: s.mtimeMs })
  }
  return out
}

export class FolderUploader {
  private index: Index | null = null
  private state: UploadStatus = { folder: null, state: 'off', pending: 0, uploaded: 0 }
  private running: Promise<void> | null = null
  private again = false
  private watcher: FSWatcher | null = null
  private timer: NodeJS.Timeout | null = null
  /** Files the server refused (4xx). Not saved: they get another try the next time the app opens. */
  private rejected = new Set<string>()
  private saving: Promise<void> = Promise.resolve()

  constructor(
    private readonly indexPath: string,
    private readonly upload: (path: string, filename: string, mime: string) => Promise<unknown>,
    private readonly onStatus: (s: UploadStatus) => void,
    private readonly now: () => number = Date.now
  ) {}

  status(): UploadStatus {
    return this.state
  }

  private set(patch: Partial<UploadStatus>): void {
    this.state = { ...this.state, error: undefined, ...patch }
    this.onStatus(this.state)
  }

  /** One write at a time: an upload pass and a download can both want to save. */
  private save(): Promise<void> {
    const write = this.saving
      .catch(() => {})
      .then(async () => {
        const tmp = `${this.indexPath}.${process.pid}.tmp`
        await writeFile(tmp, JSON.stringify(this.index))
        await rename(tmp, this.indexPath)
      })
    this.saving = write
    return write
  }

  /** A file the app itself is about to put in the folder (a download from the cloud): it must never go back up. */
  async markHandled(path: string, sig: string): Promise<void> {
    if (!this.index) return
    this.index.files[path] = sig
    await this.save()
  }

  /** Reads the saved folder. A missing or broken index means "no folder": nothing uploads until one is chosen again. */
  async load(): Promise<void> {
    try {
      const raw = JSON.parse(await readFile(this.indexPath, 'utf-8')) as Index
      if (typeof raw.folder === 'string' && raw.files && typeof raw.files === 'object') this.index = raw
    } catch {
      this.index = null
    }
    if (!this.index) return
    this.set({ folder: this.index.folder, state: 'idle' })
    this.watch()
    void this.sync()
  }

  /** Chooses the folder (null turns it off). Everything already inside becomes the baseline. */
  async setFolder(folder: string | null): Promise<UploadStatus> {
    this.index = null // a pass in progress sees this and stops after the file it is on
    await this.running
    this.watcher?.close()
    this.watcher = null
    this.rejected.clear()
    if (!folder) {
      this.index = null
      await writeFile(this.indexPath, 'null')
      this.set({ folder: null, state: 'off', pending: 0, uploaded: 0 })
      return this.state
    }
    const files = await listMedia(folder)
    this.index = { folder, files: Object.fromEntries(files.map((f) => [f.path, f.sig])) }
    await this.save()
    this.set({ folder, state: 'idle', pending: 0, uploaded: 0 })
    this.watch()
    return this.state
  }

  private watch(): void {
    try {
      // Many events per copied file: one sync a few seconds after the last one.
      this.watcher = watch(this.index!.folder, { recursive: true }, () => this.soon(3_000))
      this.watcher.on('error', () => {}) // e.g. the disk was unplugged; the periodic sync reports it
    } catch {
      // Folder not there right now (disk not mounted): sync() says so and is retried periodically.
    }
  }

  private soon(ms: number): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.sync(), ms)
  }

  /** Uploads what is new. One pass at a time; a call during a pass runs another right after. */
  sync(): Promise<void> {
    if (this.running) {
      this.again = true
      return this.running
    }
    this.running = this.pass()
      .catch((e) => this.set({ state: 'error', error: e instanceof Error ? e.message : String(e) }))
      .finally(() => {
        this.running = null
        if (this.again) {
          this.again = false
          void this.sync()
        }
      })
    return this.running
  }

  private async pass(): Promise<void> {
    const index = this.index
    if (!index) return
    let files: MediaFile[]
    try {
      files = await listMedia(index.folder)
    } catch {
      throw new Error(`No encuentro la carpeta ${index.folder} (¿está conectado el disco?)`)
    }
    if (!this.watcher) this.watch() // the disk is back
    const todo = files.filter((f) => index.files[f.path] !== f.sig && !this.rejected.has(`${f.path}|${f.sig}`))
    const ready = todo.filter((f) => this.now() - f.mtimeMs >= STABLE_MS)
    if (ready.length < todo.length) this.soon(STABLE_MS + 1_000) // some are still being copied

    let left = ready.length
    let sinceSave = 0
    try {
      for (const f of ready) {
        if (this.index !== index) return // folder changed meanwhile
        this.set({ state: 'uploading', pending: left })
        try {
          await this.upload(f.path, basename(f.path), MIME[extname(f.path).toLowerCase()])
          index.files[f.path] = f.sig
          this.state.uploaded++
          if (++sinceSave >= SAVE_EVERY) {
            await this.save()
            sinceSave = 0
          }
        } catch (e) {
          const status = (e as { status?: number }).status
          // The server refused this file (too big, not really an image…): skip it. Anything else
          // (offline, session expired, server down) stops the pass; the next one retries.
          if (status && status >= 400 && status < 500 && ![401, 408, 429].includes(status)) {
            this.rejected.add(`${f.path}|${f.sig}`)
          } else throw e
        }
        left--
      }
    } finally {
      if (sinceSave > 0 && this.index === index) await this.save()
    }
    if (this.index === index) this.set({ state: 'idle', pending: 0 })
  }
}
