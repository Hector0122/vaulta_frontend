// The other half of "Carpeta de Vaulta" (cloud → laptop): brings to the folder the cloud files
// it does not have. Nothing in the folder is ever replaced or deleted, and what comes down is
// marked as dealt with before it appears, so the uploader never sends it back up as a new photo
// (the cloud keeps photos reduced: a downloaded one is not byte-identical to what was uploaded).
import { createHash } from 'crypto'
import { createReadStream, createWriteStream, existsSync } from 'fs'
import { mkdir, rename, rm, stat } from 'fs/promises'
import { basename, dirname, join } from 'path'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import type { ReadableStream } from 'stream/web'
import type { DownloadStatus } from '../shared/types'
import { ApiError } from './session'
import { fileSig, isMedia, isVideo, listMedia } from './uploader'

/** One row of GET /photos/backup-list. */
export interface CloudFile {
  id: string
  /** Where it goes inside the folder, e.g. fotos/2026/12-Diciembre/2026-12-14_153000_ab12cd34.jpg */
  path: string
  /** Name and size of the file as it was uploaded through the app (the original, not what the cloud stores). */
  filename: string
  size: number
  /** sha256 of the uploaded file. Missing in what was loaded from the backup or by the first versions of the app: there, name and size of a photo are not the original's. */
  contentHash: string | null
}

/** Names are saved like this on upload, so both sides are compared after the same cleaning. */
const cleanName = (name: string): string => name.replace(/[^\w.-]/g, '_')

/** Folder and day of a file named by date (2026-12-14_153000….jpg), or null. Lower case: the backup disk does not tell B.jpg from b.jpg. */
const dayOf = (path: string): string | null =>
  /^\d{4}-\d{2}-\d{2}_/.test(basename(path)) ? `${dirname(path)}/${basename(path).slice(0, 10)}`.toLowerCase() : null

/** A path sent by the server is used only if it stays inside the folder and the folder scan will see it afterwards. */
const isSafePath = (path: string): boolean =>
  isMedia(path) && path.split('/').every((part) => part !== '' && !part.startsWith('.') && !part.includes('\\'))

async function sha256(path: string): Promise<string> {
  const hash = createHash('sha256')
  await pipeline(createReadStream(path), hash)
  return hash.digest('hex')
}

/**
 * Cloud files the folder does not have. It has one when a file is where a download would put it,
 * or has the uploaded name and size, or (any name) has the same size and the same content.
 *
 * What was loaded from the backup before the app kept content hashes cannot be compared that way,
 * and its name in the cloud is often not the one in the folder (another letter in a burst, .jpeg → .jpg):
 * - a video is here when a video of exactly its size is (videos are stored untouched);
 * - a photo is here when the folder has a photo of the same day that no other cloud photo accounts for.
 * shortcut: that last rule counts photos per day instead of looking at them, so a photo the folder keeps
 * under another day, or the cloud holds twice, is downloaded again (9 of 12,179 in the real backup); compare pictures if that grows.
 */
export async function missingFiles(folder: string, cloud: CloudFile[]): Promise<CloudFile[]> {
  const local = await listMedia(folder)
  const paths = new Set(local.map((f) => f.path.toLowerCase()))
  const unclaimed = new Set(paths)
  const named = new Set(local.map((f) => `${cleanName(basename(f.path))}|${f.size}`))
  const videoSizes = new Set(local.filter((f) => isVideo(f.path)).map((f) => f.size))
  const hashes = new Map<string, Promise<string | null>>()
  const sameContent = async (c: CloudFile): Promise<boolean> => {
    for (const f of local) {
      if (f.size !== c.size) continue
      if (!hashes.has(f.path)) hashes.set(f.path, sha256(f.path).catch(() => null))
      if ((await hashes.get(f.path)) === c.contentHash) return true
    }
    return false
  }

  const rest: CloudFile[] = []
  for (const c of cloud) {
    if (!isSafePath(c.path)) continue
    const place = join(folder, c.path).toLowerCase()
    unclaimed.delete(place)
    if (paths.has(place) || named.has(`${cleanName(c.filename)}|${c.size}`)) continue
    if (c.contentHash ? await sameContent(c) : isVideo(c.path) && videoSizes.has(c.size)) continue
    rest.push(c)
  }
  // Photos of each day that are in the folder and are not any cloud file's place: each stands for one old photo.
  const spare = new Map<string, number>()
  for (const p of unclaimed) {
    const day = dayOf(p.slice(folder.length + 1))
    if (day) spare.set(day, (spare.get(day) ?? 0) + 1)
  }
  return rest.filter((c) => {
    const day = c.contentHash ? null : dayOf(c.path)
    const left = day ? (spare.get(day) ?? 0) : 0
    if (left > 0) spare.set(day!, left - 1)
    return left === 0
  })
}

