// Vaulta session for the desktop app: JWT + refresh token in <userData>/session.json,
// encrypted with the OS credential store (Electron safeStorage). Tokens never reach the
// renderer; it asks main to make API calls through request().
import { openAsBlob } from 'fs'
import { readFile, rename, rm, writeFile } from 'fs/promises'
import { OFFLINE } from '../shared/offline'
import type { User } from '../shared/types'

/** The subset of Electron's safeStorage used here (injectable for tests). */
export interface SecretBox {
  isEncryptionAvailable(): boolean
  encryptString(plain: string): Buffer
  decryptString(encrypted: Buffer): string
}

/** An API answer that is not 2xx; status tells a rejected request (4xx) from a server or network problem. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message)
  }
}

interface Tokens {
  token: string
  refreshToken: string
  user: User
}

const offline = (): never => {
  throw new Error(OFFLINE)
}

export class Session {
  private cached: Tokens | null | undefined
  private refreshing: Promise<boolean> | null = null

  constructor(
    private readonly path: string,
    private readonly box: SecretBox,
    private readonly baseUrl: string,
    private readonly fetchFn: typeof fetch = fetch
  ) {}

  private async load(): Promise<Tokens | null> {
    if (this.cached !== undefined) return this.cached
    try {
      const enc = await readFile(this.path)
      this.cached = JSON.parse(this.box.decryptString(enc))
    } catch {
      this.cached = null
    }
    return this.cached ?? null
  }

  private async save(t: Tokens): Promise<void> {
    if (!this.box.isEncryptionAvailable()) {
      throw new Error('El almacén seguro del sistema no está disponible; no se puede guardar la sesión')
    }
    const tmp = `${this.path}.${process.pid}.tmp`
    await writeFile(tmp, this.box.encryptString(JSON.stringify(t)), { mode: 0o600 })
    await rename(tmp, this.path)
    this.cached = t
  }

  async user(): Promise<User | null> {
    return (await this.load())?.user ?? null
  }

  async login(email: string, password: string): Promise<User> {
    const res = await this.fetchFn(`${this.baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    }).catch(offline)
    if (res.status === 401) throw new Error('Correo o contraseña incorrectos')
    if (!res.ok) throw new Error(`Error ${res.status} al iniciar sesión`)
    const t = (await res.json()) as Tokens
    await this.save(t)
    return t.user
  }

  /** Local only: POST /auth/logout would clear the user's single refresh token and log the phone out too. */
  async logout(): Promise<void> {
    this.cached = null
    await rm(this.path, { force: true })
  }

  private refresh(): Promise<boolean> {
    this.refreshing ??= (async () => {
      const current = await this.load()
      if (!current) return false
      const res = await this.fetchFn(`${this.baseUrl}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: current.refreshToken })
      }).catch(() => null)
      if (!res?.ok) return false
      await this.save((await res.json()) as Tokens)
      return true
    })().finally(() => (this.refreshing = null))
    return this.refreshing
  }

  /** Uploads one photo or video from disk (streamed, not loaded into memory). The server skips exact duplicates. */
  async upload(path: string, filename: string, type: string): Promise<{ id: string; duplicate: boolean }> {
    const form = new FormData()
    form.append('file', await openAsBlob(path, { type }), filename)
    return this.request('POST', '/photos/upload', form)
  }

  /** Authenticated call to the Vaulta API (JSON, or a FormData upload); refreshes the token once on 401. */
  async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    if (!path.startsWith('/')) throw new Error('Ruta inválida')
    const isForm = body instanceof FormData
    for (let attempt = 0; ; attempt++) {
      const t = await this.load()
      if (!t) throw new Error('Sesión expirada')
      const res = await this.fetchFn(`${this.baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${t.token}`,
          ...(body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : {})
        },
        body: isForm ? body : body !== undefined ? JSON.stringify(body) : undefined
      }).catch(offline)
      if (res.status === 401) {
        if (attempt === 0 && (await this.refresh())) continue
        await this.logout()
        throw new Error('Sesión expirada')
      }
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { message?: string } | null
        throw new ApiError(err?.message || `Error ${res.status}`, res.status)
      }
      const text = await res.text()
      return (text ? JSON.parse(text) : undefined) as T
    }
  }
}
