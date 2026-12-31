import { describe, expect, it } from 'vitest'
import { withGroupLeft } from '../../shared/groups'

const group = (key: string, size: number) => ({
  key,
  size,
  suggestion: null,
  faceUri: '',
  box: { boxX: 0, boxY: 0, boxWidth: 1, boxHeight: 1 }
})
const sizes = (left: number): string[] =>
  withGroupLeft([group('a', 9), group('b', 6), group('c', 3)], 'b', left).map((g) => `${g.key}${g.size}`)

describe('withGroupLeft', () => {
  it('updates the size of that group only', () => {
    expect(sizes(4)).toEqual(['a9', 'b4', 'c3'])
    expect(sizes(3)).toEqual(['a9', 'b3', 'c3'])
  })

  it('drops the group when fewer than 3 faces are left, as the server does', () => {
    expect(sizes(2)).toEqual(['a9', 'c3'])
    expect(sizes(0)).toEqual(['a9', 'c3'])
  })
})
