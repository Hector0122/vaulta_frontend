// Face scan run by the desktop app instead of the server: pending photos come from
// GET /faces/pending, detection happens here, results go to POST /faces/ingest.

/** Offline or a broken setup fails every photo: stop instead of walking the whole library. */
const MAX_FAILURES_IN_A_ROW = 10

export interface DetectedFace {
  encoding: number[]
  boxX: number
  boxY: number
  boxWidth: number
  boxHeight: number
}

export interface PendingPhoto {
  id: string
  url: string
}

export interface ScanCounts {
  /** Photos scanned and sent. */
  done: number
  /** Faces found in them. */
  faces: number
  /** Photos that could not be read; they stay pending for the next run. */
  failed: number
}

export interface ScanDeps {
  pending(cursor: string | null): Promise<{ photos: PendingPhoto[]; nextCursor: string | null }>
  detect(photo: PendingPhoto): Promise<DetectedFace[]>
  ingest(results: { photoId: string; faces: DetectedFace[] }[]): Promise<unknown>
  onProgress(counts: ScanCounts): void
  stopped(): boolean
}

/** Scans every pending photo, one page at a time. Resolves when none are left or stopped() says so. */
export async function runScan(d: ScanDeps): Promise<ScanCounts> {
  const counts: ScanCounts = { done: 0, faces: 0, failed: 0 }
  const failedIds = new Set<string>()
  let failuresInARow = 0
  let cursor: string | null = null

  while (!d.stopped()) {
    const page = await d.pending(cursor)
    const results: { photoId: string; faces: DetectedFace[] }[] = []
    for (const photo of page.photos) {
      if (d.stopped()) break
      if (failedIds.has(photo.id)) continue
      try {
        if (!photo.url) throw new Error('El servidor no mandó el enlace de la foto: actualiza el backend')
        const faces = await d.detect(photo)
        results.push({ photoId: photo.id, faces })
        counts.done++
        counts.faces += faces.length
        failuresInARow = 0
      } catch (e) {
        failedIds.add(photo.id)
        counts.failed++
        if (++failuresInARow >= MAX_FAILURES_IN_A_ROW) {
          if (results.length) await d.ingest(results)
          throw e
        }
      }
      d.onProgress({ ...counts })
    }
    if (results.length) {
      await d.ingest(results)
      cursor = null // the scanned ones left the pending list: read it from the top again
    } else if (page.nextCursor) {
      cursor = page.nextCursor // nothing usable on this page (all failed): move past it
    } else break
  }
  return counts
}
