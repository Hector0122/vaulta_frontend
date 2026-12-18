import { app, BrowserWindow, dialog, ipcMain, nativeTheme, safeStorage, shell } from 'electron'
import { execFile } from 'child_process'
import { tmpdir } from 'os'
import { join } from 'path'
import type { ScanCommand, ScanProgress } from '../shared/types'
import { FaceEngine, type Rgba } from './faceEngine'
import { ensureModels } from './faceModels'
import { Session } from './session'
import { FolderDownloader, type CloudFile } from './downloader'
import { FolderUploader } from './uploader'
import { checkForUpdate, installMode, installUpdate, type DesktopUpdate } from './updater'
import iconPath from '../../build/icon.png?asset'

// shortcut: API URL fixed to production unless VAULTA_API_URL is set; add a settings screen if you run more than one backend.
const API_URL = (process.env.VAULTA_API_URL || 'https://vaulta-backend-production.up.railway.app').replace(/\/+$/, '')
const METHODS = new Set(['GET', 'POST', 'PATCH', 'DELETE'])

// No GPU at all: decoding thousands of photos in the hidden scanner window through Chromium's GPU path
// froze a hybrid Intel+NVIDIA laptop solid (kernel soft lockup inside the NVIDIA driver, 17 dic 2026).
// The face engine runs on the CPU anyway and the UI is photo grids, so nothing needs acceleration.
app.disableHardwareAcceleration()