export interface DownloadDeps {
  folder(): string | null
  list(cursor: string | null): Promise<{ photos: CloudFile[]; nextToken: string | null }>
  /** A link to download that file. */
  url(id: string): Promise<string>
  fetch: typeof fetch
  /** Tells the uploader this file is already dealt with (see FolderUploader.markHandled). */
  markHandled(path: string, sig: string): Promise<void>
}

export class FolderDownloader {
  private state: DownloadStatus = { state: 'off', cloud: 0, missing: 0, downloaded: 0 }
  /** What check() found missing, and the folder it was compared with. */
  private todo: CloudFile[] = []
  private todoFolder: string | null = null
  private busy: Promise<void> | null = null

  constructor(
    private readonly d: DownloadDeps,
    private readonly onStatus: (s: DownloadStatus) => void
  ) {}

  status(): DownloadStatus {
    return this.state
  }

  private set(patch: Partial<DownloadStatus>): void {
    this.state = { ...this.state, error: undefined, ...patch }
    this.onStatus(this.state)
  }

  /** One thing at a time: a call while checking or downloading just waits for that to end. */
  private run(fn: () => Promise<void>): Promise<void> {
    this.busy ??= fn()
      .catch((e) => this.set({ state: 'error', error: e instanceof Error ? e.message : String(e) }))
      .finally(() => (this.busy = null))
    return this.busy
  }

  /** Compares the cloud with the folder and reports how many files the folder is missing. */
  check(): Promise<void> {
    return this.run(() => this.compare())
  }

  private async compare(): Promise<void> {
    const folder = this.d.folder()
    this.todo = []
    this.todoFolder = folder
    if (!folder) return this.set({ state: 'off', cloud: 0, missing: 0 })
    this.set({ state: 'checking' })
    const cloud: CloudFile[] = []
    let cursor: string | null = null
    do {
      const page = await this.d.list(cursor)
      cloud.push(...page.photos)
      cursor = page.nextToken
    } while (cursor)
    try {
      this.todo = await missingFiles(folder, cloud)
    } catch {
      throw new Error(`No encuentro la carpeta ${folder} (¿está conectado el disco?)`)
    }
    this.set({ state: 'idle', cloud: cloud.length, missing: this.todo.length })
  }

  /** Downloads what check() found missing, one file at a time. Stops if the folder is changed. */
  download(): Promise<void> {
    return this.run(async () => {
      const folder = this.todoFolder
      while (this.todo.length > 0 && folder && this.d.folder() === folder) {
        this.set({ state: 'downloading', missing: this.todo.length })
        const file = this.todo[0]
        const target = join(folder, file.path)
        // Hidden while it downloads: the uploader skips hidden files, and a half file never looks like a photo.
        const part = join(dirname(target), `.${basename(target)}.part`)
        try {
          const res = await this.d.fetch(await this.d.url(file.id))
          if (!res.ok || !res.body) throw new ApiError(`No se pudo bajar ${file.filename} (HTTP ${res.status})`, res.status)
          await mkdir(dirname(target), { recursive: true })
          await pipeline(Readable.fromWeb(res.body as ReadableStream), createWriteStream(part))
          if (existsSync(target)) await rm(part)
          else {
            // Marked first: if the app dies right here the file is downloaded again, never uploaded.
            await this.d.markHandled(target, fileSig(await stat(part)))
            await rename(part, target)
            this.state.downloaded++
          }
        } catch (e) {
          await rm(part, { force: true })
          // Deleted from the cloud since the check: nothing to bring. Anything else stops here; "Reintentar" goes on.
          if ((e as { status?: number }).status !== 404) throw e
        }
        this.todo.shift()
      }
      if (this.d.folder() !== folder) return this.compare() // the folder changed meanwhile: what is missing is another list
      this.set({ state: folder ? 'idle' : 'off', missing: 0 })
    })
  }
}
