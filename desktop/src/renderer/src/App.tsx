import { useEffect, useState } from 'react'
import type { DownloadStatus, UpdateOffer, UploadStatus, User } from '../../shared/types'
import { isOffline } from '../../shared/offline'
import { api, errorText, onOfflineChange, onSessionExpired, setOffline } from './api'
import Faces from './Faces'
import Login from './Login'
import Photos from './Photos'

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

/** Under the folder: how many cloud files it is missing, and the button that brings them. */
function CloudToFolder(): React.JSX.Element | null {
  const [d, setD] = useState<DownloadStatus | null>(null)

  useEffect(() => {
    const show = (next: DownloadStatus): void => {
      setD(next)
      if (isOffline(next.error)) setOffline(true)
    }
    window.api.downloadStatus().then(show)
    return window.api.onDownloadStatus(show)
  }, [])

  if (!d || d.state === 'off') return null
  const files = (n: number): string => `${n} ${n === 1 ? 'archivo' : 'archivos'}`
  return (
    <div className="mt-2 border-t border-white/5 pt-2">
      <p role="status" className={d.state === 'error' && !isOffline(d.error) ? 'text-red-400' : undefined}>
        {isOffline(d.error)
          ? 'Esperando conexión…'
          : d.state === 'checking'
          ? 'Comparando con la nube…'
          : d.state === 'downloading'
            ? `Bajando de la nube… faltan ${d.missing}`
            : d.state === 'error'
              ? d.error
              : d.missing > 0
                ? `De ${files(d.cloud)} en la nube, ${d.cloud - d.missing} ya ${d.cloud - d.missing === 1 ? 'está' : 'están'} aquí y ${d.missing === 1 ? 'falta' : 'faltan'} ${d.missing}.`
                : `Tiene todo lo de la nube (${files(d.cloud)})${d.downloaded > 0 ? ` · ${files(d.downloaded)} ${d.downloaded === 1 ? 'bajado' : 'bajados'}` : ''}.`}
      </p>
      {d.state === 'idle' && d.missing > 0 && (
        <button className="btn mt-2 w-full" onClick={() => window.api.startDownload()}>
          Bajar a la carpeta
        </button>
      )}
      {d.state === 'error' && !isOffline(d.error) && (
        <button className="mt-1 hover:text-white" onClick={() => window.api.checkDownload()}>
          Reintentar
        </button>
      )}
    </div>
  )
}

/** "Carpeta de Vaulta" in the sidebar: pick a folder and what you put there uploads by itself. */
function FolderSync(): React.JSX.Element | null {
  const [s, setS] = useState<UploadStatus | null>(null)

  useEffect(() => {
    const show = (next: UploadStatus): void => {
      setS(next)
      if (isOffline(next.error)) setOffline(true)
    }
    window.api.uploadStatus().then(show)
    return window.api.onUploadStatus(show)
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
          <p role="status" className={`mt-1 ${s.state === 'error' && !isOffline(s.error) ? 'text-red-400' : ''}`}>
            {isOffline(s.error)
              ? 'Esperando conexión…'
              : s.state === 'uploading'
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
          <CloudToFolder />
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

const ping = (): void => void api('GET', '/').catch(() => {})

/** True while the server is out of reach; meanwhile it asks again every 10 s to notice when it is back. */
function useOffline(): boolean {
  const [offline, setState] = useState(false)
  useEffect(() => {
    const off = onOfflineChange(setState)
    const lost = (): void => setOffline(true)
    window.addEventListener('offline', lost)
    window.addEventListener('online', ping)
    return () => {
      off()
      window.removeEventListener('offline', lost)
      window.removeEventListener('online', ping)
    }
  }, [])
  useEffect(() => {
    if (!offline) return
    const timer = setInterval(ping, 10_000)
    return () => clearInterval(timer)
  }, [offline])
  return offline
}

function Screen(): React.JSX.Element | null {
  const [user, setUser] = useState<User | null | undefined>(undefined)
  const [section, setSection] = useState<'photos' | 'faces'>('photos')

  useEffect(() => {
    window.api.getUser().then(setUser)
    onSessionExpired(() => setUser(null))
  }, [])

  const offline = useOffline()
  /** Bumped when the connection comes back: the pages remount and load again. */
  const [reconnects, setReconnects] = useState(0)
  useEffect(
    () =>
      onOfflineChange((value) => {
        if (value) return
        setReconnects((n) => n + 1)
        window.api.syncUpload()
        window.api.checkDownload()
      }),
    []
  )

  if (user === undefined) return null
  if (!user) return <Login onLogin={setUser} />

  return (
    <div className="flex h-full">
      <aside className="flex w-56 shrink-0 flex-col gap-1 border-r border-white/5 p-3">
        <h1 className="gradient-text px-3 py-4 font-display text-2xl">Vaulta</h1>
        <button className="nav-item" aria-current={section === 'photos' ? 'page' : undefined} onClick={() => setSection('photos')}>
          Fotos
        </button>
        <button className="nav-item" aria-current={section === 'faces' ? 'page' : undefined} onClick={() => setSection('faces')}>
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
      {/* Both stay mounted: the face scan starts with Caras and must run while Fotos is on screen. */}
      {offline && (
        <div role="status" className="fixed top-4 left-1/2 z-50 -translate-x-1/2 rounded-full bg-neutral-800 px-4 py-2 text-sm text-neutral-200 shadow-lg ring-1 ring-white/10">
          Sin conexión
        </div>
      )}
      <main key={reconnects} className="min-w-0 flex-1">
        <div hidden={section !== 'photos'} className="h-full">
          <Photos />
        </div>
        <div hidden={section !== 'faces'} className="h-full overflow-y-auto">
          <Faces />
        </div>
      </main>
    </div>
  )
}
