import { describe, expect, it } from 'vitest'
import { isOffline } from '../../shared/offline'

describe('isOffline', () => {
  it('knows network failures from real errors', () => {
    expect(isOffline('Sin conexión')).toBe(true)
    expect(isOffline('fetch failed')).toBe(true)
    expect(isOffline('TypeError: Failed to fetch')).toBe(true)
    expect(isOffline('Error 500')).toBe(false)
    expect(isOffline('Sesión expirada')).toBe(false)
    expect(isOffline(undefined)).toBe(false)
  })
})
