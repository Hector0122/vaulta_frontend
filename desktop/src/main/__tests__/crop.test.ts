import { describe, expect, it } from 'vitest'
import { faceCrop } from '../../shared/crop'

/** What part of the detection picture ends up inside the frame, in its pixels. */
function visible(nw: number, nh: number, c: { width: number; left: number; top: number }) {
  const scale = Math.min(1, 1024 / Math.max(nw, nh))
  const side = ((nw * scale) / c.width) * 100
  return { x: (-c.left / 100) * side, y: (-c.top / 100) * side, side }
}

describe('faceCrop', () => {
  it('centers the face with some margin, in a 2048 px photo detected at 1024', () => {
    const box = { boxX: 400, boxY: 200, boxWidth: 100, boxHeight: 120 }
    const v = visible(2048, 1536, faceCrop(2048, 1536, box))
    expect(v.side).toBeCloseTo(216) // 120 × 1.8
    expect(v.x + v.side / 2).toBeCloseTo(450)
    expect(v.y + v.side / 2).toBeCloseTo(260)
  })

  it('uses the real size of a photo smaller than 1024 px', () => {
    const v = visible(640, 480, faceCrop(640, 480, { boxX: 300, boxY: 200, boxWidth: 50, boxHeight: 50 }))
    expect(v.side).toBeCloseTo(90)
    expect(v.x + v.side / 2).toBeCloseTo(325)
  })

  it('stays inside the photo when the face is at an edge or fills it', () => {
    const corner = visible(1024, 768, faceCrop(1024, 768, { boxX: 0, boxY: 0, boxWidth: 100, boxHeight: 100 }))
    expect(corner).toMatchObject({ x: 0, y: 0 })
    const huge = visible(1024, 768, faceCrop(1024, 768, { boxX: 100, boxY: 50, boxWidth: 700, boxHeight: 700 }))
    expect(huge.side).toBeCloseTo(768)
    expect(huge.y).toBeCloseTo(0)
    expect(huge.x + huge.side).toBeLessThanOrEqual(1024)
  })
})
