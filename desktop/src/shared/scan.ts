// Face scan run by the desktop app instead of the server: pending photos come from
// GET /faces/pending, detection happens here, results go to POST /faces/ingest.

// Keep in sync with backend/src/faces/faces.service.ts.
const MATCH_THRESHOLD = 0.45
const MATCH_RATIO = 1.2
/** Offline or a broken setup fails every photo: stop instead of walking the whole library. */
const MAX_FAILURES_IN_A_ROW = 10

export interface DetectedFace {
  encoding: number[]
  boxX: number
  boxY: number
  boxWidth: number
  boxHeight: number
  personName?: string
}

export interface PendingPhoto {
  id: string
  url: string
}

export interface ConfirmedPerson {
  personName: string
  encodings: number[][]
}

export interface ScanCounts {
  /** Photos scanned and sent. */
  done: number
  /** Faces found in them. */
  faces: number
  /** Photos that could not be read; they stay pending for the next run. */
  failed: number
}

function distance(a: number[], b: number[]): number {
  let sum = 0
  for (let i = 0; i < a.length && i < b.length; i++) sum += (a[i] - b[i]) ** 2
  return Math.sqrt(sum)
}

/** The already-named person this face clearly belongs to (same rule as the server), if any. */
export function matchPerson(encoding: number[], people: ConfirmedPerson[]): string | undefined {
  const scores = people
    .filter((p) => p.encodings.length > 0)
    .map((p) => ({
      name: p.personName,
      avg: p.encodings.reduce((sum, ref) => sum + distance(encoding, ref), 0) / p.encodings.length
    }))
    .sort((a, b) => a.avg - b.avg)
  const [best, second] = scores
  if (!best || best.avg >= MATCH_THRESHOLD) return undefined
  if (second && second.avg / best.avg < MATCH_RATIO) return undefined
  return best.name
}

export interface ScanDeps {
  pending(cursor: string | null): Promise<{ photos: PendingPhoto[]; nextCursor: string | null }>
  people(): Promise<ConfirmedPerson[]>
  detect(photo: PendingPhoto): Promise<DetectedFace[]>
  ingest(results: { photoId: string; faces: DetectedFace[] }[]): Promise<unknown>
  onProgress(counts: ScanCounts): void
  stopped(): boolean
}

/** Scans every pending photo, one page at a time. Resolves when none are left or stopped() says so. */
export async function runScan(d: ScanDeps): Promise<ScanCounts> {
  const people = await d.people()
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
        const faces = (await d.detect(photo)).map((f) => ({ ...f, personName: matchPerson(f.encoding, people) }))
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
