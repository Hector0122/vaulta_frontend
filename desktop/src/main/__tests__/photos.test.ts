import { describe, expect, it } from 'vitest'
import { groupByDate, longDate, type Photo } from '../../shared/photos'

const photo = (id: string, date: string): Photo => ({ id, date, uri: '', fullUri: '', largeUri: null, mimeType: 'image/jpeg' })

describe('groupByDate', () => {
  it('puts the photos of a day under one date, keeping the order', () => {
    const groups = groupByDate([photo('a', '2026-05-19'), photo('b', '2026-05-19'), photo('c', '2026-05-18'), photo('d', '2025-12-31')])
    expect(groups.map((g) => [g.date, g.photos.map((p) => p.id)])).toEqual([
      ['2026-05-19', ['a', 'b']],
      ['2026-05-18', ['c']],
      ['2025-12-31', ['d']]
    ])
    expect(groupByDate([])).toEqual([])
  })

  it('writes the date out in Spanish without moving the day', () => {
    expect(longDate('2026-05-19')).toBe('19 de mayo de 2026')
    expect(longDate('2026-01-01')).toBe('1 de enero de 2026')
  })
})
