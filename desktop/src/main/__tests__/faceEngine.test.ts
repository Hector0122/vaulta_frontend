import { describe, expect, it } from 'vitest'
import { decodeStride, nms, sampleToTensor, similarityInverse, type RawFace } from '../faceEngine'

const raw = (score: number, x: number): RawFace => ({ score, box: [x, 0, x + 100, 100], kps: [] })

describe('face engine math', () => {
  it('similarityInverse maps the template back onto the face landmarks (output pixel → photo point)', () => {
    const tpl: [number, number][] = [[38, 51], [73, 51], [56, 71], [41, 92], [70, 92]]
    // A face twice as big, turned 90°, shifted: photo = R·2·tpl + (300, 100)
    const photo = tpl.map(([x, y]) => [-2 * y + 300, 2 * x + 100] as [number, number])
    const m = similarityInverse(photo, tpl)
    tpl.forEach(([u, v], i) => {
      expect(m[0] * u + m[1] * v + m[2]).toBeCloseTo(photo[i][0], 6)
      expect(m[3] * u + m[4] * v + m[5]).toBeCloseTo(photo[i][1], 6)
    })
  })

  it('nms keeps the strongest of overlapping boxes and all separate ones', () => {
    const kept = nms([raw(0.6, 5), raw(0.9, 0), raw(0.7, 300)])
    expect(kept.map((f) => f.score)).toEqual([0.9, 0.7])
  })

  it('decodeStride places each anchor on its grid cell (2 per cell, row by row) and scales distances by the stride', () => {
    const anchors = (640 / 32) ** 2 * 2
    const scores = new Float32Array(anchors)
    const boxes = new Float32Array(anchors * 4).fill(1)
    const kps = new Float32Array(anchors * 10)
    // Cell 21 = column 1, row 1 → center (32, 32); its second anchor is index 43.
    scores[43] = 0.9
    const [f, ...rest] = decodeStride(32, scores, boxes, kps)
    expect(rest).toEqual([])
    expect(f.box).toEqual([0, 0, 64, 64])
    expect(f.kps[0]).toEqual([32, 32])
  })

  it('sampleToTensor writes planar RGB normalized, and black outside the photo unless clamped', () => {
    const img = { data: new Uint8Array([200, 100, 50, 255]), width: 1, height: 1 }
    const shifted: [number, number, number, number, number, number] = [1, 0, 1, 0, 1, 0] // u=0 → x=1, outside
    expect(Array.from(sampleToTensor(img, [1, 0, 0, 0, 1, 0], 1, 1, 0, 1))).toEqual([200, 100, 50])
    expect(Array.from(sampleToTensor(img, shifted, 1, 1, 127.5, 127.5))).toEqual([-1, -1, -1])
    expect(Array.from(sampleToTensor(img, shifted, 1, 1, 0, 1, true))).toEqual([200, 100, 50])
  })
})
