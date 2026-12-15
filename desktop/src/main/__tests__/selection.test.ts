import { describe, expect, it } from 'vitest'
import { toggleSelection } from '../../shared/selection'

const ids = ['a', 'b', 'c', 'd', 'e']

describe('toggleSelection', () => {
  it('toggles a single id', () => {
    const one = toggleSelection(ids, new Set(), null, 'b', false)
    expect([...one]).toEqual(['b'])
    expect([...toggleSelection(ids, one, 'b', 'b', false)]).toEqual([])
  })

  it('shift-click selects the range in either direction', () => {
    expect([...toggleSelection(ids, new Set(['d']), 'd', 'b', true)].sort()).toEqual(['b', 'c', 'd'])
    expect([...toggleSelection(ids, new Set(['a']), 'a', 'c', true)].sort()).toEqual(['a', 'b', 'c'])
  })

  it('shift-click without a previous click just toggles', () => {
    expect([...toggleSelection(ids, new Set(), null, 'c', true)]).toEqual(['c'])
  })
})
