import { useCallback, useEffect, useRef, useState } from 'react'
import { groupByDate, longDate, type Photo } from '../../shared/photos'
import { isOffline } from '../../shared/offline'
import { api, q } from './api'

const isVideo = (p: Photo): boolean => p.mimeType.startsWith('video/')

/** One photo or video in large, over everything. ← → move, Esc closes. */
function Viewer({
  photo,
  onPrev,
  onNext,
  onClose
}: {
  photo: Photo
  onPrev?: () => void
  onNext?: () => void
  onClose: () => void
}): React.JSX.Element {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowLeft') onPrev?.()
      else if (e.key === 'ArrowRight') onNext?.()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, onPrev, onNext])

  return (
    <div role="dialog" aria-modal="true" aria-label={`Foto del ${longDate(photo.date)}`} className="fixed inset-0 z-10 flex items-center justify-center bg-black/95" onClick={onClose}>
      <div className="flex size-full items-center justify-center p-12" onClick={(e) => e.stopPropagation()}>
        {isVideo(photo) ? (
          <video key={photo.id} src={photo.fullUri} controls autoPlay className="max-h-full max-w-full" />
        ) : (
          <img key={photo.id} src={photo.largeUri ?? photo.fullUri} alt="" className="max-h-full max-w-full object-contain" />
        )}
      </div>
      <p className="absolute top-4 left-6 text-sm text-neutral-400">{longDate(photo.date)}</p>
      <button autoFocus className="icon absolute top-3 right-4" aria-label="Cerrar" onClick={onClose}>
        ✕
      </button>
      {onPrev && (
        <button
          className="icon absolute left-3 text-2xl"
          aria-label="Foto anterior"
          onClick={(e) => {
            e.stopPropagation()
            onPrev()
          }}
        >
          ←
        </button>
      )}
      {onNext && (
        <button
          className="icon absolute right-3 text-2xl"
          aria-label="Foto siguiente"
          onClick={(e) => {
            e.stopPropagation()
            onNext()
          }}
        >
          →
        </button>
      )}
    </div>
  )
}

/** Every photo and video in the cloud, newest first, grouped by day. More load as you scroll. */
export default function Photos(): React.JSX.Element {
  const [photos, setPhotos] = useState<Photo[]>([])
  /** undefined: nothing asked yet; null: no more pages. */
  const [next, setNext] = useState<string | null | undefined>(undefined)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<number | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const sentinel = useRef<HTMLDivElement>(null)

  const loadMore = useCallback(async () => {
    if (loading || next === null) return
    setLoading(true)
    setError('')
    try {
      const page = await api<{ photos: Photo[]; nextToken: string | null }>(
        'GET',
        `/photos?maxKeys=120${next ? `&pageToken=${q(next)}` : ''}`
      )
      setPhotos((prev) => [...prev, ...page.photos])
      setNext(page.nextToken)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [loading, next])

  // Loads the first page, and the next one each time the end of the list comes near the screen.
  useEffect(() => {
    if (!sentinel.current || error) return
    const observer = new IntersectionObserver((entries) => entries[0].isIntersecting && void loadMore(), {
      root: scroller.current,
      rootMargin: '800px'
    })
    observer.observe(sentinel.current)
    return () => observer.disconnect()
  }, [loadMore, error])

  // Reaching the last loaded photo in the viewer brings the next page.
  useEffect(() => {
    if (open !== null && open >= photos.length - 1) void loadMore()
  }, [open, photos.length, loadMore])

  const close = useCallback(() => setOpen(null), [])
  const prev = useCallback(() => setOpen((i) => (i === null ? i : Math.max(i - 1, 0))), [])
  const forward = useCallback(() => setOpen((i) => (i === null ? i : i + 1)), [])

  let index = 0
  return (
    <div ref={scroller} className="h-full overflow-y-auto p-8">
      {groupByDate(photos).map((g) => (
        <section key={g.photos[0].id} aria-label={longDate(g.date)} className="mb-8">
          <h2 className="mb-3 text-sm font-semibold text-neutral-300">{longDate(g.date)}</h2>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
            {g.photos.map((p) => {
              const i = index++
              return (
                <li key={p.id}>
                  <button
                    aria-label={`Abrir ${isVideo(p) ? 'video' : 'foto'} del ${longDate(p.date)}`}
                    onClick={() => setOpen(i)}
                    className="relative block aspect-square w-full overflow-hidden rounded-lg bg-white/5 ring-2 ring-transparent transition hover:ring-white/30"
                  >
                    <img src={p.uri} alt="" loading="lazy" className="size-full object-cover" />
                    {isVideo(p) && <span className="absolute right-2 bottom-2 rounded-full bg-black/70 px-2 py-0.5 text-xs">▶</span>}
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
      {next === null && photos.length === 0 && <p className="text-sm text-neutral-400">Todavía no hay fotos en tu nube.</p>}
      {error && !isOffline(error) && (
        <p role="alert" className="mb-4 flex items-center gap-3 rounded-lg bg-red-500/10 px-4 py-2 text-sm text-red-400">
          {error}
          <button className="btn" onClick={() => void loadMore()}>
            Reintentar
          </button>
        </p>
      )}
      <div ref={sentinel} role="status" className="h-8 text-center text-sm text-neutral-500">
        {loading && 'Cargando…'}
      </div>
      {open !== null && photos[open] && (
        <Viewer
          photo={photos[open]}
          onClose={close}
          onPrev={open > 0 ? prev : undefined}
          onNext={open < photos.length - 1 ? forward : undefined}
        />
      )}
    </div>
  )
}
