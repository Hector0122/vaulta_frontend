// The face models are not shipped in the installer (their license is non-commercial and the repo is
// public): the first scan downloads InsightFace's official buffalo_l.zip, checks it, and keeps the two it needs.
import { createHash } from 'crypto'
import { createReadStream, createWriteStream, existsSync, promises as fs } from 'fs'
import { join } from 'path'
import { Readable, Transform } from 'stream'
import { pipeline } from 'stream/promises'
import { createInflateRaw } from 'zlib'

export const MODELS_URL = 'https://github.com/deepinsight/insightface/releases/download/v0.7/buffalo_l.zip'
export const MODELS_SHA256 = '80ffe37d8a5940d59a7384c201a2a38d4741f2f3c51eef46ebb28218a7b0ca2f'
export const MODEL_FILES = ['det_10g.onnx', 'w600k_r50.onnx'] as const

export interface ModelPaths {
  det: string
  rec: string
}

/** Paths of the two models in `dir`, downloading them first if missing. `onProgress` gets 0..1 while downloading. */
export async function ensureModels(dir: string, onProgress: (fraction: number) => void, fetchFn: typeof fetch = fetch): Promise<ModelPaths> {
  const paths = { det: join(dir, MODEL_FILES[0]), rec: join(dir, MODEL_FILES[1]) }
  if (existsSync(paths.det) && existsSync(paths.rec)) return paths

  await fs.mkdir(dir, { recursive: true })
  const zip = join(dir, 'buffalo_l.zip.part')
  try {
    const res = await fetchFn(MODELS_URL)
    if (!res.ok || !res.body) throw new Error(`No se pudo bajar el motor de caras (HTTP ${res.status})`)
    const total = Number(res.headers.get('content-length')) || 0
    const hash = createHash('sha256')
    let got = 0
    const count = new Transform({
      transform(chunk: Buffer, _enc, done) {
        hash.update(chunk)
        got += chunk.length
        if (total) onProgress(got / total)
        done(null, chunk)
      }
    })
    await pipeline(Readable.fromWeb(res.body as never), count, createWriteStream(zip))
    if (hash.digest('hex') !== MODELS_SHA256) throw new Error('El motor de caras se bajó dañado o cambió: no se usará')
    for (const name of MODEL_FILES) await extractEntry(zip, name, join(dir, name))
    return paths
  } finally {
    await fs.rm(zip, { force: true })
  }
}

/** Writes one file out of a zip (stored or deflated, no zip64), via a temp file so a half-written model never counts as present. */
export async function extractEntry(zipPath: string, name: string, dest: string): Promise<void> {
  const fh = await fs.open(zipPath, 'r')
  let start: number, size: number, method: number
  try {
    const { size: fileSize } = await fh.stat()
    // End of central directory: last 22 bytes plus an optional comment of up to 64 KiB.
    const tailLen = Math.min(fileSize, 22 + 0xffff)
    const tail = Buffer.alloc(tailLen)
    await fh.read(tail, 0, tailLen, fileSize - tailLen)
    const eocd = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
    if (eocd < 0) throw new Error('El archivo del motor de caras no es un zip')
    const cdSize = tail.readUInt32LE(eocd + 12)
    const cdOffset = tail.readUInt32LE(eocd + 16)
    const cd = Buffer.alloc(cdSize)
    await fh.read(cd, 0, cdSize, cdOffset)

    let entry: { method: number; compressed: number; local: number } | null = null
    for (let p = 0; p < cdSize && cd.readUInt32LE(p) === 0x02014b50; ) {
      const nameLen = cd.readUInt16LE(p + 28)
      const extraLen = cd.readUInt16LE(p + 30)
      const commentLen = cd.readUInt16LE(p + 32)
      if (cd.toString('utf8', p + 46, p + 46 + nameLen) === name)
        entry = { method: cd.readUInt16LE(p + 10), compressed: cd.readUInt32LE(p + 20), local: cd.readUInt32LE(p + 42) }
      p += 46 + nameLen + extraLen + commentLen
    }
    if (!entry) throw new Error(`Falta ${name} en el motor de caras`)
    const local = Buffer.alloc(30)
    await fh.read(local, 0, 30, entry.local)
    start = entry.local + 30 + local.readUInt16LE(26) + local.readUInt16LE(28)
    size = entry.compressed
    method = entry.method
  } finally {
    await fh.close()
  }
  if (method !== 0 && method !== 8) throw new Error(`Compresión ${method} no soportada en el motor de caras`)

  const tmp = `${dest}.part`
  const src = createReadStream(zipPath, { start, end: start + size - 1 })
  await (method === 8 ? pipeline(src, createInflateRaw(), createWriteStream(tmp)) : pipeline(src, createWriteStream(tmp)))
  await fs.rename(tmp, dest)
}
