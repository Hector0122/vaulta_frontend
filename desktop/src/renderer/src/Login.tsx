import { useState } from 'react'
import type { User } from '../../shared/types'
import { errorText } from './api'

export default function Login({ onLogin }: { onLogin: (u: User) => void }): React.JSX.Element {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      onLogin(await window.api.login(email.trim(), password))
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex h-full items-center justify-center">
      <form onSubmit={submit} className="flex w-80 flex-col gap-3">
        <h1 className="gradient-text mb-4 text-center font-display text-4xl">Vaulta</h1>
        <label className="sr-only" htmlFor="email">
          Correo
        </label>
        <input
          id="email"
          className="field"
          type="email"
          placeholder="Correo"
          autoFocus
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <label className="sr-only" htmlFor="password">
          Contraseña
        </label>
        <input
          id="password"
          className="field"
          type="password"
          placeholder="Contraseña"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error && (
          <p role="alert" className="text-center text-sm text-red-400">
            {error}
          </p>
        )}
        <button className="btn-accent mt-2" disabled={busy}>
          {busy ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
    </div>
  )
}
