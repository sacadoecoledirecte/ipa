import { app, BrowserWindow, Menu, nativeImage, nativeTheme, powerMonitor, screen, shell, Tray } from 'electron'
import { join } from 'node:path'
import iconAsset from '../../resources/icon.png?asset'
import type { Page, Settings } from '../shared/types'
import { setAiEmitter } from '../core/ai'
import { setPlatform } from '../core/platform'
import { session } from '../core/session'
import { cache, initStore, settings } from '../core/store'
import { sync } from '../core/sync'
import { log } from './debug'
import { registerIpc } from './ipc'
import { electronPlatform } from './platform'
import { APP_ORIGIN, handleAppScheme, registerAppScheme, startApercu, startSchoolLink } from './site'

// Une fois installée, l'icône est extraite de l'archive (les notifications Windows ont
// besoin d'un vrai fichier sur le disque).
const icon = app.isPackaged ? iconAsset.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1') : iconAsset
const startHidden = process.argv.includes('--hidden')
let win: BrowserWindow | null = null
let mini: BrowserWindow | null = null
let tray: Tray | null = null
let quitting = false

app.setName('Sacado')
// Les pages sont servies à app://sacado/ (fiches de révision + appli EcoleDirecte / Pronote, voir site.ts).
registerAppScheme()
// Indispensable pour que les notifications Windows s'affichent (en dev : chemin d'electron.exe).
app.setAppUserModelId(app.isPackaged ? 'fr.sacado.app' : process.execPath)

// Fond du style par défaut (« nouveau », bento.css), sous les boutons de la fenêtre.
const PALETTE = {
  light: { bg: '#f3eee7', symbols: '#6e675d' },
  dark: { bg: '#14120f', symbols: '#c9bfb2' }
}

// Fiches de révision (portail) : leur fond crème, sous les boutons de la fenêtre.
const PORTAL_PALETTE = {
  light: { bg: '#fff8ef', symbols: '#6e675d' },
  dark: { bg: '#15110d', symbols: '#c9bfb2' }
}
const PORTAL_URL = /^app:\/\/sacado\/(?:$|[?#]|fiches|exercices|reviser\/|ma-methode|connexion|inscription|mot-de-passe-oublie|compte|confidentialite)/

function overlay(url = win && !win.isDestroyed() ? win.webContents.getURL() : ''): Electron.TitleBarOverlay & { color: string } {
  const dark = nativeTheme.shouldUseDarkColors
  const p = PORTAL_URL.test(url) && !url.includes('#mini') ? (dark ? PORTAL_PALETTE.dark : PORTAL_PALETTE.light) : dark ? PALETTE.dark : PALETTE.light
  return { color: p.bg, symbolColor: p.symbols, height: 40 }
}

function broadcast(channel: string, payload: unknown): void {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send(channel, payload)
  }
}

function showWindow(page?: Page, params?: Record<string, string>): void {
  if (!win || win.isDestroyed()) createWindow(true)
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  if (page) {
    const target = win
    const send = (): void => target.webContents.send('evt:navigate', { page, params })
    if (target.webContents.isLoading()) target.webContents.once('did-finish-load', () => setTimeout(send, 400))
    else send()
  }
}

function openSafe(url: string): void {
  try {
    const u = new URL(url)
    if (u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'mailto:') void shell.openExternal(url)
  } catch {
    /* lien invalide : ignoré */
  }
}

const webPreferences: Electron.WebPreferences = {
  preload: join(__dirname, '../preload/index.js'),
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  spellcheck: false
}

function guard(w: BrowserWindow): void {
  // Les liens s'ouvrent dans le navigateur, jamais dans l'appli.
  w.webContents.setWindowOpenHandler(({ url }) => {
    openSafe(url)
    return { action: 'deny' }
  })
  w.webContents.on('will-navigate', (e, url) => {
    // Entre les fiches de révision et l'appli EcoleDirecte / Pronote : on reste dans la fenêtre.
    if (url.startsWith(`${APP_ORIGIN}/`)) return
    if (url !== w.webContents.getURL()) {
      e.preventDefault()
      openSafe(url)
    }
  })
}

function load(w: BrowserWindow, hash = ''): void {
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
    void w.loadURL(`${process.env.ELECTRON_RENDERER_URL}${hash ? `#${hash}` : ''}`)
  } else {
    void w.loadURL(`${APP_ORIGIN}/${hash ? `#${hash}` : ''}`)
  }
}

function createWindow(forceShow = false): void {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 620,
    show: false,
    title: 'Sacado',
    icon,
    backgroundColor: overlay(`${APP_ORIGIN}/`).color,
    titleBarStyle: 'hidden',
    titleBarOverlay: overlay(`${APP_ORIGIN}/`),
    autoHideMenuBar: true,
    webPreferences
  })
  win.once('ready-to-show', () => {
    if (!startHidden || forceShow) win?.show()
  })
  win.on('close', (e) => {
    if (!quitting && settings.get().closeToTray) {
      e.preventDefault()
      win?.hide()
    }
  })
  win.on('closed', () => {
    win = null
  })
  guard(win)
  // Les boutons de la fenêtre prennent le fond du côté affiché (fiches ou école).
  win.webContents.on('did-navigate', (_e, url) => {
    if (!win || win.isDestroyed()) return
    win.setTitleBarOverlay(overlay(url))
    win.setBackgroundColor(overlay(url).color)
  })
  load(win)
}

// ------------------------------------------------------------ Mini-fenêtre

const MINI = { width: 300, height: 184 }

