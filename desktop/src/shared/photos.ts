// Shape returned by GET /photos (backend/src/photos/photos.service.ts → getPhotos).
export interface Photo {
  id: string
  /** Thumbnail. */
  uri: string
  /** The stored file: the video itself, or the photo. */
  fullUri: string
  largeUri: string | null
  /** YYYY-MM-DD */
  date: string
  mimeType: string
}

/** Photos of the same day together, in the order they came (the API sends newest first). */
export function groupByDate(photos: Photo[]): { date: string; photos: Photo[] }[] {
  const groups: { date: string; photos: Photo[] }[] = []
  for (const p of photos) {
    const last = groups[groups.length - 1]
    if (last?.date === p.date) last.photos.push(p)
    else groups.push({ date: p.date, photos: [p] })
  }
  return groups
}

/** "2026-05-19" → "19 de mayo de 2026" (noon, so the time zone cannot move it to the day before). */
export function longDate(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' })
}
