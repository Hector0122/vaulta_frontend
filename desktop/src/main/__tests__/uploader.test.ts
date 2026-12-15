import { mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { basename, join } from 'path'
import { describe, expect, it } from 'vitest'
import { FolderUploader, listMedia } from '../uploader'
import { ApiError } from '../session'
import type { UploadStatus } from '../../shared/types'

/** A folder, an uploader over it and the list of what it uploaded. Files are written 1 minute old (not "still copying"). */
function setup(upload?: (name: string) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), 'vaulta-folder-'))
  const indexPath = join(mkdtempSync(join(tmpdir(), 'vaulta-idx-')), 'uploads.json')
  const sent: string[] = []
  const states: UploadStatus[] = []
  const make = (): FolderUploader =>
    new FolderUploader(
      indexPath,
      async (path, name, mime) => {
        expect(basename(path)).toBe(name)
        expect(mime).toMatch(/^(image|video)\//)
        await upload?.(name)
        sent.push(name)
      },
      (s) => states.push(s)
    )
  const put = (rel: string, ageMs = 60_000): void => {
    const path = join(dir, rel)
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, rel)
    const t = (Date.now() - ageMs) / 1000
    utimesSync(path, t, t)
  }
  return { dir, indexPath, sent, states, make, put }
}

describe('FolderUploader', () => {
  it('lists photos and videos in subfolders, not other files nor hidden ones', async () => {
    const t = setup()
    for (const f of ['a.JPG', 'viaje/b.heic', 'viaje/c.mp4', 'notas.txt', '.thumbnails/d.jpg', '.e.jpg']) t.put(f)
    expect((await listMedia(t.dir)).map((f) => f.path.slice(t.dir.length + 1)).sort()).toEqual(['a.JPG', 'viaje/b.heic', 'viaje/c.mp4'])
  })

  it('leaves what was already in the folder alone and uploads only what arrives later, once', async () => {
    const t = setup()
    t.put('vieja.jpg')
    const up = t.make()
    expect((await up.setFolder(t.dir)).state).toBe('idle')
    await up.sync()
    expect(t.sent).toEqual([])

    t.put('nueva.jpg')
    t.put('2026/video.mov')
    await up.sync()
    expect(t.sent.sort()).toEqual(['nueva.jpg', 'video.mov'])
    expect(up.status()).toMatchObject({ state: 'idle', pending: 0, uploaded: 2 })

    await up.sync()
    expect(t.sent).toHaveLength(2)
    // The app restarts: the saved index still knows them; a file added while closed goes up.
    t.put('mientras-cerrada.png')
    const again = t.make()
    await again.load()
    await again.sync()
    expect(t.sent.sort()).toEqual(['mientras-cerrada.png', 'nueva.jpg', 'video.mov'])
  })

  it('waits for a file that is still being copied', async () => {
    const t = setup()
    const up = t.make()
    await up.setFolder(t.dir)
    t.put('copiando.jpg', 0)
    await up.sync()
    expect(t.sent).toEqual([])
    await up.setFolder(null) // also cancels the retry timer's effect: no folder, nothing to upload
  })

  it('skips a file the server refuses, and stops on a network error to retry later', async () => {
    let offline = true
    const t = setup(async (name) => {
      if (name === 'rota.jpg') throw new ApiError('No se pudo procesar el archivo', 422)
      if (offline) throw new TypeError('fetch failed')
    })
    const up = t.make()
    await up.setFolder(t.dir)
    t.put('rota.jpg')
    t.put('buena.jpg')
    await up.sync()
    expect(t.sent).toEqual([])
    expect(up.status()).toMatchObject({ state: 'error', error: 'fetch failed' })

    offline = false
    await up.sync()
    expect(t.sent).toEqual(['buena.jpg'])
    expect(up.status().state).toBe('idle')
  })

  it('a lost or broken index uploads nothing until a folder is chosen again', async () => {
    const t = setup()
    t.put('a.jpg')
    writeFileSync(t.indexPath, '{broken')
    const up = t.make()
    await up.load()
    await up.sync()
    expect(t.sent).toEqual([])
    expect(up.status().state).toBe('off')

    await up.setFolder(t.dir)
    await up.setFolder(null)
    expect(readFileSync(t.indexPath, 'utf-8')).toBe('null')
  })
})
