import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { deflateRawSync } from 'zlib'
import { describe, expect, it } from 'vitest'
import { ensureModels, extractEntry } from '../faceModels'

/** Minimal zip writer: one deflated and one stored entry (CRC left 0, the reader does not check it). */
function zip(entries: { name: string; data: Buffer; deflate: boolean }[]): Buffer {
  const locals: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const e of entries) {
    const body = e.deflate ? deflateRawSync(e.data) : e.data
    const name = Buffer.from(e.name)
    const lh = Buffer.alloc(30)
    lh.writeUInt32LE(0x04034b50, 0)
    lh.writeUInt16LE(e.deflate ? 8 : 0, 8)
    lh.writeUInt32LE(body.length, 18)
    lh.writeUInt32LE(e.data.length, 22)
    lh.writeUInt16LE(name.length, 26)
    const ch = Buffer.alloc(46)
    ch.writeUInt32LE(0x02014b50, 0)
    ch.writeUInt16LE(e.deflate ? 8 : 0, 10)
    ch.writeUInt32LE(body.length, 20)
    ch.writeUInt32LE(e.data.length, 24)
    ch.writeUInt16LE(name.length, 28)
    ch.writeUInt32LE(offset, 42)
    locals.push(lh, name, body)
    central.push(ch, name)
    offset += 30 + name.length + body.length
  }
  const cd = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt32LE(cd.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cd, end])
}

describe('face models', () => {
  it('extracts deflated and stored entries byte for byte', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vaulta-zip-'))
    const big = Buffer.alloc(300_000, 'abc')
    writeFileSync(join(dir, 'm.zip'), zip([{ name: 'a.onnx', data: big, deflate: true }, { name: 'b.onnx', data: Buffer.from('hola'), deflate: false }]))
    await extractEntry(join(dir, 'm.zip'), 'a.onnx', join(dir, 'a.onnx'))
    await extractEntry(join(dir, 'm.zip'), 'b.onnx', join(dir, 'b.onnx'))
    expect(readFileSync(join(dir, 'a.onnx')).equals(big)).toBe(true)
    expect(readFileSync(join(dir, 'b.onnx'), 'utf8')).toBe('hola')
    await expect(extractEntry(join(dir, 'm.zip'), 'c.onnx', join(dir, 'c.onnx'))).rejects.toThrow('Falta c.onnx')
  })

  it('refuses a download whose checksum does not match and leaves nothing behind', async () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'vaulta-models-')), 'buffalo_l')
    const fakeFetch = (async () => new Response(zip([{ name: 'det_10g.onnx', data: Buffer.from('x'), deflate: false }]))) as typeof fetch
    const progress: number[] = []
    await expect(ensureModels(dir, (f) => progress.push(f), fakeFetch)).rejects.toThrow('dañado')
    expect(readdirSync(dir)).toEqual([])
  })

  it('does not download again when both models are there', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vaulta-models-'))
    writeFileSync(join(dir, 'det_10g.onnx'), 'x')
    writeFileSync(join(dir, 'w600k_r50.onnx'), 'x')
    const paths = await ensureModels(dir, () => {}, (() => { throw new Error('no debía bajar') }) as typeof fetch)
    expect(existsSync(paths.det) && existsSync(paths.rec)).toBe(true)
  })
})