async function main(): Promise<void> {
  if (!app.requestSingleInstanceLock()) return app.quit()
  await app.whenReady()

  const session = new Session(join(app.getPath('userData'), 'session.json'), safeStorage, API_URL)
  ipcMain.handle('session:user', () => session.user())
  ipcMain.handle('session:login', async (_e, email: string, password: string) => {
    const user = await session.login(email, password)
    void uploader.sync() // files that were waiting for a session
    void downloader.check()
    return user
  })
  ipcMain.handle('session:logout', () => session.logout())
  ipcMain.handle('api:request', (_e, method: string, path: string, body?: unknown) => {
    if (!METHODS.has(method)) throw new Error('Método inválido')
    return session.request(method, path, body)
  })

  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 800,
    minHeight: 560,
    title: 'Vaulta',
    icon: iconPath,
    // --background de tokens.css en cada modo, para que no parpadee al abrir.
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0A0B0D' : '#FFFFFF',
    autoHideMenuBar: true,
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: false }
  })
  // Links open in the system browser, never inside the app window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url)
    return { action: 'deny' }
  })
  app.on('second-instance', () => {
    if (win.isMinimized()) win.restore()
    win.focus()
  })
  // "Hay una versión nueva": GitHub's latest release; the .deb build installs it in place.
  const mode = installMode({ isPackaged: app.isPackaged, execPath: process.execPath, appImage: process.env.APPIMAGE })
  let offer: DesktopUpdate | null = null
  ipcMain.handle('update:check', async () => {
    if (mode === 'none') return null
    offer = await checkForUpdate(app.getVersion())
    return offer && { version: offer.version, mode }
  })
  ipcMain.handle('update:install', async () => {
    if (!offer) throw new Error('No hay actualización pendiente')
    if (mode === 'appimage') return void (await shell.openExternal(offer.pageUrl))
    const run = (file: string, args: string[]): Promise<{ code: number | null; output: string }> =>
      new Promise((resolve) =>
        execFile(file, args, { timeout: 10 * 60_000, maxBuffer: 4 << 20 }, (err, stdout, stderr) =>
          resolve({ code: err ? ((err as { code?: number }).code ?? 1) : 0, output: `${stdout}\n${stderr}` })
        )
      )
    await installUpdate(offer, { tmpDir: tmpdir(), fetch, run }, (p) => win.webContents.send('update-progress', p))
    // The new files are in /opt/Vaulta now: start them.
    app.relaunch()
    app.exit(0)
  })

  // "Carpeta de Vaulta": new files in the chosen folder upload by themselves.
  const uploader = new FolderUploader(
    join(app.getPath('userData'), 'uploads.json'),
    (path, name, mime) => session.upload(path, name, mime),
    (s) => {
      if (!win.isDestroyed()) win.webContents.send('upload:status', s)
    }
  )
  ipcMain.handle('upload:status', () => uploader.status())
  ipcMain.handle('upload:choose-folder', async () => {
    const picked = await dialog.showOpenDialog(win, { title: 'Carpeta de Vaulta', properties: ['openDirectory', 'createDirectory'] })
    if (picked.canceled) return uploader.status()
    const status = await uploader.setFolder(picked.filePaths[0])
    void downloader.check()
    return status
  })
  ipcMain.handle('upload:stop', async () => {
    const status = await uploader.setFolder(null)
    void downloader.check()
    return status
  })
  await uploader.load()

  // The other way: what is in the cloud and not in the folder comes down when the user asks for it.
  const downloader = new FolderDownloader(
    {
      folder: () => uploader.status().folder,
      list: (cursor) =>
        session.request<{ photos: CloudFile[]; nextToken: string | null }>(
          'GET',
          `/photos/backup-list${cursor ? `?pageToken=${encodeURIComponent(cursor)}` : ''}`
        ),
      url: async (id) => {
        const { url } = await session.request<{ url: string }>('GET', `/photos/${encodeURIComponent(id)}`)
        if (!url.startsWith('https://') && !url.startsWith(`${API_URL}/`)) throw new Error('Enlace de foto inválido')
        return url
      },
      fetch,
      markHandled: (path, sig) => uploader.markHandled(path, sig)
    },
    (s) => {
      if (!win.isDestroyed()) win.webContents.send('download:status', s)
    }
  )
  ipcMain.handle('download:status', () => downloader.status())
  ipcMain.on('download:check', () => void downloader.check())
  ipcMain.on('upload:sync', () => void uploader.sync())
  ipcMain.on('download:start', () => void downloader.download())
  void downloader.check()
  // The folder watcher can miss changes (network or unplugged disks): look again every 10 minutes.
  setInterval(() => {
    void uploader.sync()
    void downloader.check()
  }, 10 * 60_000)

  // Face scan: a hidden window decodes each photo and hands its pixels to the engine here (ONNX on
  // the CPU); main also relays progress and downloads the photos (a renderer cannot read R2 pixels: no CORS).
  const scanner = new BrowserWindow({
    show: false,
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: false, backgroundThrottling: false }
  })
  const scannerReady = new Promise<void>((resolve) => scanner.webContents.once('did-finish-load', () => resolve()))
  win.on('closed', () => scanner.destroy())
  ipcMain.on('scan:control', async (_e, cmd: ScanCommand) => {
    await scannerReady
    if (!scanner.isDestroyed()) scanner.webContents.send('scan:control', cmd)
  })
  ipcMain.on('scan:progress', (_e, p: ScanProgress) => {
    if (!win.isDestroyed()) win.webContents.send('scan:progress', p)
  })
  let engine: Promise<FaceEngine> | null = null
  let shownPercent = -1
  const loadEngine = (): Promise<FaceEngine> =>
    (engine ??= ensureModels(join(app.getPath('userData'), 'face-models', 'buffalo_l'), (model) => {
      // One message per percent, not per downloaded chunk.
      if (Math.floor(model * 100) === shownPercent || win.isDestroyed()) return
      shownPercent = Math.floor(model * 100)
      win.webContents.send('scan:progress', { state: 'running', done: 0, faces: 0, failed: 0, model })
    })
      .then((m) => FaceEngine.load(m.det, m.rec))
      .catch((e) => {
        engine = null // let "Reintentar" download again
        throw e
      }))
  ipcMain.handle('scan:prepare', async () => void (await loadEngine()))
  ipcMain.handle('scan:detect', async (_e, img: Rgba) => (await loadEngine()).detect(img))
  ipcMain.handle('scan:fetch-image', async (_e, url: string) => {
    // Only what the API hands out: signed https links (or the API itself when it runs locally).
    if (!url.startsWith('https://') && !url.startsWith(`${API_URL}/`)) throw new Error('Enlace de foto inválido')
    const res = await fetch(url, { signal: AbortSignal.timeout(60_000) })
    if (!res.ok) throw new Error(`No se pudo descargar la foto (HTTP ${res.status})`)
    return new Uint8Array(await res.arrayBuffer())
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(process.env.ELECTRON_RENDERER_URL)
    scanner.loadURL(`${process.env.ELECTRON_RENDERER_URL}/scanner.html`)
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
    scanner.loadFile(join(__dirname, '../renderer/scanner.html'))
  }
}

app.on('window-all-closed', () => app.quit())
main()
