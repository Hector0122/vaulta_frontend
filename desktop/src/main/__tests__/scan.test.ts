import { describe, expect, it } from 'vitest'
import { runScan, type DetectedFace, type PendingPhoto, type ScanDeps } from '../../shared/scan'

const enc = (v: number): number[] => Array(512).fill(v)
const face = (v: number): DetectedFace => ({ encoding: enc(v), boxX: 0, boxY: 0, boxWidth: 10, boxHeight: 10 })

/** A fake server: `pending` shrinks as photos are ingested, pages of 2, cursor = last id of the page. */
function fakeServer(ids: string[], broken: string[] = []) {
  let pending = ids.map((id) => ({ id, url: `https://img/${id}` }))
  const ingested: string[][] = []
  let stop = false
  const deps: ScanDeps = {
    pending: async (cursor) => {
      const from = cursor ? pending.findIndex((p) => p.id === cursor) + 1 : 0
      const photos = pending.slice(from, from + 2)
      return { photos, nextCursor: from + 2 < pending.length ? photos[photos.length - 1].id : null }
    },
    detect: async (p: PendingPhoto) => {
      if (broken.includes(p.id)) throw new Error(`no se pudo leer ${p.id}`)
      return [face(0.1)]
    },
    ingest: async (results) => {
      ingested.push(results.map((r) => r.photoId))
      // Naming is the server's job (it honors FACE_AUTO_NAME): the app sends faces as found.
      expect(results.every((r) => !('personName' in r.faces[0]))).toBe(true)
      pending = pending.filter((p) => !results.some((r) => r.photoId === p.id))
    },
    onProgress: () => {},
    stopped: () => stop
  }
  return { deps, ingested, left: () => pending.map((p) => p.id), stop: () => (stop = true) }
}

describe('runScan', () => {
  it('scans every pending photo page by page and sends the faces unnamed', async () => {
    const s = fakeServer(['a', 'b', 'c', 'd', 'e'])
    expect(await runScan(s.deps)).toEqual({ done: 5, faces: 5, failed: 0 })
    expect(s.ingested).toEqual([['a', 'b'], ['c', 'd'], ['e']])
    expect(s.left()).toEqual([])
  })

  it('skips photos it cannot read, leaves them pending and still reaches the rest', async () => {
    const s = fakeServer(['a', 'b', 'c', 'd', 'e'], ['a', 'b', 'c'])
    expect(await runScan(s.deps)).toEqual({ done: 2, faces: 2, failed: 3 })
    expect(s.left()).toEqual(['a', 'b', 'c'])
  })

  it('gives up after many failures in a row (offline), keeping what it already scanned', async () => {
    const ids = Array.from({ length: 30 }, (_, i) => `p${i}`)
    const s = fakeServer(ids, ids.slice(1))
    await expect(runScan(s.deps)).rejects.toThrow('no se pudo leer')
    expect(s.ingested).toEqual([['p0']])
  })

  it('stops between photos when asked', async () => {
    const s = fakeServer(['a', 'b', 'c', 'd'])
    s.deps.onProgress = () => s.stop()
    expect((await runScan(s.deps)).done).toBe(1)
    expect(s.left()).toEqual(['b', 'c', 'd'])
  })
})