function miniPosition(): { x: number; y: number } {
  const { x, y } = settings.get().mini
  if (x !== undefined && y !== undefined) {
    const onScreen = screen
      .getAllDisplays()
      .some(({ workArea: a }) => x >= a.x && y >= a.y && x + 40 <= a.x + a.width && y + 40 <= a.y + a.height)
    if (onScreen) return { x, y }
  }
  const a = screen.getPrimaryDisplay().workArea
  return { x: a.x + a.width - MINI.width - 16, y: a.y + a.height - MINI.height - 16 }
}

function createMini(): void {
  mini = new BrowserWindow({
    ...MINI,
    ...miniPosition(),
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    title: 'Sacado — prochain cours',
    icon,
    backgroundColor: overlay('').color,
    webPreferences
  })
  mini.setAlwaysOnTop(true, 'floating')
  mini.once('ready-to-show', () => mini?.showInactive())
  mini.on('moved', () => {
    if (!mini) return
    const [x, y] = mini.getPosition()
    settings.set({ mini: { ...settings.get().mini, x, y } })
  })
  mini.on('closed', () => {
    mini = null
  })
  guard(mini)
  load(mini, 'mini')
}

function toggleMini(show?: boolean): boolean {
  const visible = !!mini && !mini.isDestroyed()
  const want = show ?? !visible
  if (want && !visible) createMini()
  if (!want && visible) mini?.close()
  const next = settings.set({ mini: { ...settings.get().mini, visible: want } })
  broadcast('evt:settings-changed', next)
  updateTray()
  return want
}

// ----------------------------------------------------------- Zone de notif

function trayImage(): Electron.NativeImage {
  const base = nativeImage.createFromPath(icon)
  const img = nativeImage.createEmpty()
  img.addRepresentation({ scaleFactor: 1, buffer: base.resize({ width: 16, height: 16, quality: 'best' }).toPNG() })
  img.addRepresentation({ scaleFactor: 2, buffer: base.resize({ width: 32, height: 32, quality: 'best' }).toPNG() })
  return img
}

function updateTray(): void {
  if (!tray) return
  const { todo, unread } = sync.counts()
  const parts = ['Sacado']
  if (session.isLoggedIn()) {
    parts.push(todo === 0 ? 'Aucun devoir à faire' : `${todo} devoir${todo > 1 ? 's' : ''} à faire`)
    if (unread > 0) parts.push(`${unread} message${unread > 1 ? 's' : ''} non lu${unread > 1 ? 's' : ''}`)
  }
  tray.setToolTip(parts.join(' · '))
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Ouvrir Sacado', click: () => showWindow() },
      { type: 'separator' },
      { label: 'Devoirs', click: () => showWindow('devoirs') },
      { label: 'Emploi du temps', click: () => showWindow('edt') },
      { label: unread > 0 ? `Messagerie (${unread})` : 'Messagerie', click: () => showWindow('messages') },
      { label: 'Révisions', click: () => showWindow('revisions') },
      { type: 'separator' },
      {
        label: 'Mini-fenêtre (prochain cours)',
        type: 'checkbox',
        checked: !!mini && !mini.isDestroyed(),
        click: () => toggleMini()
      },
      {
        label: 'Synchroniser maintenant',
        enabled: session.isLoggedIn(),
        click: () => void sync.run()
      },
      { type: 'separator' },
      {
        label: 'Quitter',
        click: () => {
          quitting = true
          app.quit()
        }
      }
    ])
  )
}

function applySettings(next: Settings, previous?: Settings): void {
  nativeTheme.themeSource = next.theme
  if (app.isPackaged && next.launchAtStartup !== previous?.launchAtStartup) {
    app.setLoginItemSettings({ openAtLogin: next.launchAtStartup, args: ['--hidden'] })
  }
  if (previous && next.syncMinutes !== previous.syncMinutes && session.isLoggedIn() && !sync.status().running) {
    sync.schedule()
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => showWindow())

  process.on('uncaughtException', (e) => log(`Erreur imprévue : ${e.stack ?? e.message}`))
  process.on('unhandledRejection', (e) => log(`Promesse rejetée : ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`))

  setPlatform(electronPlatform(icon))

  app.whenReady().then(async () => {
    log(`Démarrage de Sacado ${app.getVersion()} (${app.isPackaged ? 'version installée' : 'développement'})`)
    await initStore()
    handleAppScheme(join(__dirname, '../renderer'))
    Menu.setApplicationMenu(null)
    applySettings(settings.get())

    nativeTheme.on('updated', () => {
      if (win && !win.isDestroyed()) {
        win.setTitleBarOverlay(overlay())
        win.setBackgroundColor(overlay().color)
      }
      if (mini && !mini.isDestroyed()) mini.setBackgroundColor(overlay('').color)
    })

    registerIpc({ applySettings, toggleMini, broadcast })
    setAiEmitter((e) => broadcast('evt:ai-stream', e))

    session.on('changed', (status) => {
      broadcast('evt:auth-changed', status)
      updateTray()
    })
    sync.on('updated', (status) => {
      broadcast('evt:sync-updated', status)
      updateTray()
    })
    sync.on('navigate', (t) => showWindow(t.page, t.params))
    powerMonitor.on('resume', () => sync.wake(15_000))

    tray = new Tray(trayImage())
    tray.on('click', () => showWindow())
    updateTray()

    createWindow()
    if (settings.get().mini.visible) createMini()
    // L'école reliée au compte Sacado (depuis un autre appareil) d'abord, puis la reconnexion automatique.
    await startSchoolLink()
    startApercu()
    await session.restore()
    sync.start()
  })

  app.on('before-quit', () => {
    quitting = true
    cache.flush()
  })

  // On reste dans la zone de notification quand la fenêtre est fermée.
  app.on('window-all-closed', () => {
    if (!settings.get().closeToTray) app.quit()
  })
}
