import { createHash } from 'crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'fs'
import { createServer, type Server } from 'http'
import type { AddressInfo } from 'net'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { FolderDownloader, missingFiles, type CloudFile } from '../downloader'
import { ApiError } from '../session'
import { FolderUploader } from '../uploader'
import type { DownloadStatus } from '../../shared/types'

const sha = (content: string): string => createHash('sha256').update(content).digest('hex')
const cloudFile = (id: string, path: string, uploaded = `original de ${id}`, filename = `IMG_${id}.jpg`): CloudFile => ({
  id,
  path,
  filename,
  size: uploaded.length,
  contentHash: sha(uploaded)
})

/** The "cloud storage": GET /<id> answers what the cloud keeps for that file (a reduced copy, not the original). */
let server: Server
let base: string
const offline = new Set<string>()
beforeAll(async () => {
  server = createServer((req, res) => {
    const id = req.url!.slice(1)
    if (offline.has(id)) return res.destroy()
    if (id === 'borrada') return res.writeHead(404).end()
    res.end(`reducida de ${id}`)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => server.close())

/** A folder with a real uploader watching it, and a downloader over a fake cloud list. */
async function setup(cloud: CloudFile[]) {
  const dir = mkdtempSync(join(tmpdir(), 'vaulta-down-'))
  const put = (rel: string, content: string): void => {
    mkdirSync(join(dir, rel, '..'), { recursive: true })
    writeFileSync(join(dir, rel), content)
    const old = (Date.now() - 60_000) / 1000
    utimesSync(join(dir, rel), old, old)
  }
  const uploaded: string[] = []
  // Its clock runs a minute ahead, so a file written just now is not "still being copied" for it.
  const uploader = new FolderUploader(
    join(mkdtempSync(join(tmpdir(), 'vaulta-idx-')), 'uploads.json'),
    async (_p, name) => void uploaded.push(name),
    () => {},
    () => Date.now() + 60_000
  )
  const states: DownloadStatus[] = []
  const downloader = new FolderDownloader(
    {
      folder: () => uploader.status().folder,
      list: async (cursor) => {
        const from = cursor ? Number(cursor) : 0 // pages of 2
        return { photos: cloud.slice(from, from + 2), nextToken: from + 2 < cloud.length ? String(from + 2) : null }
      },
      url: async (id) => {
        if (id === 'sin-registro') throw new ApiError('Photo not found', 404)
        return `${base}/${id}`
      },
      fetch,
      markHandled: (path, sig) => uploader.markHandled(path, sig)
    },
    (s) => states.push({ ...s })
  )
  const all = (): string[] =>
    (readdirSync(dir, { recursive: true }) as string[]).filter((f) => statSync(join(dir, f)).isFile()).sort()
  return { dir, put, uploader, uploaded, downloader, states, all }
}

describe('missingFiles', () => {
  it('knows the folder already has a file by its place, by name and size, or by content under another name', async () => {
    const t = await setup([])
    t.put('fotos/2026/05-Mayo/2026-05-08_174415.jpg', 'original de a') // uploaded from here: same name and size
    t.put('fotos/sueltas/renombrada [1].jpg', 'original de b') // same content, another name
    t.put('fotos/2026/12-Diciembre/2026-12-14_153000_cccc.jpg', 'reducida de c') // downloaded before
    t.put('fotos/otra.jpg', 'mismo tamaño x') // same size as d, other content
    const cloud = [
      cloudFile('a', 'fotos/2026/05-Mayo/2026-05-08_174415_aaaa.jpg', 'original de a', '2026-05-08_174415.jpg'),
      cloudFile('b', 'fotos/2026/12-Diciembre/2026-12-01_100000_bbbb.jpg', 'original de b'),
      cloudFile('c', 'fotos/2026/12-Diciembre/2026-12-14_153000_cccc.jpg'),
      cloudFile('d', 'fotos/2026/12-Diciembre/2026-12-15_090000_dddd.jpg', 'mismo tamaño d'),
      { ...cloudFile('e', 'videos/2026/12-Diciembre/2026-12-15_090000_eeee.mp4'), contentHash: null }
    ]
    expect((await missingFiles(t.dir, cloud)).map((c) => c.id)).toEqual(['d', 'e'])
  })

  it('what came from the backup without a content hash: videos by size, photos by day and count', async () => {
    const t = await setup([])
    const old = (id: string, path: string, size = 1): CloudFile => ({ id, path, filename: 'x', size, contentHash: null })
    t.put('fotos/2008/03-Marzo/2008-03-18_040212_b.jpg', 'una') // the cloud has it as _B and, twice, as _b
    t.put('fotos/2022/04-Abril/2022-04-09_142028_C.jpeg', 'otra hora y .jpeg') // the cloud has it as 120000_Z.jpg
    t.put('fotos/2022/04-Abril/2022-04-09_142030.jpeg', 'otra del mismo día')
    t.put('fotos/2026/12-Diciembre/2026-12-14_153000_cccc.jpg', 'bajada antes') // a download: stands for no old photo
    t.put('videos/2022/01-Enero/2022-01-05_101010.mp4', 'video original') // the cloud dates it in 2018
    const cloud = [
      old('B', 'fotos/2008/03-Marzo/2008-03-18_040212_B.jpg'),
      old('b', 'fotos/2008/03-Marzo/2008-03-18_040212_b.jpg'),
      old('z', 'fotos/2022/04-Abril/2022-04-09_120000_Z.jpg'),
      old('y', 'fotos/2022/04-Abril/2022-04-09_120000_Y.jpg'),
      old('x', 'fotos/2022/04-Abril/2022-04-09_120000_X.jpg'), // a third one that day: the folder has only two
      old('otro-dia', 'fotos/2022/04-Abril/2022-04-10_120000.jpg'),
      cloudFile('c', 'fotos/2026/12-Diciembre/2026-12-14_153000_cccc.jpg'),
      old('app-vieja', 'fotos/2026/12-Diciembre/2026-12-14_160000.jpg'),
      cloudFile('celular', 'fotos/2022/04-Abril/2022-04-09_180000_abcd1234.jpg'), // with a hash a spare photo of the day is not enough
      old('v', 'videos/2018/03-Marzo/2018-03-01_090000.mp4', 'video original'.length),
      old('v-falta', 'videos/2018/03-Marzo/2018-03-02_090000.mp4', 999)
    ]
    expect((await missingFiles(t.dir, cloud)).map((c) => c.id)).toEqual(['x', 'otro-dia', 'app-vieja', 'celular', 'v-falta'])
  })

  it('ignores paths that would leave the folder, hide the file or are not a photo or video', async () => {
    const t = await setup([])
    const bad = ['../fuera.jpg', '/etc/x.jpg', 'fotos/../../x.jpg', 'fotos/.oculta/x.jpg', 'fotos/.x.jpg', 'fotos/x.sh', 'fotos\\x.jpg', '']
    expect(await missingFiles(t.dir, bad.map((path, i) => cloudFile(String(i), path)))).toEqual([])
  })
})

describe('FolderDownloader', () => {
  it('brings what the folder is missing, replaces nothing, and the uploader does not send it back up', async () => {
    const t = await setup([
      cloudFile('a', 'fotos/2026/05-Mayo/2026-05-08_174415_aaaa.jpg', 'original de a', '2026-05-08_174415.jpg'),
      cloudFile('d', 'fotos/2026/12-Diciembre/2026-12-15_090000_dddd.jpg'),
      cloudFile('e', 'videos/2026/12-Diciembre/2026-12-15_090000_eeee.mp4'),
      cloudFile('borrada', 'fotos/2026/12-Diciembre/2026-12-16_090000_ffff.jpg')
    ])
    t.put('fotos/2026/05-Mayo/2026-05-08_174415.jpg', 'original de a')
    await t.uploader.setFolder(t.dir)

    await t.downloader.check()
    expect(t.downloader.status()).toMatchObject({ state: 'idle', cloud: 4, missing: 3 })
    expect(t.all()).toEqual(['fotos/2026/05-Mayo/2026-05-08_174415.jpg']) // checking writes nothing

    await t.downloader.download()
    expect(t.downloader.status()).toMatchObject({ state: 'idle', missing: 0, downloaded: 2 })
    expect(t.all()).toEqual([
      'fotos/2026/05-Mayo/2026-05-08_174415.jpg',
      'fotos/2026/12-Diciembre/2026-12-15_090000_dddd.jpg',
      'videos/2026/12-Diciembre/2026-12-15_090000_eeee.mp4'
    ])
    expect(readFileSync(join(t.dir, 'fotos/2026/12-Diciembre/2026-12-15_090000_dddd.jpg'), 'utf-8')).toBe('reducida de d')
    expect(readFileSync(join(t.dir, 'fotos/2026/05-Mayo/2026-05-08_174415.jpg'), 'utf-8')).toBe('original de a')

    // Nothing that came down goes back up, but a file the user adds afterwards still does.
    await t.uploader.sync()
    expect(t.uploaded).toEqual([])
    t.put('fotos/nueva.jpg', 'nueva')
    await t.uploader.sync()
    expect(t.uploaded).toEqual(['nueva.jpg'])

    // Asking again finds nothing to bring.
    await t.downloader.check()
    expect(t.downloader.status()).toMatchObject({ state: 'idle', missing: 1 }) // only the one deleted from the cloud's storage
    await t.downloader.download()
    expect(t.all()).toHaveLength(4)
  })

  it('a download that breaks leaves no half file and continues on retry', async () => {
    const t = await setup([cloudFile('g', 'fotos/2026/g.jpg'), cloudFile('h', 'fotos/2026/h.jpg'), cloudFile('sin-registro', 'fotos/2026/i.jpg')])
    await t.uploader.setFolder(t.dir)
    offline.add('h')
    await t.downloader.check()
    await t.downloader.download()
    expect(t.downloader.status()).toMatchObject({ state: 'error', downloaded: 1 })
    expect(t.all()).toEqual(['fotos/2026/g.jpg'])

    offline.delete('h')
    await t.downloader.check()
    expect(t.downloader.status()).toMatchObject({ state: 'idle', missing: 2 })
    await t.downloader.download()
    expect(t.all()).toEqual(['fotos/2026/g.jpg', 'fotos/2026/h.jpg'])
    expect(t.downloader.status()).toMatchObject({ state: 'idle', missing: 0, downloaded: 2 })
  })

  it('does nothing without a folder, and says so when the folder is gone', async () => {
    const t = await setup([cloudFile('a', 'fotos/a.jpg')])
    await t.downloader.check()
    await t.downloader.download()
    expect(t.downloader.status()).toMatchObject({ state: 'off', missing: 0 })

    await t.uploader.setFolder(t.dir)
    rmSync(t.dir, { recursive: true }) // the disk was unplugged
    await t.downloader.check()
    expect(t.downloader.status().error).toContain('No encuentro la carpeta')
    await t.downloader.download()
    expect(existsSync(t.dir)).toBe(false)
  })
})
