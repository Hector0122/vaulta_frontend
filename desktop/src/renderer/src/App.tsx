import { useEffect, useState } from 'react'
import type { UpdateOffer, UploadStatus, User } from '../../shared/types'
import { errorText, onSessionExpired } from './api'
import Faces from './Faces'
import Login from './Login'

function UpdateBanner(): React.JSX.Element | null {
  const [update, setUpdate] = useState<UpdateOffer | null>(null)
  const [status, setStatus] = useState<string | null>(null)

  useEffect(() => {
    window.api.checkForUpdate().then(setUpdate)
    return window.api.onUpdateProgress((p) =>
      setStatus(p.stage === 'download' ? `Descargando… ${p.percent} %` : 'Instalando… (escribe tu contraseña en la ventana del sistema)')
    )
  }, [])

  async function apply(): Promise<void> {
    setStatus('Descargando… 0 %')
    try {
      await window.api.installUpdate() // the .deb build restarts on the new version from here
      if (update?.mode === 'appimage') setUpdate(null)
      setStatus(null)
    } catch (err) {
      setStatus(errorText(err))
      setTimeout(() => setStatus(null), 6000)
    }
  }

  if (!update) return null
  return (
    <div role="status" className="flex items-center gap-3 border-b border-white/5 bg-violet-500/10 px-4 py-2 text-sm">
      <span className="flex-1 whitespace-pre-line">{status ?? `Hay una versión nueva de Vaulta: ${update.version}`}</span>
      {!status && (
        <>
          <button className="btn-accent h-8" onClick={() => void apply()}>
            {update.mode === 'deb' ? 'Actualizar' : 'Descargar'}
          </button>
          <button className="btn h-8" onClick={() => setUpdate(null)}>
            Después
          </button>
        </>
      )}
    </div>
  )
}

/** "Carpeta de Vaulta" in the sidebar: pick a folder and what you put there uploads by itself. */
function FolderSync(): React.JSX.Element | null {
  const [s, setS] = useState<UploadStatus | null>(null)

  useEffect(() => {
    window.api.uploadStatus().then(setS)
    return window.api.onUploadStatus(setS)
  }, [])

  if (!s) return null
  const name = s.folder?.split(/[\\/]/).filter(Boolean).pop()
  return (
    <section aria-label="Carpeta de Vaulta" className="mb-3 rounded-lg bg-white/5 p-3 text-xs text-neutral-400">
      {s.folder ? (
        <>
          <p className="truncate font-medium text-neutral-200" title={s.folder}>
            📁 {name}
          </p>
          <p role="status" className={`mt-1 ${s.state === 'error' ? 'text-red-400' : ''}`}>
            {s.state === 'uploading'
              ? `Subiendo… faltan ${s.pending}`
              : s.state === 'error'
                ? s.error
                : s.uploaded > 0
                  ? `Al día · ${s.uploaded} ${s.uploaded === 1 ? 'subida' : 'subidas'}`
                  : 'Al día. Lo que metas aquí se sube solo.'}
          </p>
          <div className="mt-2 flex gap-3">
            <button className="hover:text-white" onClick={() => window.api.chooseUploadFolder().then(setS)}>
              Cambiar
            </button>
            <button className="hover:text-white" onClick={() => window.api.stopUpload().then(setS)}>
              Quitar
            </button>
          </div>
        </>
      ) : (
        <>
          <p>Elige una carpeta y las fotos que metas ahí se suben solas. Las que ya tenga no se tocan.</p>
          <button className="btn mt-2 w-full" onClick={() => window.api.chooseUploadFolder().then(setS)}>
            Elegir carpeta
          </button>
        </>
      )}
    </section>
  )
}

export default function App(): React.JSX.Element | null {
  return (
    <div className="flex h-screen flex-col">
      <UpdateBanner />
      <div className="min-h-0 flex-1">
        <Screen />
      </div>
    </div>
  )
}

function Screen(): React.JSX.Element | null {
  const [user, setUser] = useState<User | null | undefined>(undefined)

  useEffect(() => {
    window.api.getUser().then(setUser)
    onSessionExpired(() => setUser(null))
  }, [])

  if (user === undefined) return null
  if (!user) return <Login onLogin={setUser} />

  return (
    <div className="flex h-full">
      <aside className="flex w-56 shrink-0 flex-col gap-1 border-r border-white/5 p-3">
        <h1 className="gradient-text px-3 py-4 font-display text-2xl">Vaulta</h1>
        <button className="nav-item" aria-current="page">
          Caras
        </button>
        <div className="mt-auto" />
        <FolderSync />
        <div className="px-3 py-2 text-xs text-neutral-500">
          <p className="truncate">{user.email}</p>
          <button
            className="mt-1 text-neutral-400 hover:text-white"
            onClick={() => window.api.logout().then(() => setUser(null))}
          >
            Cerrar sesión
          </button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 overflow-y-auto">
        <Faces />
      </main>
    </div>
  )
}
