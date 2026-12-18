import { mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { Session, type SecretBox } from '../session'

const box: SecretBox = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(s.split('').reverse().join('')),
  decryptString: (b) => b.toString().split('').reverse().join('')
}
const user = { id: 'u1', email: 'a@b.c', name: 'A' }
const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status })

/** Fake API: /auth/* hands out tokens t1, t2…; other routes accept only the latest token. */
function fakeApi(opts: { refreshOk: boolean }) {
  let n = 0
  let valid = ''
  const calls: string[] = []
  const fetchFn = (async (url: string, init: RequestInit) => {
    const path = url.replace('http://api', '')
    calls.push(path)
    if (path === '/auth/login' || path === '/auth/refresh') {
      if (path === '/auth/refresh' && !opts.refreshOk) return json(401, {})
      valid = `t${++n}`
      return json(200, { token: valid, refreshToken: `r${n}`, user })
    }
    const auth = (init.headers as Record<string, string>).Authorization
    return auth === `Bearer ${valid}` ? json(200, { ok: path }) : json(401, {})
  }) as typeof fetch
  return { fetchFn, calls, expire: () => (valid = 'nope') }
}

const newSession = (fetchFn: typeof fetch): Session =>
  new Session(join(mkdtempSync(join(tmpdir(), 'vaulta-')), 'session.json'), box, 'http://api', fetchFn)

describe('Session', () => {
  it('logs in, persists the user and makes authenticated calls', async () => {
    const fake = fakeApi({ refreshOk: true })
    const s = newSession(fake.fetchFn)
    expect(await s.login('a@b.c', 'pw')).toEqual(user)
    expect(await s.user()).toEqual(user)
    expect(await s.request('GET', '/faces/people')).toEqual({ ok: '/faces/people' })
  })

  it('refreshes once on 401 and retries', async () => {
    const fake = fakeApi({ refreshOk: true })
    const s = newSession(fake.fetchFn)
    await s.login('a@b.c', 'pw')
    fake.expire()
    // expire() invalidates t1; refresh issues t2 which the fake then accepts
    expect(await s.request('GET', '/faces/people')).toEqual({ ok: '/faces/people' })
    expect(fake.calls).toEqual(['/auth/login', '/faces/people', '/auth/refresh', '/faces/people'])
  })

  it('clears the session when refresh fails, without calling /auth/logout', async () => {
    const fake = fakeApi({ refreshOk: false })
    const s = newSession(fake.fetchFn)
    await s.login('a@b.c', 'pw')
    fake.expire()
    await expect(s.request('GET', '/faces/people')).rejects.toThrow('Sesión expirada')
    expect(await s.user()).toBeNull()
    expect(fake.calls).not.toContain('/auth/logout')
  })

  it('says "Sin conexión" when the server cannot be reached, and keeps the session', async () => {
    const fake = fakeApi({ refreshOk: true })
    let down = false
    const s = newSession(((url: string, init: RequestInit) =>
      down ? Promise.reject(new TypeError('fetch failed')) : fake.fetchFn(url, init)) as typeof fetch)
    await s.login('a@b.c', 'pw')
    down = true
    await expect(s.request('GET', '/faces/people')).rejects.toThrow('Sin conexión')
    await expect(s.login('a@b.c', 'pw')).rejects.toThrow('Sin conexión')
    expect(await s.user()).toEqual(user)
  })
})
