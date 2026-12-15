import { app, BrowserWindow, ipcMain, nativeTheme, safeStorage, shell } from 'electron'
import { execFile } from 'child_process'
import { tmpdir } from 'os'
import { join } from 'path'
import { Session } from './session'
import { checkForUpdate, installMode, installUpdate, type DesktopUpdate } from './updater'
import iconPath from '../../build/icon.png?asset'

// shortcut: API URL fixed to production unless VAULTA_API_URL is set; add a settings screen if you run more than one backend.
const API_URL = (process.env.VAULTA_API_URL || 'https://vaulta-backend-production.up.railway.app').replace(/\/+$/, '')
const METHODS = new Set(['GET', 'POST', 'PATCH', 'DELETE'])

async function main(): Promise<void> {
  if (!app.requestSingleInstanceLock()) return app.quit()
  await app.whenReady()

  const session = new Session(join(app.getPath('userData'), 'session.json'), safeStorage, API_URL)
  ipcMain.handle('session:user', () => session.user())
  ipcMain.handle('session:login', (_e, email: string, password: string) => session.login(email, password))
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

  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else win.loadFile(join(__dirname, '../renderer/index.html'))
}

app.on('window-all-closed', () => app.quit())
main()
